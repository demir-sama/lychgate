import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DOC = "docs/PUBLISHING.md";
const doc = existsSync(path.join(root, DOC)) ? read(DOC) : "";
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
const usage = read("KIRO_USAGE.md");
const tasks = read(".kiro/specs/publish-prep/tasks.md");

const HEADINGS = ["Before you start", "Publish the GitHub Action", "Publish the MCP server to npm", "Publish the Graveyard Lens", "After publishing", "Undo"];

function section(name: string): string {
  const parts = doc.split(/^## /m).slice(1);
  return parts.find((p) => p.startsWith(name + "\n")) ?? "";
}

describe("docs/PUBLISHING.md (R9.1)", () => {
  it("exists and has the headings in order", () => {
    expect(existsSync(path.join(root, DOC))).toBe(true);
    expect([...doc.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1])).toEqual(HEADINGS);
  });
});

describe("commands, paths and links (R9.2, R9.7)", () => {
  it("R9.2 Before you start lists each check, and each pnpm command is a script", () => {
    const s = section("Before you start");
    for (const c of ["pnpm typecheck", "pnpm test", "pnpm secret-scan", "pnpm action:build", "git status", "pnpm mcp:build", "pnpm pack-check", "npm view lychgate-mcp"]) {
      expect(s, c).toContain(c);
    }
    expect(s).toMatch(/Marketplace/);
  });
  it("R9.7 every pnpm command is a script in package.json", () => {
    const cmds = [...doc.matchAll(/\bpnpm ([a-z][\w:-]*)/g)].map((m) => m[1]!);
    expect(cmds.length).toBeGreaterThan(0);
    for (const c of cmds) expect(pkg.scripts[c] ?? (["install"].includes(c) ? "ok" : undefined), c).toBeDefined();
  });
  it("R9.7 every named workflow and path exists", () => {
    const named = [...doc.matchAll(/(?<![\w/.-])((?:\.github\/workflows|docs|scripts|packages|action|extension)\/[\w./-]*[\w])/g)].map((m) => m[1]!);
    expect(named.length).toBeGreaterThan(3);
    // Build outputs (dist folders) are not tracked, so a fresh checkout does not have them.
    for (const p of named.filter((n) => !/(^|\/)dist(\/|$)/.test(n))) expect(existsSync(path.join(root, p)), p).toBe(true);
    for (const w of ["release.yml", "publish-mcp.yml"]) expect(doc).toContain(w);
  });
  it("R9.7 every https link is well formed", () => {
    for (const m of doc.matchAll(/https:\/\/[^\s)>\]`"']+/g)) {
      const u = m[0].replace(/[.,;:]+$/, "");
      expect(() => new URL(u), u).not.toThrow();
      expect(new URL(u).hostname).toMatch(/\./);
    }
  });
  it("R9.7 no token-looking text and no instruction to put a token in a file", () => {
    expect(doc).not.toMatch(/npm_[A-Za-z0-9]{20,}/);
    expect(doc).not.toMatch(/gh[pousr]_[A-Za-z0-9]{20,}/);
    expect(doc).not.toMatch(/\/\/registry\.npmjs\.org\/:_authToken/);
    const withoutNever = doc.replace(/Never [^.\n]*\./g, "");
    expect(withoutNever).not.toMatch(/(write|put|paste|add|save)[^.\n]{0,40}token[^.\n]{0,40}\b(in|into|to) (a|the) (file|\.npmrc|repository)/i);
    expect(doc).toMatch(/never (put|write|commit)[^.\n]*token[^.\n]*file/i);
  });
});

describe("Action steps (R9.3)", () => {
  const s = section("Publish the GitHub Action");
  it("gives the manual steps and marks owner steps", () => {
    for (const w of ["Release check", "tag", "draft", "Publish this Action to the GitHub Marketplace", "Developer Agreement", "primary category", "Code quality", "Continuous integration", "public repository", "action.yml"]) {
      expect(s.toLowerCase(), w).toContain(w.toLowerCase());
    }
    expect((s.match(/Owner step/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(s).toMatch(/root `?README\.md/);
  });
});

describe("npm steps (R9.4, R5.7)", () => {
  const s = section("Publish the MCP server to npm");
  it("gives the token, environment, secret, run and verification steps", () => {
    for (const w of ["granular", "npm-publish", "required reviewer", "NPM_TOKEN", "confirm", "publish", "main", "npm view", "npm audit signatures", "npx -y lychgate-mcp"]) {
      expect(s, w).toContain(w);
    }
    expect(s).toContain("environment secret, not repository secret");
    expect(s).toMatch(/Owner step/);
  });
  it("lists the three edits for the scoped fallback", () => {
    expect(s).toContain("@demir-sama/lychgate-mcp");
    expect(s).toMatch(/package `name`/);
    expect(s).toMatch(/README/);
    expect(s).toMatch(/test constant/);
  });
});

