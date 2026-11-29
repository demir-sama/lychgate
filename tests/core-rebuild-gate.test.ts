// core-rebuild R12.6: no task from 8 to 11 may be ticked while task 7 has no "Owner review: approved" line.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TASKS = path.join(__dirname, "..", ".kiro", "specs", "core-rebuild", "tasks.md");

/** Pure rule, so the test can drive it with strings. */
export function gateViolations(tasksMd: string): string[] {
  const lines = tasksMd.split(/\r?\n/);
  const starts: Array<{ n: number; ticked: boolean; at: number }> = [];
  lines.forEach((l, at) => {
    const m = /^- \[( |x)\] (\d+)\./.exec(l);
    if (m) starts.push({ n: Number(m[2]), ticked: m[1] === "x", at });
  });
  const seven = starts.find((s) => s.n === 7);
  if (!seven) return ["task 7 not found"];
  const end = starts.find((s) => s.at > seven.at)?.at ?? lines.length;
  const block = lines.slice(seven.at, end).join("\n");
  const approved = /^\s*Owner review: approved\b.*$/m.test(block);
  const out: string[] = [];
  if (seven.ticked && !approved) out.push("task 7 is ticked without 'Owner review: approved'");
  if (!approved) for (const s of starts) if (s.n >= 8 && s.n <= 11 && s.ticked) out.push(`task ${s.n} is ticked while task 7 is not approved`);
  return out;
}

describe("core-rebuild gate (R12.6)", () => {
  it("the real tasks.md passes", () => {
    expect(gateViolations(readFileSync(TASKS, "utf8"))).toEqual([]);
  });

  it("task 7 carries a review line, pending or approved", () => {
    const md = readFileSync(TASKS, "utf8");
    const i = md.indexOf("- [ ] 7.") >= 0 ? md.indexOf("- [ ] 7.") : md.indexOf("- [x] 7.");
    const j = md.indexOf("- [ ] 8.") >= 0 ? md.indexOf("- [ ] 8.") : md.indexOf("- [x] 8.");
    expect(md.slice(i, j)).toMatch(/Owner review: (pending|approved)/);
  });

  const base = (t7: string, t7review: string, t8: string) =>
    `- [x] 6. six\n${t7 ? `- [${t7}] 7. seven\n` : ""}${t7review}\n- [${t8}] 8. eight\n- [ ] 9. nine\n`;

  it("fails when task 8 is ticked and task 7 is pending", () => {
    expect(gateViolations(base(" ", "  Owner review: pending", "x"))).toHaveLength(1);
  });
  it("fails when task 7 is ticked without approval", () => {
    expect(gateViolations(base("x", "  Owner review: pending", " ")).length).toBeGreaterThan(0);
  });
  it("passes when task 7 is approved, whatever is ticked after it", () => {
    expect(gateViolations(base("x", "  Owner review: approved 2026-11-30", "x"))).toEqual([]);
  });
  it("passes while nothing after task 7 is ticked", () => {
    expect(gateViolations(base(" ", "  Owner review: pending", " "))).toEqual([]);
  });
  it("an approval line under another task does not count", () => {
    const md = `- [ ] 7. seven\n  Owner review: pending\n- [x] 8. eight\n  Owner review: approved\n`;
    expect(gateViolations(md)).toHaveLength(1);
  });
});
