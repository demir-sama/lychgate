import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import {
  classify,
  collectEvidence,
  parseTranscript,
  renderTable,
} from "../scripts/provenance.mjs";

const KIRO = "Kiro";
const AMBIGUOUS = "Kiro or outside Kiro (ambiguous base name)";
const OUTSIDE = "outside Kiro (no transcript names it)";

const T1 = "20261125-111005-mcp-server-1.log";
const T2 = "20261125-111215-mcp-server-2.log";

describe("parseTranscript", () => {
  it("returns the Base_Name of Creating and Editing lines in order (1.1)", () => {
    const text = "[tool] Creating index.ts\n[tool] Editing server.ts\n";
    expect(parseTranscript(text)).toEqual(["index.ts", "server.ts"]);
  });

  it("uses the segment after the last slash (1.3)", () => {
    expect(parseTranscript("[tool] Editing lib/scan/index.ts")).toEqual(["index.ts"]);
  });

  it("ignores Reading, Running and status lines and prose (1.2)", () => {
    const text = [
      "[tool] Reading a.ts",
      "[tool] Running: pnpm test",
      "[tool] status: Completed",
      "some prose about Creating b.ts",
      "",
    ].join("\n");
    expect(parseTranscript(text)).toEqual([]);
  });

  it("skips a name that is only whitespace (1.4)", () => {
    expect(parseTranscript("[tool] Creating    \n[tool] Creating a.ts")).toEqual(["a.ts"]);
  });

  it("returns an empty list for empty text (1.5)", () => {
    expect(parseTranscript("")).toEqual([]);
  });

  it("gives the same list for \\r\\n and \\n line endings (1.6)", () => {
    const lf = "[tool] Creating a.ts\n[tool] Editing lib/b.ts\n[tool] Reading c.ts\n";
    expect(parseTranscript(lf.replace(/\n/g, "\r\n"))).toEqual(parseTranscript(lf));
    expect(parseTranscript(lf)).toEqual(["a.ts", "b.ts"]);
  });
});

describe("collectEvidence", () => {
  it("records one transcript as both earliest and latest (2.4)", () => {
    const map = collectEvidence([{ name: T1, text: "[tool] Creating a.ts" }]);
    expect(map.get("a.ts")).toEqual({ earliest: T1, latest: T1 });
  });

  it("gives the same pair for either list order (2.3)", () => {
    const a = { name: T1, text: "[tool] Creating a.ts" };
    const b = { name: T2, text: "[tool] Editing lib/a.ts" };
    const forward = collectEvidence([a, b]);
    const backward = collectEvidence([b, a]);
    expect(forward.get("a.ts")).toEqual({ earliest: T1, latest: T2 });
    expect(backward.get("a.ts")).toEqual({ earliest: T1, latest: T2 });
  });
});

describe("classify", () => {
  const evidence = new Map([
    ["unique.ts", { earliest: T1, latest: T2 }],
    ["index.ts", { earliest: T1, latest: T1 }],
  ]);

  it("assigns Kiro to a unique Base_Name in the evidence and attaches the pair (3.1, 3.6)", () => {
    const [entry] = classify(["lib/unique.ts"], evidence);
    expect(entry.status).toBe(KIRO);
    expect(entry.earliest).toBe(T1);
    expect(entry.latest).toBe(T2);
  });

  it("assigns the ambiguous Status to every file sharing a Base_Name (3.2, 3.6)", () => {
    const result = classify(["lib/index.ts", "app/index.ts"], evidence);
    expect(result).toHaveLength(2);
    for (const entry of result) {
      expect(entry.status).toBe(AMBIGUOUS);
      expect(entry.earliest).toBe(T1);
      expect(entry.latest).toBe(T1);
    }
  });

  it("assigns outside Kiro with no transcript names when absent (3.3, 3.7)", () => {
    const [entry] = classify(["lib/other.ts"], evidence);
    expect(entry.status).toBe(OUTSIDE);
    expect(entry.earliest).toBeUndefined();
    expect(entry.latest).toBeUndefined();
  });
});

