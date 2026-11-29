import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

// Short hashes of the task 1 to 7 commits (task 8 cannot name its own commit).
const TASK_COMMITS = ["b3d3c69", "3f4bcd2", "144f92e", "8e798a0", "d97ea64", "6a1f8b9", "83c503f"];

const usage = read("KIRO_USAGE.md");
const section = usage.split(/^## Milestone 4: epitaph.*$/m)[1]?.split(/^## /m)[0] ?? "";

describe("README (R2.7, R5.11, R9.1)", () => {
  const readme = read("README.md");
  it("has the eulogy clause in the ghost row", () => {
    const row = readme.split("\n").find((l) => l.startsWith("| Ghost |")) ?? "";
    expect(row).toMatch(/a 200 that is only a eulogy for the thing you cited/);
  });
  it("lists the epitaph detector in the status list", () => {
    const status = readme.split(/^## (?:Status|What works today).*$/m)[1]!.split(/^## /m)[0]!;
    expect(status).toMatch(/epitaph/i);
  });
  it("states the Fix it order", () => {
    const s = readme.split(/^## Fix it$/m)[1]!.split(/^## /m)[0]!;
    expect(s).toMatch(/living replacement first/i);
    expect(s).toMatch(/Wayback snapshot from before/i);
  });
  it("keeps the manual check out of the tests and in the README", () => {
    expect(readme).toMatch(/Manual check/i);
    expect(readme).toMatch(/vine\.co/);
  });
});

describe("KIRO_USAGE.md milestone section (R9.2)", () => {
  it("exists with the three statements", () => {
    expect(section.length).toBeGreaterThan(0);
    expect(section).toMatch(/^### What Kiro wrote$/m);
    expect(section).toMatch(/^### Reviewed and changed outside Kiro$/m);
    expect(section).toMatch(/^### Still not built in Kiro$/m);
  });
  it("names every task commit once", () => {
    for (const h of TASK_COMMITS) {
      const n = section.split(h).length - 1;
      expect(n, h).toBe(1);
    }
  });
  it("has one line per task, 1 to 8, built via run-task.sh", () => {
    for (let i = 1; i <= 8; i++) {
      const lines = section.split("\n").filter((l) => l.startsWith(`- 29 Nov 2026: \`epitaph\` task ${i} `));
      expect(lines.length, `task ${i}`).toBe(1);
      expect(lines[0]).toMatch(new RegExp(`scripts/kiro/run-task\\.sh epitaph ${i}\\b`));
    }
  });
  it("does not claim the haunted UI or the original scanner", () => {
    const still = section.split(/^### Still not built in Kiro$/m)[1] ?? "";
    expect(still).toMatch(/Milestones 1 and 2/);
    expect(still).toMatch(/haunted UI/);
    expect(still).toMatch(/original scanner/);
    expect(still).toMatch(/Playwright video/);
    expect(still).toMatch(/deploy/);
  });
  it("names only transcripts that exist", () => {
    const names = section.match(/docs\/kiro-runs\/[\w.-]*\w/g) ?? [];
    expect(names.length).toBeGreaterThanOrEqual(9);
    for (const n of new Set(names)) expect(existsSync(path.join(root, n)), n).toBe(true);
  });
});

describe("spec tasks (R9.1)", () => {
  it("are all ticked", () => {
    const tasks = read(".kiro/specs/epitaph/tasks.md");
    const items = tasks.split("\n").filter((l) => /^- \[[ x]\] \d+\./.test(l));
    expect(items.length).toBe(9);
    for (const l of items) expect(l).toMatch(/^- \[x\]/);
  });
});
