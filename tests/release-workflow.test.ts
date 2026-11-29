import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const yml = readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");
const lines = yml.split("\n");
const code = lines.filter((l) => !l.trim().startsWith("#")).join("\n");
const runLines = lines.filter((l) => /^\s*(-\s*)?run:/.test(l) && !l.trim().startsWith("#"));

describe("release check workflow (R4)", () => {
  it("R4.1 only workflow_dispatch, with a required string input version", () => {
    const on = code.match(/^on:\n((?:[ \t]+.*\n|\n)*)/m)?.[1] ?? "";
    expect([...on.matchAll(/^ {2}([\w_]+):/gm)].map((m) => m[1])).toEqual(["workflow_dispatch"]);
    expect(on).toMatch(/^ {6}version:/m);
    expect(on).toMatch(/required: true/);
    expect(on).toMatch(/type: string/);
  });
  it("R4.2 no other trigger and no tags filter", () => {
    for (const t of ["push", "pull_request", "pull_request_target", "release", "schedule", "workflow_run"]) expect(code).not.toMatch(new RegExp(`^\\s*${t}:`, "m"));
    expect(code).not.toMatch(/tags:/);
  });
  it("R4.3 contents: read only, no write path", () => {
    expect(code).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(code.match(/permissions:/g)).toHaveLength(1);
    for (const bad of ["contents: write", "id-token", "secrets.", "GITHUB_TOKEN", "git tag", "git push", "gh release", "gh api", "npm publish", "create-release", "action-gh-release"]) {
      expect(code.includes(bad), bad).toBe(false);
    }
  });
  it("R4.4 the version goes through env and a regex check", () => {
    for (const l of runLines) expect(l).not.toContain("${{ inputs.version }}");
    expect(code).toMatch(/env:\n\s+VERSION: \$\{\{ inputs\.version \}\}/);
    expect(code).toContain("^v[0-9]+\\.[0-9]+\\.[0-9]+$");
    const firstUse = code.indexOf("inputs.version");
    const check = code.indexOf("^v[0-9]+");
    expect(firstUse).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(firstUse);
  });
  it("R4.5 steps in order, with checkout not persisting credentials", () => {
    const order = ["inputs.version", "actions/checkout@v5", "persist-credentials: false", "pnpm/action-setup@v4", "actions/setup-node@v5", "pnpm install --frozen-lockfile", "pnpm typecheck", "pnpm test", "pnpm secret-scan", "LYCHGATE_ACTION_OUT", "sha256sum"];
    let at = -1;
    for (const s of order) {
      const i = code.indexOf(s, at + 1);
      expect(i, s).toBeGreaterThan(at);
      at = i;
    }
    expect(code).toMatch(/node-version:\s*24\b/);
    expect(code).toMatch(/cmp /);
  });
  it("R4.6 prints the facts and the closing line", () => {
    for (const s of ["GITHUB_SHA", "sha256sum action/dist/index.js", "action.yml", "No tag, release or publication was created."]) expect(code).toContain(s);
    expect(code).toMatch(/\^name:/);
    expect(code).toMatch(/\^description:/);
  });
  it("R4.7 ends with a comment, 15 minutes at most", () => {
    const last = lines.filter((l) => l.trim()).at(-1)!;
    expect(last.trim().startsWith("#")).toBe(true);
    expect(last).toMatch(/docs\/PUBLISHING\.md/);
    const t = Number(code.match(/timeout-minutes: (\d+)/)?.[1]);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThanOrEqual(15);
  });
});
