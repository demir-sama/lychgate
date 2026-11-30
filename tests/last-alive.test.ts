import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { chooseLastAlive, LAST_ALIVE_MAX_FETCHES, LAST_ALIVE_MAX_ROWS } from "../lib/archive/last-alive";
import type { Snapshot } from "../lib/archive/wayback";
import { parseHtml } from "../lib/classify/html";
import { detectEpitaph, EPITAPH_MAX_TEXT } from "../lib/classify/signals";

const FAREWELL = readFileSync(new URL("./fixtures/vine.html", import.meta.url), "utf8");

function ordinary(seed = 0): string {
  const para = `<p>Notes number ${seed} about gardens, bicycles and slow cooking, written for people who like detail.</p>`;
  return `<html><head><title>Ordinary page ${seed}</title></head><body>${para.repeat(40)}</body></html>`;
}

const ts = (i: number) => `${2000 + Math.floor(i / 12)}${String(i % 12 + 1).padStart(2, "0")}15120000`;
const snap = (timestamp: string, status = "200"): Snapshot => ({
  timestamp,
  status,
  original: "https://example.test/",
  url: `https://web.archive.org/web/${timestamp}/https://example.test/`,
});
const rowsOf = (n: number) => Array.from({ length: n }, (_, i) => snap(ts(i)));

function reader(epitaphs: (t: string) => boolean) {
  const calls: string[] = [];
  return {
    calls,
    readBody: async (s: Snapshot) => {
      calls.push(s.timestamp);
      return epitaphs(s.timestamp) ? FAREWELL : ordinary(Number(s.timestamp.slice(0, 6)));
    },
  };
}

describe("fixtures sanity", () => {
  it("the farewell page is an epitaph and the generated page is not", () => {
    const f = parseHtml(FAREWELL);
    expect(detectEpitaph(f.title, f.text)).not.toBeNull();
    const o = parseHtml(ordinary());
    expect(o.text.length).toBeGreaterThanOrEqual(EPITAPH_MAX_TEXT);
    expect(detectEpitaph(o.title, o.text)).toBeNull();
  });
  it("exports the limits", () => {
    expect(LAST_ALIVE_MAX_ROWS).toBe(240);
    expect(LAST_ALIVE_MAX_FETCHES).toBe(12);
  });
});

describe("fixtures A, B, C (R2)", () => {
  it("A: no before-cite row, newest is a farewell, older is ordinary", async () => {
    const rows = [snap("20160101000000"), snap("20170101000000"), snap("20261129005438")];
    const r = reader((t) => t === "20261129005438");
    const out = await chooseLastAlive({ rows, citeDate: new Date("2012-06-01"), readBody: r.readBody });
    expect(out).toEqual({ snapshot: rows[1], beforeCite: false });
  });
  it("B: a before-cite row that is alive is kept and beforeCite is true", async () => {
    const rows = [snap("20120101000000"), snap("20120520000000"), snap("20160101000000"), snap("20261129005438")];
    const r = reader((t) => t > "20130000000000");
    const out = await chooseLastAlive({ rows, citeDate: new Date("2012-06-01"), readBody: r.readBody });
    expect(out).toEqual({ snapshot: rows[1], beforeCite: true });
    expect(r.calls.every((t) => t <= "20120601000000")).toBe(true);
  });
  it("C: every row is a farewell", async () => {
    const rows = rowsOf(7);
    const r = reader(() => true);
    expect(await chooseLastAlive({ rows, readBody: r.readBody })).toEqual({ none: "epitaphs" });
  });
});

