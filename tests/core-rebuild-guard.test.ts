import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// core-rebuild guard (R1.1, R1.2, R2.6, R3.4, R5.1, R5.2).
// The fixtures were recorded on 29 Nov 2026 from the tree as it was before task 1.

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const json = <T>(p: string) => JSON.parse(read(p)) as T;

function walk(dir: string): string[] {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(rel);
    return [rel];
  });
}

const baseline = json<{
  tests: Record<string, number>;
  dependencies: string[];
  devDependencies: string[];
  networkAllowList: string[];
}>("tests/fixtures/core-rebuild-baseline.json");
const exportsFixture = json<{ exports: Record<string, string[]> }>("tests/fixtures/core-rebuild-exports.json");

const testFiles = walk("tests").filter((f) => f.endsWith(".test.ts"));
const callCount = (src: string) => (src.match(/\b(?:it|test)\s*\(/g) ?? []).length;

describe("core-rebuild guard: the existing tests stay", () => {
  it("every baseline test file exists with at least its recorded count (R1.1)", () => {
    const names = Object.keys(baseline.tests);
    expect(names.length).toBeGreaterThanOrEqual(80);
    const problems: string[] = [];
    for (const f of names) {
      if (!fs.existsSync(path.join(root, f))) {
        problems.push(`${f}: missing`);
        continue;
      }
      const n = callCount(read(f));
      if (n < baseline.tests[f]) problems.push(`${f}: ${n} < ${baseline.tests[f]}`);
    }
    expect(problems).toEqual([]);
  });

  it("no test file is skipped, parked, focused or expected to fail (R1.2)", () => {
    // Built from parts so this file does not match itself.
    const banned = [".sk" + "ip(", ".to" + "do(", ".on" + "ly(", "x" + "it(", "x" + "describe(", "it." + "fails"];
    const hits: string[] = [];
    for (const f of testFiles) {
      const src = read(f);
      for (const b of banned) if (src.includes(b)) hits.push(`${f}: ${b}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("core-rebuild guard: the export surface stays (R2.6)", () => {
  it("records the lib and components files", () => {
    const files = Object.keys(exportsFixture.exports);
    expect(files.length).toBeGreaterThanOrEqual(60);
    expect(files).toContain("lib/util/url.ts");
    expect(files).toContain("lib/scan/input.ts");
  });

  it("no recorded runtime export name disappears from its module", async () => {
    const problems: string[] = [];
    for (const [file, names] of Object.entries(exportsFixture.exports)) {
      if (!fs.existsSync(path.join(root, file))) {
        problems.push(`${file}: missing`);
        continue;
      }
      const mod = (await import(/* @vite-ignore */ path.join(root, file))) as Record<string, unknown>;
      for (const n of names) if (!(n in mod)) problems.push(`${file}: lost export ${n}`);
    }
    expect(problems).toEqual([]);
  });
});

describe("core-rebuild guard: no leftovers, no new dependency, no new network path", () => {
  it("leaves no old, backup or legacy files under lib, components or app (R3.4)", () => {
    const bad = ["lib", "components", "app"]
      .flatMap(walk)
      .filter((f) => /\.old\.|\.bak$|\.orig$|\.legacy\./.test(path.posix.basename(f)) || /(^|\/)legacy\//.test(f));
    expect(bad).toEqual([]);
  });

  it("adds no dependency or devDependency (R5.1)", () => {
    const pkg = json<{ dependencies: Record<string, string>; devDependencies: Record<string, string> }>("package.json");
    expect(Object.keys(pkg.dependencies).sort()).toEqual([...baseline.dependencies].sort());
    expect(Object.keys(pkg.devDependencies).sort()).toEqual([...baseline.devDependencies].sort());
  });

  it("makes network calls only in the recorded allow-list (R5.2)", () => {
    const allowed = new Set(baseline.networkAllowList);
    const hits = ["lib", "components", "app"]
      .flatMap(walk)
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => /fetch\(|undici|node:https?|from "https?"/.test(read(f)))
      .filter((f) => !allowed.has(f));
    expect(hits).toEqual([]);
  });
});
