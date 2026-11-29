import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TtlCache } from "@/lib/util/cache";
import { RateLimiter } from "@/lib/util/ratelimit";
import { canonicalUrl, hostOf, isArchiveUrl, isHttpUrl, trimBareUrl, waybackUrl } from "@/lib/util/url";
import { ScanInputSchema } from "@/lib/scan/input";
import { MAX_LINKS } from "@/lib/scan/types";
import type { DocDates, LinkResult, ScanEvent, ScanInput, ScanSummary, Target } from "@/lib/scan/types";

// core-rebuild task 1 pin test for lib/util/{url,cache,ratelimit}.ts, lib/scan/{types,input}.ts.
// Every characterisation table below was recorded from the OLD code on 29 Nov 2026 with a throwaway
// script (not committed), then pasted. The suite passed on the old code before the files were rewritten.

const text = fc.oneof(fc.string(), fc.string({ unit: "binary", maxLength: 60 }));

// --- lib/util/url.ts ---------------------------------------------------------------------------

const CANON: [string, string | null][] = [
  ["HTTPS://Example.COM:443/a/B?x=1#frag", "https://example.com/a/B?x=1"],
  ["http://example.com.", "http://example.com/"],
  ["http://example.com/?", "http://example.com/"],
  ["mailto:a@b.c", null],
  ["not a url", null],
  ["/relative", null],
  ["  https://example.com/a  ", "https://example.com/a"],
  ["https://example.com:8443/x", "https://example.com:8443/x"],
  ["http://example.com:80/", "http://example.com/"],
  ["https://plus.google.com/", "https://plus.google.com/"],
  ["https://vine.co/", "https://vine.co/"],
  ["http://www.geocities.com/~user/page.html", "http://www.geocities.com/~user/page.html"],
  ["https://web.archive.org/web/20120101000000/http://a.com/", "https://web.archive.org/web/20120101000000/http://a.com/"],
  ["ftp://example.com/file", null],
  ["http://[::1]:3000/x", "http://[::1]:3000/x"],
  ["https://example.com/a b", "https://example.com/a%20b"],
  ["https://EXAMPLE.com/%7Euser", "https://example.com/%7Euser"],
  ["http://user:pw@example.com/", "http://user:pw@example.com/"],
  ["https://example.com/a?b=1&a=2#x", "https://example.com/a?b=1&a=2"],
  ["https://example.com..", "https://example.com/"],
  ["http://", null],
  ["", null],
];

const IS_HTTP: [string, boolean][] = [
  ["HTTPS://Example.COM:443/a/B?x=1#frag", true],
  ["http://example.com.", true],
  ["mailto:a@b.c", false],
  ["not a url", false],
  ["/relative", false],
  ["  https://example.com/a  ", true],
  ["https://example.com:8443/x", true],
  ["https://vine.co/", true],
  ["ftp://example.com/file", false],
  ["http://[::1]:3000/x", true],
  ["https://example.com..", true],
  ["http://", false],
  ["", false],
];

const HOST: [string, string | null][] = [
  ["HTTPS://Example.COM:443/a/B?x=1#frag", "example.com"],
  ["http://example.com.", "example.com."],
  ["mailto:a@b.c", ""],
  ["not a url", null],
  ["/relative", null],
  ["  https://example.com/a  ", "example.com"],
  ["https://plus.google.com/", "plus.google.com"],
  ["http://www.geocities.com/~user/page.html", "www.geocities.com"],
  ["https://web.archive.org/web/20120101000000/http://a.com/", "web.archive.org"],
  ["ftp://example.com/file", "example.com"],
  ["http://[::1]:3000/x", "[::1]"],
  ["http://user:pw@example.com/", "example.com"],
  ["https://example.com..", "example.com.."],
  ["http://", null],
  ["", null],
];

const ARCHIVE: [string, boolean][] = [
  ["https://web.archive.org/web/20120101000000/http://a.com/", true],
  ["https://web.archive.org/web/2012/http://a.com/", true],
  ["https://web.archive.org/web/abc/http://a.com/", false],
  ["https://web.archive.org/save/http://a.com/", false],
  ["http://wayback.archive.org/web/20200101/x", true],
  ["https://archive.today/abc", true],
  ["https://www.archive.ph/x", true],
  ["https://sub.archive.is/x", true],
  ["https://perma.cc/AB12-CD34", true],
  ["https://webcitation.org/5abc", true],
  ["https://example.com/", false],
  ["https://notarchive.is/x", false],
  ["nonsense", false],
  ["https://archive.org/details/x", false],
];

