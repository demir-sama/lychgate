// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  check: vi.fn(),
  build: vi.fn(),
}));
vi.mock("@/lib/util/ratelimit-store", () => ({ createLimiter: () => ({ check: (ip: string) => h.check(ip) }) }));
vi.mock("@/lib/mirror/build", () => ({ buildMirror: (...a: unknown[]) => h.build(...a) }));

import { POST } from "@/app/api/mirror/route";

const ORIGIN = "https://lychgate.test";
const TS = "20120601123456";
const URL_OK = "https://example.com/post";
const req = (body: unknown, opts: { origin?: string | null; length?: string; ip?: string } = {}) => {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": opts.ip ?? "203.0.113.9" };
  const origin = opts.origin === undefined ? ORIGIN : opts.origin;
  if (origin) headers.origin = origin;
  if (opts.length) headers["content-length"] = opts.length;
  return new Request(`${ORIGIN}/api/mirror`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
};
const good = () => req({ url: URL_OK, timestamp: TS });

const okBuild = {
  ok: true,
  mirror: { title: "A page", words: 42, truncated: false, snapshotTimestamp: TS, original: URL_OK, snapshotUrl: `https://web.archive.org/web/${TS}/${URL_OK}` },
  html: "<!doctype html>",
  markdown: "# md",
};

beforeEach(() => {
  h.check.mockReset().mockResolvedValue({ ok: true, retryAfterS: 0 });
  h.build.mockReset().mockResolvedValue(okBuild);
});

describe("POST /api/mirror order of checks (R6.1 to R6.3)", () => {
  it("refuses a cross-origin request with 403 before the limiter and the body", async () => {
    const res = await POST(req({ url: URL_OK, timestamp: TS }, { origin: "https://evil.test" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Same-origin requests only.");
    expect(h.check).not.toHaveBeenCalled();
    expect(h.build).not.toHaveBeenCalled();
  });

  it("answers 429 with retry-after before reading the body", async () => {
    h.check.mockResolvedValue({ ok: false, retryAfterS: 42 });
    const r = good();
    const spy = vi.spyOn(r, "json");
    const res = await POST(r);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(spy).not.toHaveBeenCalled();
    expect(h.build).not.toHaveBeenCalled();
  });

  it("keys the limiter by IP only", async () => {
    await POST(req({ url: URL_OK, timestamp: TS }, { ip: "198.51.100.4, 10.0.0.1" }));
    expect(h.check).toHaveBeenCalledWith("198.51.100.4");
  });

  it("answers 413 by Content-Length and by bytes read", async () => {
    const byHeader = await POST(req({ url: URL_OK, timestamp: TS }, { length: "5000" }));
    expect(byHeader.status).toBe(413);
    const byBytes = await POST(req({ url: URL_OK, timestamp: TS, pad: "x".repeat(5000) }));
    expect(byBytes.status).toBe(413);
    expect(h.build).not.toHaveBeenCalled();
  });

  it("answers 400 for bad JSON, a bad schema or an extra key, and never echoes the input", async () => {
    const secret = "SECRET-VALUE-123";
    for (const bad of ["not json", {}, { url: URL_OK }, { url: URL_OK, timestamp: "123" }, { url: secret, timestamp: TS }, { url: URL_OK, timestamp: TS, extra: secret }, { url: 5, timestamp: TS }]) {
      const res = await POST(req(bad));
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).not.toContain(secret);
    }
    expect(h.build).not.toHaveBeenCalled();
  });
});

describe("POST /api/mirror answers (R6.4 to R6.6)", () => {
  it("returns the success shape with the path", async () => {
    const res = await POST(good());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      title: "A page",
      words: 42,
      truncated: false,
      snapshotUrl: `https://web.archive.org/web/${TS}/${URL_OK}`,
      snapshotDate: "2012-06-01",
      original: URL_OK,
      path: `/mirror/${TS}/${encodeURIComponent(URL_OK)}`,
      html: "<!doctype html>",
      markdown: "# md",
    });
    expect(h.build.mock.calls[0][0]).toBe(URL_OK);
    expect(h.build.mock.calls[0][1]).toBe(TS);
    expect(h.build.mock.calls[0][2].signal).toBeInstanceOf(AbortSignal);
  });

  it("maps every reason to its status", async () => {
    const table: Record<string, number> = {
      invalid: 400,
      "no-snapshot": 404,
      "not-html": 422,
      empty: 422,
      "redirect-stub": 422,
      "login-wall": 422,
      refused: 502,
      unavailable: 502,
      "archive-busy": 503,
      timeout: 504,
    };
    const snapshotUrl = `https://web.archive.org/web/${TS}/${URL_OK}`;
    for (const [reason, status] of Object.entries(table)) {
      h.build.mockResolvedValue({ ok: false, reason, message: `m-${reason}`, snapshotUrl });
      const res = await POST(good());
      expect(res.status, reason).toBe(status);
      expect(await res.json()).toEqual({ ok: false, reason, message: `m-${reason}`, snapshotUrl });
    }
  });

  it("answers 500 with a static message when the builder throws", async () => {
    h.build.mockRejectedValue(new Error("boom: secret detail"));
    const res = await POST(good());
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret detail");
  });

  it("sets no-store and nosniff on every answer", async () => {
    h.check.mockResolvedValueOnce({ ok: false, retryAfterS: 3 });
    const answers = [await POST(good()), await POST(req({}, { origin: "https://evil.test" })), await POST(req("x")), await POST(good())];
    for (const res of answers) {
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("joins the client's signal with an 8 second budget and exports the route config", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await POST(good());
    expect(timeout).toHaveBeenCalledWith(8000);
    timeout.mockRestore();
    const mod = await import("@/app/api/mirror/route");
    expect(mod.runtime).toBe("nodejs");
    expect(mod.dynamic).toBe("force-dynamic");
    expect(mod.maxDuration).toBe(10);
  });

  it("never calls console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) => vi.spyOn(console, k));
    h.build.mockRejectedValueOnce(new Error("x"));
    await POST(good());
    await POST(req("nope"));
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("mirror files stay storage-free (R6.7, R7.6)", () => {
  const root = path.resolve(__dirname, "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) files.push(p);
    }
  };
  walk(path.join(root, "lib/mirror"));
  walk(path.join(root, "app/api/mirror"));
  walk(path.join(root, "app/mirror"));

  it("finds the route files", () => {
    expect(files.some((f) => f.endsWith("app/api/mirror/route.ts"))).toBe(true);
    expect(files.some((f) => f.includes("app/mirror/"))).toBe(true);
  });

  it("imports no database, report code or file system, and has no console call", () => {
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/@neondatabase|lib\/report|node:fs|from "fs"|\bconsole\./);
    }
  });
});
