import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";

vi.mock("@neondatabase/serverless", () => ({ neon: () => async () => [{ hits: 1 }] }));

import { OPTIONS, POST } from "@/app/api/check/route";
import { corsHeaders, extensionOrigin, PREFLIGHT_HEADERS, refusal } from "@/lib/check/cors";

const EXT = `chrome-extension://${"a".repeat(32)}`;
const mk = (method: string, origin: string | null, ip = "203.0.113.10") => {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": ip };
  if (origin !== null) headers.origin = origin;
  return new Request("http://localhost/api/check", { method, headers, body: method === "POST" ? JSON.stringify({ urls: ["http://169.254.169.254/"] }) : undefined });
};
const withOrigin = (origin: string | null) => mk("POST", origin);

describe("extensionOrigin (R2.1)", () => {
  it.each([
    [EXT, EXT],
    [`chrome-extension://${"p".repeat(32)}`, `chrome-extension://${"p".repeat(32)}`],
    ["https://lychgate-taupe.vercel.app", null],
    ["null", null],
    ["", null],
    [`chrome-extension://${"a".repeat(31)}`, null],
    [`chrome-extension://${"a".repeat(33)}`, null],
    [`chrome-extension://${"q".repeat(32)}`, null],
    [`chrome-extension://${"A".repeat(32)}`, null],
    [`${EXT}/`, null],
    [`${EXT}/path`, null],
  ])("%s", (origin, expected) => {
    expect(extensionOrigin(withOrigin(origin))).toBe(expected);
  });
  it("is null without the header", () => expect(extensionOrigin(withOrigin(null))).toBeNull());
  it("only the extension pattern passes (property)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const got = extensionOrigin(withOrigin(s.replace(/[^\x20-\x7e]/g, "")));
        if (got !== null) expect(got).toMatch(/^chrome-extension:\/\/[a-p]{32}$/);
      }),
    );
    fc.assert(fc.property(fc.stringMatching(/^[a-p]{32}$/), (id) => extensionOrigin(withOrigin(`chrome-extension://${id}`)) === `chrome-extension://${id}`));
  });
});

describe("OPTIONS /api/check (R2.2, R2.4)", () => {
  it("answers 204 with the exact headers for an extension origin", async () => {
    const r = await OPTIONS(mk("OPTIONS", EXT));
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe(EXT);
    expect(r.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
    expect(r.headers.get("access-control-allow-headers")).toBe("content-type");
    expect(r.headers.get("access-control-max-age")).toBe("600");
    expect(r.headers.get("vary")).toBe("Origin");
    expect(r.headers.get("access-control-allow-credentials")).toBeNull();
    expect(PREFLIGHT_HEADERS["access-control-max-age"]).toBe("600");
  });
  it.each(["https://evil.example", "null", "", null])("refuses %s", async (origin) => {
    const r = await OPTIONS(mk("OPTIONS", origin));
    expect(r.status).toBe(403);
    expect([...r.headers.keys()].filter((k) => k.startsWith("access-control-"))).toEqual([]);
    expect(r.headers.get("vary")).toBe("Origin");
    expect((await r.json()).error).toBe("Only the Lychgate Lens may call this route.");
  });
});

describe("POST /api/check origin gate (R2.3 to R2.5)", () => {
  it("carries ACAO and Vary on a 200, never credentials or a wildcard", async () => {
    const r = await POST(mk("POST", EXT, "203.0.113.11"));
    expect(r.status).toBe(200);
    expect(r.headers.get("access-control-allow-origin")).toBe(EXT);
    expect(r.headers.get("vary")).toBe("Origin");
    expect(r.headers.get("access-control-allow-credentials")).toBeNull();
    expect(r.headers.get("access-control-allow-origin")).not.toBe("*");
  });
  it.each(["https://lychgate-taupe.vercel.app", "null", "", null, `${EXT}/x`])("refuses %s with 403 and Vary", async (origin) => {
    const r = await POST(mk("POST", origin, "203.0.113.12"));
    expect(r.status).toBe(403);
    expect(r.headers.get("vary")).toBe("Origin");
    expect([...r.headers.keys()].filter((k) => k.startsWith("access-control-"))).toEqual([]);
  });
  it("corsHeaders and refusal have the documented shape", () => {
    expect(corsHeaders(EXT)).toEqual({ "access-control-allow-origin": EXT, vary: "Origin" });
    expect(refusal().status).toBe(403);
  });
  it("any random origin string never gets an ACAO unless it matches (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 60 }), async (s) => {
        const origin = s.replace(/[^\x20-\x7e]/g, "").trim();
        const r = await OPTIONS(mk("OPTIONS", origin));
        const acao = r.headers.get("access-control-allow-origin");
        if (acao !== null) expect(acao).toMatch(/^chrome-extension:\/\/[a-p]{32}$/);
        else expect(r.status).toBe(403);
      }),
      { numRuns: 50 },
    );
  });
});
