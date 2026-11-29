import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { planRequest, mergeCache } from "../extension/lib/cache.js";
import { describeError } from "../extension/lib/errors.js";
import { CACHE_TTL_MS } from "../extension/lib/config.js";

const NOW = 1_800_000_000_000;
const result = (url: string) => ({ url, cls: "tombstone", reason: "Gone." });

describe("planRequest (R5.2)", () => {
  it("splits hits and misses and keeps the order of the misses", () => {
    const cache = mergeCache({}, [result("https://a.example.org/"), result("https://c.example.org/")], NOW - 1000);
    const urls = ["https://a.example.org/", "https://b.example.org/", "https://c.example.org/", "https://d.example.org/"];
    const plan = planRequest(urls, cache, NOW);
    expect(plan.hits.map((h: { url: string }) => h.url)).toEqual(["https://a.example.org/", "https://c.example.org/"]);
    expect(plan.misses).toEqual(["https://b.example.org/", "https://d.example.org/"]);
  });

  it("treats exactly 10 minutes as a miss and one millisecond less as a hit", () => {
    expect(CACHE_TTL_MS).toBe(10 * 60 * 1000);
    const u = "https://a.example.org/";
    const edge = { "https://a.example.org/": { result: result(u), at: NOW - CACHE_TTL_MS } };
    expect(planRequest([u], edge, NOW).misses).toEqual([u]);
    const fresh = { "https://a.example.org/": { result: result(u), at: NOW - CACHE_TTL_MS + 1 } };
    expect(planRequest([u], fresh, NOW).hits).toHaveLength(1);
  });

  it("matches by canonical key", () => {
    const cache = mergeCache({}, [result("https://a.example.org/")], NOW);
    expect(planRequest(["https://A.example.org/#frag"], cache, NOW).hits).toHaveLength(1);
  });

  it("hits plus misses equals the input, whatever the cache holds", () => {
    const urlArb = fc.integer({ min: 0, max: 30 }).map((i) => `https://s${i}.example.org/`);
    fc.assert(
      fc.property(
        fc.array(urlArb, { maxLength: 60 }),
        fc.array(fc.tuple(urlArb, fc.integer({ min: -2 * CACHE_TTL_MS, max: 0 })), { maxLength: 40 }),
        (urls, entries) => {
          const cache: Record<string, { result: unknown; at: number }> = {};
          for (const [u, age] of entries) cache[u] = { result: result(u), at: NOW + age };
          const plan = planRequest(urls, cache, NOW);
          expect(plan.hits.length + plan.misses.length).toBe(urls.length);
          const expectedMisses = urls.filter((u) => !(cache[u] && NOW - cache[u].at < CACHE_TTL_MS));
          expect(plan.misses).toEqual(expectedMisses);
        },
      ),
    );
  });

  it("survives a damaged cache", () => {
    expect(() => planRequest(["https://a.example.org/"], null as never, NOW)).not.toThrow();
    expect(planRequest(["https://a.example.org/"], { "https://a.example.org/": 5 } as never, NOW).misses).toHaveLength(1);
  });
});

describe("mergeCache (R5.3)", () => {
  it("stamps results with now and holds only { result, at }", () => {
    const merged = mergeCache({}, [{ url: "https://a.example.org/", cls: "ghost", reason: "Eulogy.", snapshot: undefined }], NOW);
    const entry = merged["https://a.example.org/"];
    expect(Object.keys(entry).sort()).toEqual(["at", "result"]);
    expect(entry.at).toBe(NOW);
  });

  it("drops entries older than the TTL and does not change its input", () => {
    const old = { "https://old.example.org/": { result: result("https://old.example.org/"), at: NOW - CACHE_TTL_MS - 1 } };
    const copy = JSON.stringify(old);
    const merged = mergeCache(old, [result("https://new.example.org/")], NOW);
    expect(Object.keys(merged)).toEqual(["https://new.example.org/"]);
    expect(JSON.stringify(old)).toBe(copy);
  });

  it("evicts the oldest first when over the maximum", () => {
    let cache = {};
    for (let i = 0; i < 5; i++) cache = mergeCache(cache, [result(`https://s${i}.example.org/`)], NOW - 5000 + i * 100);
    const merged = mergeCache(cache, [result("https://s9.example.org/")], NOW, 3);
    expect(Object.keys(merged).sort()).toEqual(["https://s3.example.org/", "https://s4.example.org/", "https://s9.example.org/"]);
  });

  it("never holds more than max entries and never more than it was given plus the new ones", () => {
    const urlArb = fc.integer({ min: 0, max: 60 }).map((i) => `https://s${i}.example.org/`);
    fc.assert(
      fc.property(fc.array(urlArb, { maxLength: 60 }), fc.integer({ min: 1, max: 20 }), (urls, max) => {
        const merged = mergeCache({}, urls.map(result), NOW, max);
        expect(Object.keys(merged).length).toBeLessThanOrEqual(max);
        for (const v of Object.values(merged)) expect(Object.keys(v).sort()).toEqual(["at", "result"]);
      }),
    );
  });
});

describe("describeError (R5.9)", () => {
  it("gives one plain sentence per case, with the seconds for 429", () => {
    expect(describeError(429, 42)).toContain("42");
    for (const status of [403, 413, 500, 502, 503, "timeout", "network"] as const) {
      const s = describeError(status, 0);
      expect(s.length).toBeGreaterThan(10);
      expect(s.endsWith(".")).toBe(true);
    }
  });

  it("never holds a URL, for any status and seconds", () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer({ min: -10, max: 700 }), fc.string(), fc.constant(NaN)), fc.oneof(fc.integer(), fc.double(), fc.constant(NaN)), (status, secs) => {
        const s = describeError(status as never, secs as number);
        expect(typeof s).toBe("string");
        expect(s.length).toBeGreaterThan(0);
        expect(/https?:|:\/\/|www\.|lychgate-taupe/i.test(s)).toBe(false);
      }),
    );
  });
});
