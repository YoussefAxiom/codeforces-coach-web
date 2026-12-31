import { createClient } from "../vendor/supabase-js.mjs";
import {
  fetchUserInfo,
  fetchUserStatus,
  fetchProblemset,
  submissionsToRows,
  createCache,
  CodeforcesError,
  isValidHandle,
} from "./cfapi.js";
import { createStore, parseProblemInput, problemKeyFromInput } from "./store.js";
import { planWithBand } from "./recommend.js";
import { weakestTags, tagAccuracy } from "./profile.js";
import { escapeHtml, formatPercent, ratingBand, ratingHistogram, relativeDay } from "./format.js";
import { createSupabaseAdapter } from "./supadb.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const PROBLEMSET_TTL = 24 * 60 * 60 * 1000;
const PROBLEMSET_KEY = "cfcoach.problemset.v1";
const cache = createCache(window.localStorage);

const state = {
  client: null,
  session: null,
  store: null,
  rows: [],
  profile: null,
  problemset: null,
  tab: "plan",
  busy: false,
  notice: null,
  authMode: "signin",
};

const el = (id) => document.getElementById(id);
const app = el("app");

function setNotice(kind, text) {
  state.notice = text ? { kind, text } : null;
}

function card(title, body, extraClass = "") {
  return `<section class="card ${extraClass}"><h2>${escapeHtml(title)}</h2>${body}</section>`;
}

/* ---------------------------------------------------------------- auth view */

