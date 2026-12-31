import test from "node:test";
import assert from "node:assert/strict";
import { buildProfile } from "../src/profile.js";
import { recommend, planWithBand, scoreProblem, problemUrl } from "../src/recommend.js";

const solved = (contestId, index, rating, tags) => ({
  verdict: "OK",
  problem: { contestId, index, rating, tags, name: `solved-${contestId}${index}` },
});

function baseProfile() {
  return buildProfile({ handle: "x", maxRating: 1200 }, [solved(1, "A", 800, ["implementation"])]);
}

test("problem URLs point at the Codeforces problem page", () => {
  assert.equal(problemUrl(1900, "B"), "https://codeforces.com/problemset/problem/1900/B");
  assert.equal(problemUrl(null, "B"), "");
});

test("solved problems are never recommended again", () => {
  const profile = baseProfile();
  const result = recommend([{ contestId: 1, index: "A", rating: 1300, tags: ["implementation"], name: "solved" }], profile);
  assert.equal(result.length, 0);
});

test("problems outside the rating band are skipped", () => {
  const profile = baseProfile();
  const problems = [
    { contestId: 2, index: "A", rating: 3000, tags: ["dp"], name: "too hard" },
    { contestId: 3, index: "A", rating: 1200, tags: ["dp"], name: "in band" },
  ];
  const result = recommend(problems, profile);
  assert.deepEqual(result.map((r) => r.name), ["in band"]);
});

test("excludeTags drops problems that carry the tag", () => {
  const profile = baseProfile();
  const problems = [
    { contestId: 4, index: "A", rating: 1200, tags: ["dp", "games"], name: "with games" },
    { contestId: 5, index: "A", rating: 1200, tags: ["dp"], name: "clean" },
  ];
  const result = recommend(problems, profile, { excludeTags: ["games"] });
  assert.deepEqual(result.map((r) => r.name), ["clean"]);
});

test("untouched tags outrank tags the solver is already strong in", () => {
  const profile = baseProfile();
  const problems = [
    { contestId: 6, index: "A", rating: 1300, tags: ["implementation"], name: "known tag" },
    { contestId: 7, index: "A", rating: 1300, tags: ["number theory"], name: "new tag" },
  ];
  const result = recommend(problems, profile);
  assert.equal(result[0].name, "new tag");
});

test("count limits the plan and ties break towards the easier rating", () => {
  const profile = baseProfile();
  const problems = [1300, 1300, 1300].map((rating, i) => ({
    contestId: 100 + i,
    index: "A",
    rating,
    tags: ["dp"],
    name: `p${i}`,
  }));
  const result = recommend(problems, profile, { count: 2 });
  assert.equal(result.length, 2);
});

test("score is null for a solved problem and a number for a fresh one", () => {
  const profile = baseProfile();
  assert.equal(scoreProblem({ contestId: 1, index: "A", rating: 1200, tags: ["dp"] }, profile, 1000, 1500), null);
  const score = scoreProblem({ contestId: 99, index: "A", rating: 1200, tags: ["dp"] }, profile, 1000, 1500);
  assert.ok(score > 0 && score <= 1.01);
});

test("problems with no rating or no tags are skipped", () => {
  const profile = baseProfile();
  const problems = [
    { contestId: 200, index: "A", tags: ["dp"], name: "no rating" },
    { contestId: 201, index: "A", rating: 1200, tags: [], name: "no tags" },
  ];
  assert.equal(recommend(problems, profile).length, 0);
});

test("a band with no problems widens instead of returning an empty plan", () => {
  const profile = buildProfile({ maxRating: 3500 }, [solved(900, "A", 800, ["implementation"])]);
  const problems = [
    { contestId: 950, index: "A", rating: 2600, tags: ["dp"], name: "far below the target" },
  ];
  assert.equal(recommend(problems, profile).length, 0);
  const widened = recommend(problems, profile, { autoWiden: true });
  assert.equal(widened.length, 1);
  assert.equal(widened[0].name, "far below the target");
});

test("broken problems are never recommended", () => {
  const profile = baseProfile();
  const problems = [
    { contestId: 960, index: "A", rating: 1200, tags: ["dp", "*broken"], name: "broken" },
    { contestId: 961, index: "A", rating: 1200, tags: ["dp"], name: "fine" },
  ];
  assert.deepEqual(recommend(problems, profile).map((r) => r.name), ["fine"]);
});

test("an empty problemset yields an empty plan instead of throwing", () => {
  assert.deepEqual(recommend([], baseProfile(), { autoWiden: true }), []);
});

test("the plan reports the band it searched and whether it widened", () => {
  const profile = baseProfile();
  const problems = [{ contestId: 970, index: "A", rating: 1200, tags: ["dp"], name: "in band" }];
  const normal = planWithBand(problems, profile);
  assert.deepEqual(normal.band, [1100, 1600]);
  assert.equal(normal.widened, false);

  const high = buildProfile({ maxRating: 3500 }, [solved(971, "A", 800, ["implementation"])]);
  const widened = planWithBand([{ contestId: 972, index: "A", rating: 2600, tags: ["dp"], name: "far" }], high, { autoWiden: true });
  assert.equal(widened.problems.length, 1);
  assert.equal(widened.widened, true);
});
