import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const DOC = path.join(root, "docs/TESTING.md");
const doc = existsSync(DOC) ? readFileSync(DOC, "utf8") : "";
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };

const HEADINGS = [
  "Before you start",
  "1. The lost web preset",
  "2. Paste Markdown",
  "3. Scan demir-sama/lychgate",
  "4. The séance and a living replacement",
  "5. Open a pull request without a token",
  "6. The GitHub Action",
  "7. The MCP tools",
  "8. Keyboard",
  "9. Daylight and sound",
  "10. A phone-sized window",
  "11. Resurrect a readable copy",
  "12. The Graveyard Lens",
  "Checks that need the owner",
];

describe("docs/TESTING.md (R8.1)", () => {
  it("exists", () => {
    expect(existsSync(DOC)).toBe(true);
  });
  it("has the headings in order", () => {
    const found = [...doc.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1]);
    expect(found).toEqual(HEADINGS);
  });
});

describe("content copied from the product (R8.2, R8.3)", () => {
  it("names the four preset links from lib/presets.ts", () => {
    const presets = readFileSync(path.join(root, "lib/presets.ts"), "utf8");
    for (const u of ["https://vine.co/", "https://plus.google.com/", "https://www.google.com/reader/", "http://www.geocities.com/SiliconValley/Lakes/"]) {
      expect(presets).toContain(u);
      expect(doc).toContain(u);
    }
    expect(doc).toMatch(/live web changes/i);
  });
  it("quotes the no-token sentence of FixPanel.tsx", () => {
    const panel = readFileSync(path.join(root, "components/graveyard/FixPanel.tsx"), "utf8");
    const sentence = "Without a token, the downloads and the PR description stay as they are.";
    expect(panel).toContain(sentence);
    expect(doc).toContain(sentence);
    expect(doc).toContain("The token passes through the Lychgate server for this one request and is not stored.");
  });
  it("lists the keys the Scanner binds", () => {
    // core-rebuild task 8: the key handler moved to useGraveKeys.ts.
    const scanner = readFileSync(path.join(root, "components/Scanner.tsx"), "utf8") + readFileSync(path.join(root, "components/graveyard/useGraveKeys.ts"), "utf8");
    expect(scanner).toContain('e.key === "s"');
    for (const k of ["/", "j", "k", "Enter", "s", "Esc"]) expect(doc).toContain(`\`${k}\``);
  });
});

describe("links and commands (R8.4)", () => {
  it("every https:// link is a well-formed URL with a dotted host", () => {
    const urls = [...doc.matchAll(/https:\/\/[^\s)>\]`"']+/g)].map((m) => m[0].replace(/[.,;]+$/, ""));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) {
      const parsed = new URL(u);
      expect(parsed.protocol).toBe("https:");
      expect(parsed.hostname).toContain(".");
    }
  });
  it("every pnpm command names a script in package.json", () => {
    const cmds = [...doc.matchAll(/`pnpm\s+([^`]+)`/g)].map((m) => m[1].trim());
    expect(cmds.length).toBeGreaterThan(0);
    for (const c of cmds) {
      const words = c.split(/\s+/);
      const name = words[0] === "run" ? words[1] : words[0];
      if (["install", "dlx", "exec"].includes(name)) continue;
      expect(pkg.scripts, `pnpm ${c}`).toHaveProperty(name);
    }
  });
});

describe("dogfood workflow (R8.6)", () => {
  it("excludes docs/TESTING.md", () => {
    const yml = readFileSync(path.join(root, ".github/workflows/lychgate.yml"), "utf8");
    expect(yml).toMatch(/^\s*!docs\/TESTING\.md\s*$/m);
    expect(yml).toMatch(/^\s*!docs\/kiro-runs\/\*\*\s*$/m);
  });
});
