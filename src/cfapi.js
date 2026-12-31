/**
 * Thin client for the public Codeforces API.
 * The API sends `access-control-allow-origin: *`, so the static site can call it directly.
 */

const BASE = "https://codeforces.com/api";
export const HANDLE_PATTERN = /^[A-Za-z0-9_.-]{2,24}$/;

export class CodeforcesError extends Error {}

export function isValidHandle(handle) {
  return typeof handle === "string" && HANDLE_PATTERN.test(handle.trim());
}

export function normalizeHandle(handle) {
  return String(handle ?? "").trim();
}

export async function callApi(method, params = {}, { fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
  const url = new URL(`${BASE}/${method}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(url.toString(), { signal: controller.signal, headers: { Accept: "application/json" } });
  } catch (error) {
    throw new CodeforcesError(`Codeforces did not answer (${error.message}). Try again in a minute.`);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new CodeforcesError(`Codeforces answered HTTP ${response.status}.`);
  const body = await response.json();
  if (body.status !== "OK") {
    throw new CodeforcesError(body.comment || "Codeforces rejected the request.");
  }
  return body.result;
}

export async function fetchUserInfo(handle, options) {
  const clean = normalizeHandle(handle);
  if (!isValidHandle(clean)) throw new CodeforcesError("That is not a valid Codeforces handle.");
  const rows = await callApi("user.info", { handles: clean }, options);
  if (!Array.isArray(rows) || rows.length === 0) throw new CodeforcesError(`No Codeforces user named ${clean}.`);
  return rows[0];
}

export async function fetchUserStatus(handle, options = {}) {
  const clean = normalizeHandle(handle);
  if (!isValidHandle(clean)) throw new CodeforcesError("That is not a valid Codeforces handle.");
  const result = await callApi("user.status", { handle: clean, from: 1, count: 10000 }, options);
  return Array.isArray(result) ? result : [];
}

export async function fetchProblemset(options) {
  const result = await callApi("problemset.problems", {}, options);
  return Array.isArray(result?.problems) ? result.problems : [];
}

/** Keep only accepted submissions, newest first, one row per problem. */
export function acceptedSubmissions(submissions) {
  const seen = new Set();
  const out = [];
  const sorted = [...submissions].sort((a, b) => (b.creationTimeSeconds ?? 0) - (a.creationTimeSeconds ?? 0));
  for (const submission of sorted) {
    if (submission?.verdict !== "OK") continue;
    const problem = submission.problem ?? {};
    const key = problem.contestId !== undefined && problem.contestId !== null
      ? `${problem.contestId}${problem.index ?? ""}`
      : String(problem.name ?? "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(submission);
  }
  return out;
}

export function submissionsToRows(submissions) {
  return acceptedSubmissions(submissions).map((submission) => {
    const problem = submission.problem ?? {};
    return {
      problem_key: problem.contestId !== undefined && problem.contestId !== null
        ? `${problem.contestId}${problem.index ?? ""}`
        : String(problem.name ?? ""),
      contest_id: problem.contestId ?? null,
      problem_index: problem.index ?? "",
      name: problem.name ?? "",
      rating: Number(problem.rating ?? 0) || null,
      tags: Array.isArray(problem.tags) ? problem.tags : [],
      source: "import",
      solved_at: submission.creationTimeSeconds
        ? new Date(submission.creationTimeSeconds * 1000).toISOString()
        : new Date().toISOString(),
    };
  });
}

/** Small TTL cache so the 10 MB problemset is fetched once a day, not once a click. */
export function createCache(storage, now = () => Date.now()) {
  return {
    get(key, ttlMs) {
      try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.savedAt !== "number") return null;
        if (now() - parsed.savedAt > ttlMs) return null;
        return parsed.value;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        storage.setItem(key, JSON.stringify({ savedAt: now(), value }));
      } catch {
        // Storage full or blocked: the app still works without the cache.
      }
    },
  };
}
