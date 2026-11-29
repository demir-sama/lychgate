import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const yml = readFileSync(path.join(root, ".github/workflows/publish-mcp.yml"), "utf8");
const lines = yml.split("\n");
const codeLines = lines.filter((l) => !l.trim().startsWith("#"));
const code = codeLines.join("\n");
const runLines = codeLines.filter((l) => /^\s*(-\s*)?run:/.test(l));

/** Text of a top-level block (`key:` at column 0) without its key line. */
function topBlock(key: string): string {
  return code.match(new RegExp(`^${key}:[^\\n]*\\n((?:[ \\t]+.*\\n|\\n)*)`, "m"))?.[1] ?? "";
}

/** The step blocks of the single job, split at `- ` list markers of the steps list. */
function steps(): string[] {
  const at = code.indexOf("\n    steps:\n");
  expect(at).toBeGreaterThan(-1);
  const body = code.slice(at + "\n    steps:\n".length);
  return body.split(/^ {6}- /m).slice(1).map((s) => "- " + s);
}

describe("publish-mcp workflow (R8)", () => {
  it("R8.1 only workflow_dispatch with a required string input confirm", () => {
    const on = topBlock("on");
    expect([...on.matchAll(/^ {2}([\w_]+):/gm)].map((m) => m[1])).toEqual(["workflow_dispatch"]);
    expect(on).toMatch(/^ {6}confirm:/m);
    expect(on).toMatch(/required: true/);
    expect(on).toMatch(/type: string/);
    for (const t of ["push", "pull_request", "pull_request_target", "release", "schedule", "workflow_run"]) {
      expect(code).not.toMatch(new RegExp(`^\\s*${t}:`, "m"));
    }
    expect(code).not.toMatch(/tags:/);
  });

  it("R8.2 the job runs only for the word publish, in the npm-publish environment", () => {
    expect(code).toMatch(/^ {4}if: inputs\.confirm == 'publish'\s*$/m);
    expect(code).toMatch(/^ {4}environment: npm-publish\s*$/m);
    expect(code.match(/^ {2}[\w-]+:\s*$/gm)?.filter((l) => !/^ {2}(workflow_dispatch):/.test(l))).toHaveLength(1);
  });

  it("R8.3 permissions: contents read on top, contents read plus id-token write on the job", () => {
    expect(topBlock("permissions").split("\n").filter((l) => l.trim())).toEqual(["  contents: read"]);
    const job = code.match(/^ {4}permissions:\n((?: {6}.*\n)+)/m)?.[1] ?? "";
    expect(job.split("\n").filter((l) => l.trim()).sort()).toEqual(["      contents: read", "      id-token: write"]);
    expect(code.match(/permissions:/g)).toHaveLength(2);
    expect(code).not.toMatch(/(contents|packages|actions|pull-requests|issues): write/);
  });

  it("R8.4 secrets.NPM_TOKEN exactly twice, each as NODE_AUTH_TOKEN in a step env, never job-level", () => {
    expect(code.match(/secrets\./g)).toHaveLength(2);
    expect(code.match(/secrets\.NPM_TOKEN/g)).toHaveLength(2);
    expect(code).not.toMatch(/secrets: inherit|GITHUB_TOKEN|pull_request_target|workflow_run/);
    const withSecret = steps().filter((s) => s.includes("secrets.NPM_TOKEN"));
    expect(withSecret).toHaveLength(2);
    for (const s of withSecret) {
      expect(s).toMatch(/env:\s*\n\s+NODE_AUTH_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}/);
    }
    // No env block outside the steps list (job-level or workflow-level).
    const beforeSteps = code.slice(0, code.indexOf("\n    steps:\n"));
    expect(beforeSteps).not.toMatch(/^\s*env:/m);
  });

  it("R8.5 the main-only guard and the empty-secret guard come first, before checkout", () => {
    const all = steps();
    expect(all[0]).toContain("refs/heads/main");
    expect(all[0]).toContain("github.ref");
    expect(all[1]).toContain("NODE_AUTH_TOKEN");
    expect(all[1]).toMatch(/test -n "\$NODE_AUTH_TOKEN"/);
    const checkout = all.findIndex((s) => s.includes("actions/checkout"));
    expect(checkout).toBe(2);
  });

  it("R8.6 steps in order, ending with the publish step and nothing after it", () => {
    const all = steps();
    const order = [
      "refs/heads/main",
      'test -n "$NODE_AUTH_TOKEN"',
      "actions/checkout@v5",
      "persist-credentials: false",
      "pnpm/action-setup@v4",
      "actions/setup-node@v5",
      "pnpm install --frozen-lockfile",
      "pnpm typecheck",
      "pnpm test",
      "pnpm secret-scan",
      "pnpm mcp:build",
      "pnpm pack-check",
      "npm publish --provenance --access public",
    ];
    let at = -1;
    for (const s of order) {
      const i = code.indexOf(s, at + 1);
      expect(i, s).toBeGreaterThan(at);
      at = i;
    }
    const last = all.at(-1)!;
    expect(last).toContain("npm publish --provenance --access public");
    expect(last).toMatch(/working-directory: packages\/lychgate-mcp/);
    expect(code).toMatch(/node-version:\s*24\b/);
    expect(code).toMatch(/registry-url: https:\/\/registry\.npmjs\.org/);
    expect(code.match(/npm publish/g)).toHaveLength(1);
  });

  it("R8.7 no inputs expression and no other expression in a run line", () => {
    for (const l of runLines) expect(l, l).not.toContain("${{");
    expect(code).not.toContain("${{ inputs.");
    const expressions = [...code.matchAll(/\$\{\{\s*([^}]*?)\s*\}\}/g)].map((m) => m[1]);
    for (const e of expressions) expect(e).toMatch(/^(secrets\.NPM_TOKEN|github\.ref)$/);
    // multi-line run bodies too
    const blocks = [...code.matchAll(/^\s*(?:-\s*)?run:\s*\|\n((?:\s{10,}.*\n?)*)/gm)].map((m) => m[1]);
    for (const b of blocks) expect(b).not.toContain("${{");
  });

  it("R8.8 15 minutes at most, actions on the same majors as ci.yml", () => {
    const t = Number(code.match(/timeout-minutes: (\d+)/)?.[1]);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThanOrEqual(15);
    const ci = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
    const uses = (text: string) => [...text.matchAll(/uses: (\S+@v\d+)/g)].map((m) => m[1]);
    const ciUses = new Set(uses(ci));
    for (const u of uses(code)) expect(ciUses.has(u), u).toBe(true);
  });

  it("R8.9 starts with a comment: publishes to npm, owner only, never run in this milestone", () => {
    expect(lines[0]!.startsWith("#")).toBe(true);
    const header = lines.slice(0, 4).filter((l) => l.startsWith("#")).join(" ").toLowerCase();
    expect(header).toContain("npm");
    expect(header).toContain("owner");
    expect(header).toContain("never run");
  });

  it("R8.10 no gh call, tag or push, and provenance and public access are set", () => {
    for (const bad of ["gh ", "git tag", "git push", "gh workflow", "api.github.com", "npm login", "npm unpublish"]) {
      expect(code.includes(bad), bad).toBe(false);
    }
    expect(code).toContain("--provenance");
    expect(code).toContain("--access public");
  });
});