describe("renderTable", () => {
  it("escapes | in a path and keeps three cells (5.11)", () => {
    const out = renderTable([{ path: "lib/a|b.ts", status: OUTSIDE }], T1);
    const row = out.split("\n").find((l) => l.includes("a\\|b.ts"));
    expect(row).toBeDefined();
    const cells = row!.replace(/\\\|/g, "").split("|").slice(1, -1);
    expect(cells).toHaveLength(3);
  });

  it("writes date unknown and - when there are no transcripts (5.4, 5.8)", () => {
    const out = renderTable([{ path: "lib/a.ts", status: OUTSIDE }], null);
    expect(out).toContain("unknown");
    const row = out.split("\n").find((l) => l.includes("lib/a.ts"))!;
    const cells = row.split("|").slice(1, -1).map((c) => c.trim());
    expect(cells[2]).toBe("-");
  });

  it("takes the date from the first eight digits of the newest transcript (5.3)", () => {
    const out = renderTable([], T1);
    expect(out).toContain("2026-11-25");
    expect(out).not.toContain("unknown");
  });

  it("prints one name when earliest equals latest (5.7)", () => {
    const out = renderTable([{ path: "lib/a.ts", status: KIRO, earliest: T1, latest: T1 }], T1);
    const row = out.split("\n").find((l) => l.includes("lib/a.ts"))!;
    expect(row).toContain(T1);
    expect(row).not.toContain(" to ");
  });

  it("prints earliest to latest otherwise (5.7)", () => {
    const out = renderTable([{ path: "lib/a.ts", status: KIRO, earliest: T1, latest: T2 }], T2);
    expect(out).toContain(`${T1} to ${T2}`);
  });

  it("ends with exactly one trailing newline (5.9)", () => {
    for (const out of [
      renderTable([], null),
      renderTable([{ path: "lib/a.ts", status: OUTSIDE }], T1),
    ]) {
      expect(out.endsWith("\n")).toBe(true);
      expect(out.endsWith("\n\n")).toBe(false);
      expect(out).not.toContain("\r");
    }
  });
});

describe("classify properties", () => {
  // Feature: provenance, Property 1: classify never throws for arbitrary path lists and arbitrary Evidence_Maps.
  // **Validates: Requirements 3.8, 7.2**
  it("Feature: provenance, Property 1: classify never throws and returns one entry per path", () => {
    const pathArb = fc.oneof(
      fc.string(),
      fc.constantFrom("", "README", "lib/noext", "a/b/c", "lib/index.ts", "app/index.ts"),
      fc.array(fc.string({ maxLength: 6 }), { maxLength: 4 }).map((segs) => segs.join("/")),
    );
    const filesArb = fc.oneof(
      fc.constant<string[]>([]),
      fc.array(pathArb, { maxLength: 20 }),
      // duplicates
      fc.array(pathArb, { minLength: 1, maxLength: 5 }).map((a) => [...a, ...a]),
    );
    const evidenceArb = fc
      .array(fc.tuple(fc.oneof(fc.string(), fc.constantFrom("index.ts", "README", "noext")), fc.string(), fc.string()), {
        maxLength: 20,
      })
      .map((rows) => new Map(rows.map(([k, earliest, latest]) => [k, { earliest, latest }])));

    fc.assert(
      fc.property(filesArb, evidenceArb, (files, evidence) => {
        const result = classify(files, evidence);
        expect(result).toHaveLength(files.length);
      }),
      { numRuns: 100 },
    );
  });
});

