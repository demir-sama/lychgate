import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = path.resolve(import.meta.dirname, "..", ".kiro/specs/crew-gravekeeper");
const read = (f: string) => readFileSync(path.join(dir, f), "utf8");

describe("crew-gravekeeper spec documents (R7)", () => {
  it("has requirements, design and tasks (R7.1)", () => {
    for (const f of ["requirements.md", "design.md", "tasks.md"]) {
      expect(existsSync(path.join(dir, f)), f).toBe(true);
    }
  });

  it("no longer says requirements only (R7.5)", () => {
    const req = read("requirements.md");
    expect(req).not.toMatch(/Status: requirements only/);
    expect(req).toMatch(/^Status: .*built and verified.*design\.md.*tasks\.md/m);
    expect(req).toMatch(/## R1 Crew app/);
    expect(req).toMatch(/R2\.2 The app shall never open pull requests/);
  });

  it("design covers the parts named in R7.2", () => {
    const design = read("design.md");
    for (const part of [
      "app.json",
      "agents/gravekeeper.json",
      "walk-the-graveyard",
      "scripts/walk.mjs",
      "scripts/walk_cron.py",
      "backend/server.mjs",
      "ui/",
      "data/walks.json",
      "watchlist.json",
      "test/",
    ]) {
      expect(design, part).toContain(part);
    }
  });

  it("tasks says these were built earlier, outside this change (R7.4)", () => {
    const tasks = read("tasks.md");
    const header = tasks.split(/^- \[/m)[0];
    expect(header).toMatch(/built earlier/i);
    expect(header).toMatch(/Kiro CLI/);
    expect(header).toMatch(/demir-sama\/gravekeeper/);
    expect(header).toMatch(/docs\/kiro-runs/);
    expect(header).toMatch(/only writes the missing spec documents/i);
  });

  it("every task line is ticked or carries an Owner note (R7.3, R7.6)", () => {
    const lines = read("tasks.md")
      .split("\n")
      .filter((l) => /^- \[[ xX]\]/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(/^- \[x\]/.test(l) || l.includes("Owner note:"), l).toBe(true);
      if (l.includes("Owner note:")) expect(l).toMatch(/^- \[ \]/);
    }
  });
});
