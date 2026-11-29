// core-rebuild task 11 (R16.1 to R16.6): the provenance table, the KIRO_USAGE section and the scorecards.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classify, collectEvidence, renderTable } from "../scripts/provenance.mjs";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const readme = read("README.md");
const usage = read("KIRO_USAGE.md");
const provenance = read("docs/KIRO_PROVENANCE.md");
const tasksMd = read(".kiro/specs/core-rebuild/tasks.md");

// The same walk and the same transcript set as scripts/provenance.mjs, so the table is compared with what `pnpm provenance` writes.
const AUDITED = ["lib", "components", "app", "packages", "extension"];
const PRUNED = new Set(["node_modules", "dist", ".next"]);
function walk(rel: string, out: string[]) {
  for (const e of readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const child = `${rel}/${e.name}`;
    if (e.isDirectory()) {
      if (!PRUNED.has(e.name)) walk(child, out);
    } else if (e.isFile() && (e.name.endsWith(".ts") || e.name.endsWith(".tsx"))) out.push(child);
  }
}
const files: string[] = [];
for (const d of AUDITED) if (existsSync(path.join(root, d))) walk(d, files);

const runsDir = path.join(root, "docs/kiro-runs");
const transcripts = readdirSync(runsDir, { withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith(".log"))
  .map((e) => ({ name: e.name, text: readFileSync(path.join(runsDir, e.name), "utf8") }));
const newest = transcripts.reduce<string | null>((best, t) => (best === null || t.name > best ? t.name : best), null);
const entries = classify(files, collectEvidence(transcripts));
const byPath = new Map(entries.map((e) => [e.path, e]));

/** Files written or rewritten by core-rebuild tasks 1 to 10, from the task lines of KIRO_USAGE.md. */
const REWRITTEN: Record<number, string[]> = {
  1: ["lib/util/url.ts", "lib/util/cache.ts", "lib/util/ratelimit.ts", "lib/scan/types.ts", "lib/scan/input.ts"],
  2: ["lib/extract/markdown.ts"],
  3: ["lib/classify/html.ts", "lib/classify/signals.ts", "lib/classify/classify.ts"],
  4: ["lib/archive/wayback.ts", "lib/domain/rdap.ts", "lib/domain/doh.ts"],
  5: ["lib/github/repo.ts", "lib/scan/sources.ts", "lib/scan/analyze.ts", "lib/scan/engine.ts", "lib/scan/wayback.ts"],
  6: ["lib/patch/choice.ts", "lib/patch/replacement.ts", "lib/patch/lookups.ts", "lib/patch/preview.ts", "lib/patch/patch.ts", "lib/report/report.ts"],
  7: ["lib/fetch/guard.ts", "lib/fetch/http.ts", "lib/fetch/limiter.ts", "lib/net/ip.ts"],
  8: ["components/Scanner.tsx", "components/graveyard/scanState.ts", "components/graveyard/useScan.ts", "components/graveyard/ScanForm.tsx", "components/graveyard/Presets.tsx", "components/graveyard/Summary.tsx"],
  9: ["components/graveyard/GraveList.tsx", "components/graveyard/GraveCard.tsx", "components/graveyard/LastWords.tsx", "components/graveyard/Plot.tsx", "components/graveyard/HealthGauge.tsx", "components/graveyard/icons.tsx", "components/graveyard/GateScene.tsx"],
  10: ["components/graveyard/Seance.tsx", "components/graveyard/FixPanel.tsx", "components/graveyard/useLookups.ts", "components/ReportView.tsx", "lib/sound/sound.ts"],
};

function section(doc: string, heading: string): string {
  const i = doc.indexOf(heading);
  if (i < 0) return "";
  const rest = doc.slice(i + heading.length);
  return rest.split(/^## /m)[0] ?? "";
}
const milestone = section(usage, "## Milestone 6: core-rebuild");

describe("docs/KIRO_PROVENANCE.md (R16.1 to R16.3)", () => {
  it("is exactly what pnpm provenance generates now", () => {
    expect(provenance).toBe(renderTable(entries, newest));
  });

  it("has one row per .ts and .tsx file under lib/, components/ and app/, and no row for a missing file", () => {
    const rows = [...provenance.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!.replace(/\\\|/g, "|"));
    const audited = files.filter((f) => /^(lib|components|app)\//.test(f));
    for (const f of audited) expect(rows, f).toContain(f);
    expect(new Set(rows).size).toBe(rows.length);
    for (const r of rows) expect(existsSync(path.join(root, r)), r).toBe(true);
  });

  it("uses only the auditor's three statuses and names transcripts that exist", () => {
    for (const e of entries) {
      expect(["Kiro", "Kiro or outside Kiro (ambiguous base name)", "outside Kiro (no transcript names it)"]).toContain(e.status);
      for (const log of [e.earliest, e.latest]) if (log !== undefined) expect(existsSync(path.join(runsDir, log)), log).toBe(true);
    }
  });

  const logOf = (n: number) => transcripts.map((t) => t.name).filter((t) => t.endsWith(`-core-rebuild-${n}.log`)).sort();

  describe.each(Object.entries(REWRITTEN).map(([n, list]) => [Number(n), list] as const))("task %i", (n, list) => {
    it("has a transcript", () => expect(logOf(n).length).toBeGreaterThan(0));

    it.each(list)("%s exists and is in the table", (f) => {
      expect(existsSync(path.join(root, f))).toBe(true);
      expect(byPath.has(f)).toBe(true);
    });

    it("shows Kiro with a transcript of that task, or the core-rebuild section of KIRO_USAGE.md names the file", () => {
      for (const f of list) {
        const e = byPath.get(f)!;
        const logs = logOf(n);
        const covered = e.status === "Kiro" && logs.some((l) => e.earliest! <= l && l <= e.latest!);
        // D10: a claim is never upgraded. A file the transcripts do not tie to this task is listed as it is.
        if (!covered) expect(milestone, `${f} is ${e.status} (${e.earliest ?? "-"} to ${e.latest ?? "-"}) and must be named in the core-rebuild section`).toContain(f);
      }
    });
  });
});

describe("KIRO_USAGE.md milestone 6: core-rebuild (R16.4)", () => {
  it("has the section with the three headings", () => {
    expect(milestone).not.toBe("");
    for (const h of ["### What Kiro wrote", "### Reviewed and changed outside Kiro", "### Still not built in Kiro"]) expect(milestone).toContain(h);
  });

  it("has a line for each of tasks 1 to 10", () => {
    for (let n = 1; n <= 10; n++) expect(milestone, `task ${n}`).toMatch(new RegExp(`^- .*\`core-rebuild\` task ${n} \\(`, "m"));
  });

  it("says which checks were not run", () => {
    expect(milestone).toMatch(/axe/i);
    expect(milestone).toMatch(/screenshot comparison/i);
    expect(milestone).toMatch(/owner review/i);
  });

  it("links the provenance table from both documents", () => {
    expect(readme).toContain("docs/KIRO_PROVENANCE.md");
    expect(milestone).toContain("docs/KIRO_PROVENANCE.md");
  });
});

describe("tasks.md (R16.7)", () => {
  it("ticks tasks 1 to 10 and task 7 has the owner review line", () => {
    for (let n = 1; n <= 10; n++) expect(tasksMd, `task ${n}`).toMatch(new RegExp(`^- \\[x\\] ${n}\\. `, "m"));
    expect(tasksMd).toMatch(/^\s*Owner review: approved\b/m);
  });
});

describe("what the text claims (R16.6)", () => {
  const claim = /(haunted (look|ui)|demo video|the deploy)[^\n]*\b(built|written|made|done) in Kiro/i;
  it.each([
    ["KIRO_USAGE.md core-rebuild section", milestone],
    ["docs/KIRO_PROVENANCE.md", provenance],
  ])("%s does not say the haunted look, the video or the deploy came from Kiro", (_n, text) => {
    for (const line of text.split("\n")) {
      if (claim.test(line)) expect(line, line).toMatch(/\bnot\b|outside Kiro|never/i);
    }
  });

  it("the milestone's last heading says the haunted UI, the video and the deploy are not Kiro's", () => {
    const still = milestone.split("### Still not built in Kiro")[1] ?? "";
    expect(still).toMatch(/haunted/i);
    expect(still).toMatch(/video/i);
    expect(still).toMatch(/deploy/i);
  });
});

describe.each([
  ["README.md", readme],
  ["KIRO_USAGE.md", usage],
])("scorecard in %s (R16.4, R16.5)", (_n, doc) => {
  const body = doc.split(/^## Kiro scorecard\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const row = (name: string) => body.split("\n").find((l) => l.startsWith(`| ${name} |`)) ?? "";
  const count = (name: string, re: RegExp) => Number(row(name).match(re)?.[1] ?? NaN);

  it("says the IDE was used for the provenance feature only and names its hook file", () => {
    const ide = row("IDE");
    expect(ide).toMatch(/^\| IDE \| Yes/);
    expect(ide).toContain(".kiro/specs/provenance/");
    expect(ide).toContain(".kiro/hooks/provenance-check.kiro.hook");
    expect(ide).toMatch(/only this one feature came from the IDE/i);
  });

  it("says the Neon power is installed in the IDE and not authenticated", () => {
    const p = row("Powers");
    expect(p).toMatch(/Neon power is installed in the IDE/i);
    expect(p).toMatch(/not authenticated/i);
  });

  it("has counts equal to the disk", () => {
    const specs = readdirSync(path.join(root, ".kiro/specs")).filter((n) => statSync(path.join(root, ".kiro/specs", n)).isDirectory()).length;
    expect(count("Specs", /(\d+) here/)).toBe(specs);
    expect(count("Transcripts", /(\d+) files/)).toBe(readdirSync(runsDir).filter((n) => statSync(path.join(runsDir, n)).isFile()).length);
    const tests: string[] = [];
    const walkTests = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = path.join(dir, n);
        if (statSync(p).isDirectory()) walkTests(p);
        else if (n.endsWith(".test.ts")) tests.push(p);
      }
    };
    walkTests(path.join(root, "tests"));
    const pbt = tests.filter((f) => /from ["']fast-check["']/.test(readFileSync(f, "utf8"))).length;
    expect(count("Property-based tests", /(\d+) test files/)).toBe(pbt);
  });
});