function renderAuth() {
  const signin = state.authMode === "signin";
  app.innerHTML = `
    <div class="auth-wrap">
      <div class="card">
        <h1>Turn your Codeforces history into a practice plan</h1>
        <p class="muted">
          Sign in, add your Codeforces handle, and the app reads the problems you already solved,
          finds the tags you avoid, and picks the next ones at a rating you can actually handle.
        </p>
        ${state.notice ? `<div class="notice ${state.notice.kind}">${escapeHtml(state.notice.text)}</div>` : ""}
        <div class="tabs" role="tablist">
          <button class="tab" role="tab" data-auth-mode="signin" aria-selected="${signin}">Sign in</button>
          <button class="tab" role="tab" data-auth-mode="signup" aria-selected="${!signin}">Create account</button>
        </div>
        <form id="auth-form" autocomplete="on">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required autocomplete="email" placeholder="you@example.com" />
          <div style="height:10px"></div>
          <label for="password">Password</label>
          <input id="password" name="password" type="password" required minlength="6"
                 autocomplete="${signin ? "current-password" : "new-password"}" placeholder="at least 6 characters" />
          <div style="height:14px"></div>
          <button class="btn" type="submit" ${state.busy ? "disabled" : ""}>
            ${state.busy ? "Working…" : signin ? "Sign in" : "Create account"}
          </button>
        </form>
        <p class="muted" style="margin-top:14px;font-size:13px">
          Your rows are private: the database lets an account read and write only its own problems.
        </p>
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ app view */

function statsBlock() {
  const profile = state.profile ?? { solvedTotal: 0, targetRating: 900, rating: null };
  const plan = state.profile?.handle ? currentPlan().problems : [];
  return `
    <div class="stats">
      <div class="stat"><div class="value">${profile.solvedTotal ?? 0}</div><div class="label">problems solved</div></div>
      <div class="stat"><div class="value">${profile.rating ? profile.rating : "—"}</div><div class="label">current rating</div></div>
      <div class="stat"><div class="value">${profile.targetRating ?? 900}</div><div class="label">next target</div></div>
      <div class="stat"><div class="value">${plan.length}</div><div class="label">problems in plan</div></div>
    </div>`;
}

function handleBlock() {
  const handle = state.profile?.handle ?? "";
  return `
    <div class="row tight" style="align-items:flex-end">
      <div style="flex:2 1 260px">
        <label for="handle">Codeforces handle</label>
        <input id="handle" type="text" value="${escapeHtml(handle)}" placeholder="e.g. Youssef_CS" autocomplete="off" />
      </div>
      <div style="flex:0 0 auto">
        <button class="btn" id="import" ${state.busy ? "disabled" : ""}>${state.busy ? "Reading…" : "Import solved problems"}</button>
      </div>
    </div>
    <p class="muted" style="margin-top:10px;font-size:13px">
      Import reads the public Codeforces API for that handle and saves every accepted problem once.
      Running it again only adds what is new.
    </p>`;
}

function currentPlan() {
  if (!state.problemset || !state.profile) return { problems: [], band: null, widened: false };
  return planWithBand(state.problemset, state.profile, { count: 10, autoWiden: true });
}

function planBlock() {
  const { problems: plan, band, widened } = currentPlan();
  if (!state.profile?.handle) {
    return card(
      "Your next problems",
      `<p class="muted">Add your Codeforces handle above and import. The plan appears here.</p>`,
    );
  }
  if (!state.problemset) {
    return card("Your next problems", `<p class="muted">Loading the public problemset…</p>`);
  }
  if (!plan.length) {
    return card(
      "Your next problems",
      `<p class="muted">No unsolved problem fits the current band. Solve a few more or raise your target by importing again later.</p>`,
    );
  }
  const weak = new Set(weakestTags(state.profile, 1).slice(0, 6).map((s) => s.tag));
  const bandLine = band
    ? `<p class="muted" style="font-size:13px;margin-bottom:6px">
         Rating band searched: <strong>${band[0]}–${band[1]}</strong>${
           widened ? " (widened from the default band because too few problems fit)" : ""
         }
       </p>`
    : "";
  const items = plan
    .map((problem) => {
      const why = problem.tags.filter((tag) => weak.has(tag)).slice(0, 3);
      return `
        <div class="plan-item">
          <div>
            <a href="${escapeHtml(problem.url)}" target="_blank" rel="noreferrer">${escapeHtml(problem.name || `${problem.contestId}${problem.index}`)}</a>
            <div class="muted" style="font-size:12px">${escapeHtml(String(problem.contestId ?? ""))}${escapeHtml(problem.index)} · rating ${problem.rating}</div>
          </div>
          <div style="text-align:right">${problem.tags.slice(0, 3).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}</div>
          <div class="why">${
            why.length
              ? `Fills a weak tag: ${why.map((t) => escapeHtml(t)).join(", ")}`
              : "Close to your target rating"
          }</div>
        </div>`;
    })
    .join("");
  return card(`Your next ${plan.length} problems`, bandLine + items);
}

function tagsBlock() {
  if (!state.profile || !state.profile.byTag.size) {
    return card("Skill by tag", `<p class="muted">Import your history to see which tags are strong and which ones you avoid.</p>`);
  }
  const rows = weakestTags(state.profile, 1)
    .map(
      (stat) => `
      <tr>
        <td>${escapeHtml(stat.tag)}</td>
        <td class="num">${stat.solved}</td>
        <td class="num">${stat.hardestSolved || "—"}</td>
      </tr>`,
    )
    .join("");
  return card(
    "Skill by tag, fewest solved first",
    `<table>
      <thead><tr><th>Tag</th><th class="num">Solved</th><th class="num">Hardest solved</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`,
  );
}

function ratingBlock() {
  if (!state.profile || !state.profile.byRating.size) {
    return card("Rating spread", `<p class="muted">Nothing solved yet, so there is no spread to show.</p>`);
  }
  const histogram = ratingHistogram(Object.fromEntries(state.profile.byRating));
  const max = Math.max(...histogram.map((b) => b.count), 1);
  const bars = histogram
    .map(
      (bucket) => `
      <div class="bar-row">
        <span class="muted">${bucket.rating}</span>
        <span class="bar"><span style="width:${Math.round((bucket.count / max) * 100)}%"></span></span>
        <span class="num">${bucket.count}</span>
      </div>`,
    )
    .join("");
  return card("Rating spread of what you solved", `<div class="bars">${bars}</div>`);
}

function solvedBlock() {
  const rows = state.rows.slice(0, 60);
  const body = rows.length
    ? `<table>
        <thead><tr><th>Problem</th><th class="num">Rating</th><th class="hide-sm">Tags</th><th class="hide-sm">Solved</th><th></th></tr></thead>
        <tbody>${rows
          .map(
            (row) => `
          <tr>
            <td>${escapeHtml(row.name || row.problem_key)}</td>
            <td class="num">${row.rating ?? "—"}</td>
            <td class="hide-sm">${(row.tags ?? []).slice(0, 3).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}</td>
            <td class="hide-sm muted">${escapeHtml(relativeDay(row.solved_at))}</td>
            <td class="num"><button class="btn btn-ghost btn-small" data-remove="${escapeHtml(row.problem_key)}">Remove</button></td>
          </tr>`,
          )
          .join("")}</tbody>
      </table>`
    : `<p class="muted">Nothing saved yet. Import your handle, or add a problem by hand below.</p>`;

  const shownNote = state.rows.length > rows.length
    ? `<p class="muted" style="font-size:13px;margin-bottom:8px">Showing the newest ${rows.length} of ${state.rows.length} saved problems.</p>`
    : "";
  return card(
    "Your solved problems",
    `${shownNote}${body}
     <form id="manual-form" style="margin-top:16px">
       <label for="manual">Add a problem by hand (key like 1920A, or paste its URL)</label>
       <div class="row tight">
         <input id="manual" type="text" placeholder="1920A" autocomplete="off" />
         <button class="btn btn-ghost" type="submit" style="flex:0 0 auto">Add</button>
       </div>
     </form>`,
  );
}

function renderApp() {
  const tabs = [
    ["plan", "Plan"],
    ["tags", "Skill by tag"],
    ["solved", "Solved"],
  ];
  const panel =
    state.tab === "plan"
      ? planBlock() + ratingBlock()
      : state.tab === "tags"
        ? tagsBlock() + ratingBlock()
        : solvedBlock();

  app.innerHTML = `
    ${state.notice ? `<div class="notice ${state.notice.kind}">${escapeHtml(state.notice.text)}</div>` : ""}
    <h1>Your Codeforces practice plan</h1>
    <p class="muted" style="margin-bottom:16px">
      ${state.profile?.handle ? `Handle <strong>${escapeHtml(state.profile.handle)}</strong> · ${escapeHtml(ratingBand(state.profile.rating))}` : "No handle saved yet."}
    </p>
    ${statsBlock()}
    <div style="height:16px"></div>
    ${card("Your Codeforces handle", handleBlock())}
    <div class="tabs" style="margin-top:18px" role="tablist">
      ${tabs.map(([id, label]) => `<button class="tab" role="tab" data-tab="${id}" aria-selected="${state.tab === id}">${label}</button>`).join("")}
    </div>
    ${panel}`;
}

function render() {
  const email = el("account-email");
  const bar = el("account-bar");
  if (state.session) {
    bar.hidden = false;
    email.textContent = state.session.user.email ?? "";
  } else {
    bar.hidden = true;
    email.textContent = "";
  }
  if (!state.session) renderAuth();
  else renderApp();
}

/* ------------------------------------------------------------------ actions */

async function loadProblemset() {
  if (state.problemset) return state.problemset;
  const cached = cache.get(PROBLEMSET_KEY, PROBLEMSET_TTL);
  if (cached && Array.isArray(cached) && cached.length) {
    state.problemset = cached;
    return state.problemset;
  }
  const problems = await fetchProblemset();
  // Keep only what the ranking and the tables read: the full payload is 2.3 MB and
  // localStorage is a shared, small quota.
  const trimmed = problems.map((problem) => ({
    contestId: problem.contestId ?? null,
    index: problem.index ?? "",
    name: problem.name ?? "",
    rating: problem.rating ?? 0,
    tags: Array.isArray(problem.tags) ? problem.tags : [],
  }));
  state.problemset = trimmed;
  cache.set(PROBLEMSET_KEY, trimmed);
  return trimmed;
}

async function reloadData() {
  const loaded = await state.store.load();
  state.rows = loaded.rows;
  state.profile = loaded.profile;
}

async function doAuth(event) {
  event.preventDefault();
  const email = el("email").value.trim();
  const password = el("password").value;
  state.busy = true;
  setNotice(null);
  render();
  try {
    if (state.authMode === "signup") {
      const { data, error } = await state.client.auth.signUp({ email, password });
      if (error) throw error;
      if (!data.session) {
        setNotice("ok", "Account created. Check your email for the confirmation link, then sign in.");
        state.authMode = "signin";
      }
    } else {
      const { error } = await state.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    setNotice("error", error.message ?? "That did not work. Try again.");
  } finally {
    state.busy = false;
    render();
  }
}

async function doImport() {
  const input = el("handle");
  const handle = input?.value.trim() ?? "";
  if (!isValidHandle(handle)) {
    setNotice("error", "That handle does not look right. Use the exact Codeforces handle, letters and digits only.");
    render();
    return;
  }
  state.busy = true;
  setNotice("ok", `Reading ${handle} on Codeforces…`);
  render();
  try {
    const [info, submissions] = await Promise.all([fetchUserInfo(handle), fetchUserStatus(handle)]);
    const rows = submissionsToRows(submissions);
    const { added } = await state.store.importRows(rows);
    await state.store.saveHandle(handle, { rating: info.rating, maxRating: info.maxRating, rank: info.rank });
    await loadProblemset();
    await reloadData();
    const capNote = submissions.length >= 10000
      ? " Codeforces returned the newest 10,000 submissions only, so older solves may be missing."
      : "";
    setNotice("ok", `Imported ${added} new problem${added === 1 ? "" : "s"} for ${handle}. ${rows.length} accepted problems read in total.${capNote}`);
    state.tab = "plan";
  } catch (error) {
    const message = error instanceof CodeforcesError ? error.message : error.message ?? "Import failed.";
    setNotice("error", message);
  } finally {
    state.busy = false;
    render();
  }
}

async function doManualAdd(event) {
  event.preventDefault();
  const raw = el("manual").value;
  const parsed = parseProblemInput(raw);
  if (!parsed) {
    setNotice("error", "Use a problem key like 1920A, or paste the problem URL.");
    render();
    return;
  }
  try {
    await loadProblemset();
    const key = problemKeyFromInput(parsed);
    const problem = state.problemset.find(
      (candidate) => String(candidate.contestId) === String(parsed.contest_id) && candidate.index === parsed.problem_index,
    );
    if (!problem && parsed.kind === "key") {
      setNotice("error", `Codeforces has no problem ${key}. Check the contest id and the letter.`);
      render();
      return;
    }
    if (!problem) {
      // Contest and gym problems are not in the public problemset, so they carry no
      // rating or tags; they still count as solved.
      const { added } = await state.store.addRow({
        problem_key: key,
        contest_id: parsed.contest_id,
        problem_index: parsed.problem_index,
        name: `${parsed.contest_id}${parsed.problem_index}`,
        rating: null,
        tags: [],
        source: "manual",
        solved_at: new Date().toISOString(),
      });
      await reloadData();
      setNotice(added ? "ok" : "error", added ? `Added ${key} to your solved list.` : `${key} is already saved.`);
      render();
      return;
    }
    const { added } = await state.store.addRow({
      problem_key: key,
      contest_id: problem.contestId ?? parsed.contest_id,
      problem_index: problem.index ?? parsed.problem_index,
      name: problem.name ?? "",
      rating: problem.rating ?? null,
      tags: problem.tags ?? [],
      source: "manual",
      solved_at: new Date().toISOString(),
    });
    await reloadData();
    setNotice(added ? "ok" : "error", added ? `Added ${problem.name} to your solved list.` : `${problem.name} is already saved.`);
  } catch (error) {
    setNotice("error", error.message ?? "Could not add that problem.");
  }
  render();
}

async function doRemove(problemKey) {
  if (!window.confirm(`Remove ${problemKey} from your solved list?`)) return;
  try {
    await state.store.removeRow(problemKey);
    await reloadData();
    setNotice("ok", `Removed ${problemKey}.`);
  } catch (error) {
    setNotice("error", error.message ?? "Could not remove that problem.");
  }
  render();
}

/* ------------------------------------------------------------------ wiring */

app.addEventListener("click", (event) => {
  const authMode = event.target.closest("[data-auth-mode]");
  if (authMode) {
    state.authMode = authMode.dataset.authMode;
    setNotice(null);
    render();
    return;
  }
  const tab = event.target.closest("[data-tab]");
  if (tab) {
    state.tab = tab.dataset.tab;
    render();
    return;
  }
  const remove = event.target.closest("[data-remove]");
  if (remove) {
    doRemove(remove.dataset.remove);
    return;
  }
  if (event.target.id === "import") doImport();
});

app.addEventListener("submit", (event) => {
  if (event.target.id === "auth-form") doAuth(event);
  if (event.target.id === "manual-form") doManualAdd(event);
});

el("sign-out").addEventListener("click", async () => {
  await state.client.auth.signOut();
  state.rows = [];
  state.profile = null;
  state.notice = null;
  render();
});

async function boot() {
  el("build-note").textContent = "v0 · built by Instinct";
  if (!SUPABASE_URL.startsWith("http")) {
    app.innerHTML = `<div class="card"><h1>Configuration missing</h1>
      <p class="muted">src/config.js has no Supabase project URL yet.</p></div>`;
    return;
  }
  state.client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  state.client.auth.onAuthStateChange((event, session) => {
    if (event === "TOKEN_REFRESHED") {
      state.session = session;
      return;
    }
    state.session = session;
    if (session) {
      state.store = createStore(createSupabaseAdapter(state.client, session.user.id));
      reloadData()
        .then(() => {
          render();
          return loadProblemset();
        })
        .then(() => render())
        .catch((error) => {
          setNotice("error", error.message ?? "Could not load your data.");
          render();
        });
    } else {
      state.store = null;
      render();
    }
  });

  const { data } = await state.client.auth.getSession();
  state.session = data.session ?? null;
  if (state.session) {
    state.store = createStore(createSupabaseAdapter(state.client, state.session.user.id));
    try {
      await reloadData();
    } catch (error) {
      setNotice("error", error.message ?? "Could not load your data.");
    }
  }
  render();
  if (state.session) {
    loadProblemset().then(() => render()).catch(() => {});
  }
}

boot();
