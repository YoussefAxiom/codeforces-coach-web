/**
 * Turn raw Codeforces submissions into a skill profile.
 * Ported from cfcoach/profile.py (YoussefAxiom/codeforces-coach).
 */

export function problemKey(problem) {
  const contest = problem?.contestId;
  const index = problem?.index ?? "";
  if (contest !== undefined && contest !== null) return `${contest}${index}`;
  return String(problem?.name ?? "");
}

function toRating(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function emptyTagStat(tag) {
  return { tag, solved: 0, attempted: 0, hardestSolved: 0, unsolved: 0 };
}

export function tagAccuracy(stat) {
  return stat.attempted ? stat.solved / stat.attempted : 0;
}

export function targetRatingOf(profile) {
  const base = profile.maxRating || profile.rating || 800;
  return base + 100;
}

/**
 * @param {object} info one user.info record
 * @param {object[]} submissions rows from user.status
 */
export function buildProfile(info = {}, submissions = []) {
  const profile = {
    handle: info.handle ?? "",
    rating: info.rating ?? null,
    maxRating: info.maxRating ?? null,
    rank: info.rank ?? "unrated",
    solvedTotal: 0,
    solvedIds: new Set(),
    attemptedIds: new Set(),
    byTag: new Map(),
    byRating: new Map(),
  };

  const tagAttempted = new Map();
  const tagSolved = new Map();
  const tagUnsolved = new Map();

  for (const submission of submissions) {
    const problem = submission?.problem ?? {};
    const key = problemKey(problem);
    if (!key) continue;
    // Codeforces marks broken and special problems with a leading star; they are not skill signals.
    const tags = (Array.isArray(problem.tags) ? problem.tags : []).filter((tag) => !String(tag).startsWith("*"));
    const rating = toRating(problem.rating);
    const accepted = submission.verdict === "OK";
    profile.attemptedIds.add(key);

    for (const tag of tags) {
      if (!profile.byTag.has(tag)) profile.byTag.set(tag, emptyTagStat(tag));
      if (!tagAttempted.has(tag)) tagAttempted.set(tag, new Set());
      tagAttempted.get(tag).add(key);
      if (accepted) {
        if (!tagSolved.has(tag)) tagSolved.set(tag, new Set());
        tagSolved.get(tag).add(key);
      } else {
        if (!tagUnsolved.has(tag)) tagUnsolved.set(tag, new Set());
        tagUnsolved.get(tag).add(key);
      }
    }

    if (accepted && !profile.solvedIds.has(key)) {
      profile.solvedIds.add(key);
      profile.solvedTotal += 1;
      if (rating) profile.byRating.set(rating, (profile.byRating.get(rating) ?? 0) + 1);
      for (const tag of tags) {
        const stat = profile.byTag.get(tag) ?? emptyTagStat(tag);
        stat.hardestSolved = Math.max(stat.hardestSolved, rating);
        profile.byTag.set(tag, stat);
      }
    }
  }

  for (const [tag, stat] of profile.byTag) {
    const solved = tagSolved.get(tag) ?? new Set();
    const unsolved = new Set([...(tagUnsolved.get(tag) ?? new Set())].filter((k) => !solved.has(k)));
    stat.solved = solved.size;
    stat.attempted = new Set([...solved, ...unsolved]).size;
    stat.unsolved = unsolved.size;
  }

  profile.targetRating = targetRatingOf(profile);
  return profile;
}

export function weakestTags(profile, minimumAttempts = 1) {
  return [...profile.byTag.values()]
    .filter((s) => s.attempted >= minimumAttempts)
    .sort((a, b) => a.solved - b.solved || b.unsolved - a.unsolved || a.tag.localeCompare(b.tag));
}

export function strongestTags(profile, limit = 5) {
  return [...profile.byTag.values()]
    .filter((s) => s.solved > 0)
    .sort((a, b) => b.solved - a.solved || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

export function profileToJSON(profile) {
  return {
    handle: profile.handle,
    rating: profile.rating,
    maxRating: profile.maxRating,
    rank: profile.rank,
    solvedTotal: profile.solvedTotal,
    targetRating: profile.targetRating ?? targetRatingOf(profile),
    byTag: [...profile.byTag.values()]
      .sort((a, b) => b.solved - a.solved || a.tag.localeCompare(b.tag))
      .map((s) => ({ ...s, accuracy: Number(tagAccuracy(s).toFixed(3)) })),
    byRating: Object.fromEntries([...profile.byRating.entries()].sort((a, b) => a[0] - b[0])),
  };
}

/**
 * Build a profile from rows already saved in the database (no Codeforces call).
 * Rows carry the fields we stored when the problem was added.
 */
export function profileFromSolvedRows(handle, rows = [], meta = {}) {
  const submissions = rows.map((row) => ({
    verdict: "OK",
    problem: {
      contestId: row.contest_id ?? undefined,
      index: row.problem_index ?? "",
      name: row.name ?? "",
      rating: row.rating ?? 0,
      tags: Array.isArray(row.tags) ? row.tags : [],
    },
  }));
  const profile = buildProfile(
    { handle, rating: meta.rating ?? null, maxRating: meta.maxRating ?? null, rank: meta.rank ?? "unrated" },
    submissions,
  );
  return profile;
}
