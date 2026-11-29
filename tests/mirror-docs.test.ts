import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const readme = read("README.md");
const usage = read("KIRO_USAGE.md");
const testing = read("docs/TESTING.md");
const section = usage.split(/^## Milestone 6: resurrection.*$/m)[1]?.split(/^## /m)[0] ?? "";

describe("README (R9.5, R10.4)", () => {
  const status = readme.split(/^## What works today.*$/m)[1]?.split(/^## /m)[0] ?? "";
  it("lists Resurrection in the status list and says six tools", () => {
    expect(status).toMatch(/Resurrect/i);
    expect(status).toMatch(/six tools/i);
    expect(status).toContain("resurrect_page");
    expect(readme).not.toMatch(/five tools/i);
  });
  const para = readme.split(/^## Resurrect a readable copy\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  it("has a Resurrect a readable copy section", () => {
    expect(para.length).toBeGreaterThan(0);
  });
  it.each([
    ["what is dropped", /scripts?,? .*(forms?|navigation)|drops?/i],
    ["nothing is stored", /nothing is stored/i],
    ["Markdown and HTML downloads", /Markdown and HTML/i],
    ["noindex", /noindex/i],
    ["legacy encodings", /legacy (character )?encodings?/i],
    ["Fix it does not offer it", /Fix it does not offer/i],
  ])("says %s", (_n, re) => {
    expect(para).toMatch(re);
  });
});

describe("MCP files say six tools (R9.5)", () => {
  it("mcp.json comment and package README", () => {
    expect(read(".kiro/settings/mcp.json")).toContain("resurrect_page");
    const pkg = read("packages/lychgate-mcp/README.md");
    expect(pkg).toContain("resurrect_page");
    expect(pkg).not.toMatch(/five tools/i);
  });
});

describe("docs/TESTING.md (R10.4)", () => {
  const s = testing.split(/^## 11\. Resurrect a readable copy\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  it("has a numbered section on the copy", () => {
    expect(s.length).toBeGreaterThan(0);
    expect(s).toMatch(/Resurrect a readable copy/);
    expect(s).toMatch(/banner/i);
    expect(s).toMatch(/Markdown/);
    expect(s).toMatch(/HTML/);
    expect(s).toMatch(/no snapshot/i);
  });
  it("lists resurrect_page among the MCP tools", () => {
    expect(testing).toContain("`resurrect_page`");
  });
});

describe("KIRO_USAGE.md milestone 6 (R10.2)", () => {
  it("has the three headings", () => {
    expect(section).toMatch(/^### What Kiro wrote$/m);
    expect(section).toMatch(/^### Reviewed and changed outside Kiro$/m);
    expect(section).toMatch(/^### Still not built in Kiro$/m);
  });
  it("names every task 1 to 6 and the owner-side line", () => {
    for (let i = 1; i <= 6; i++) expect(section, `task ${i}`).toMatch(new RegExp(`\`resurrection\` task ${i} `));
    expect(section).toMatch(/owner's assistant/);
    expect(section).toMatch(/None recorded yet/);
    expect(section).toMatch(/haunted UI/);
  });
  it("every transcript it names exists", () => {
    const cited = [...section.matchAll(/docs\/kiro-runs\/([\w.-]+\.(?:log|md))/g)].map((m) => m[1]!);
    expect(cited.length).toBeGreaterThan(0);
    for (const name of cited) expect(existsSync(path.join(root, "docs/kiro-runs", name)), name).toBe(true);
    expect(readdirSync(path.join(root, "docs/kiro-runs")).some((n) => /resurrection-5\.log$/.test(n))).toBe(true);
  });
});

describe("every resurrection task is ticked (R10.4)", () => {
  it("ticks tasks 1 to 6", () => {
    const tasks = read(".kiro/specs/resurrection/tasks.md");
    for (let i = 1; i <= 6; i++) expect(tasks, `task ${i}`).toMatch(new RegExp(`^- \\[x\\] ${i}\\. `, "m"));
    expect(tasks).not.toMatch(/^- \[ \] /m);
  });
});
