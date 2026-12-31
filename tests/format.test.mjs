import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, formatPercent, ratingBand, relativeDay, ratingHistogram } from "../src/format.js";

test("escapeHtml neutralises markup and quotes", () => {
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  assert.equal(escapeHtml("Tom & Jerry's"), "Tom &amp; Jerry&#39;s");
  assert.equal(escapeHtml(null), "");
});

test("formatPercent survives a zero denominator", () => {
  assert.equal(formatPercent(0, 0), "0%");
  assert.equal(formatPercent(1, 3), "33%");
});

test("ratingBand names the Codeforces divisions", () => {
  assert.equal(ratingBand(null), "unrated");
  assert.equal(ratingBand(800), "newbie");
  assert.equal(ratingBand(1300), "pupil");
  assert.equal(ratingBand(2400), "grandmaster");
  assert.equal(ratingBand(3100), "legendary grandmaster");
});

test("relativeDay reads dates and tolerates junk", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  assert.equal(relativeDay("2026-12-31T08:00:00Z", now), "today");
  assert.equal(relativeDay("2026-12-30T08:00:00Z", now), "yesterday");
  assert.equal(relativeDay("2026-12-11T08:00:00Z", now), "20 days ago");
  assert.equal(relativeDay("not a date", now), "unknown");
  assert.equal(relativeDay(null, now), "unknown");
});

test("ratingHistogram buckets by hundreds and ignores empty ratings", () => {
  const buckets = ratingHistogram({ 800: 2, 849: 1, 1200: 1, 0: 5 });
  assert.deepEqual(buckets, [
    { rating: 800, count: 3 },
    { rating: 1200, count: 1 },
  ]);
});
