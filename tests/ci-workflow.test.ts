import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const yml = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
const lines = yml.split("\n");
const code = lines.filter((l) => !l.trim().startsWith("#"));

describe("CI workflow (R6)", () => {
  it("runs on pull_request and on push to main (R6.1)", () => {
    expect(yml).toMatch(/^on:/m);
    expect(yml).toMatch(/^\s+pull_request:/m);
    expect(yml).toMatch(/^\s+push:\s*\n\s+branches:\s*\[\s*main\s*\]/m);
  });

  it("has only contents: read, no pull_request_target, no secrets (R6.2)", () => {
    expect(yml).toMatch(/^permissions:\s*\n\s+contents: read\s*$/m);
    const block = yml.match(/^permissions:\s*\n((?:[ \t]+.*\n?)*)/m)?.[1] ?? "";
    const entries = block.split("\n").filter((l) => l.trim());
    expect(entries).toHaveLength(1);
    expect(yml).not.toMatch(/pull_request_target/);
    expect(yml).not.toMatch(/secrets\./);
    expect(yml).not.toMatch(/^[ \t]+permissions:/m);
  });

  it("runs the six commands in order after the install (R6.3)", () => {
    const runs = code
      .map((l) => l.match(/^\s*-\s*run:\s*(.+?)\s*$/)?.[1])
      .filter((v): v is string => Boolean(v));
    expect(runs).toEqual([
      "pnpm install --frozen-lockfile",
      "pnpm typecheck",
      "pnpm test",
      "pnpm extension:build",
      "pnpm secret-scan",
      "pnpm build",
    ]);
  });

  it("sets up pnpm 10 and Node 24 before the install (R6.3)", () => {
    const pnpmAt = yml.search(/pnpm\/action-setup@/);
    const nodeAt = yml.search(/actions\/setup-node@/);
    const installAt = yml.indexOf("pnpm install --frozen-lockfile");
    expect(pnpmAt).toBeGreaterThan(-1);
    expect(nodeAt).toBeGreaterThan(pnpmAt);
    expect(installAt).toBeGreaterThan(nodeAt);
    // pnpm/action-setup rejects a `version:` that differs from `packageManager`,
    // so pnpm 10 is pinned there and the action reads it (design R6).
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    const explicit = yml.match(/^\s+version:\s*(\d+)/m)?.[1];
    if (explicit) expect(explicit).toBe("10");
    else expect(pkg.packageManager).toMatch(/^pnpm@10\./);
    expect(yml).toMatch(/node-version:\s*24\b/);
  });

  it("never sets DATABASE_URL anywhere (R6.4)", () => {
    expect(yml).not.toMatch(/DATABASE_URL/);
    expect(yml).not.toMatch(/^[ \t]*env:/m);
  });

  it("pins actions by major version, sets a timeout, drops credentials (R6.5)", () => {
    const uses = code
      .map((l) => l.match(/^\s*-?\s*uses:\s*(\S+)/)?.[1])
      .filter((v): v is string => Boolean(v));
    expect(uses.length).toBeGreaterThanOrEqual(3);
    for (const u of uses) expect(u).toMatch(/^[\w.-]+\/[\w.-]+@v\d+$/);
    expect(yml).toMatch(/timeout-minutes:\s*\d+/);
    expect(yml).toMatch(/actions\/checkout@v\d+\s*\n\s+with:\s*\{?\s*persist-credentials: false/);
  });
});