describe("renderTable properties", () => {
  const statusArb = fc.constantFrom(KIRO, AMBIGUOUS, OUTSIDE);
  const nameArb = fc.stringMatching(/^[0-9]{8}-[0-9]{6}-[a-z0-9-]{1,10}\.log$/);
  // Paths avoid `|` and newlines so the raw path equals the rendered path cell.
  const pathArb = fc.stringMatching(/^[A-Za-z0-9._\-/]{1,24}$/);
  const entryArb = fc
    .record({
      path: pathArb,
      status: statusArb,
      pair: fc.option(fc.tuple(nameArb, nameArb), { nil: undefined }),
    })
    .map(({ path, status, pair }) =>
      pair
        ? { path, status, earliest: pair[0] < pair[1] ? pair[0] : pair[1], latest: pair[0] < pair[1] ? pair[1] : pair[0] }
        : { path, status },
    );
  // Unique paths: equal paths with different statuses would make row order input-dependent.
  const entriesArb = fc.uniqueArray(entryArb, { selector: (e) => e.path, maxLength: 30 });

  function pathColumn(text: string): string[] {
    const lines = text.split("\n");
    const sep = lines.findIndex((l) => /^\|[\s:|-]+\|$/.test(l.trim()) && l.includes("-"));
    return lines
      .slice(sep + 1)
      .filter((l) => l.startsWith("|"))
      .map((l) => l.split("|")[1].trim().replace(/`/g, ""));
  }

  // Feature: provenance, Property 2: renderTable is deterministic and sorted by path regardless of input order.
  // **Validates: Requirements 5.2, 5.10, 7.3**
  it("Feature: provenance, Property 2: renderTable is deterministic and sorted by path regardless of input order", () => {
    fc.assert(
      fc.property(
        entriesArb,
        fc.array(fc.nat(), { minLength: 30, maxLength: 30 }),
        fc.option(nameArb, { nil: null }),
        (entries, keys, newest) => {
          const shuffled = entries
            .map((e, i) => ({ e, k: keys[i] ?? 0, i }))
            .sort((a, b) => a.k - b.k || a.i - b.i)
            .map((x) => x.e);
          const a = renderTable(entries, newest);
          const b = renderTable(shuffled, newest);
          expect(b).toBe(a);
          expect(renderTable(entries, newest)).toBe(a);

          const paths = pathColumn(a);
          expect(paths).toHaveLength(entries.length);
          for (let i = 1; i < paths.length; i++) {
            expect(paths[i - 1] <= paths[i]).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  /*
   * Header format that renderTable (task 2.3) must emit for Property 3.
   *
   * Everything before the first line that starts with `|` is the header
   * (title line plus the summary line). The summary line carries the date and
   * the three counts as `label: N` pairs, for example:
   *
   *   # Kiro provenance
   *
   *   Generated from transcripts up to 2026-11-25. Kiro: 3, ambiguous: 1, outside Kiro: 2.
   *
   *   | path | status | transcripts |
   *   | --- | --- | --- |
   *   | ... |
   *
   * Labels are matched case-sensitively as `Kiro: N`, `ambiguous: N` and
   * `outside Kiro: N`. `Kiro: N` must not be preceded by "outside ". The
   * punctuation between the pairs is free. The table starts with a column
   * header row and a separator row, then one `|` row per entry.
   */
  function headerCounts(text: string): { kiro: number; ambiguous: number; outside: number } {
    const lines = text.split("\n");
    const firstTable = lines.findIndex((l) => l.startsWith("|"));
    const header = lines.slice(0, firstTable === -1 ? lines.length : firstTable).join("\n");
    const num = (re: RegExp): number => {
      const m = re.exec(header);
      if (!m) throw new Error(`header is missing ${re}`);
      return Number(m[1]);
    };
    return {
      kiro: num(/(?<!outside )Kiro: (\d+)/),
      ambiguous: num(/ambiguous: (\d+)/),
      outside: num(/outside Kiro: (\d+)/),
    };
  }

  function bodyRowCount(text: string): number {
    const tableLines = text.split("\n").filter((l) => l.startsWith("|"));
    return Math.max(0, tableLines.length - 2); // minus column header and separator rows
  }

  // Feature: provenance, Property 3: header counts add up to the number of files.
  // **Validates: Requirements 5.5, 5.6, 7.4**
  it("Feature: provenance, Property 3: header counts add up to the number of files", () => {
    fc.assert(
      fc.property(
        fc.array(entryArb, { maxLength: 30 }),
        fc.option(nameArb, { nil: null }),
        (entries, newest) => {
          const out = renderTable(entries, newest);
          const counts = headerCounts(out);
          expect(counts.kiro + counts.ambiguous + counts.outside).toBe(entries.length);
          expect(counts.kiro).toBe(entries.filter((e) => e.status === KIRO).length);
          expect(counts.ambiguous).toBe(entries.filter((e) => e.status === AMBIGUOUS).length);
          expect(counts.outside).toBe(entries.filter((e) => e.status === OUTSIDE).length);
          expect(bodyRowCount(out)).toBe(entries.length);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("classify shared base name property", () => {
  const baseOf = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
  const baseArb = fc.stringMatching(/^[a-z]{1,6}\.tsx?$/);
  const dirArb = fc.constantFrom("lib", "app", "components", "lib/scan", "app/api", "packages/x", "extension");

  // Feature: provenance, Property 4: a base name used by two or more files never receives Kiro.
  // **Validates: Requirements 3.1, 3.2, 3.5, 7.5**
  it("Feature: provenance, Property 4: a shared base name is never Kiro", () => {
    const scenarioArb = fc
      .record({
        pool: fc.uniqueArray(baseArb, { minLength: 1, maxLength: 6 }),
        sharedIdx: fc.nat(),
        extraSharedDirs: fc.array(dirArb, { minLength: 1, maxLength: 4 }),
        first: dirArb,
        others: fc.array(fc.tuple(dirArb, fc.nat()), { maxLength: 10 }),
      })
      .chain(({ pool, sharedIdx, extraSharedDirs, first, others }) => {
        const shared = pool[sharedIdx % pool.length];
        const files = [
          `${first}/${shared}`,
          ...extraSharedDirs.map((d) => `${d}/${shared}`), // may repeat an identical path; still shared
          ...others.map(([d, i]) => `${d}/${pool[i % pool.length]}`),
        ];
        const evidenceArb = fc
          .array(fc.tuple(fc.constantFrom(...pool), fc.string(), fc.string()), { maxLength: 8 })
          .map((rows) => new Map(rows.map(([k, earliest, latest]) => [k, { earliest, latest }])));
        return fc.tuple(fc.shuffledSubarray(files, { minLength: files.length, maxLength: files.length }), evidenceArb);
      });

    fc.assert(
      fc.property(scenarioArb, ([files, evidence]) => {
        const counts = new Map<string, number>();
        for (const f of files) counts.set(baseOf(f), (counts.get(baseOf(f)) ?? 0) + 1);
        expect([...counts.values()].some((n) => n >= 2)).toBe(true);

        const result = classify(files, evidence);
        expect(result).toHaveLength(files.length);
        result.forEach((entry, i) => {
          if ((counts.get(baseOf(files[i])) ?? 0) >= 2) {
            expect(entry.status).not.toBe(KIRO);
          }
        });
      }),
      { numRuns: 100 },
    );
  });
});

// CLI tests: the script resolves the repo root from its own location, so each
// test copies it into <tmp>/scripts/provenance.mjs and runs it there.
const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT_SRC = join(REPO_ROOT, "scripts", "provenance.mjs");
const REPORT = "docs/KIRO_PROVENANCE.md";

const tmpDirs: string[] = [];

function put(root: string, rel: string, text: string): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function makeSandbox(): string {
  const root = mkdtempSync(join(tmpdir(), "provenance-"));
  tmpDirs.push(root);
  mkdirSync(join(root, "scripts"), { recursive: true });
  copyFileSync(SCRIPT_SRC, join(root, "scripts", "provenance.mjs"));
  put(root, "docs/kiro-runs/20261125-111005-stub.log", "[tool] Creating kept.ts\n[tool] Creating types.d.ts\n");
  put(root, "lib/kept.ts", "export {};\n");
  put(root, "lib/types.d.ts", "export {};\n");
  put(root, "lib/node_modules/pkg/skipped.ts", "export {};\n");
  put(root, "app/dist/skipped.ts", "export {};\n");
  put(root, "components/.next/skipped.tsx", "export {};\n");
  return root;
}

function run(root: string, args: string[] = []) {
  return spawnSync("node", [join(root, "scripts", "provenance.mjs"), ...args], { cwd: root, encoding: "utf8" });
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("provenance CLI", () => {
  it("generate mode writes the report and exits 0 (6.1)", () => {
    const root = makeSandbox();
    const result = run(root);
    expect(result.status).toBe(0);
    expect(existsSync(join(root, REPORT))).toBe(true);
  });

  it("two runs give byte-identical output (6.4)", () => {
    const root = makeSandbox();
    run(root);
    const first = readFileSync(join(root, REPORT));
    run(root);
    expect(readFileSync(join(root, REPORT)).equals(first)).toBe(true);
  });

  it("includes .d.ts files and excludes node_modules, dist and .next (4.2, 4.3)", () => {
    const root = makeSandbox();
    run(root);
    const report = readFileSync(join(root, REPORT), "utf8");
    expect(report).toContain("lib/kept.ts");
    expect(report).toContain("lib/types.d.ts");
    expect(report).not.toContain("node_modules");
    expect(report).not.toContain("app/dist");
    expect(report).not.toContain(".next");
  });

  it("continues when top-level directories are missing (4.4)", () => {
    const root = makeSandbox();
    const result = run(root);
    expect(result.status).toBe(0);
    const report = readFileSync(join(root, REPORT), "utf8");
    expect(report).not.toContain("packages/");
    expect(report).not.toContain("extension/");
  });

  it("--check exits 0 and leaves the file unchanged when it is current (6.2)", () => {
    const root = makeSandbox();
    run(root);
    const before = readFileSync(join(root, REPORT));
    const result = run(root, ["--check"]);
    expect(result.status).toBe(0);
    expect(readFileSync(join(root, REPORT)).equals(before)).toBe(true);
  });

  it("--check against a stale report exits 1, names the file and leaves it unchanged (6.3)", () => {
    const root = makeSandbox();
    put(root, REPORT, "stale\n");
    const result = run(root, ["--check"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("docs/KIRO_PROVENANCE.md");
    expect(readFileSync(join(root, REPORT), "utf8")).toBe("stale\n");
  });

  it("--check against a missing report exits 1, names the file and does not create it (6.3)", () => {
    const root = makeSandbox();
    const result = run(root, ["--check"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("docs/KIRO_PROVENANCE.md");
    expect(existsSync(join(root, REPORT))).toBe(false);
  });

  it("an unknown flag exits 2 with a usage line and writes nothing (6.5)", () => {
    const root = makeSandbox();
    const result = run(root, ["--bogus"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/usage/i);
    expect(existsSync(join(root, REPORT))).toBe(false);
  });

  it("reads only .log files, not .md files, in docs/kiro-runs (2.5)", () => {
    const root = makeSandbox();
    put(root, "docs/kiro-runs/20261126-000000-notes.md", "[tool] Creating onlyinmd.ts\n");
    put(root, "lib/onlyinmd.ts", "export {};\n");
    run(root);
    const row = readFileSync(join(root, REPORT), "utf8")
      .split("\n")
      .find((l) => l.includes("lib/onlyinmd.ts"))!;
    expect(row).toContain("outside Kiro (no transcript names it)");
  });
});

describe("provenance drift", () => {
  // **Validates: Requirements 6.2, 7.7**
  it("docs/KIRO_PROVENANCE.md matches a fresh render of the real repository", () => {
    const result = spawnSync("node", [SCRIPT_SRC, "--check"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });
});

// ---- Requirement 8: shell writes and full paths (provenance task 18) ----
import { parseTranscriptPaths } from "../scripts/provenance.mjs";

const ROOT = "/workspace/hackathons/kiroween/lychgate";
const CD = `[tool] Running: cd ${ROOT} && `;

// Real lines copied from docs/kiro-runs/*core-rebuild*.log (they are cut at about 200 characters).
const COUNTING: [string, string][] = [
  [CD + `cat > lib/classify/signals.ts <<'EOF' /** Hosts that only ever serve domain-sale / parking pages. */ export const PARKING_HOSTS = [ "sedo.com"...`, "lib/classify/signals.ts"],
  [CD + `cat > lib/classify/classify.ts <<'EOF' import type { FetchErrorKind } from "../fetch/http"; /** DNS failure codes that mean the name has no ad...`, "lib/classify/classify.ts"],
  [CD + `cat > lib/archive/wayback.ts <<'EOF' import { safeFetch, type SafeFetchOptions } from "../fetch/http"; import { TtlCache } from "../util/cache...`, "lib/archive/wayback.ts"],
  [CD + `cat > lib/scan/sources.ts <<'EOF' import { parseHtml } from "../classify/html"; import { extractMarkdownLinks } from "../extract/markdown"; im...`, "lib/scan/sources.ts"],
  [CD + `cat > components/graveyard/GraveList.tsx <<'EOF' import type { ReactNode, RefObject } from "react"; import type { LinkClass } from "@/lib/clas...`, "components/graveyard/GraveList.tsx"],
  [CD + `cat >> components/graveyard/useLookups.ts <<'E' /** Pure rules of the hook, so tests can drive them without a DOM. */ export function canSend(...`, "components/graveyard/useLookups.ts"],
];
const NOT_COUNTING: string[] = [
  CD + `mkdir -p /tmp/core-rebuild && cat > /tmp/core-rebuild/gen.mts <<'EOF' import fs from "node:fs"; import path from "node:path"; const root = pro...`,
  CD + `cat > /tmp/pin-tail.ts <<'E' // --------------------------------------------------------------------------------------------------------------...`,
  CD + `git diff --stat HEAD -- lib/classify | tail -1; mkdir -p /tmp/core-rebuild/lib/classify && cp lib/classify/*.ts /tmp/core-rebuild/lib/classify...`,
  CD + `cp /tmp/core-rebuild/cases5.ts tests/_cases5.ts && sed 's#"./cases5"#"./_cases5"#' /tmp/core-rebuild/rec5.mts > tests/_rec5.mts && npx tsx tes...`,
  CD + `sed -i 's/fc.fullUnicodeString({ maxLength: 60 })/fc.string({ unit: "binary", maxLength: 60 })/' tests/pin-util-scan.test.ts && npx vitest run...`,
  CD + `python3 - <<'EOF' p="tests/pin-util-scan.test.ts" s=open(p).read() anchor=' it("property: never throws for any key; size never exceeds max; a ...`,
];

describe("shell writes (R8.1, R8.2, R8.3)", () => {
  it.each(COUNTING)("counts a recorded line: %#", (line, full) => {
    expect(parseTranscriptPaths(line)).toEqual([full.slice(full.lastIndexOf("/") + 1), full]);
    expect(parseTranscript(line)).toEqual([full.slice(full.lastIndexOf("/") + 1)]);
  });
  it.each(NOT_COUNTING)("does not count a recorded line: %#", (line) => {
    expect(parseTranscriptPaths(line)).toEqual([]);
    expect(parseTranscript(line)).toEqual([]);
  });
  it("accepts ./ and the repository prefix, tee and tee -a", () => {
    const l = (c: string) => `[tool] Running: ${c}`;
    expect(parseTranscriptPaths(l("cat > ./lib/a.ts <<'E' x"))).toEqual(["a.ts", "lib/a.ts"]);
    expect(parseTranscriptPaths(l(`cat > ${ROOT}/lib/b.ts <<'E' x`))).toEqual(["b.ts", "lib/b.ts"]);
    expect(parseTranscriptPaths(l("echo x | tee lib/c.ts"))).toEqual(["c.ts", "lib/c.ts"]);
    expect(parseTranscriptPaths(l("echo x | tee -a lib/d.ts && ls"))).toEqual(["d.ts", "lib/d.ts"]);
    expect(parseTranscriptPaths(l("cat > e.ts <<'E' x"))).toEqual(["e.ts"]);
  });
  it("refuses other directories, .., expansions, a path cut by the line end, and non-Running lines", () => {
    const l = (c: string) => `[tool] Running: ${c}`;
    for (const c of ["cat > /etc/x.ts <<E", "cat > /dev/null", "cat > ../x.ts <<E", "cat > $HOME/x.ts <<E", "cat > lib/*.ts <<E", "cat > lib/cut.t...", "echo hi > lib/x.ts"]) {
      expect(parseTranscriptPaths(l(c))).toEqual([]);
    }
    expect(parseTranscriptPaths("[tool] Reading cat > lib/x.ts")).toEqual([]);
  });
  it("reads every write in one line", () => {
    expect(parseTranscriptPaths(`[tool] Running: cat > lib/a.ts <<'E' x E && cat > lib/b.ts <<'E' y`)).toEqual(["a.ts", "lib/a.ts", "b.ts", "lib/b.ts"]);
  });
  it("gives a Full_Path for Creating and Editing names with a directory (R8.4)", () => {
    expect(parseTranscriptPaths("[tool] Creating lib/fetch/http.ts\n[tool] Editing ./lib/x.ts\n[tool] Editing a.ts")).toEqual([
      "http.ts", "lib/fetch/http.ts", "x.ts", "lib/x.ts", "a.ts",
    ]);
    expect(parseTranscriptPaths("[tool] Creating /tmp/q/z.ts")).toEqual(["z.ts"]);
  });
  it("never throws and never outputs a /tmp/ path (R8.8)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(() => parseTranscriptPaths(s)).not.toThrow();
        expect(() => parseTranscript(s)).not.toThrow();
      }),
      { numRuns: 200 },
    );
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9_./ -]{0,30}$/), fc.constantFrom("cat > ", "cat >> ", "tee ", "tee -a "), (rest, cmd) => {
        const out = parseTranscriptPaths(`[tool] Running: ${cmd}/tmp/${rest} <<E\n[tool] Running: ${cmd}/dev/${rest} <<E`);
        expect(out.filter((n) => n.includes("tmp/") || n.includes("dev/"))).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });
});

describe("full-path evidence in collectEvidence and classify (R8.4 to R8.8)", () => {
  it("records the Full_Path with earliest and latest", () => {
    const m = collectEvidence([
      { name: T2, text: "[tool] Editing lib/fetch/http.ts" },
      { name: T1, text: `${CD}cat > lib/fetch/http.ts <<'E' x` },
    ]);
    expect(m.get("lib/fetch/http.ts")).toEqual({ earliest: T1, latest: T2 });
    expect(m.get("http.ts")).toEqual({ earliest: T1, latest: T2 });
  });
  it("a Full_Path hit is Kiro even when the base name is shared (R8.5)", () => {
    const ev = collectEvidence([{ name: T1, text: "[tool] Creating lib/fetch/http.ts" }]);
    const out = classify(["lib/fetch/http.ts", "lib/mirror/http.ts"], ev);
    expect(out[0]).toEqual({ path: "lib/fetch/http.ts", status: KIRO, earliest: T1, latest: T1 });
    expect(out[1].status).toBe(AMBIGUOUS);
  });
  it("without a Full_Path hit the old base-name rule applies (R8.6)", () => {
    const ev = collectEvidence([{ name: T1, text: "[tool] Creating http.ts" }]);
    expect(classify(["lib/fetch/http.ts", "lib/mirror/http.ts"], ev).map((e) => e.status)).toEqual([AMBIGUOUS, AMBIGUOUS]);
    expect(classify(["lib/fetch/http.ts"], ev)[0].status).toBe(KIRO);
  });
  it("a transcript set with no shell writes and no directories gives the old result (R8.7)", () => {
    const ev = collectEvidence([{ name: T1, text: "[tool] Creating a.ts\n[tool] Running: pnpm test" }]);
    expect([...ev.keys()]).toEqual(["a.ts"]);
  });
  it("classify stays total and deterministic with full-path keys (R8.8)", () => {
    fc.assert(
      fc.property(fc.array(fc.string()), fc.array(fc.tuple(fc.string(), fc.string(), fc.string())), (files, rows) => {
        const ev = new Map(rows.map(([k, a, b]) => [k, { earliest: a, latest: b }]));
        for (const f of files.slice(0, 3)) ev.set(f, { earliest: T1, latest: T2 });
        const one = classify(files, ev);
        expect(one).toEqual(classify(files, ev));
        expect(one).toHaveLength(files.length);
        for (const f of files.slice(0, 3)) expect(one.find((e) => e.path === f)?.status).toBe(KIRO);
      }),
      { numRuns: 200 },
    );
  });
});
