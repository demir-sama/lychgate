import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

const readme = read("README.md");
const usage = read("KIRO_USAGE.md");
const tasks = read(".kiro/specs/empty-shell-snapshot/tasks.md");
const design = read(".kiro/specs/empty-shell-snapshot/design.md");
const section = usage.split(/^## Milestone 9: empty-shell-snapshot.*$/m)[1]?.split(/^## /m)[0] ?? "";

describe("README (R8.3)", () => {
  const bullet = readme.split("\n").find((l) => l.includes("The way back is a copy that was still alive")) ?? "";
  it("says a near-empty capture counts as dead like a farewell notice", () => {
    expect(bullet).toMatch(/near-empty/);
    expect(bullet).toMatch(/no text, no links/);
    expect(bullet).toMatch(/no redirect/);
    expect(bullet).toMatch(/like a farewell notice/);
  });
  it("still says before-cite is kept and none is offered when every capture is dead", () => {
    expect(bullet).toMatch(/before the link was cited is kept/);
    expect(bullet).toMatch(/no snapshot from before the citation exists/);
    expect(bullet).toMatch(/every capture is (dead|a farewell notice)/);
    expect(bullet).toMatch(/no snapshot is offered/);
  });
  it("manual check names 20170201004154 and a real page", () => {
    const manual = readme.split(/^### Manual check$/m)[1]?.split(/^## /m)[0] ?? "";
    expect(manual).toContain("20170201004154");
    expect(manual).toMatch(/real page/);
  });
});

describe("KIRO_USAGE.md Milestone 9 (R8.2)", () => {
  it("has the three headings", () => {
    expect(section).toMatch(/^### What Kiro wrote$/m);
    expect(section).toMatch(/^### Reviewed and changed outside Kiro$/m);
    expect(section).toMatch(/^### Still not built in Kiro$/m);
  });
  it("has one dated line for each of tasks 1 to 3", () => {
    for (const n of [1, 2, 3]) {
      const lines = section.split("\n").filter((l) => l.startsWith("- 30 Nov 2026: `empty-shell-snapshot` task " + n + " "));
      expect(lines.length, `task ${n}`).toBeGreaterThanOrEqual(1);
    }
    expect(section).toContain("scripts/kiro/run-task.sh empty-shell-snapshot 3");
  });
  it("names each transcript and each exists", () => {
    const names = [...section.matchAll(/\d{8}-\d{6}-empty-shell-snapshot[\w-]*\.log/g)].map((m) => "docs/kiro-runs/" + m[0]);
    expect(new Set(names).size).toBeGreaterThanOrEqual(4);
    for (const n of names) expect(existsSync(path.join(root, n)), n).toBe(true);
  });
  it("says the live vine.co check was not run unless a person recorded it", () => {
    expect(section).toMatch(/live[^\n]*vine\.co[^\n]*not run/i);
  });
  it("does not claim the haunted UI or the original scanner as Kiro's work", () => {
    expect(section).not.toMatch(/haunted UI[^\n]*(was|were) (built|written) in Kiro/i);
    const still = section.split(/^### Still not built in Kiro$/m)[1] ?? "";
    expect(still).toMatch(/original scanner/);
    expect(still).toMatch(/haunted UI/);
  });
});

describe("spec state (R8.5)", () => {
  it("all three tasks are ticked", () => {
    for (const n of [1, 2, 3]) expect(tasks).toMatch(new RegExp(`^- \\[x\\] ${n}\\. `, "m"));
  });
  it("design.md still lists the known limits", () => {
    expect(design).toMatch(/^## Known limits/m);
    for (const s of ["coming soon", "one anchor", "blank and large", "characters, not bytes", "512 KB cap", "monotone assumption"]) {
      expect(design, s).toContain(s);
    }
  });
});
