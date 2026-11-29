#!/usr/bin/env node
// Checks what `npm pack` would upload for packages/lychgate-mcp. Read-only: it never
// builds, publishes or logs in. Run `pnpm mcp:build` first.
import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALLOW as SECRET_ALLOW, RULES } from "./secret-rules.mjs";

export const ALLOW = ["package.json", "README.md", "LICENSE"];
const REQUIRED = [...ALLOW, "dist/index.js"];
const BUILD_PATHS = [/\/home\//, /\/Users\//, /C:\\/];
const MAX_BYTES = 2_000_000;

/** Returns a list of problems; an empty list means the package list is fine. */
export function checkPackList(list, readFile) {
  const problems = [];
  const paths = list.map((f) => f.path);
  for (const p of paths) {
    const base = p.split("/").pop() ?? p;
    if (!ALLOW.includes(p) && !p.startsWith("dist/")) problems.push(`${p}: not on the allowlist`);
    if (base.startsWith(".env")) problems.push(`${p}: .env file`);
    if (/\.map$/.test(base)) problems.push(`${p}: source map`);
    if (/\.(pem|key)$/.test(base) || base === ".npmrc") problems.push(`${p}: key or npm config file`);
    if (p.split("/").includes("node_modules")) problems.push(`${p}: node_modules`);
  }
  for (const r of REQUIRED) if (!paths.includes(r)) problems.push(`${r}: missing from the package`);
  for (const p of paths) {
    const text = readFile(p);
    if (text == null) continue;
    text.split("\n").forEach((line, i) => {
      for (const [name, re] of RULES) {
        if (re.test(line) && !SECRET_ALLOW.some((a) => a.test(line))) problems.push(`${p}:${i + 1}: possible ${name}`);
      }
    });
    if (p === "dist/index.js" && BUILD_PATHS.some((re) => re.test(text))) {
      problems.push(`${p}: contains an absolute build path`);
    }
  }
  return problems;
}

function main() {
  const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/lychgate-mcp");
  if (!existsSync(path.join(pkgDir, "dist/index.js"))) {
    console.error("pack-check: dist/index.js is missing; run pnpm mcp:build first");
    process.exit(1);
  }
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/TOKEN/i.test(k)) env[k] = v;
  execFile("npm", ["pack", "--dry-run", "--json"], { cwd: pkgDir, env, maxBuffer: 10_000_000 }, (err, stdout) => {
    if (err) {
      console.error(`pack-check: npm pack failed: ${err.message}`);
      process.exit(1);
    }
    let files;
    try {
      files = JSON.parse(stdout)[0].files;
      if (!Array.isArray(files) || files.some((f) => typeof f.path !== "string")) throw new Error("no files list");
    } catch (e) {
      console.error(`pack-check: could not read the npm pack output (${e.message}):\n${stdout}`);
      process.exit(1);
    }
    const read = (p) => {
      const f = path.join(pkgDir, p);
      try {
        if (!statSync(f).isFile() || statSync(f).size > MAX_BYTES) return null;
        return readFileSync(f, "utf8");
      } catch {
        return null;
      }
    };
    const problems = checkPackList(files, read);
    if (problems.length) {
      for (const p of problems) console.error(`✗ ${p}`);
      console.error(`\npack-check: ${problems.length} problem(s).`);
      process.exit(1);
    }
    console.log(`pack-check: clean (${files.length} files: ${files.map((f) => f.path).join(", ")})`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
