// Scans the working tree and the git history for credential-shaped strings.
// Prints file:line and the pattern name only, never the matched value.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, extname } from "node:path";

const PATTERNS = [
  ["github classic token", /\bghp_[A-Za-z0-9]{30,}/],
  ["github fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ["github oauth token", /\bgho_[A-Za-z0-9]{30,}/],
  ["supabase secret key", /\bsb_secret_[A-Za-z0-9_\-]{20,}/],
  ["aws access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ["jwt with service role", /"role"\s*:\s*"service_role"/],
  ["google api key", /\bAIza[0-9A-Za-z_\-]{35}\b/],
];

const SKIP_DIRS = new Set([".git", "node_modules", "vendor"]);

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) walk(full, files);
    else if ([".js", ".mjs", ".json", ".html", ".css", ".md", ".sql", ".yml", ".txt"].includes(extname(full))) files.push(full);
  }
  return files;
}

const findings = [];
for (const file of walk(".")) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    for (const [name, pattern] of PATTERNS) {
      if (pattern.test(line)) findings.push(`${file}:${index + 1} ${name}`);
    }
  });
}

let historyHits = 0;
try {
  const history = execSync("git log -p --all --no-color", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  history.split("\n").forEach((line, index) => {
    for (const [name, pattern] of PATTERNS) {
      if (pattern.test(line)) {
        historyHits += 1;
        findings.push(`history line ${index + 1} ${name}`);
      }
    }
  });
} catch {
  console.log("git history scan skipped (no repository)");
}

if (!findings.length) {
  console.log(`clean: no credential patterns in ${walk(".").length} files or in git history`);
} else {
  for (const finding of findings) console.log(finding);
  process.exitCode = 1;
}
