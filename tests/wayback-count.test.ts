import fc from "fast-check";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { __clearArchiveCaches } from "@/lib/archive/wayback";
import { NEEDS_RESURRECTION, type LinkClass } from "@/lib/classify/classify";
import { LOST_WEB_ID, LOST_WEB_MD, PRESETS } from "@/lib/presets";
import { analyzeTarget, ScanContext } from "@/lib/scan/analyze";
import type { LinkResult } from "@/lib/scan/types";
import { MAX_WAYBACK_LOOKUPS, WAYBACK_TEMPLATE, wayBackCount, wayBackLine, wayBackTargets } from "@/lib/scan/wayback";
import { mockResolver, mockTransport } from "./helpers";

const CLASSES: LinkClass[] = ["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"];
const SNAP = { url: "https://web.archive.org/web/2012/https://x/", timestamp: "20120101000000", beforeCite: true } as unknown as LinkResult["snapshot"];

const result = (url: string, cls: LinkClass, snap: boolean): LinkResult =>
  ({ url, cls, confidence: 0.9, reasons: [], occurrences: [], snapshot: snap ? SNAP : undefined }) as unknown as LinkResult;

const resultsArb = fc.array(fc.record({ cls: fc.constantFrom(...CLASSES), snap: fc.boolean(), found: fc.constantFrom("none", "null", "some") }), { maxLength: 60 });

function build(rows: Array<{ cls: LinkClass; snap: boolean; found: string }>) {
  const results = rows.map((r, i) => result(`https://example.com/${i}`, r.cls, r.snap));
  const found: Record<string, { url: string; reason: "redirect"; confidence: number } | null> = {};
  rows.forEach((r, i) => {
    if (r.found === "some") found[results[i].url] = { url: `https://example.com/new/${i}`, reason: "redirect", confidence: 0.9 };
    if (r.found === "null") found[results[i].url] = null;
  });
  return { results, found };
}

describe("wayBackCount (epitaph R6.1)", () => {
  it("withWayBack never exceeds dead, and dead matches NEEDS_RESURRECTION", () => {
    fc.assert(
      fc.property(resultsArb, (rows) => {
        const { results, found } = build(rows);
        const c = wayBackCount(results, found);
        expect(c.withWayBack).toBeLessThanOrEqual(c.dead);
        expect(c.dead).toBe(results.filter((r) => NEEDS_RESURRECTION.has(r.cls)).length);
      }),
    );
  });

  it("living, restless and sealed links are never counted, even with a snapshot or replacement", () => {
    fc.assert(
      fc.property(resultsArb, (rows) => {
        const { results, found } = build(rows);
        const calm = results.filter((r) => !NEEDS_RESURRECTION.has(r.cls));
        const only = wayBackCount(calm, found);
        expect(only).toEqual({ dead: 0, withWayBack: 0 });
      }),
    );
  });

  it("a result with a snapshot counts without a lookup", () => {
    expect(wayBackCount([result("https://a.example/", "tombstone", true)], {})).toEqual({ dead: 1, withWayBack: 1 });
  });

  it("a replacement counts, a null lookup does not", () => {
    const r = [result("https://a.example/", "ghost", false), result("https://b.example/", "zombie", false)];
    const found = { "https://a.example/": { url: "https://a.example/new", reason: "redirect" as const, confidence: 0.9 }, "https://b.example/": null };
    expect(wayBackCount(r, found)).toEqual({ dead: 2, withWayBack: 1 });
  });
});

describe("wayBackTargets (R6.3)", () => {
  it("asks only about dead links without a snapshot, at most 20, never twice", () => {
    fc.assert(
      fc.property(resultsArb, (rows) => {
        const { results } = build(rows);
        const t = wayBackTargets(results, {});
        expect(t.length).toBeLessThanOrEqual(MAX_WAYBACK_LOOKUPS);
        expect(MAX_WAYBACK_LOOKUPS).toBe(20);
        for (const u of t) {
          const r = results.find((x) => x.url === u)!;
          expect(NEEDS_RESURRECTION.has(r.cls)).toBe(true);
          expect(r.snapshot).toBeUndefined();
        }
        expect(new Set(t).size).toBe(t.length);
      }),
    );
  });

  it("skips links that already have an answer", () => {
    const r = [result("https://a.example/", "tombstone", false), result("https://b.example/", "tombstone", false)];
    expect(wayBackTargets(r, { "https://a.example/": { state: "done", replacement: null, timedOut: false } })).toEqual(["https://b.example/"]);
  });
});

describe("the line (R6.2, R6.4)", () => {
  it("the template holds no digit and no percent sign", () => {
    expect(WAYBACK_TEMPLATE).not.toMatch(/[0-9%]/);
  });

  it("fills in the two computed numbers", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 300 }), fc.integer({ min: 0, max: 300 }), (dead, w) => {
        const withWayBack = Math.min(w, dead);
        expect(wayBackLine({ dead, withWayBack })).toBe(`${withWayBack} of ${dead} dead links have a way back.`);
      }),
    );
  });

  it("is empty when nothing is dead", () => {
    expect(wayBackLine({ dead: 0, withWayBack: 0 })).toBeNull();
  });
});

describe("the lost-web preset (R6.5)", () => {
  it("lives in lib/presets.ts with Vine, Google+ and the 2012 cite date", () => {
    expect(LOST_WEB_MD).toContain("https://vine.co/");
    expect(LOST_WEB_MD).toContain("https://plus.google.com/");
    const p = PRESETS.find((x) => x.id === LOST_WEB_ID)!;
    expect(p.value).toBe(LOST_WEB_MD);
    expect(p.citeDate).toBe("2012-06-01");
    expect(p.mode).toBe("markdown");
    expect(PRESETS.filter((x) => x.id === LOST_WEB_ID)).toHaveLength(1);
  });

  it("Scanner takes the presets from the module and gates the line on an unedited preset", () => {
    const src = readFileSync(new URL("../components/Scanner.tsx", import.meta.url), "utf8");
    expect(src).not.toContain("const LOST_WEB_MD");
    expect(src).not.toContain("const PRESETS");
    expect(src).toContain('role="status"');
    expect(src).toContain("wayBackLine");
    expect(src).toContain("Counting the ways back…");
    expect(src).toContain("wayBackTargets");
    // Any edit of the input clears the preset marker.
    expect(src).toMatch(/setMd\(e\.target\.value\);\s*setPresetId\(null\)/);
    expect(src).toMatch(/setCiteDate\(e\.target\.value\);\s*setPresetId\(null\)/);
  });

  it("the preset's Vine entry classifies as Ghost through analyzeTarget with the Vine fixture", async () => {
    __clearArchiveCaches();
    const vine = readFileSync(new URL("./fixtures/vine.html", import.meta.url), "utf8");
    const url = LOST_WEB_MD.match(/https:\/\/vine\.co\/[^\s)]*/)![0];
    const transport = mockTransport({ [url]: new Response(vine, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) });
    const ctx = new ScanContext({ transport, resolver: mockResolver() });
    const r = await analyzeTarget({ url, occurrences: [{ doc: "README.md", line: 1 }], citeDate: "2012-06-01", citeSource: "user" }, ctx);
    expect(r.cls).toBe("ghost");
    expect(r.epitaph).toContain("archived state");
  });
});

beforeEach(() => __clearArchiveCaches());
