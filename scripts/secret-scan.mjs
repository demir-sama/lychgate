#!/usr/bin/env node
// Pre-commit / pre-push secret scan. Scans every file git would commit
// (tracked + untracked-but-not-ignored). Exits 1 on any finding.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

import { ALLOW, RULES } from "./secret-rules.mjs";

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
  .filter((f) => !/^pnpm-lock\.yaml$/.test(f));

let findings = 0;
for (const f of files) {
  let st;
  try {
    st = statSync(f);
  } catch {
    continue;
  }
  if (!st.isFile() || st.size > 2_000_000) continue;
  if (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example")) {
    console.error(`✗ ${f}: .env file would be committed`);
    findings++;
    continue;
  }
  const text = readFileSync(f, "utf8");
  if (text.includes("\u0000")) continue;
  text.split("\n").forEach((line, i) => {
    for (const [name, re] of RULES) {
      if (re.test(line) && !ALLOW.some((a) => a.test(line))) {
        console.error(`✗ ${f}:${i + 1}: possible ${name}`);
        findings++;
      }
    }
  });
}
if (findings) {
  console.error(`\nsecret-scan: ${findings} finding(s). Remove them before committing.`);
  process.exit(1);
}
console.log(`secret-scan: clean (${files.length} files)`);