describe("Graveyard Lens steps (store-prep R3.4)", () => {
  const s = section("Publish the Graveyard Lens");
  it("covers Chrome, Edge and Firefox, marks owner steps, and says nothing was submitted", () => {
    expect(s.length).toBeGreaterThan(0);
    for (const w of ["Chrome Web Store", "$5", "Edge Add-ons", "Firefox", "AMO", "pnpm extension:build", "pnpm extension:build:firefox", "extension/store-listing.md", "/privacy", "web-ext lint"]) {
      expect(s, w).toContain(w);
    }
    expect((s.match(/Owner step/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(s).toMatch(/nothing (has been|was) submitted/i);
    expect(s).toMatch(/source code[^.\n]*not needed|not needed[^.\n]*source code/i);
    expect(s.toLowerCase()).toContain("undo");
  });
});

describe("name checks (R9.5)", () => {
  it("records both npm view results and the Marketplace search with dates and unverified", () => {
    expect(doc).toMatch(/npm view lychgate-mcp[^\n]*29 Nov 2026[^\n]*E404|29 Nov 2026[^\n]*npm view lychgate-mcp[^\n]*E404/);
    expect(doc).toMatch(/npm view @demir-sama\/lychgate-mcp[^\n]*E404|29 Nov 2026[^\n]*@demir-sama\/lychgate-mcp[^\n]*E404/);
    expect(doc).toMatch(/Marketplace[^\n]*unverified|unverified[^\n]*Marketplace/);
    expect(doc).toMatch(/not a reservation/i);
  });
});

describe("Undo (R9.6)", () => {
  it("says what can and cannot be undone", () => {
    const s = section("Undo");
    for (const w of ["npm unpublish", "72 hours", "deprecate", "delete the release", "tag", "name", "version number"]) {
      expect(s.toLowerCase(), w).toContain(w.toLowerCase());
    }
  });
});

describe("dogfood exclusion (R9.8)", () => {
  it("excludes the file only if it has a placeholder address on purpose", () => {
    const wf = read(".github/workflows/lychgate.yml");
    const excluded = /^\s*!docs\/PUBLISHING\.md\s*$/m.test(wf);
    const placeholder = /(example\.(com|org)|owner\/repo|your-name|<[a-z-]+>)/i.test(doc.replace(/<ref>/g, ""));
    expect(excluded).toBe(placeholder);
  });
});

describe("README links (R5.7, R9)", () => {
  it("the root README and the package README link docs/PUBLISHING.md", () => {
    expect(read("README.md")).toContain("docs/PUBLISHING.md");
    expect(read("packages/lychgate-mcp/README.md")).toMatch(/docs\/PUBLISHING\.md/);
  });
});

describe("KIRO_USAGE.md publish-prep section (R10.2, R10.3)", () => {
  const start = usage.indexOf("## Milestone 6: publish-prep (29 Nov 2026)");
  const rest = usage.slice(start + 10);
  const end = rest.search(/^## /m);
  const sec = start < 0 ? "" : usage.slice(start, end < 0 ? undefined : start + 10 + end);
  it("has the three headings in order", () => {
    expect(start).toBeGreaterThan(-1);
    const h = [...sec.matchAll(/^### (.+)$/gm)].map((m) => m[1]);
    expect(h.slice(0, 3)).toEqual(["What Kiro wrote", "Reviewed and changed outside Kiro", "Still not built in Kiro"]);
  });
  it("has one line per task and says nothing was published", () => {
    for (const n of [1, 2, 3]) expect(sec).toContain(`\`publish-prep\` task ${n}`);
    expect(sec).toMatch(/Nothing was published/i);
    expect(sec).toMatch(/neither (new )?workflow was run|neither the release workflow nor any other was run|no workflow was run/i);
    expect(sec).toContain("scripts/kiro/run-task.sh publish-prep 3");
  });
  it("lists the open owner steps and leaves the review line for the owner", () => {
    expect(sec).toContain("None recorded yet. The owner replaces this line after reviewing the milestone.");
    for (const w of ["npm token", "npm-publish", "tag", "release", "Marketplace"]) expect(sec.toLowerCase(), w).toContain(w.toLowerCase());
  });
  it("the transcript count in both scorecards matches the files on disk", () => {
    const n = readdirSync(path.join(root, "docs/kiro-runs")).filter((f) => /\.(log|md)$/.test(f)).length;
    for (const text of [usage, read("README.md")]) {
      const m = text.match(/\| Transcripts \|[^|]*\| (\d+) files/);
      expect(Number(m?.[1])).toBe(n);
    }
  });
});

describe("task lines (R10)", () => {
  it("tasks 1 to 3 are ticked", () => {
    for (const n of [1, 2, 3]) expect(tasks).toMatch(new RegExp(`^- \\[x\\] ${n}\\. `, "m"));
  });
});
