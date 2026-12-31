import test from "node:test";
import assert from "node:assert/strict";
import {
  acceptedSubmissions,
  submissionsToRows,
  createCache,
  isValidHandle,
  callApi,
  CodeforcesError,
} from "../src/cfapi.js";

const status = (contestId, index, verdict, seconds) => ({
  verdict,
  creationTimeSeconds: seconds,
  problem: { contestId, index, name: `P${contestId}${index}`, rating: 1200, tags: ["dp"] },
});

test("handle validation rejects spaces and empty strings", () => {
  assert.equal(isValidHandle("Youssef_CS"), true);
  assert.equal(isValidHandle("a"), false);
  assert.equal(isValidHandle("two words"), false);
  assert.equal(isValidHandle(""), false);
});

test("acceptedSubmissions keeps only OK rows, newest first, one per problem", () => {
  const rows = acceptedSubmissions([
    status(1, "A", "OK", 100),
    status(1, "A", "OK", 300),
    status(2, "B", "WRONG_ANSWER", 400),
    status(3, "C", "OK", 200),
  ]);
  // newest accepted first: 1A at t=300, then 3C at t=200; the older 1A is a repeat
  assert.deepEqual(rows.map((r) => r.problem.contestId), [1, 3]);
});

test("submissionsToRows maps the fields the database stores", () => {
  const rows = submissionsToRows([status(5, "D", "OK", 1700000000)]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].problem_key, "5D");
  assert.equal(rows[0].contest_id, 5);
  assert.equal(rows[0].problem_index, "D");
  assert.equal(rows[0].rating, 1200);
  assert.deepEqual(rows[0].tags, ["dp"]);
  assert.equal(rows[0].source, "import");
  assert.equal(rows[0].solved_at, new Date(1700000000 * 1000).toISOString());
});

test("a FAILED API body becomes a readable error", async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({ status: "FAILED", comment: "handles: User with handle nope not found" }),
  });
  await assert.rejects(() => callApi("user.info", { handles: "nope" }, { fetchImpl }), CodeforcesError);
});

test("an HTTP error becomes a readable error", async () => {
  const fetchImpl = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(() => callApi("user.info", { handles: "x" }, { fetchImpl }), /HTTP 503/);
});

test("the cache returns a value inside the TTL and drops it after", () => {
  const map = new Map();
  const storage = { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, v) };
  let clock = 1000;
  const cache = createCache(storage, () => clock);
  cache.set("problems", [1, 2, 3]);
  assert.deepEqual(cache.get("problems", 5000), [1, 2, 3]);
  clock = 9000;
  assert.equal(cache.get("problems", 5000), null);
});

test("a handle longer than 24 characters is rejected", () => {
  assert.equal(isValidHandle("a".repeat(24)), true);
  assert.equal(isValidHandle("a".repeat(25)), false);
});

test("an empty import maps to no rows", () => {
  assert.deepEqual(submissionsToRows([]), []);
});

test("a network failure becomes a readable Codeforces error", async () => {
  const fetchImpl = async () => {
    throw new Error("getaddrinfo ENOTFOUND");
  };
  await assert.rejects(() => callApi("user.info", { handles: "x" }, { fetchImpl }), /did not answer/);
});
