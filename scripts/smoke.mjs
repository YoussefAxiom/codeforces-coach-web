// Live smoke test against the real Codeforces API: node scripts/smoke.mjs <handle>
// Prints the profile summary and the first five recommended problems, so the ranking
// can be checked against a real account without opening the browser.
import { fetchUserInfo, fetchUserStatus, fetchProblemset, acceptedSubmissions } from "../src/cfapi.js";
import { buildProfile, weakestTags } from "../src/profile.js";
import { recommend } from "../src/recommend.js";

const handle = process.argv[2] ?? "Youssef_CS";

const [info, status, problems] = await Promise.all([
  fetchUserInfo(handle),
  fetchUserStatus(handle),
  fetchProblemset(),
]);

const profile = buildProfile(info, status);
console.log(`${profile.handle}: rating ${profile.rating ?? "unrated"}, max ${profile.maxRating ?? "-"}, solved ${profile.solvedTotal}, target ${profile.targetRating}`);
console.log(`accepted rows read: ${acceptedSubmissions(status).length}, problemset size: ${problems.length}`);
console.log("weakest tags:", weakestTags(profile, 1).slice(0, 5).map((s) => `${s.tag} (${s.solved}/${s.attempted})`).join(", ") || "none");

for (const problem of recommend(problems, profile, { count: 5, autoWiden: true })) {
  console.log(`  ${problem.contestId}${problem.index}  ${problem.rating}  ${problem.name}  [${problem.tags.slice(0, 3).join(", ")}]  score ${problem.score}`);
}
