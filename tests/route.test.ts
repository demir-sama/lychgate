import { afterEach, describe, expect, it, vi } from "vitest";

const neonState = vi.hoisted(() => ({ hits: 1, calls: 0 }));
vi.mock("@neondatabase/serverless", () => ({
  neon: () => async () => {
    neonState.calls++;
    return [{ hits: neonState.hits }];
  },
}));

import { POST } from "@/app/api/scan/route";
import { ScanInputSchema } from "@/lib/scan/input";

const req = (body: unknown, ip = "203.0.113.50") =>
  new Request("http://localhost/api/scan", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("POST /api/scan", () => {
  it("validates input", async () => {
    expect((await POST(req("not json", "198.51.100.1"))).status).toBe(400);
    const r = await POST(req({ kind: "site", url: "x" }, "198.51.100.2"));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/url/);
    expect((await POST(req({ kind: "nope" }, "198.51.100.3"))).status).toBe(400);
  });
  it("streams NDJSON events (SSRF targets are sealed without network)", async () => {
    const r = await POST(req({ kind: "markdown", text: "[x](http://169.254.169.254/latest/meta-data/)" }, "198.51.100.4"));
    expect(r.headers.get("content-type")).toContain("application/x-ndjson");
    const lines = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0].type).toBe("meta");
    expect(lines[1]).toMatchObject({ type: "result", result: { cls: "sealed" } });
    expect(lines.at(-1).type).toBe("done");
  });
  it("rate limits per IP", async () => {
    let last = 0;
    for (let i = 0; i < 7; i++) last = (await POST(req({ kind: "markdown", text: "no links" }, "198.51.100.99"))).status;
    expect(last).toBe(429);
  });
  it("schema accepts optional empty cite dates and rejects bad ones", () => {
    expect(ScanInputSchema.safeParse({ kind: "markdown", text: "x", citeDate: "" }).success).toBe(true);
    expect(ScanInputSchema.safeParse({ kind: "markdown", text: "x", citeDate: "2015-01-01" }).success).toBe(true);
    expect(ScanInputSchema.safeParse({ kind: "markdown", text: "x", citeDate: "yesterday" }).success).toBe(false);
  });
});

describe("POST /api/scan: shared limiter verdict (R3.9, R3.10)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    neonState.hits = 1;
  });
  it("answers 429 with retry-after when the store says refused", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:pw@db.example/neon");
    neonState.hits = 100000;
    const res = await POST(req({ kind: "markdown", text: "no links" }, "198.51.100.201"));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });
});

describe("POST /api/scan: browser cross-origin refusal (R4.3, R4.5)", () => {
  const withHeaders = (headers: Record<string, string>, ip: string) =>
    new Request("http://localhost/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip, ...headers },
      body: JSON.stringify({ kind: "markdown", text: "no links" }),
    });
  afterEach(() => {
    vi.unstubAllEnvs();
    neonState.calls = 0;
  });

  it("scans a request from the page itself", async () => {
    const res = await POST(withHeaders({ origin: "http://localhost", "sec-fetch-site": "same-origin" }, "198.51.100.211"));
    expect(res.status).toBe(200);
    await res.text();
  });
  it("refuses an evil Origin with 403 and the stated body", async () => {
    const res = await POST(withHeaders({ origin: "https://evil.example" }, "198.51.100.212"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Cross-origin requests are not accepted here." });
  });
  it("refuses Sec-Fetch-Site cross-site and same-site", async () => {
    expect((await POST(withHeaders({ "sec-fetch-site": "cross-site" }, "198.51.100.213"))).status).toBe(403);
    expect((await POST(withHeaders({ "sec-fetch-site": "same-site" }, "198.51.100.214"))).status).toBe(403);
  });
  it("scans a bare script with no browser headers", async () => {
    const res = await POST(withHeaders({}, "198.51.100.215"));
    expect(res.status).toBe(200);
    await res.text();
  });
  it("does not touch the limiter for a refused request", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:pw@db.example/neon");
    neonState.calls = 0;
    const res = await POST(withHeaders({ origin: "https://evil.example" }, "198.51.100.216"));
    expect(res.status).toBe(403);
    expect(neonState.calls).toBe(0);
    const ok = await POST(withHeaders({}, "198.51.100.217"));
    expect(neonState.calls).toBeGreaterThan(0);
    await ok.text();
  });
});
