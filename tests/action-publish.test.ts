import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const yml = read("action.yml");

// Feather icon names. A subset (the ones this repo might plausibly use): the full list cannot be fetched offline.
const FEATHER_ICONS = ["link", "link-2", "alert-triangle", "alert-circle", "check", "check-circle", "shield", "search", "file-text", "book", "flag", "globe", "activity", "anchor", "eye"];
const BRAND_COLORS = ["white", "yellow", "blue", "green", "orange", "red", "purple", "gray-dark"];

/** Top-level keys of a section: `inputs:` -> { name: [indented lines] }. Line based, no YAML dependency. */
function section(name: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const lines = yml.split("\n");
  const start = lines.findIndex((l) => l === `${name}:`);
  let cur: string[] | undefined;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]!;
    if (l && !l.startsWith(" ")) break;
    const key = l.match(/^  ([\w-]+):\s*$/)?.[1];
    if (key) {
      cur = [];
      out.set(key, cur);
    } else if (cur) cur.push(l);
  }
  return out;
}
const field = (lines: string[], k: string) => lines.map((l) => l.match(new RegExp(`^    ${k}:\\s*(.*)$`))?.[1]).find((v) => v !== undefined);
const unquote = (v: string) => v.replace(/^"(.*)"$/, "$1");

describe("action.yml is Marketplace-ready (R1)", () => {
  it("R1.1 description is one line of 20 to 125 characters, no trailing space", () => {
    const m = yml.match(/^description: (.*)$/m);
    expect(m).not.toBeNull();
    const d = unquote(m![1]!);
    expect(d.length, `description is ${d.length} characters`).toBeGreaterThanOrEqual(20);
    expect(d.length, `description is ${d.length} characters`).toBeLessThanOrEqual(125);
    expect(d).toBe(d.trimEnd());
  });
  it("R1.2 branding pair is on the accepted lists", () => {
    const icon = yml.match(/^  icon: (\S+)$/m)?.[1];
    const color = yml.match(/^  color: (\S+)$/m)?.[1];
    expect(FEATHER_ICONS).toContain(icon);
    expect(BRAND_COLORS).toContain(color);
  });
  it("R1.3 name is non-empty", () => {
    expect(yml.match(/^name: (.+)$/m)?.[1]?.trim().length).toBeGreaterThan(0);
  });
  it("R1.4 inputs and outputs are complete and described", () => {
    const inputs = section("inputs");
    const outputs = section("outputs");
    expect([...inputs.keys()].sort()).toEqual(["cite-dates", "fail-on", "max-files", "paths"]);
    expect([...outputs.keys()].sort()).toEqual(["dead", "health"]);
    for (const [k, v] of inputs) {
      expect(field(v, "description")?.length, `${k} description`).toBeGreaterThan(0);
      expect(field(v, "required"), `${k} required`).toBeDefined();
      expect(field(v, "default"), `${k} default`).toBeDefined();
    }
    for (const [k, v] of outputs) expect(field(v, "description")?.length, `${k} description`).toBeGreaterThan(0);
  });
  it("R1.5 runs on node24 from a file that exists", () => {
    expect(yml).toMatch(/^ {2}using: node24$/m);
    const main = yml.match(/^ {2}main: (\S+)$/m)?.[1];
    expect(main && existsSync(path.join(root, main))).toBe(true);
  });
});

