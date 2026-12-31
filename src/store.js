/**
 * Data layer. Pure functions over a tiny database adapter, so the same code
 * runs against Supabase in the browser and an in-memory fake in tests.
 *
 * Adapter contract:
 *   listSolved()                        -> rows[]
 *   upsertSolved(rows)                  -> rows written
 *   deleteSolved(problemKey)            -> boolean
 *   getProfileRow()                     -> {handle, cf_rating, cf_max_rating, cf_rank} | null
 *   saveProfileRow(patch)               -> row
 */

import { profileFromSolvedRows } from "./profile.js";

export function mergeSolved(existingRows = [], incomingRows = []) {
  const byKey = new Map();
  for (const row of existingRows) {
    if (!row?.problem_key) continue;
    byKey.set(row.problem_key, { ...row });
  }
  let added = 0;
  for (const row of incomingRows) {
    if (!row?.problem_key) continue;
    const current = byKey.get(row.problem_key);
    if (current) {
      // Keep the earliest solve date and the manual/import provenance of the first row.
      if (row.solved_at && (!current.solved_at || row.solved_at < current.solved_at)) {
        current.solved_at = row.solved_at;
      }
      continue;
    }
    byKey.set(row.problem_key, { ...row });
    added += 1;
  }
  return { rows: [...byKey.values()], added };
}

export function createStore(adapter) {
  if (!adapter) throw new Error("createStore needs a database adapter");

  return {
    async load() {
      const [rows, profileRow] = await Promise.all([adapter.listSolved(), adapter.getProfileRow()]);
      const handle = profileRow?.handle ?? "";
      const profile = profileFromSolvedRows(handle, rows, {
        rating: profileRow?.cf_rating ?? null,
        maxRating: profileRow?.cf_max_rating ?? null,
        rank: profileRow?.cf_rank ?? "unrated",
      });
      return { rows, profileRow, profile };
    },

    async importRows(incomingRows) {
      const existing = await adapter.listSolved();
      const known = new Set(existing.map((row) => row.problem_key));
      const { added } = mergeSolved(existing, incomingRows);
      const toWrite = incomingRows.filter((row) => row?.problem_key && !known.has(row.problem_key));
      const seen = new Set();
      const unique = toWrite.filter((row) => (seen.has(row.problem_key) ? false : seen.add(row.problem_key)));
      if (unique.length) await adapter.upsertSolved(unique);
      return { added };
    },

    async addRow(row) {
      if (!row?.problem_key) throw new Error("A solved problem needs a problem key");
      const existing = await adapter.listSolved();
      if (existing.some((old) => old.problem_key === row.problem_key)) {
        return { added: false };
      }
      await adapter.upsertSolved([row]);
      return { added: true };
    },

    async removeRow(problemKey) {
      return adapter.deleteSolved(problemKey);
    },

    async saveHandle(handle, meta = {}) {
      return adapter.saveProfileRow({
        handle,
        cf_rating: meta.rating ?? null,
        cf_max_rating: meta.maxRating ?? null,
        cf_rank: meta.rank ?? "unrated",
      });
    },
  };
}

export function createMemoryAdapter(seed = {}) {
  let rows = [...(seed.rows ?? [])];
  let profileRow = seed.profileRow ?? null;
  return {
    async listSolved() {
      return rows.map((row) => ({ ...row }));
    },
    async upsertSolved(incoming) {
      for (const row of incoming) {
        const at = rows.findIndex((old) => old.problem_key === row.problem_key);
        if (at >= 0) rows[at] = { ...rows[at], ...row };
        else rows.push({ ...row });
      }
      return incoming.length;
    },
    async deleteSolved(problemKey) {
      const before = rows.length;
      rows = rows.filter((row) => row.problem_key !== problemKey);
      return rows.length < before;
    },
    async getProfileRow() {
      return profileRow ? { ...profileRow } : null;
    },
    async saveProfileRow(patch) {
      profileRow = { ...(profileRow ?? {}), ...patch };
      return { ...profileRow };
    },
  };
}

/** Parse a manual entry: "1920A", "1920 A", or a pasted problem URL. */
export function parseProblemInput(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const problemsetUrl = text.match(/problemset\/problem\/(\d+)\/([A-Za-z]\d?)/);
  if (problemsetUrl) return { contest_id: Number(problemsetUrl[1]), problem_index: problemsetUrl[2].toUpperCase(), kind: "problemset" };
  const contestUrl = text.match(/(?:contest|gym)\/(\d+)\/problem\/([A-Za-z]\d?)/);
  if (contestUrl) return { contest_id: Number(contestUrl[1]), problem_index: contestUrl[2].toUpperCase(), kind: "contest" };
  const compact = text.match(/^(\d{1,6})\s*([A-Za-z]\d?)$/);
  if (compact) return { contest_id: Number(compact[1]), problem_index: compact[2].toUpperCase(), kind: "key" };
  return null;
}

export function problemKeyFromInput(parsed) {
  if (!parsed) return "";
  return `${parsed.contest_id}${parsed.problem_index}`;
}
