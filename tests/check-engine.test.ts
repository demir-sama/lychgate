import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { checkUrls, toCheckResult } from "@/lib/check/check";
import { analyzeTarget, ScanContext } from "@/lib/scan/analyze";
import type { LinkResult } from "@/lib/scan/types";
import { html, mockResolver, mockTransport } from "./helpers";

const base: LinkResult = { url: "https://a.example/", cls: "tombstone", confidence: 0.9, reasons: ["Gone (404)."], redirects: [], occurrences: [], ms: 1 };
const SNAP = "https://web.archive.org/web/20150101000000/https://a.example/";

describe("toCheckResult (R3.5, R1.5)", () => {
  it("uses the first reason and the submitted spelling", () => {
    expect(toCheckResult("HTTPS://A.example", { ...base, reasons: ["one", "two"] })).toEqual({ url: "HTTPS://A.example", cls: "tombstone", reason: "one" });
  });
  it("caps the reason at 300 characters with an ellipsis", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 700 }), (reason) => {
        const out = toCheckResult("https://a.example/", { ...base, reasons: [reason] }).reason;
        expect(out.length).toBeLessThanOrEqual(300);
        if (reason.length <= 300) expect(out).toBe(reason);
        else expect(out.endsWith("…")).toBe(true);
      }),
    );
  });
  it("keeps a snapshot only with a Wayback address", () => {
    const snap = (url: string) => toCheckResult("https://a.example/", { ...base, snapshot: { url, timestamp: "20150101000000", beforeCite: false } }).snapshot;
    expect(snap(SNAP)).toEqual({ url: SNAP, timestamp: "20150101000000" });
    expect(snap("https://web.archive.org/web/12/x")).toBeUndefined();
    expect(snap("https://evil.example/web/20150101000000/x")).toBeUndefined();
    expect(snap("javascript:alert(1)")).toBeUndefined();
    expect("snapshot" in toCheckResult("https://a.example/", base)).toBe(false);
  });
});

describe("checkUrls (R3.1 to R3.6)", () => {
  const live = () => {
    const calls: Array<{ url: string; method: string }> = [];
    const deps = { resolver: mockResolver(), transport: mockTransport({ "https://ok.example/": html("fine"), "https://*": html("fine") }, calls) };
    return { calls, deps };
  };

  it("dedupes by canonical URL, keeps the first spelling and the order", async () => {
    const { deps } = live();
    const out = await checkUrls(["https://B.example/#x", "https://a.example/", "https://b.example/", "https://a.example:443/"], { deps });
    expect(out.map((r) => r.url)).toEqual(["https://B.example/#x", "https://a.example/"]);
  });
  it("cuts to 100 distinct URLs", async () => {
    const { deps } = live();
    const urls = Array.from({ length: 130 }, (_, i) => `https://h${i}.example/`);
    expect(await checkUrls(urls, { deps })).toHaveLength(100);
  });
  it("seals a metadata address without any transport call", async () => {
    const { calls, deps } = live();
    const out = await checkUrls(["http://169.254.169.254/latest/meta-data/"], { deps });
    expect(out[0].cls).toBe("sealed");
    expect(calls).toEqual([]);
  });
  it("gives each URL the class analyzeTarget gives it", async () => {
    const mk = () => ({ resolver: mockResolver({ "gone.example": null }), transport: mockTransport({ "https://ok.example/": html("hello"), "https://dead.example/x": 404 }) });
    const urls = ["https://ok.example/", "https://dead.example/x", "https://gone.example/"];
    const got = await checkUrls(urls, { deps: mk() });
    const ctx = new ScanContext(mk());
    const want = await Promise.all(urls.map((u) => analyzeTarget({ url: u, occurrences: [], citeSource: "none" }, ctx)));
    expect(got.map((r) => r.cls)).toEqual(want.map((r) => r.cls));
  });
  it("turns a throwing link into restless and leaves the rest alone", async () => {
    const transport = mockTransport({ "https://ok.example/": html("fine") });
    const deps = {
      resolver: mockResolver(),
      transport: (async (url, init) => {
        if (url.startsWith("https://boom.example")) throw new Error("secret detail");
        return transport(url, init);
      }) as typeof transport,
    };
    const out = await checkUrls(["https://boom.example/", "https://ok.example/"], { deps });
    expect(out).toHaveLength(2);
    expect(out[1].cls).toBe("living");
    expect(out[0].reason).not.toContain("secret detail");
  });
  it("answers restless 'Did not finish in time.' when the budget ends", async () => {
    const deps = {
      resolver: mockResolver(),
      transport: (async (_url, init) =>
        new Promise((_res, rej) => {
          init.signal?.addEventListener("abort", () => rej(new Error("aborted")));
        })) as ReturnType<typeof mockTransport>,
    };
    const out = await checkUrls(["https://slow.example/"], { deps, budgetMs: 30 });
    expect(out[0]).toMatchObject({ cls: "restless", reason: "Did not finish in time." });
  });
  it("never throws on arbitrary strings (property)", async () => {
    const { deps } = live();
    await fc.assert(fc.asyncProperty(fc.array(fc.string(), { maxLength: 5 }), async (urls) => {
      const out = await checkUrls(urls, { deps });
      expect(Array.isArray(out)).toBe(true);
    }), { numRuns: 30 });
  });
});

describe("lib/check imports no network module (R3.2)", () => {
  const dir = join(process.cwd(), "lib/check");
  for (const f of readdirSync(dir)) {
    it(f, () => {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src).not.toMatch(/from\s+["'](undici|node:http|node:https|node:net|http|https|net)["']/);
      expect(src).not.toMatch(/(^|[^.\w])fetch\s*\(/);
      expect(src).not.toMatch(/@neondatabase\/serverless|lib\/report|lib\/fix/);
    });
  }
});
