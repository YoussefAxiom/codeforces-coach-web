import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProfile,
  problemKey,
  weakestTags,
  strongestTags,
  profileFromSolvedRows,
  profileToJSON,
} from "../src/profile.js";

const sub = (contestId, index, rating, tags, verdict = "OK") => ({
  verdict,
  problem: { contestId, index, rating, tags, name: `P${contestId}${index}` },
});

test("problemKey uses contest id and index", () => {
  assert.equal(problemKey({ contestId: 1900, index: "A" }), "1900A");
  assert.equal(problemKey({ name: "gym-problem" }), "gym-problem");
});

test("repeated accepted submissions count one solved problem", () => {
  const profile = buildProfile({ handle: "x" }, [sub(1, "A", 800, ["dp"]), sub(1, "A", 800, ["dp"])]);
  assert.equal(profile.solvedTotal, 1);
  assert.equal(profile.byTag.get("dp").solved, 1);
  assert.equal(profile.byTag.get("dp").attempted, 1);
});

test("a wrong answer then an accept is one attempted, one solved, no unsolved left", () => {
  const profile = buildProfile({ handle: "x" }, [sub(2, "B", 1200, ["greedy"], "WRONG_ANSWER"), sub(2, "B", 1200, ["greedy"])]);
  const stat = profile.byTag.get("greedy");
  assert.equal(stat.attempted, 1);
  assert.equal(stat.solved, 1);
  assert.equal(stat.unsolved, 0);
});

test("a tag only ever failed keeps zero solved and one unsolved", () => {
  const profile = buildProfile({ handle: "x" }, [sub(3, "C", 1500, ["graphs"], "TIME_LIMIT_EXCEEDED")]);
  const stat = profile.byTag.get("graphs");
  assert.equal(stat.solved, 0);
  assert.equal(stat.unsolved, 1);
  assert.equal(profile.solvedTotal, 0);
});

test("hardest solved rating is the max accepted rating in the tag", () => {
  const profile = buildProfile({ handle: "x" }, [sub(4, "A", 900, ["math"]), sub(5, "B", 1400, ["math"])]);
  assert.equal(profile.byTag.get("math").hardestSolved, 1400);
});

test("target rating sits one step above the best solved", () => {
  assert.equal(buildProfile({ maxRating: 1300 }, []).targetRating, 1400);
  assert.equal(buildProfile({ rating: 1100 }, []).targetRating, 1200);
  assert.equal(buildProfile({}, []).targetRating, 900);
});

test("weakest tags come back with the fewest solved first", () => {
  const profile = buildProfile({ handle: "x" }, [
    sub(6, "A", 800, ["implementation"]),
    sub(7, "A", 800, ["implementation"]),
    sub(8, "B", 1300, ["dp"]),
  ]);
  assert.deepEqual(weakestTags(profile).map((s) => s.tag), ["dp", "implementation"]);
  assert.deepEqual(strongestTags(profile).map((s) => s.tag), ["implementation", "dp"]);
});

test("profile built from saved rows matches the same submissions", () => {
  const rows = [
    { problem_key: "10A", contest_id: 10, problem_index: "A", rating: 800, tags: ["brute force"] },
    { problem_key: "11B", contest_id: 11, problem_index: "B", rating: 1600, tags: ["dp", "trees"] },
  ];
  const profile = profileFromSolvedRows("Youssef_CS", rows, { rating: 1000, maxRating: 1200 });
  assert.equal(profile.handle, "Youssef_CS");
  assert.equal(profile.solvedTotal, 2);
  assert.equal(profile.targetRating, 1300);
  assert.equal(profile.byTag.get("trees").hardestSolved, 1600);
});

test("profileToJSON serialises tag rows sorted by solved", () => {
  const profile = buildProfile({ handle: "x" }, [sub(12, "A", 800, ["math"]), sub(13, "B", 900, ["dp"])]);
  const json = profileToJSON(profile);
  assert.equal(json.handle, "x");
  assert.equal(json.byTag.length, 2);
  assert.deepEqual(Object.keys(json.byTag[0]).sort(), ["accuracy", "attempted", "hardestSolved", "solved", "tag", "unsolved"]);
  assert.equal(json.byRating["800"], 1);
});

test("starred problem tags never reach the skill profile", () => {
  const profile = buildProfile({ handle: "x" }, [sub(70, "A", 800, ["dp", "*broken"])]);
  assert.deepEqual([...profile.byTag.keys()], ["dp"]);
});

test("a profile built from saved rows reports attempted equal to solved", () => {
  // Attempts are not stored, so accuracy would always read 100%; the UI shows solved counts only.
  const profile = profileFromSolvedRows("x", [
    { problem_key: "20A", contest_id: 20, problem_index: "A", rating: 900, tags: ["math"] },
    { problem_key: "21B", contest_id: 21, problem_index: "B", rating: 1400, tags: ["math"] },
  ]);
  const stat = profile.byTag.get("math");
  assert.equal(stat.attempted, stat.solved);
  assert.equal(stat.unsolved, 0);
});