const BARE: [string, string][] = [
  ["https://a.com/x.", "https://a.com/x"],
  ["https://a.com/x),", "https://a.com/x"],
  ["https://en.wikipedia.org/wiki/Foo_(bar)", "https://en.wikipedia.org/wiki/Foo_(bar)"],
  ["https://a.com/x)", "https://a.com/x"],
  ["https://a.com/x]", "https://a.com/x"],
  ["https://a.com/x>.", "https://a.com/x"],
  ["https://a.com/x!?", "https://a.com/x"],
  ["https://a.com/*_~", "https://a.com/"],
  ["https://a.com/(a(b)", "https://a.com/(a(b)"],
  ["https://a.com/{x}}", "https://a.com/{x}"],
  ["https://a.com/x'\"", "https://a.com/x"],
  ["https://a.com/x).,;", "https://a.com/x"],
  ["", ""],
  [".,;:", ""],
];

const WAYBACK: [[string, string, boolean], string][] = [
  [["20120101000000", "http://a.com/", false], "https://web.archive.org/web/20120101000000/http://a.com/"],
  [["20120101000000", "http://a.com/", true], "https://web.archive.org/web/20120101000000id_/http://a.com/"],
  [["2012", "https://x.org/p?q=1", false], "https://web.archive.org/web/2012/https://x.org/p?q=1"],
  [["", "", true], "https://web.archive.org/web/id_/"],
];

