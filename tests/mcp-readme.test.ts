import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const pkgDir = path.join(root, "packages/lychgate-mcp");
const read = (p: string) => readFileSync(path.join(pkgDir, p), "utf8");
const readme = () => read("README.md");

describe("lychgate-mcp package README and LICENSE (R6)", () => {
  it("LICENSE is byte-equal to the root LICENSE (R6.1)", () => {
    const a = readFileSync(path.join(pkgDir, "LICENSE"));
    const b = readFileSync(path.join(root, "LICENSE"));
    expect(a.equals(b)).toBe(true);
    expect(a.toString("utf8")).toContain("Copyright (c) 2026 Demir (demir-sama)");
  });

  it("shows the npx snippet before the build-from-checkout snippet (R6.2)", () => {
    const r = readme();
    const npx = r.indexOf('"command": "npx"');
    const node = r.indexOf('"command": "node"');
    expect(npx).toBeGreaterThan(-1);
    expect(r).toMatch(/"args":\s*\["-y",\s*"lychgate-mcp"\]/);
    expect(node).toBeGreaterThan(npx);
    expect(r).toMatch(/^## .*(checkout|source|build)/im);
  });

  it("lists exactly the tools the server registers (R6.3)", () => {
    const registered = [...read("src/server.ts").matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(registered.length).toBeGreaterThanOrEqual(5);
    const section = readme().split(/^## Tools/m)[1]?.split(/^## /m)[0] ?? "";
    expect(section, "README needs a '## Tools' section").not.toBe("");
    const listed = [...section.matchAll(/^- `([a-z_]+)`/gm)].map((m) => m[1]);
    expect(listed.sort()).toEqual([...registered].sort());
    for (const line of section.split("\n").filter((l) => l.startsWith("- `"))) {
      expect(line.length).toBeGreaterThan(20);
    }
  });

  it("has a Security section whose statements match the code (R6.4, R6.5)", () => {
    const sec = readme().split(/^## Security/m)[1]?.split(/^## /m)[0] ?? "";
    expect(sec).not.toBe("");
    for (const re of [/read-only/i, /SSRF|public hosts/i, /DNS/i, /\b300\b/, /\b120 ?s\b/, /no telemetry/i, /no token/i, /working directory/i]) {
      expect(sec).toMatch(re);
    }
    const tools = read("src/tools.ts");
    expect(tools).toMatch(/SCAN_BUDGET_MS\s*=\s*120_000/);
    expect(tools).toContain("first 300");
    const src = ["src/tools.ts", "src/server.ts", "src/index.ts"].map(read).join("\n");
    const envReads = [...src.matchAll(/process\.env\.([A-Z_]+)|process\.env\[["']([A-Z_]+)["']\]/g)].map((m) => m[1] ?? m[2]);
    expect(envReads.filter((n) => n !== "LYCHGATE_DEV_ALLOW_FAKE_IP")).toEqual([]);
    expect(src).not.toMatch(/from\s+["'](@?[^"']*(telemetry|analytics|sentry|posthog|segment)[^"']*)["']/i);
    expect(src).not.toMatch(/writeFile|appendFile|createWriteStream/);
  });

  it("drops the repo-only sentence (R6.6)", () => {
    expect(readme()).not.toContain("The remaining work is listed in");
    expect(readme()).not.toContain(".kiro/specs/mcp-server/tasks.md");
  });
});
