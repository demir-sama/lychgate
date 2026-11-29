// Kiro provenance auditor. The exported functions are pure; all I/O lives in the guarded CLI entry at the bottom.
// Run by hand: node scripts/provenance.mjs [--check]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const EVIDENCE_LINE = /^\[tool\] (?:Creating|Editing) (.+)$/;
const REPO_PREFIX = "/workspace/hackathons/kiroween/lychgate/";
const SHELL_WRITE = /(?:^|[\s;&|(])(?:cat\s+>>?|tee(?:\s+-a)?)\s+(["']?)([^\s'"<>|;&]+)/g;

/**
 * Turns a name into a repository-relative path, or null when it is not one.
 * @param {string} raw
 * @returns {string | null}
 */
function repoPathOf(raw) {
  let p = raw;
  if (p.startsWith(REPO_PREFIX)) p = p.slice(REPO_PREFIX.length);
  while (p.startsWith("./")) p = p.slice(2);
  if (p === "" || p.startsWith("/") || p.includes("\\") || /[$`*~{]/.test(p)) return null;
  const parts = p.split("/");
  if (parts.some((part) => part === "" || part === ".." || part === ".")) return null;
  return p;
}

/** Base_Name, then the Full_Path when the name has a directory. */
function namesOf(path) {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return path.includes("/") ? [base, path] : [base];
}

/**
 * Returns the evidence names of a transcript in line order: for each Creating or Editing line and each
 * shell write (cat >, cat >>, tee, tee -a) the Base_Name, then the Full_Path when there is a directory.
 * @param {string} text
 * @returns {string[]}
 */
export function parseTranscriptPaths(text) {
  const names = [];
  for (const raw of String(text).replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const match = EVIDENCE_LINE.exec(line);
    if (match) {
      const name = match[1].trim();
      if (name === "") continue;
      const repo = repoPathOf(name);
      if (repo !== null) names.push(...namesOf(repo));
      else names.push(name.slice(name.lastIndexOf("/") + 1));
      continue;
    }
    if (!line.startsWith("[tool] Running:")) continue;
    const cut = line.endsWith("...");
    const body = cut ? line.slice(0, -3) : line;
    SHELL_WRITE.lastIndex = 0;
    let m;
    while ((m = SHELL_WRITE.exec(body)) !== null) {
      const end = m.index + m[0].length;
      if (cut && end >= body.length) continue;
      if (end < body.length && !/\s/.test(body[end]) && body[end] !== m[1]) continue;
      const repo = repoPathOf(m[2]);
      if (repo !== null) names.push(...namesOf(repo));
    }
  }
  return names;
}

/**
 * Returns the Base_Name of every evidence line, in line order.
 * @param {string} text
 * @returns {string[]}
 */
export function parseTranscript(text) {
  return parseTranscriptPaths(text).filter((n) => !n.includes("/"));
}

/**
 * Maps each Base_Name to the least and greatest transcript name that mentions it.
 * @param {{ name: string, text: string }[]} transcripts
 * @returns {Map<string, { earliest: string, latest: string }>}
 */
export function collectEvidence(transcripts) {
  const map = new Map();
  for (const { name, text } of transcripts) {
    for (const base of parseTranscriptPaths(text)) {
      const current = map.get(base);
      if (current === undefined) {
        map.set(base, { earliest: name, latest: name });
      } else {
        if (name < current.earliest) current.earliest = name;
        if (name > current.latest) current.latest = name;
      }
    }
  }
  return map;
}

const STATUS_KIRO = "Kiro";
const STATUS_AMBIGUOUS = "Kiro or outside Kiro (ambiguous base name)";
const STATUS_OUTSIDE = "outside Kiro (no transcript names it)";

const baseNameOf = (path) => path.slice(path.lastIndexOf("/") + 1);

/**
 * Assigns one Status per path, in input order. Total over any string list.
 * @param {string[]} files
 * @param {Map<string, { earliest: string, latest: string }>} evidence
 * @returns {{ path: string, status: string, earliest?: string, latest?: string }[]}
 */
export function classify(files, evidence) {
  const counts = new Map();
  for (const path of files) {
    const base = baseNameOf(path);
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  return files.map((path) => {
    const base = baseNameOf(path);
    const exact = evidence.get(path);
    if (exact !== undefined) return { path, status: STATUS_KIRO, earliest: exact.earliest, latest: exact.latest };
    const pair = evidence.get(base);
    if (pair === undefined) return { path, status: STATUS_OUTSIDE };
    const status = counts.get(base) === 1 ? STATUS_KIRO : STATUS_AMBIGUOUS;
    return { path, status, earliest: pair.earliest, latest: pair.latest };
  });
}

/**
 * Renders the provenance report. Pure: no clock, no I/O.
 * @param {{ path: string, status: string, earliest?: string, latest?: string }[]} entries
 * @param {string | null} newestTranscript
 * @returns {string}
 */
export function renderTable(entries, newestTranscript) {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const dateMatch = typeof newestTranscript === "string" ? /^(\d{4})(\d{2})(\d{2})/.exec(newestTranscript) : null;
  const date = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}` : "unknown";

  const count = (status) => sorted.filter((e) => e.status === status).length;
  const kiro = count(STATUS_KIRO);
  const ambiguous = count(STATUS_AMBIGUOUS);
  const outside = count(STATUS_OUTSIDE);

  const cell = (e) => {
    if (e.earliest === undefined || e.latest === undefined) return "-";
    return e.earliest === e.latest ? e.earliest : `${e.earliest} to ${e.latest}`;
  };

  const lines = [
    "# Kiro provenance",
    "",
    `Generated from transcripts up to ${date}. Kiro: ${kiro}, ambiguous: ${ambiguous}, outside Kiro: ${outside}.`,
    "",
    "The only evidence is the transcripts in docs/kiro-runs/*.log. Git author and commit messages are not used.",
    "",
    "| path | status | transcripts |",
    "| --- | --- | --- |",
    ...sorted.map((e) => `| \`${e.path.replace(/\|/g, "\\|")}\` | ${e.status} | ${cell(e)} |`),
  ];
  return lines.join("\n") + "\n";
}

const AUDITED_DIRS = ["lib", "components", "app", "packages", "extension"];
const PRUNED_DIRS = new Set(["node_modules", "dist", ".next"]);
const REPORT_PATH = "docs/KIRO_PROVENANCE.md";
const USAGE = "usage: node scripts/provenance.mjs [--check]";

function walk(root, rel, out) {
  const entries = readdirSync(join(root, rel), { withFileTypes: true });
  for (const entry of entries) {
    const childRel = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!PRUNED_DIRS.has(entry.name)) walk(root, childRel, out);
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
      out.push(childRel);
    }
  }
}

function discoverFiles(root) {
  const files = [];
  for (const dir of AUDITED_DIRS) {
    if (existsSync(join(root, dir))) walk(root, dir, files);
  }
  return files;
}

function readTranscripts(root) {
  const dir = join(root, "docs", "kiro-runs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".log"))
    .map((e) => ({ name: e.name, text: readFileSync(join(dir, e.name), "utf8") }));
}

function main(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const check = args.length === 1;
  const root = fileURLToPath(new URL("..", import.meta.url));

  const transcripts = readTranscripts(root);
  const newest = transcripts.reduce((best, t) => (best === null || t.name > best ? t.name : best), null);
  const entries = classify(discoverFiles(root), collectEvidence(transcripts));
  const rendered = renderTable(entries, newest);
  const target = join(root, REPORT_PATH);

  if (!check) {
    writeFileSync(target, rendered);
    return 0;
  }
  if (!existsSync(target)) {
    process.stderr.write(`${REPORT_PATH} does not exist\n`);
    return 1;
  }
  if (readFileSync(target, "utf8") !== rendered) {
    process.stderr.write(`${REPORT_PATH} is stale\n`);
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