describe("pin: lib/util/url", () => {
  it("canonicalUrl table (22 rows)", () => {
    for (const [input, out] of CANON) expect(canonicalUrl(input), input).toBe(out);
  });
  it("isHttpUrl table (13 rows)", () => {
    for (const [input, out] of IS_HTTP) expect(isHttpUrl(input), input).toBe(out);
  });
  it("hostOf table (15 rows)", () => {
    for (const [input, out] of HOST) expect(hostOf(input), input).toBe(out);
  });
  it("isArchiveUrl table (14 rows)", () => {
    for (const [input, out] of ARCHIVE) expect(isArchiveUrl(input), input).toBe(out);
  });
  it("trimBareUrl table (14 rows)", () => {
    for (const [input, out] of BARE) expect(trimBareUrl(input), input).toBe(out);
  });
  it("waybackUrl table (4 rows)", () => {
    for (const [[ts, url, raw], out] of WAYBACK) expect(waybackUrl(ts, url, raw)).toBe(out);
    expect(waybackUrl("2012", "http://a.com/")).toBe("https://web.archive.org/web/2012/http://a.com/");
  });

  it("property: no function throws for any string", () => {
    fc.assert(
      fc.property(text, fc.string(), fc.boolean(), (s, t, raw) => {
        canonicalUrl(s);
        hostOf(s);
        isHttpUrl(s);
        isArchiveUrl(s);
        trimBareUrl(s);
        waybackUrl(t, s, raw);
      }),
      { numRuns: 500 },
    );
  });
  it("property: canonicalUrl is idempotent, drops the fragment and is http(s)", () => {
    const urls = fc.oneof(fc.webUrl({ withFragments: true, withQueryParameters: true }), text);
    fc.assert(
      fc.property(urls, (u) => {
        const once = canonicalUrl(u);
        if (once === null) return;
        expect(canonicalUrl(once)).toBe(once);
        expect(once.includes("#")).toBe(false);
        expect(/^https?:\/\//.test(once)).toBe(true);
        expect(isHttpUrl(once)).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
  it("property: hostOf is lower case; trimBareUrl returns a prefix; waybackUrl is the template", () => {
    fc.assert(
      fc.property(fc.webUrl(), text, fc.string(), fc.boolean(), (u, s, ts, raw) => {
        const h = hostOf(u);
        expect(h === null || h === h.toLowerCase()).toBe(true);
        expect(s.startsWith(trimBareUrl(s))).toBe(true);
        expect(waybackUrl(ts, u, raw)).toBe(`https://web.archive.org/web/${ts}${raw ? "id_" : ""}/${u}`);
      }),
      { numRuns: 300 },
    );
  });
});

// --- lib/util/cache.ts -------------------------------------------------------------------------

function clock(start = 1_000_000) {
  const t = { now: start };
  vi.spyOn(Date, "now").mockImplementation(() => t.now);
  return t;
}

describe("pin: lib/util/cache", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hit, miss, expiry at ttl + 1 ms with an injected clock; expiry removes the entry", () => {
    const t = clock();
    const c = new TtlCache<number>(1000, 3);
    c.set("a", 1);
    expect(c.get("a")).toBe(1);
    expect(c.get("zz")).toBeUndefined();
    t.now += 1000;
    expect(c.get("a")).toBe(1); // exactly at the ttl: still alive
    t.now += 1;
    expect(c.get("a")).toBeUndefined();
    expect(c.size).toBe(0);
  });
  it("full cache drops the oldest entry", () => {
    clock();
    const c = new TtlCache<number>(1000, 2);
    c.set("a", 1);
    c.set("b", 2);
    c.set("c", 3);
    expect([c.get("a"), c.get("b"), c.get("c"), c.size]).toEqual([undefined, 2, 3, 2]);
  });
  it("a get refreshes recency", () => {
    clock();
    const c = new TtlCache<number>(1000, 2);
    c.set("a", 1);
    c.set("b", 2);
    c.get("a");
    c.set("c", 3);
    expect([c.get("a"), c.get("b"), c.get("c")]).toEqual([1, undefined, 3]);
  });
  it("overwrite while full evicts the oldest (recorded quirk)", () => {
    clock();
    const c = new TtlCache<number>(1000, 2);
    c.set("a", 1);
    c.set("b", 2);
    c.set("a", 9);
    expect([c.get("a"), c.get("b"), c.size]).toEqual([9, 2, 2]);
  });
  it("delete, including a missing key", () => {
    clock();
    const c = new TtlCache<number>(1000);
    c.set("a", 1);
    c.delete("a");
    c.delete("nope");
    expect([c.get("a"), c.size]).toEqual([undefined, 0]);
  });
  it("wrap calls make once per live key", () => {
    clock();
    const c = new TtlCache<number>(1000);
    let n = 0;
    const make = () => ++n;
    expect([c.wrap("k", make), c.wrap("k", make), n]).toEqual([1, 1, 1]);
  });
  it("wrap treats undefined as a miss", () => {
    clock();
    const c = new TtlCache<undefined>(1000);
    let n = 0;
    c.wrap("k", () => (n++, undefined));
    c.wrap("k", () => (n++, undefined));
    expect(n).toBe(2);
  });
  it("wrap shares a promise and evicts a rejected one", async () => {
    clock();
    const c = new TtlCache<Promise<number>>(1000);
    const first = c.wrap("k", () => Promise.resolve(1));
    expect(c.wrap("k", () => Promise.resolve(2))).toBe(first);
    const bad = c.wrap("bad", () => Promise.reject(new Error("x")));
    await bad.catch(() => {});
    await Promise.resolve();
    expect(c.get("bad")).toBeUndefined();
  });
  it("odd keys behave like any other key", () => {
    clock();
    const c = new TtlCache<number>(1000);
    c.set("", 1);
    c.set("__proto__", 2);
    c.set("constructor", 3);
    expect([c.get(""), c.get("__proto__"), c.get("constructor"), c.get("toString")]).toEqual([1, 2, 3, undefined]);
  });
  it("size bound: explicit max and the default of 2000", () => {
    clock();
    const small = new TtlCache<number>(10, 5);
    for (let i = 0; i < 50; i++) small.set(`k${i}`, i);
    expect(small.size).toBe(5);
    const dflt = new TtlCache<number>(10);
    for (let i = 0; i < 2100; i++) dflt.set(`k${i}`, i);
    expect(dflt.size).toBe(2000);
  });

  it("keeps a `map` field with clear(): lib/archive/wayback.ts empties its caches through it", () => {
    clock();
    const c = new TtlCache<number>(1000);
    c.set("a", 1);
    (c as unknown as { map: Map<string, unknown> }).map.clear();
    expect([c.get("a"), c.size]).toEqual([undefined, 0]);
  });

  it("property: never throws for any key; size never exceeds max; a fresh value is returned", () => {
    fc.assert(
      fc.property(fc.array(text, { maxLength: 40 }), fc.integer({ min: 1, max: 8 }), (keys, max) => {
        const t = clock();
        const c = new TtlCache<string>(500, max);
        for (const k of keys) {
          c.set(k, k);
          expect(c.size).toBeLessThanOrEqual(max);
          expect(c.get(k)).toBe(k);
        }
        t.now += 501;
        for (const k of keys) expect(c.get(k)).toBeUndefined();
        expect(c.size).toBe(0);
        vi.restoreAllMocks();
      }),
      { numRuns: 200 },
    );
  });
});

// --- lib/util/ratelimit.ts ---------------------------------------------------------------------

type Verdict = { ok: boolean; retryAfterS: number };
const yes: Verdict = { ok: true, retryAfterS: 0 };
const no = (s: number): Verdict => ({ ok: false, retryAfterS: s });

describe("pin: lib/util/ratelimit", () => {
  it("limit 2 per 1000 ms, boundary and independent keys (recorded)", () => {
    const rl = new RateLimiter(2, 1000);
    const at = 5000;
    expect([
      rl.check("a", at),
      rl.check("a", at),
      rl.check("a", at),
      rl.check("a", at + 1),
      rl.check("a", at + 999),
      rl.check("a", at + 1000), // window end: still refused, retryAfterS 0 (recorded quirk)
      rl.check("a", at + 1001),
      rl.check("b", at + 1001),
    ]).toEqual([yes, yes, no(1), no(1), no(1), no(0), yes, yes]);
  });
  it("limit 1 per 1500 ms rounds retryAfterS up", () => {
    const rl = new RateLimiter(1, 1500);
    expect([rl.check("x", 0), rl.check("x", 1), rl.check("x", 1499), rl.check("x", 1500), rl.check("x", 1501)]).toEqual([yes, no(2), no(1), no(0), yes]);
  });
  it("limit 3 per 10 minutes, as the API routes use it", () => {
    const rl = new RateLimiter(3, 600_000);
    expect([
      rl.check("ip", 0),
      rl.check("ip", 0),
      rl.check("ip", 0),
      rl.check("ip", 1),
      rl.check("ip", 599_000),
      rl.check("ip", 600_000),
      rl.check("ip", 600_001),
    ]).toEqual([yes, yes, yes, no(600), no(1), no(0), yes]);
  });
  it("limit 0 still lets the first request of a window through (recorded quirk)", () => {
    expect(new RateLimiter(0, 1000).check("a", 0)).toEqual(yes);
  });
  it("exposes limit and windowMs and defaults the clock to Date.now", () => {
    vi.spyOn(Date, "now").mockReturnValue(7);
    const rl = new RateLimiter(2, 1000);
    expect([rl.check("a"), rl.limit, rl.windowMs]).toEqual([yes, 2, 1000]);
    vi.restoreAllMocks();
  });
  it("many keys: expired entries are swept and do not block later requests", () => {
    const rl = new RateLimiter(1, 1000);
    for (let i = 0; i < 5200; i++) rl.check(`k${i}`, 0);
    expect([rl.check("late", 5000).ok, rl.check("k1", 5000).ok]).toEqual([true, true]);
  });

  it("property: `limit` requests pass, the next is refused with ceil(window/1000), and the window resets", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 1, max: 3_600_000 }), fc.integer({ min: 0, max: 1e9 }), text, (limit, windowMs, start, key) => {
        const rl = new RateLimiter(limit, windowMs);
        for (let i = 0; i < limit; i++) expect(rl.check(key, start)).toEqual(yes);
        expect(rl.check(key, start)).toEqual(no(Math.ceil(windowMs / 1000)));
        expect(rl.check(key + "x", start)).toEqual(yes);
        expect(rl.check(key, start + windowMs + 1)).toEqual(yes);
      }),
      { numRuns: 300 },
    );
  });
});

