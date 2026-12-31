import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeSolved,
  createStore,
  createMemoryAdapter,
  parseProblemInput,
  problemKeyFromInput,
} from "../src/store.js";

test("mergeSolved adds new keys and keeps the first row for repeats", () => {
  const { rows, added } = mergeSolved(
    [{ problem_key: "1A", solved_at: "2026-01-02T00:00:00.000Z" }],
    [{ problem_key: "1A", solved_at: "2026-01-01T00:00:00.000Z" }, { problem_key: "2B", solved_at: "2026-02-01T00:00:00.000Z" }],
  );
  assert.equal(added, 1);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.problem_key === "1A").solved_at, "2026-01-01T00:00:00.000Z");
});

test("importing the same submissions twice writes nothing the second time", async () => {
  const store = createStore(createMemoryAdapter());
  const rows = [{ problem_key: "10A", contest_id: 10, problem_index: "A", rating: 800, tags: ["math"] }];
  assert.deepEqual(await store.importRows(rows), { added: 1 });
  assert.deepEqual(await store.importRows(rows), { added: 0 });
  const { rows: saved } = await store.load();
  assert.equal(saved.length, 1);
});

test("adding a problem that is already saved is refused", async () => {
  const store = createStore(createMemoryAdapter({ rows: [{ problem_key: "20B" }] }));
  assert.deepEqual(await store.addRow({ problem_key: "20B" }), { added: false });
  assert.deepEqual(await store.addRow({ problem_key: "21C" }), { added: true });
});

test("removing a problem deletes only that key", async () => {
  const store = createStore(createMemoryAdapter({ rows: [{ problem_key: "30A" }, { problem_key: "31B" }] }));
  assert.equal(await store.removeRow("30A"), true);
  const { rows } = await store.load();
  assert.deepEqual(rows.map((r) => r.problem_key), ["31B"]);
});

test("saving a handle keeps it on the profile row", async () => {
  const store = createStore(createMemoryAdapter());
  await store.saveHandle("Youssef_CS", { rating: 1100, maxRating: 1250, rank: "newbie" });
  const { profileRow, profile } = await store.load();
  assert.equal(profileRow.handle, "Youssef_CS");
  assert.equal(profile.targetRating, 1350);
});

test("manual entry accepts a problem key, a spaced key and a pasted URL", () => {
  assert.deepEqual(parseProblemInput("1920A"), { contest_id: 1920, problem_index: "A" });
  assert.deepEqual(parseProblemInput("1920 a"), { contest_id: 1920, problem_index: "A" });
  assert.deepEqual(parseProblemInput("https://codeforces.com/problemset/problem/1920/B1"), {
    contest_id: 1920,
    problem_index: "B1",
  });
  assert.equal(parseProblemInput("not a problem"), null);
  assert.equal(problemKeyFromInput(parseProblemInput("1920A")), "1920A");
});
