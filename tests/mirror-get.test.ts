// @vitest-environment node
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  check: vi.fn(),
  build: vi.fn(),
  buckets: [] as string[],
}));
vi.mock("@/lib/util/ratelimit-store", () => ({
  createLimiter: (o: { bucket: string }) => {
    h.buckets.push(o.bucket);
    return { check: (ip: string) => h.check(ip) };
  },
}));
vi.mock("@/lib/mirror/build", () => ({ buildMirror: (...a: unknown[]) => h.build(...a) }));

import { GET, HEAD } from "@/app/mirror/[timestamp]/[...target]/route";
import { POST } from "@/app/api/mirror/route";
import { parseMirrorPath } from "@/lib/mirror/path";
import { validateMirrorInput } from "@/lib/mirror/fetch";
import { mirrorPath } from "@/lib/mirror/render";

const TS = "20120601123456";
const URL_OK = "https://example.com/dir/post.html";
const SNAP = `https://web.archive.org/web/${TS}/${URL_OK}`;
const ctx = { params: Promise.resolve({ timestamp: TS, target: ["ignored"] }) };
const get = (pathAndQuery: string, method = "GET") =>
  new Request(`https://lychgate.test${pathAndQuery}`, { method, headers: { "x-forwarded-for": "203.0.113.50" } });

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src https://web.archive.org data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

beforeEach(() => {
  h.check.mockReset().mockResolvedValue({ ok: true, retryAfterS: 0 });
  h.build.mockReset().mockResolvedValue({
    ok: true,
    mirror: { title: "A page" },
    html: "<!doctype html><title>A page (readable copy)</title><p>copy</p>",
    markdown: "# md",
  });
});

describe("parseMirrorPath (R6.8)", () => {
  it("round-trips mirrorPath for any valid input", () => {
    fc.assert(
      fc.property(fc.webUrl({ withQueryParameters: true }), fc.integer({ min: 10_000_000_000_000, max: 99_999_999_999_999 }), (url, n) => {
        const ts = String(n);
        const valid = validateMirrorInput(url, ts);
        fc.pre(valid.ok);
        if (!valid.ok) return;
        expect(parseMirrorPath(mirrorPath(ts, valid.url), "")).toEqual({ timestamp: ts, url: valid.url });
      }),
      { numRuns: 200 },
    );
  });

  it("reads a hand-written, collapsed-scheme and query form", () => {
    expect(parseMirrorPath(`/mirror/${TS}/https://example.com/a`, "")).toEqual({ timestamp: TS, url: "https://example.com/a" });
    expect(parseMirrorPath(`/mirror/${TS}/https:/example.com/a`, "")).toEqual({ timestamp: TS, url: "https://example.com/a" });
    expect(parseMirrorPath(`/mirror/${TS}/http://example.com/a`, "?b=1&c=2")).toEqual({ timestamp: TS, url: "http://example.com/a?b=1&c=2" });
    expect(parseMirrorPath(`/mirror/${TS}/${encodeURIComponent("https://example.com/a?b=1")}`, "")).toEqual({ timestamp: TS, url: "https://example.com/a?b=1" });
  });

  it("returns null for anything that fails the input rules and never throws", () => {
    for (const p of ["/mirror/", "/mirror/123/https://a.test/", `/mirror/${TS}/`, `/mirror/${TS}/ftp://a.test/`, `/mirror/${TS}/javascript:alert(1)`, `/mirror/${TS}/%E0%A4%A`, `/other/${TS}/https://a.test/`, `/mirror/${TS}/https://u:p@a.test/`]) {
      expect(parseMirrorPath(p, "")).toBeNull();
    }
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const r = parseMirrorPath(a, b);
        expect(r === null || typeof r.url === "string").toBe(true);
      }),
    );
  });
});

describe("GET /mirror/<timestamp>/<url> (R6.9 to R6.11)", () => {
  it("answers the page with exactly the headers of R6.10", async () => {
    const res = await GET(get(mirrorPath(TS, URL_OK)), ctx);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("copy");
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=3600");
    expect(h.build.mock.calls[0][0]).toBe(URL_OK);
    expect(h.build.mock.calls[0][1]).toBe(TS);
  });

  it("ignores params and applies no same-origin check", async () => {
    const r = new Request(`https://lychgate.test${mirrorPath(TS, URL_OK)}`, { headers: { origin: "https://evil.test", "sec-fetch-site": "cross-site" } });
    expect((await GET(r, ctx)).status).toBe(200);
  });

  it("answers a failure page with the status of R6.5, no-store, the same security headers and the snapshot link", async () => {
    h.build.mockResolvedValue({ ok: false, reason: "no-snapshot", message: "The Internet Archive has no capture for that address and date.", snapshotUrl: SNAP });
    const res = await GET(get(mirrorPath(TS, URL_OK)), ctx);
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).toContain("no capture");
    expect(text).toContain(SNAP);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
  });

  it("maps reasons to statuses and a thrown builder to 500", async () => {
    const table: Record<string, number> = { "archive-busy": 503, timeout: 504, empty: 422, refused: 502 };
    for (const [reason, status] of Object.entries(table)) {
      h.build.mockResolvedValue({ ok: false, reason, message: "m" });
      expect((await GET(get(mirrorPath(TS, URL_OK)), ctx)).status).toBe(status);
    }
    h.build.mockRejectedValue(new Error("secret"));
    const res = await GET(get(mirrorPath(TS, URL_OK)), ctx);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret");
  });

  it("answers an invalid address with 400 and makes no build call", async () => {
    const res = await GET(get(`/mirror/${TS}/ftp%3A%2F%2Fa.test%2F`), ctx);
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(h.build).not.toHaveBeenCalled();
  });

  it("answers 429 with retry-after and no-store", async () => {
    h.check.mockResolvedValue({ ok: false, retryAfterS: 17 });
    const res = await GET(get(mirrorPath(TS, URL_OK)), ctx);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("17");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(h.build).not.toHaveBeenCalled();
  });

  it("answers HEAD with the same status and headers and no body", async () => {
    const res = await HEAD(get(mirrorPath(TS, URL_OK), "HEAD"), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=3600");
    expect(await res.text()).toBe("");
  });

  it("shares the mirror limiter bucket with POST", () => {
    expect(h.buckets.length).toBeGreaterThan(0);
    expect(new Set(h.buckets)).toEqual(new Set(["mirror"]));
    expect(typeof POST).toBe("function");
  });

  it("exports only GET and HEAD handlers and the route config", async () => {
    const mod = await import("@/app/mirror/[timestamp]/[...target]/route");
    expect(Object.keys(mod).filter((k) => /^[A-Z]+$/.test(k)).sort()).toEqual(["GET", "HEAD"]);
    expect(mod.runtime).toBe("nodejs");
    expect(mod.dynamic).toBe("force-dynamic");
  });
});
