import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const pkgDir = path.join(root, "packages/lychgate-mcp");
const read = (p: string) => readFileSync(path.join(pkgDir, p), "utf8");

describe("lychgate-mcp package (R1.2, R1.3)", () => {
  const pkg = () => JSON.parse(read("package.json")) as Record<string, any>;

  it("is a publishable MIT package with a bin entry", () => {
    const p = pkg();
    expect(p.name).toBe("lychgate-mcp");
    expect(p.license).toBe("MIT");
    expect(p.private).not.toBe(true);
    expect(p.bin).toEqual({ "lychgate-mcp": "dist/index.js" });
    expect(p.files).toContain("dist");
    expect(p.author).toMatch(/demir-sama/);
  });

  it("README shows the Kiro mcp.json snippet", () => {
    const readme = read("README.md");
    expect(readme).toContain("mcpServers");
    expect(readme).toContain("lychgate");
    expect(readme).toContain("dist/index.js");
    expect(readme).toContain(".kiro/settings/mcp.json");
  });

  it("root package.json depends on the SDK and has mcp:build", () => {
    const rootPkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    expect(rootPkg.scripts["mcp:build"]).toBeTruthy();
    expect({ ...rootPkg.dependencies, ...rootPkg.devDependencies }["@modelcontextprotocol/sdk"]).toBeTruthy();
  });

  it("pnpm mcp:build writes a single runnable dist/index.js (R1.2)", () => {
    const r = spawnSync("pnpm", ["-s", "mcp:build"], { cwd: root, encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    const out = path.join(pkgDir, "dist/index.js");
    expect(existsSync(out)).toBe(true);
    expect(readFileSync(out, "utf8").startsWith("#!/usr/bin/env node")).toBe(true);
    const syntax = spawnSync("node", ["--check", out], { encoding: "utf8" });
    expect(syntax.status, syntax.stderr).toBe(0);
  }, 60_000);

  it("the server identifies itself as lychgate with the package version (R1.1)", () => {
    expect(read("src/server.ts")).toMatch(/name:\s*"lychgate",\s*version:\s*pkg\.version/);
    expect(read("src/index.ts")).toContain("StdioServerTransport");
  });
});

describe("lychgate-mcp package metadata for publishing (R5)", () => {
  const p = () => JSON.parse(read("package.json")) as Record<string, any>;

  it("has the exact identity, files and engines (R5.1 to R5.3)", () => {
    const m = p();
    expect(m.name).toBe("lychgate-mcp");
    expect(m.version).toBe("0.1.0");
    expect(m.type).toBe("module");
    expect(m.license).toBe("MIT");
    expect(m.bin).toEqual({ "lychgate-mcp": "dist/index.js" });
    expect(m.files).toEqual(["dist", "README.md", "LICENSE"]);
    expect(m.engines).toEqual({ node: ">=20" });
    expect(m.repository).toEqual({
      type: "git",
      url: "git+https://github.com/demir-sama/lychgate.git",
      directory: "packages/lychgate-mcp",
    });
    expect(m.homepage).toBe("https://github.com/demir-sama/lychgate/tree/main/packages/lychgate-mcp#readme");
    expect(m.bugs).toEqual({ url: "https://github.com/demir-sama/lychgate/issues" });
  });

  it("has keywords and publishConfig (R5.4, R5.5)", () => {
    const m = p();
    for (const k of ["mcp", "model-context-protocol", "kiro", "links", "wayback", "dead-links"]) {
      expect(m.keywords).toContain(k);
    }
    expect(m.publishConfig).toEqual({ access: "public", provenance: true });
  });

  it("has no lifecycle scripts, no dependencies (the bundle is self-contained) and is not private (R5.6)", () => {
    const m = p();
    for (const s of ["prepublish", "prepublishOnly", "postinstall", "preinstall", "install", "prepare"]) {
      expect(m.scripts?.[s], s).toBeUndefined();
    }
    expect(m.dependencies).toBeUndefined();
    expect(m.private).not.toBe(true);
  });
});


describe("mcp-build writes atomically", () => {
  it("builds to a private temp file and renames it over dist/index.js", () => {
    const src = readFileSync(path.join(root, "scripts/mcp-build.mjs"), "utf8");
    expect(src).toMatch(/renameSync\(tmp, out\)/);
    expect(src).toMatch(/outfile: tmp/);
    expect(src).toContain("process.pid");
  });
});
