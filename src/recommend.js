/**
 * Pick the next problems worth solving, from the whole Codeforces problemset.
 * Ported from cfcoach/recommend.py (YoussefAxiom/codeforces-coach).
 */

import { problemKey } from "./profile.js";

export function problemUrl(contestId, index) {
  if (contestId === undefined || contestId === null) return "";
  return `https://codeforces.com/problemset/problem/${contestId}/${index}`;
}

export function scoreProblem(problem, profile, ratingLow, ratingHigh) {
  const key = problemKey(problem);
  if (profile.solvedIds.has(key)) return null;
  const rating = Number(problem.rating ?? 0);
  if (!rating || rating < ratingLow || rating > ratingHigh) return null;

  const tags = Array.isArray(problem.tags) ? problem.tags : [];
  if (!tags.length) return null;

  const solvedTotal = Math.max(profile.solvedTotal, 1);
  const target = profile.targetRating ?? (profile.maxRating || profile.rating || 800) + 100;

  let weakness = 0;
  for (const tag of tags) {
    const stat = profile.byTag.get(tag);
    if (!stat) {
      weakness += 1; // never touched: the biggest gap there is
    } else {
      const share = stat.solved / solvedTotal;
      weakness += Math.max(0, 1 - share * 3);
      if (stat.unsolved) weakness += 0.2 * Math.min(stat.unsolved, 5);
    }
  }
  weakness /= tags.length;

  const distance = Math.abs(rating - target);
  const band = Math.max(100, (ratingHigh - ratingLow) / 2);
  const closeness = Math.max(0, 1 - distance / band);

  return Number((weakness * 0.65 + closeness * 0.35).toFixed(4));
}

const WIDENING_WINDOWS = [
  [-400, 600],
  [-800, 1200],
  [-1500, 3000],
];

function isBroken(problem) {
  const tags = Array.isArray(problem.tags) ? problem.tags : [];
  return tags.some((tag) => tag.startsWith("*broken"));
}

export function recommend(problems, profile, options = {}) {
  return planWithBand(problems, profile, options).problems;
}

/**
 * Same as recommend, plus the rating band that was actually searched and whether it
 * had to be widened. The UI shows the band, so the widening is never silent.
 */
export function planWithBand(problems, profile, options = {}) {
  const count = options.count ?? 10;
  const first = options.ratingWindow ?? [-200, 300];
  const windows = options.autoWiden ? [first, ...WIDENING_WINDOWS] : [first];
  const target = profile.targetRating ?? (profile.maxRating || profile.rating || 800) + 100;
  let plan = [];
  let used = first;
  for (const window of windows) {
    used = window;
    plan = recommendOnce(problems, profile, { ...options, count, ratingWindow: window });
    if (plan.length >= count) break;
  }
  return {
    problems: plan,
    band: [Math.max(800, target + used[0]), target + used[1]],
    widened: used !== first,
  };
}

function recommendOnce(problems, profile, options = {}) {
  const count = options.count ?? 10;
  const [windowLow, windowHigh] = options.ratingWindow ?? [-200, 300];
  const excludeTags = new Set(options.excludeTags ?? []);
  const target = profile.targetRating ?? (profile.maxRating || profile.rating || 800) + 100;
  const low = Math.max(800, target + windowLow);
  const high = target + windowHigh;

  const scored = [];
  for (const problem of problems) {
    const tags = new Set(Array.isArray(problem.tags) ? problem.tags : []);
    if (isBroken(problem)) continue;
    if ([...tags].some((t) => excludeTags.has(t))) continue;
    const score = scoreProblem(problem, profile, low, high);
    if (score === null) continue;
    scored.push({
      name: problem.name ?? "",
      contestId: problem.contestId ?? null,
      index: problem.index ?? "",
      rating: Number(problem.rating ?? 0),
      tags: [...tags].sort(),
      score,
      url: problemUrl(problem.contestId, problem.index),
    });
  }

  // Highest score first; break ties by lower rating so the plan starts easy.
  scored.sort((a, b) => b.score - a.score || a.rating - b.rating || a.name.localeCompare(b.name));
  return scored.slice(0, count);
}
