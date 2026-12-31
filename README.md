# CF Coach (web)

Turn a Codeforces history into a practice plan, in the browser.

Codeforces tells you what you solved. It does not tell you what to solve next. This app reads the
problems you already solved, builds a per-tag skill profile, and picks the next problems from the
whole public problemset at a rating you can actually handle — weighted towards the tags you avoid.

This is the web version of [codeforces-coach](https://github.com/YoussefAxiom/codeforces-coach)
(the Python CLI). Same profile and ranking logic, ported to JavaScript, plus accounts, storage and a
UI so other people can use it without installing anything.

**Live:** https://youssefaxiom.github.io/codeforces-coach-web/
**Tests:** `npm test` — 47 tests, Node 20+, no dependencies

## What a user does

1. Creates an account (email and password) on the site.
2. Types their Codeforces handle and presses **Import solved problems**.
3. Gets a plan of the next 10 problems, a skill table per tag (weakest first), a rating spread, and a
   list of everything saved. Problems can also be added by hand with a key like `1920A` or a pasted URL.

## How it works

- **Static front end.** Plain HTML, CSS and ES modules, no build step. Served by GitHub Pages.
- **Supabase** for email/password auth and Postgres. Every table has row level security: a signed-in
  account can read and write only its own rows.
- **Codeforces public API** called directly from the browser (`api.codeforces.com` sends
  `access-control-allow-origin: *`). No server, no key, no scraping.
- **The ranking** is the CLI's: for each candidate problem, how few problems you have solved in its
  tags (a tag you never touched counts as the biggest gap), how close its rating is to your target,
  and a 65/35 blend of the two. The target is `max(current rating, best rating, 800) + 100`.
  If the default band (target −200 to +300) holds fewer than ten unsolved problems, the app widens
  the band in steps and says on the page which band it actually searched.
- **What is stored:** solved problems only. The web version does not store failed attempts, so it
  shows solved counts and the hardest solved rating per tag rather than an accuracy column.

```
index.html            app shell
app.css               dark theme
src/app.js            screens, auth flow, import, manual entry
src/cfapi.js          Codeforces API client, handle validation, TTL cache
src/profile.js        submissions -> skill profile
src/recommend.js      profile + problemset -> next problems
src/store.js          data layer over a small adapter, plus merge rules
src/supadb.js         Supabase adapter
src/format.js         display helpers
supabase/schema.sql   tables, index, row level security
tests/                unit tests (node:test)
scripts/serve.mjs     local static server
```

## Run it locally

```bash
npm test                       # unit tests, no network
node scripts/serve.mjs 4173    # then open http://localhost:4173
node scripts/smoke.mjs tourist # live run against the real API: profile + 5 suggestions
```

The local page needs a Supabase project: copy `supabase/schema.sql` into the SQL editor of a free
project, then put the project URL and the **anon** key into `src/config.js`. The anon key is public by
design; row level security is what protects the data. Never put the `service_role` key in the front end.

## Deploy

1. Create a public repo and push this folder.
2. Settings → Pages → Source: `Deploy from a branch`, branch `main`, folder `/ (root)`.
3. Add the Supabase URL and anon key to `src/config.js` before the push.

No build step, so Pages serves the files as they are.

## Tests

47 unit tests cover profile building (dedupe, per-tag distinct counts, accuracy, hardest solved),
ranking (solved problems excluded, rating band, excluded tags, tie-breaking), the API client
(verdict filtering, field mapping, error handling, network failures, cache expiry), the data layer
(merge rules, duplicate refusal, manual-entry parsing, rejection of free text and markup) and the
display helpers (escaping, rating bands, relative dates, histogram buckets). They run offline against
fixtures; CI runs them on Node 20 and 22 for every push.

## Security notes

- **No runtime dependencies of our own.** The Supabase client is vendored at `vendor/supabase-js.mjs`
  (build 2.121.0 of `@supabase/supabase-js`, UMD bundle, unmodified) so the page loads no third-party
  script at runtime. `npm audit` has nothing to report because the project itself has no packages.
- **The browser key is publishable, not secret.** It can only reach rows that row level security
  allows for the signed-in user. The `service_role` key is never in the front end.
- **Input handling.** Handles are validated against `^[A-Za-z0-9_.-]{2,24}$` before any API call,
  manual entries are parsed into a contest id and an index, and every string rendered into the page is
  escaped (`escapeHtml`) so a problem name from the API cannot inject markup.
- **Auth.** Email and password through Supabase Auth; sessions are refreshed by the client and cleared
  on sign out. Email confirmation is off on this project so friends can start immediately, which is a
  deliberate v0 trade-off: anyone can register, but nobody can see anyone else's rows.
- `node scripts/secret-scan.mjs` checks the tree and the git history for credential-shaped strings.

## Limits, stated honestly

- **Import reads public data only.** A private Codeforces profile cannot be imported; use manual entry.
- **The problemset is 2.3 MB.** It is fetched once, trimmed to five fields and cached in the browser
  for a day; the first plan after a cold cache takes a few seconds on a slow connection.
- **Two caps are real and visible.** The Codeforces API returns at most 10,000 submissions, and the
  page tells you when it hit that ceiling; the solved table shows the newest 60 rows and says how many
  are saved in total.
- **No contests, no editorial links, no submission tracking.** The plan is a suggestion, not a grade.
- **Gym and contest problems can be added by hand** from their links; they carry no rating or tags
  because they are not in the public problemset.
- **The target rating is a heuristic** (best solved rating + 100). A real coach would look at contest
  performance, not only at practice solves.
- **Free tiers.** Supabase pauses an idle project; GitHub Pages is static and has soft bandwidth limits.

## License

MIT.
