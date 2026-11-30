import fc from "fast-check";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fixPreview } from "@/lib/fix/panel";
import { planFix } from "@/lib/fix/plan";
import { basisOf, defaultChoice, preferredChoice, replacementMap } from "@/lib/patch/choice";
import { wayBackCount } from "@/lib/scan/wayback";
import type { LinkResult } from "@/lib/scan/types";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

const URL_ = "https://a.example/gone";
const DEAD = ["tombstone", "ghost", "zombie"] as const;
const base = (cls: LinkResult["cls"], extra: Partial<LinkResult> = {}): LinkResult => ({
  url: URL_,
  cls,
  confidence: 0.9,
  reasons: [],
  redirects: [],
  occurrences: [],
  ms: 1,
  ...extra,
});
const found = { url: "https://a.example/new", reason: "redirect" as const, confidence: 0.9 };

describe("downstream behaviour of onlyEpitaphs (R7.1, R7.2)", () => {
  it("preferredChoice and defaultChoice: keep without a replacement, replacement with one", () => {
    for (const cls of DEAD) {
      const r = base(cls, { onlyEpitaphs: true, citeDate: "2012-06-01" });
      expect(r.snapshot).toBeUndefined();
      expect(defaultChoice(r)).toBe("keep");
      expect(preferredChoice(r, null)).toBe("keep");
      expect(preferredChoice(r, undefined)).toBe("keep");
      expect(preferredChoice(r, found)).toBe("replacement");
    }
  });

  it("wayBackCount does not count it, and counts it once a replacement is found", () => {
    const r = base("ghost", { onlyEpitaphs: true });
    expect(wayBackCount([r], {})).toEqual({ broken: 1, dead: 1, drifted: 0, withWayBack: 0 });
    expect(wayBackCount([r], { [URL_]: found }).withWayBack).toBe(1);
  });

  it("the patch leaves its link alone: no map entry, empty fixPreview, planFix changes nothing", () => {
    const md = `See [it](${URL_}) now.\n`;
    for (const cls of DEAD) {
      const r = base(cls, { onlyEpitaphs: true });
      const map = replacementMap([r], { [URL_]: "snapshot" }, {});
      expect(map.size).toBe(0);
      const prev = fixPreview([{ path: "README.md", content: md }], map);
      expect(prev).toMatchObject({ replacements: [], paths: [], files: 0, links: 0 });
      const plan = planFix([{ path: "README.md", content: md }], prev.replacements);
      expect(plan.files).toEqual([]);
      expect(plan.links).toEqual([]);
    }
  });

  it("with a found replacement the link is moved, never to a snapshot", () => {
    const r = base("ghost", { onlyEpitaphs: true });
    const map = replacementMap([r], { [URL_]: "replacement" }, { [URL_]: found });
    expect(map.get(URL_)).toBe(found.url);
  });

  it("snapshot-after-cite still maps from beforeCite false, and before-cite from true", () => {
    const snap = (beforeCite: boolean) => ({ timestamp: "20161201000000", url: "https://web.archive.org/web/20161201000000/https://a.example/gone", beforeCite });
    expect(basisOf(base("ghost", { citeDate: "2012-06-01", snapshot: snap(false) }), "snapshot", undefined)).toBe("snapshot-after-cite");
    expect(basisOf(base("ghost", { citeDate: "2012-06-01", snapshot: snap(true) }), "snapshot", undefined)).toBe("snapshot-before-cite");
  });

  it("property: an onlyEpitaphs result never yields a snapshot basis or a snapshot target", () => {
    fc.assert(
      fc.property(fc.constantFrom(...DEAD), fc.option(fc.constant(found), { nil: undefined }), fc.constantFrom("snapshot", "replacement", "keep"), (cls, f, choice) => {
        const r = base(cls, { onlyEpitaphs: true, citeDate: "2012-06-01" });
        const to = replacementMap([r], { [URL_]: choice }, { [URL_]: f }).get(URL_);
        if (choice === "replacement" && f) expect(to).toBe(f.url);
        else expect(to).toBeUndefined();
        expect(String(basisOf(r, choice, f))).not.toMatch(/^snapshot/);
      }),
    );
  });
});

describe("README (R9.7, manual check)", () => {
  const readme = read("README.md");
  it("describes the snapshot rule in the What works today list", () => {
    const list = readme.split(/^## What works today.*$/m)[1]!.split(/^## /m)[0]!;
    expect(list).toMatch(/newest capture that is not a farewell notice/i);
    expect(list).toMatch(/before the link was cited|before-cite/i);
    expect(list).toMatch(/none is offered|no snapshot is offered/i);
  });
  it("has the vine.co line in the Manual check section, not claiming a live result", () => {
    const s = readme.split(/^### Manual check$/m)[1]!.split(/^## /m)[0]!;
    expect(s).toMatch(/vine\.co/);
    expect(s).toMatch(/2016|2017/);
    expect(s).toMatch(/not a 2026|not from 2026/i);
  });
});

describe("scanner-classifier R6.2 note", () => {
  it("says last-alive-snapshot supersedes the fallback for tombstone, ghost and zombie", () => {
    const req = read(".kiro/specs/scanner-classifier/requirements.md");
    const r62 = req.split("\n").findIndex((l) => l.startsWith("- R6.2"));
    expect(r62).toBeGreaterThan(-1);
    const next = req.split("\n").slice(r62 + 1, r62 + 4).join("\n");
    expect(next).toMatch(/last-alive-snapshot/);
    expect(next).toMatch(/tombstone, ghost and zombie/);
  });
});

describe("KIRO_USAGE.md milestone 8 (R9.5)", () => {
  const usage = read("KIRO_USAGE.md");
  const section = usage.split(/^## Milestone 8: last-alive-snapshot.*$/m)[1]?.split(/^## /m)[0] ?? "";
  it("has the three headings", () => {
    expect(section).toMatch(/^### What Kiro wrote$/m);
    expect(section).toMatch(/^### Reviewed and changed outside Kiro$/m);
    expect(section).toMatch(/^### Still not built in Kiro$/m);
  });
  it("has a line for each of tasks 1 to 6", () => {
    for (let i = 1; i <= 6; i++) {
      const re = new RegExp(`^- 30 Nov 2026: \`last-alive-snapshot\` task ${i} `, "m");
      expect(section, `task ${i}`).toMatch(re);
    }
  });
  it("names every last-alive-snapshot transcript, and each exists", () => {
    const logs = readdirSync(path.join(root, "docs/kiro-runs")).filter((f) => f.includes("last-alive-snapshot"));
    expect(logs.length).toBeGreaterThanOrEqual(8);
    for (const f of logs) {
      expect(section, f).toContain(f);
      expect(existsSync(path.join(root, "docs/kiro-runs", f)), f).toBe(true);
    }
  });
  it("says what is not built in Kiro", () => {
    const tail = section.split(/^### Still not built in Kiro$/m)[1] ?? "";
    expect(tail).toMatch(/haunted UI/);
    expect(tail).toMatch(/deploy/);
  });
  it("records the live vine.co check as not run", () => {
    expect(section).toMatch(/live (?:vine\.co|Vine) (?:check|result)[^\n]*not run/i);
  });
});

describe("tasks.md", () => {
  it("has all six tasks ticked", () => {
    const tasks = read(".kiro/specs/last-alive-snapshot/tasks.md");
    for (let i = 1; i <= 6; i++) expect(tasks, `task ${i}`).toMatch(new RegExp(`^- \\[x\\] ${i}\\. `, "m"));
  });
});