// --- lib/scan/types.ts and lib/scan/input.ts ---------------------------------------------------

describe("pin: lib/scan/types", () => {
  it("keeps MAX_LINKS and the shapes (checked by the compiler through `satisfies`)", () => {
    expect(MAX_LINKS).toBe(300);
    const input: ScanInput[] = [
      { kind: "site", url: "https://a.com", sitemap: true, citeDate: "2019-05-01" },
      { kind: "github", repo: "o/r" },
      { kind: "markdown", text: "x", citeDate: "2019-05-01" },
      { kind: "docs", docs: [{ path: "a.md", content: "x" }], dates: { "a.md": { x: { date: "2019-05-01", exact: true } } } satisfies DocDates, source: "s" },
    ];
    const target = { url: "https://a.com/", occurrences: [{ doc: "a.md", line: 1 }], citeDate: "2019-05-01", citeSource: "git", citeExact: true } satisfies Target;
    const result = {
      url: "https://a.com/",
      cls: "living",
      confidence: 1,
      reasons: [],
      redirects: [],
      occurrences: target.occurrences,
      snapshot: { timestamp: "20120101000000", url: "u", beforeCite: true },
      drift: 0.5,
      epitaph: "x",
      ms: 1,
    } satisfies LinkResult;
    const summary: ScanSummary = { living: 1, tombstone: 0, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0, total: 1, health: 100 };
    const events: ScanEvent[] = [
      { type: "status", message: "m" },
      { type: "meta", source: "s", total: 1, found: 1, capped: false, docs: [], warnings: [] },
      { type: "result", result },
      { type: "done", summary, ms: 1 },
      { type: "error", message: "m" },
    ];
    expect(input.map((i) => i.kind)).toEqual(["site", "github", "markdown", "docs"]);
    expect(events.map((e) => e.type)).toEqual(["status", "meta", "result", "done", "error"]);
  });
});