describe("edge cases", () => {
  it("no rows gives empty with zero reads", async () => {
    const r = reader(() => false);
    expect(await chooseLastAlive({ rows: [], readBody: r.readBody })).toEqual({ none: "empty" });
    expect(r.calls).toHaveLength(0);
  });
  it("non-200 and malformed rows are ignored", async () => {
    const rows = [snap("20160101000000", "404"), snap("2016"), snap("abcdefghijklmn"), snap("20170101000000", "301")];
    const r = reader(() => false);
    expect(await chooseLastAlive({ rows, readBody: r.readBody })).toEqual({ none: "empty" });
    expect(r.calls).toHaveLength(0);
  });
  it("one read when the newest row is alive", async () => {
    const rows = rowsOf(30);
    const r = reader(() => false);
    const out = await chooseLastAlive({ rows, readBody: r.readBody });
    expect(out).toEqual({ snapshot: rows[29], beforeCite: false });
    expect(r.calls).toEqual([rows[29].timestamp]);
  });
  it.each([
    ["null", async () => null],
    ["throw", async () => { throw new Error("boom"); }],
    ["reject", () => Promise.reject(new Error("no"))],
    ["non-string", async () => 42 as unknown as string],
  ])("an unreadable body (%s) counts as alive and never throws", async (_n, readBody) => {
    const rows = rowsOf(5);
    const out = await chooseLastAlive({ rows, readBody: readBody as never });
    expect(out).toEqual({ snapshot: rows[4], beforeCite: false });
  });
  it("all before-cite rows epitaphs gives epitaphs without reading after-cite rows", async () => {
    const rows = [snap("20110101000000"), snap("20120101000000"), snap("20160101000000"), snap("20170101000000")];
    const r = reader((t) => t < "20130000000000" || t > "20150000000000");
    const out = await chooseLastAlive({ rows, citeDate: new Date("2012-06-01"), readBody: r.readBody });
    expect(out).toEqual({ none: "epitaphs" });
    expect(r.calls.every((t) => t <= "20120601000000")).toBe(true);
  });
  it("duplicate timestamps are read once", async () => {
    const rows = [snap("20160101000000"), snap("20160101000000"), snap("20170101000000"), snap("20170101000000")];
    const r = reader((t) => t === "20170101000000");
    await chooseLastAlive({ rows, readBody: r.readBody });
    expect(new Set(r.calls).size).toBe(r.calls.length);
  });
  it("maxFetches 2 on 50 epitaph-suffix rows never returns an epitaph and stays within the cap", async () => {
    const rows = rowsOf(50);
    const bad = (t: string) => t >= rows[10].timestamp;
    const r = reader(bad);
    const out = await chooseLastAlive({ rows, readBody: r.readBody, maxFetches: 2 });
    expect(r.calls.length).toBeLessThanOrEqual(2);
    if ("snapshot" in out) expect(bad(out.snapshot.timestamp)).toBe(false);
    else expect(out).toEqual({ none: "empty" });
  });
  it("keeps only the newest 240 rows", async () => {
    const rows = rowsOf(300);
    const r = reader((t) => t >= rows[0].timestamp);
    const out = await chooseLastAlive({ rows, readBody: r.readBody });
    expect(out).toEqual({ none: "epitaphs" });
    expect(r.calls.every((t) => t >= rows[60].timestamp)).toBe(true);
  });
});

describe("properties", () => {
  it("contiguous epitaph suffix equals a read-everything oracle, within the read bound, one read per timestamp", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 240 }), fc.nat(), async (n, kRaw) => {
        const k = kRaw % (n + 1);
        const rows = rowsOf(n);
        const bad = (t: string) => rows.findIndex((x) => x.timestamp === t) >= k;
        const r = reader(bad);
        const out = await chooseLastAlive({ rows, readBody: r.readBody });
        if (k === 0) expect(out).toEqual({ none: "epitaphs" });
        else expect(out).toEqual({ snapshot: rows[k - 1], beforeCite: false });
        expect(r.calls.length).toBeLessThanOrEqual(1 + Math.ceil(Math.log2(n)));
        expect(r.calls.length).toBeLessThanOrEqual(LAST_ALIVE_MAX_FETCHES);
        expect(new Set(r.calls).size).toBe(r.calls.length);
      }),
      { numRuns: 100 },
    );
  });
  it("arbitrary flags: the returned row was read and is not an epitaph; never throws; order does not matter", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.boolean(), { minLength: 0, maxLength: 60 }), fc.integer(), async (flags, seed) => {
        const rows = rowsOf(flags.length);
        const bad = (t: string) => flags[rows.findIndex((x) => x.timestamp === t)];
        const r = reader(bad);
        const out = await chooseLastAlive({ rows, readBody: r.readBody });
        if ("snapshot" in out) {
          expect(r.calls).toContain(out.snapshot.timestamp);
          expect(bad(out.snapshot.timestamp)).toBe(false);
        }
        const shuffled = [...rows].sort((a, b) => ((Number(a.timestamp.slice(0, 8)) * 31 + seed) % 97) - ((Number(b.timestamp.slice(0, 8)) * 31 + seed) % 97));
        const r2 = reader(bad);
        expect(await chooseLastAlive({ rows: shuffled, readBody: r2.readBody })).toEqual(out);
      }),
      { numRuns: 100 },
    );
  });
  it("never throws for arbitrary reader behaviour", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom("ok", "epitaph", "null", "throw", "reject"), { maxLength: 40 }), async (modes) => {
        const rows = rowsOf(modes.length);
        const readBody = (s: Snapshot) => {
          const m = modes[rows.findIndex((x) => x.timestamp === s.timestamp)];
          if (m === "throw") throw new Error("x");
          if (m === "reject") return Promise.reject(new Error("x"));
          if (m === "null") return Promise.resolve(null);
          return Promise.resolve(m === "ok" ? ordinary() : FAREWELL);
        };
        await expect(chooseLastAlive({ rows, readBody })).resolves.toBeDefined();
      }),
      { numRuns: 100 },
    );
  });
});

describe("static check on lib/archive/last-alive.ts", () => {
  const src = readFileSync(new URL("../lib/archive/last-alive.ts", import.meta.url), "utf8");
  const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
  it("imports no fetch module", () => {
    expect(imports.filter((i) => /fetch\//.test(i))).toEqual([]);
  });
  it("names no host", () => {
    expect(src).not.toMatch(/vine|https?:\/\/|\.co\b|\.com\b/i);
  });
  it("does not read the threshold or a phrase pattern itself", () => {
    expect(src).not.toMatch(/EPITAPH_MAX_TEXT|EPITAPH_PHRASES|EPITAPH_MAX_SENTENCE/);
  });
});
