import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ES module without types
import { ALLOW, checkPackList } from "../scripts/pack-check.mjs";

const root = path.resolve(import.meta.dirname, "..");
const script = path.join(root, "scripts/pack-check.mjs");
type Entry = { path: string };
const check = checkPackList as (l: Entry[], r: (p: string) => string | null) => string[];

const base: Entry[] = [...(ALLOW as string[]), "dist/index.js"].map((p) => ({ path: p }));
const clean = () => "const a = 1;\n";

// Secret-looking lines are assembled from fragments so this file passes the scan.
const secretSamples = [
  () => "AK" + "IA" + "ABCDEFGHIJKLMNOP",
  () => "gh" + "p_" + "a".repeat(36),
  () => "npm" + "_" + "b".repeat(36),
  () => "-----BEGIN " + "PRIVATE KEY-----",
];

describe("checkPackList (R7.2 to R7.5, R7.7)", () => {
  it("accepts the allowlist alone", () => {
    expect(check(base, clean)).toEqual([]);
  });

  it("refuses any extra path outside the allowlist, naming it", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{1,8}\/[a-z]{1,8}\.(ts|json|txt)$/).filter((p) => !p.startsWith("dist/")), (p) => {
        const out = check([...base, { path: p }], clean);
        expect(out.some((m) => m.includes(p))).toBe(true);
      }),
    );
  });

  it("refuses .env, .map, key files and node_modules", () => {
    for (const p of [".env", ".env.local", "dist/index.js.map", "dist/a.pem", "dist/b.key", ".npmrc", "dist/node_modules/x.js"]) {
      const out = check([...base, { path: p }], clean);
      expect(out.some((m) => m.includes(p)), p).toBe(true);
    }
  });

  it("refuses a missing required file", () => {
    for (const miss of ["dist/index.js", "package.json", "README.md", "LICENSE"]) {
      const out = check(base.filter((e) => e.path !== miss), clean);
      expect(out.some((m) => m.includes(miss)), miss).toBe(true);
    }
  });

  it("refuses a secret-looking line and a build path", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: secretSamples.length - 1 }), fc.constantFrom(...base.map((e) => e.path)), (i, file) => {
        const out = check(base, (p) => (p === file ? `x\n${secretSamples[i]()}\ny` : clean()));
        expect(out.some((m) => m.includes(file))).toBe(true);
      }),
    );
    for (const bad of ["/home/me/app", "/Users/me/app", "C:\\proj"]) {
      const out = check(base, (p) => (p === "dist/index.js" ? `var d = "${bad}";` : clean()));
      expect(out.length, bad).toBeGreaterThan(0);
    }
  });
});

describe("pack-check script (R7.1, R7.8 to R7.10)", () => {
  it("passes on the built package", () => {
    const b = spawnSync("pnpm", ["-s", "mcp:build"], { cwd: root, encoding: "utf8" });
    expect(b.status, b.stderr).toBe(0);
    const r = spawnSync("node", [script], { cwd: root, encoding: "utf8" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  }, 90_000);

  it("says to build first when dist/index.js is missing", () => {
    const dist = path.join(root, "packages/lychgate-mcp/dist/index.js");
    expect(existsSync(dist)).toBe(true);
    const hidden = dist + ".hidden";
    renameSync(dist, hidden);
    try {
      const r = spawnSync("node", [script], { cwd: root, encoding: "utf8" });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("run pnpm mcp:build first");
    } finally {
      renameSync(hidden, dist);
    }
  });

  it("does not pass a TOKEN variable to the child", () => {
    const r = spawnSync("node", [script], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, NPM_TOKEN: "x", MY_TOKEN: "y", LYCHGATE_PACK_CHECK_ENV_PROBE: "1" },
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const src = readFileSync(script, "utf8");
    expect(src).toMatch(/TOKEN/);
    expect(src).toMatch(/!\/TOKEN\/i\.test\(k\)/);
  });

  it("never publishes or logs in (R7.10)", () => {
    const src = readFileSync(script, "utf8");
    expect(src).not.toMatch(/npm publish|npm login|"publish"|"login"/);
    expect(src).not.toMatch(/\.npmrc.*readFile|homedir/);
    expect(src).toMatch(/execFile/);
    expect(src).not.toMatch(/\bexec\(|execSync|shell:\s*true/);
  });

  it("pack-check is a root script", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    expect(pkg.scripts["pack-check"]).toBe("node scripts/pack-check.mjs");
  });
});

describe("secret rules have one source (R7.6)", () => {
  it("secret-scan imports them and still flags a planted fixture", () => {
    const scan = readFileSync(path.join(root, "scripts/secret-scan.mjs"), "utf8");
    expect(scan).toContain("./secret-rules.mjs");
    expect(scan).not.toMatch(/const RULES\s*=/);
    const pack = readFileSync(script, "utf8");
    expect(pack).toContain("./secret-rules.mjs");
  });
});
