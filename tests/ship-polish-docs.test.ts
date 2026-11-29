import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

const readme = read("README.md");
const usage = read("KIRO_USAGE.md");

const ROWS = [
  "IDE",
  "Web",
  "Powers",
  "Specs",
  "Steering files",
  "Custom agent",
  "Hooks",
  "MCP server",
  "Property-based tests",
  "Kiro Crew app",
  "Transcripts",
  "Credits",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

// Counts from disk (R9.3).
const specCount = readdirSync(path.join(root, ".kiro/specs")).filter((n) => statSync(path.join(root, ".kiro/specs", n)).isDirectory()).length;
const steeringCount = readdirSync(path.join(root, ".kiro/steering")).filter((n) => n.endsWith(".md")).length;
const hookCount = (JSON.parse(read(".kiro/hooks/lychgate.json")) as { hooks: unknown[] }).hooks.length;
const agentHookCount = Object.values(
  (JSON.parse(read(".kiro/agents/gravedigger.json")) as { hooks: Record<string, unknown[]> }).hooks,
).reduce((n, list) => n + list.length, 0);
const pbtCount = walk(path.join(root, "tests")).filter((f) => f.endsWith(".test.ts") && /from ["']fast-check["']/.test(readFileSync(f, "utf8"))).length;
const transcriptCount = readdirSync(path.join(root, "docs/kiro-runs")).filter((n) => statSync(path.join(root, "docs/kiro-runs", n)).isFile()).length;

function scorecard(doc: string): Map<string, string[]> {
  const body = doc.split(/^## Kiro scorecard\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const rows = new Map<string, string[]>();
  for (const line of body.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length === 4 && cells[0] !== "Kiro feature" && !/^-+$/.test(cells[0]!)) rows.set(cells[0]!, cells);
  }
  return rows;
}

const firstH2 = (doc: string) => doc.match(/^## .*$/m)?.[0];

describe("every ship-polish task is ticked (R9.6)", () => {
  const tasks = read(".kiro/specs/ship-polish/tasks.md");
  it("ticks tasks 1 to 9", () => {
    for (let i = 1; i <= 9; i++) {
      expect(tasks, `task ${i}`).toMatch(new RegExp(`^- \\[x\\] ${i}\\. `, "m"));
    }
    expect(tasks).not.toMatch(/^- \[ \] /m);
  });
});

describe.each([
  ["README.md", readme],
  ["KIRO_USAGE.md", usage],
])("Kiro scorecard in %s (R9.1 to R9.3)", (_name, doc) => {
  const card = scorecard(doc);
  it("is the first section after the title and has the four columns", () => {
    expect(firstH2(doc)).toBe("## Kiro scorecard");
    expect(doc).toMatch(/^\| Kiro feature \| Used \| Where \| Honest limits \|$/m);
  });
  it("has every row of R9.2", () => {
    for (const row of ROWS) expect(card.has(row), row).toBe(true);
    expect(card.size).toBe(ROWS.length);
  });
  it("says the IDE was used for the provenance feature only, and Web was not used", () => {
    const ide = card.get("IDE")!;
    expect(ide[1]).toMatch(/^yes/i);
    const cell = ide.join(" ");
    expect(cell).toContain(".kiro/specs/provenance/");
    expect(cell).toContain(".kiro/hooks/provenance-check.kiro.hook");
    expect(existsSync(path.join(root, ".kiro/specs/provenance"))).toBe(true);
    expect(existsSync(path.join(root, ".kiro/hooks/provenance-check.kiro.hook"))).toBe(true);
    expect(cell).toMatch(/everything else is Kiro CLI/i);
    expect(card.get("Web")![1]).toMatch(/^no/i);
  });
  it("claims the Neon power only if the task 3 transcript shows it", () => {
    const log = read("docs/kiro-runs/20261129-130246-ship-polish-3.log");
    const consulted = /Neon power[^\n]*(consulted|used)/i.test(log) && !/did not consult/i.test(log);
    const powers = card.get("Powers")!;
    expect(powers[1]).toMatch(/^installed/i);
    expect(powers.join(" ")).toMatch(/neon power is installed/i);
    expect(/not used/i.test(powers[1]!)).toBe(!consulted);
  });
  it("matches the counts on disk", () => {
    const num = (row: string, re: RegExp) => Number(card.get(row)!.join(" ").match(re)?.[1] ?? NaN);
    expect(num("Specs", /(\d+) here/)).toBe(specCount);
    expect(num("Specs", /(\d+) in the Gravekeeper repo/)).toBe(1);
    expect(num("Steering files", /(\d+) files/)).toBe(steeringCount);
    expect(num("Hooks", /(\d+) in `\.kiro\/hooks\/lychgate\.json`/)).toBe(hookCount);
    expect(num("Hooks", /(\d+) on the agent/)).toBe(agentHookCount);
    expect(num("Property-based tests", /(\d+) test files/)).toBe(pbtCount);
    expect(num("Transcripts", /(\d+) files/)).toBe(transcriptCount);
  });
  it("gives the last recorded credits figure with its date, and no newer one", () => {
    const cell = card.get("Credits")!.join(" ");
    expect(cell).toContain("95.40 of 4,000");
    expect(cell).toContain("26 Nov 2026");
    const figures = [...usage.matchAll(/(\d+\.\d+) of 4,000/g)].map((m) => m[1]);
    expect(figures.at(-1)).toBe("95.40");
  });
  it("states what was not built in Kiro", () => {
    const text = doc.split(/^## Kiro scorecard\s*$/m)[1]?.split(/^## /m)[0] ?? "";
    expect(text).toMatch(/milestones? 1/i);
    expect(text).toMatch(/haunted UI/);
    expect(text).toMatch(/deploy/);
  });
});

describe("README top (R9.4)", () => {
  it("says What works today, not Status: milestone 3", () => {
    expect(readme).toMatch(/^## What works today$/m);
    expect(readme).not.toMatch(/Status: milestone 3/);
  });
  it("points the video line at the v3.2 Drive link", () => {
    expect(readme).toMatch(
      /^\*\*Demo video:\*\* https:\/\/drive\.google\.com\/file\/d\/14VRvTOsr3YWh7Z12Me6_0ZDvwIdBiHyN\/view \(v3\.2\)/m,
    );
    expect(readme).not.toMatch(/youtube\.com/);
  });
  it("lists the same-origin rule, the shared limiter, the testing notes and CI", () => {
    const works = readme.split(/^## What works today$/m)[1]?.split(/^## /m)[0] ?? "";
    expect(works).toMatch(/same-origin/i);
    expect(works).toMatch(/rate_limits/);
    expect(works).toMatch(/docs\/TESTING\.md/);
    expect(works).toMatch(/\.github\/workflows\/ci\.yml/);
  });
  it("links files that exist", () => {
    expect(existsSync(path.join(root, "docs/TESTING.md"))).toBe(true);
    expect(existsSync(path.join(root, ".github/workflows/ci.yml"))).toBe(true);
  });
});

describe("KIRO_USAGE.md milestone 5 section (R9.5, R9.6)", () => {
  const section = usage.split(/^## Milestone 5: ship-polish.*$/m)[1]?.split(/^## /m)[0] ?? "";
  it("has one dated line per task, 1 to 9, built via run-task.sh", () => {
    for (let i = 1; i <= 9; i++) {
      const lines = section.split("\n").filter((l) => l.startsWith(`- 29 Nov 2026: \`ship-polish\` task ${i} `));
      expect(lines.length, `task ${i}`).toBe(1);
      expect(lines[0]).toMatch(new RegExp(`scripts/kiro/run-task\\.sh ship-polish ${i}\\b`));
    }
  });
  it("has the three closing parts", () => {
    expect(section).toMatch(/^### Reviewed and changed outside Kiro$/m);
    expect(section).toMatch(/^### Still not built in Kiro$/m);
    expect(section).toMatch(/^### Transcripts$/m);
    expect(section.split(/^### Reviewed and changed outside Kiro$/m)[1]).toMatch(/none recorded yet/i);
    const still = section.split(/^### Still not built in Kiro$/m)[1] ?? "";
    expect(still).toMatch(/Milestones 1 and 2/);
    expect(still).toMatch(/haunted UI/);
    expect(still).toMatch(/original scanner/);
    expect(still).toMatch(/deploy/);
  });
  it("names every ship-polish transcript on disk, and every name it cites exists", () => {
    const cited = [...section.matchAll(/docs\/kiro-runs\/([\w.-]+\.(?:log|md))/g)].map((m) => m[1]!);
    for (const name of cited) expect(existsSync(path.join(root, "docs/kiro-runs", name)), name).toBe(true);
    const onDisk = readdirSync(path.join(root, "docs/kiro-runs")).filter((n) => /ship-polish/.test(n) && /\.(log|md)$/.test(n));
    expect(onDisk.length).toBeGreaterThanOrEqual(10);
    for (const name of onDisk) expect(cited, name).toContain(name);
  });
  it("keeps the milestone 1 and 2 statements word for word", () => {
    const m1 = usage.split(/^## Milestone 1: .*$/m)[1]?.split(/^## /m)[0] ?? "";
    const m2 = usage.split(/^## Milestone 2: .*$/m)[1]?.split(/^## /m)[0] ?? "";
    expect(m1).toContain(
      "- **Not written in Kiro.** Kiro credits were still pending, so the milestone-1 code (fetch/SSRF layer, classifier, archive/RDAP/GitHub layers, streaming API, list UI, tests) was written by an AI coding assistant outside Kiro, working from the steering files and specs above.",
    );
    expect(m2).toContain(
      "- **Not written in Kiro.** Kiro CLI 3.6.0 is now installed on the build machine and the repo has a custom agent for it, but the CLI's Google sign-in (device flow) still needs to be approved by the account owner, so this pass was again written by an AI coding assistant outside Kiro, working from the `graveyard-ui` and `resurrection-engine` specs and the steering files.",
    );
  });
});