const long = (n: number) => "a".repeat(n);
type Row = { name: string; input: unknown; kind?: string; data?: unknown };
const INPUTS: Row[] = [
  { name: "site, plain", input: { kind: "site", url: "https://example.com" }, kind: "site", data: { kind: "site", url: "https://example.com" } },
  {
    name: "site, trimmed with options",
    input: { kind: "site", url: "  https://example.com  ", sitemap: true, citeDate: "2019-05-01" },
    kind: "site",
    data: { kind: "site", url: "https://example.com", sitemap: true, citeDate: "2019-05-01" },
  },
  { name: "site, too short", input: { kind: "site", url: "abc" } },
  { name: "site, empty cite date becomes undefined", input: { kind: "site", url: "https://a.com", citeDate: "" }, kind: "site", data: { kind: "site", url: "https://a.com" } },
  { name: "site, bad cite date", input: { kind: "site", url: "https://a.com", citeDate: "2019-5-1" } },
  { name: "site, url too long", input: { kind: "site", url: "x".repeat(2049) } },
  { name: "site, sitemap not a boolean", input: { kind: "site", url: "https://a.com", sitemap: "yes" } },
  { name: "github", input: { kind: "github", repo: "owner/repo" }, kind: "github", data: { kind: "github", repo: "owner/repo" } },
  { name: "github, trimmed", input: { kind: "github", repo: "  a/b  " }, kind: "github", data: { kind: "github", repo: "a/b" } },
  { name: "github, too short", input: { kind: "github", repo: "ab" } },
  { name: "github, too long", input: { kind: "github", repo: "x".repeat(301) } },
  { name: "github, repo is a number", input: { kind: "github", repo: 123 } },
  { name: "markdown", input: { kind: "markdown", text: "- https://example.com/" }, kind: "markdown", data: { kind: "markdown", text: "- https://example.com/" } },
  { name: "markdown, empty", input: { kind: "markdown", text: "" } },
  { name: "markdown, 500001 characters", input: { kind: "markdown", text: long(500_001) } },
  { name: "markdown, 500000 characters with date", input: { kind: "markdown", text: long(500_000), citeDate: "2012-06-01" }, kind: "markdown", data: { kind: "markdown", text: long(500_000), citeDate: "2012-06-01" } },
  { name: "docs, empty", input: { kind: "docs", docs: [] } },
  { name: "docs, one file", input: { kind: "docs", docs: [{ path: "a.md", content: "x" }] } },
  { name: "unknown kind", input: { kind: "nope" } },
  { name: "empty object", input: {} },
  { name: "null", input: null },
  { name: "a string", input: "site" },
  { name: "a number", input: 42 },
  { name: "an array", input: [] },
  { name: "site without url", input: { kind: "site" } },
];

describe("pin: lib/scan/input", () => {
  it(`ScanInputSchema table (${INPUTS.length} rows)`, () => {
    for (const row of INPUTS) {
      const r = ScanInputSchema.safeParse(row.input);
      if (row.kind === undefined) expect(r.success, row.name).toBe(false);
      else {
        expect(r.success, row.name).toBe(true);
        if (r.success) expect(r.data, row.name).toEqual(row.data);
      }
    }
  });
  it("property: never throws for any JSON value; accepted values are site, github or markdown", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const r = ScanInputSchema.safeParse(v);
        if (r.success) expect(["site", "github", "markdown"]).toContain(r.data.kind);
      }),
      { numRuns: 500 },
    );
  });
  it("property: kind docs is refused whatever it carries", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ path: fc.string(), content: fc.string() }), { maxLength: 4 }), fc.option(fc.string(), { nil: undefined }), (docs, source) => {
        expect(ScanInputSchema.safeParse({ kind: "docs", docs, source }).success).toBe(false);
      }),
    );
  });
  it("property: strings of the right size are accepted for each kind", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 5, maxLength: 200 }).filter((s) => s.trim().length >= 4), fc.string({ minLength: 1, maxLength: 200 }), (u, md) => {
        expect(ScanInputSchema.safeParse({ kind: "site", url: u }).success).toBe(true);
        expect(ScanInputSchema.safeParse({ kind: "markdown", text: md }).success).toBe(true);
      }),
    );
  });
});
