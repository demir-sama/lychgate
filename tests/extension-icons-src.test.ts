import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { drawIcon, iconsSource, SIZES } from "../scripts/make-extension-icons.mjs";
import { ensureIcons, collectFiles } from "../scripts/extension-build.mjs";

const src = JSON.parse(readFileSync("extension/icons-src.json", "utf8")) as Record<string, string>;
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe("extension/icons-src.json (text source of the icons)", () => {
  it("holds exactly the four sizes as base64 text", () => {
    expect(Object.keys(src).sort()).toEqual(["128", "16", "32", "48"]);
    for (const v of Object.values(src)) expect(v).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });
  it("decodes to PNGs with the declared width and height", () => {
    for (const size of SIZES) {
      const buf = Buffer.from(src[String(size)], "base64");
      expect([...buf.subarray(0, 8)]).toEqual(SIG);
      expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
      expect(buf.readUInt32BE(16)).toBe(size);
      expect(buf.readUInt32BE(20)).toBe(size);
    }
  });
  it("equals what make-extension-icons.mjs draws", () => {
    expect(iconsSource()).toEqual(src);
    for (const size of SIZES) expect(Buffer.from(src[String(size)], "base64").equals(drawIcon(size))).toBe(true);
  });
});

describe("ensureIcons", () => {
  it("writes the PNGs from the text source and leaves identical files alone", () => {
    ensureIcons();
    for (const size of SIZES) {
      const f = `extension/icons/icon-${size}.png`;
      expect(existsSync(f)).toBe(true);
      expect(readFileSync(f).equals(Buffer.from(src[String(size)], "base64"))).toBe(true);
    }
    expect(collectFiles().map((f) => f.name)).toEqual(expect.arrayContaining(SIZES.map((s) => `icons/icon-${s}.png`)));
  });
  it("the icons and the zip are neither tracked nor left unignored by git", () => {
    const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "extension"], { encoding: "utf8" }).split("\n");
    expect(tracked.filter((n) => n.endsWith(".png") || n.startsWith("extension/dist/"))).toEqual([]);
    expect(tracked).toContain("extension/icons-src.json");
  });
  it("is ignored by git", () => {
    const out = execFileSync("git", ["check-ignore", "extension/icons/icon-16.png", "extension/dist/lychgate-lens-0.1.0.zip"], { encoding: "utf8" });
    expect(out.trim().split("\n")).toHaveLength(2);
  });
});

describe("CI and docs say where the zip comes from", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  it("ci.yml builds the zip after pnpm test and uploads it as an artifact", () => {
    const test = ci.indexOf("run: pnpm test");
    const build = ci.indexOf("run: pnpm extension:build");
    const up = ci.indexOf("actions/upload-artifact@v");
    expect(test).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(test);
    expect(up).toBeGreaterThan(build);
    expect(ci).toMatch(/path:\s*extension\/dist\/\*\.zip/);
  });
  it("extension/README.md, docs/TESTING.md and docs/PUBLISHING.md name the CI artifact", () => {
    for (const f of ["extension/README.md", "docs/TESTING.md", "docs/PUBLISHING.md"]) {
      const t = readFileSync(f, "utf8");
      expect(t, f).toMatch(/CI artifact/);
      expect(t, f).toMatch(/icons-src\.json|pnpm extension:build/);
    }
  });
});

describe("a fresh checkout", () => {
  it("pnpm extension:build recreates the icons and the zip from text alone", () => {
    for (const size of SIZES) rmSync(`extension/icons/icon-${size}.png`, { force: true });
    rmSync("extension/dist", { recursive: true, force: true });
    execFileSync("node", ["scripts/extension-build.mjs"], { encoding: "utf8" });
    for (const size of SIZES) expect(existsSync(`extension/icons/icon-${size}.png`)).toBe(true);
    expect(existsSync("extension/dist/lychgate-lens-0.1.0.zip")).toBe(true);
  });
});