describe("the bundle is in step with the source (R2)", () => {
  it("R2.1 a fresh build into a temp directory equals the committed files", () => {
    const out = mkdtempSync(path.join(tmpdir(), "lg-bundle-"));
    try {
      const b = spawnSync(process.execPath, ["scripts/action-build.mjs"], { cwd: root, encoding: "utf8", env: { ...process.env, LYCHGATE_ACTION_OUT: out } });
      expect(b.status, b.stderr).toBe(0);
      const hint = "The Action bundle is stale. Run `pnpm action:build` and commit action/dist.";
      expect(readFileSync(path.join(out, "index.js")).equals(readFileSync(path.join(root, "action/dist/index.js"))), hint).toBe(true);
      expect(readFileSync(path.join(out, "package.json")).equals(readFileSync(path.join(root, "action/dist/package.json"))), hint).toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60_000);
  it("R2.2 LYCHGATE_ACTION_OUT is read by the build script, default action/dist", () => {
    const s = read("scripts/action-build.mjs");
    expect(s).toMatch(/process\.env\.LYCHGATE_ACTION_OUT \?\? "action\/dist"/);
  });
  it("R2.4 the bundle holds no build path and no secret pattern", async () => {
    const js = read("action/dist/index.js");
    for (const p of ["/home/", "/Users/", "C:\\"]) expect(js.includes(p), p).toBe(false);
    const src = read("scripts/secret-scan.mjs") + (existsSync(path.join(root, "scripts/secret-rules.mjs")) ? read("scripts/secret-rules.mjs") : "");
    const rules = [...src.matchAll(/^\s+\["([^"]+)", (\/.+\/[a-z]*)\],$/gm)].map((m) => [m[1]!, m[2]!] as const);
    expect(rules.length).toBeGreaterThan(5);
    for (const [name, lit] of rules) {
      const i = lit.lastIndexOf("/");
      const re = new RegExp(lit.slice(1, i), lit.slice(i + 1).replace("g", ""));
      expect(re.test(js), name).toBe(false);
    }
  });
});

describe("docs/ACTION.md (R3)", () => {
  const doc = read("docs/ACTION.md");
  const body = (h: string) => doc.split(new RegExp(`^## ${h}\\s*$`, "m"))[1]?.split(/^## /m)[0] ?? "";
  const cells = (s: string) => s.split("\n").filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l)).slice(1).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));

  it("R3.1 has the headings in order", () => {
    const heads = [...doc.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(heads).toEqual(["Usage", "Inputs", "Outputs", "Permissions", "Sample workflow", "Limits", "Privacy"]);
  });
  it("R3.2 the tables equal action.yml", () => {
    const inputs = section("inputs");
    const rows = cells(body("Inputs"));
    expect(rows.map((r) => r[0]!.replaceAll("`", "")).sort()).toEqual([...inputs.keys()].sort());
    for (const r of rows) {
      const name = r[0]!.replaceAll("`", "");
      const def = unquote(field(inputs.get(name)!, "default")!);
      expect(r[1]!.replaceAll("`", ""), `${name} default`).toBe(def);
    }
    expect(cells(body("Outputs")).map((r) => r[0]!.replaceAll("`", "")).sort()).toEqual([...section("outputs").keys()].sort());
  });
  it("R3.3 the sample workflow is safe and uses the v1 placeholder", () => {
    const sample = body("Sample workflow");
    const code = sample.match(/```yaml\n([\s\S]*?)```/)?.[1] ?? "";
    expect(code).toMatch(/^permissions:\s*\n\s+contents: read\s*$/m);
    expect(code).toMatch(/fetch-depth: 0/);
    expect(code).toMatch(/persist-credentials: false/);
    expect(code).not.toMatch(/secrets\./);
    expect(code).toMatch(/uses: demir-sama\/lychgate@v1\b/);
    expect(code).not.toMatch(/\t/);
    expect(sample).toMatch(/tag (does not exist|exists only)[^.]*publish/i);
  });
  it("R3.4 the limits match the code", () => {
    const limits = body("Limits");
    const inputs = read("action/src/inputs.ts");
    const max = Number(inputs.match(/MAX_FILES_LIMIT = (\d+)/)?.[1]);
    expect(max).toBe(50);
    expect(limits).toMatch(new RegExp(`1 to ${max}\\b`));
    const links = Number(read("lib/scan/types.ts").match(/MAX_LINKS = (\d+)/)?.[1]);
    expect(limits).toContain(String(links));
    const budget = Number(read("action/src/run.ts").match(/d\.budgetMs \?\? ([\d_]+)/)?.[1]?.replaceAll("_", "")) / 1000;
    expect(budget).toBeGreaterThan(0);
    expect(limits).toContain(`${budget} s`);
    expect(limits).toMatch(/public/i);
    const exits = new Set([...read("action/src/run.ts").matchAll(/exitCode: (\d)/g)].map((m) => m[1]));
    for (const c of ["0", "1", "2"]) expect(exits.has(c) || /exitCode: decision/.test(read("action/src/run.ts"))).toBe(true);
    for (const c of ["0", "1", "2"]) expect(limits).toMatch(new RegExp(`\\b${c}\\b`));
  });
  it("R3.5 privacy words, and the Action never calls a Lychgate server", () => {
    const p = body("Privacy");
    expect(p).toMatch(/no token/i);
    expect(p).toMatch(/no secret/i);
    expect(p).toMatch(/Wayback/);
    expect(p).toMatch(/RDAP/);
    expect(p).toMatch(/runner/);
    for (const f of ["index", "inputs", "files", "git", "run", "summary"]) expect(read(`action/src/${f}.ts`)).not.toMatch(/lychgate-taupe\.vercel\.app/);
  });
  it("R3.6 the README links the file from the GitHub Action section", () => {
    const sec = read("README.md").split(/^## GitHub Action$/m)[1]?.split(/^## /m)[0] ?? "";
    expect(sec).toMatch(/\]\(docs\/ACTION\.md\)/);
  });
  it("R3.7 links are well formed and the dogfood workflow still checks the file", () => {
    for (const m of doc.matchAll(/https:\/\/[^\s)>"'`]+/g)) expect(() => new URL(m[0])).not.toThrow();
    expect(read(".github/workflows/lychgate.yml")).not.toMatch(/!docs\/ACTION\.md/);
  });
});
