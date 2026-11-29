import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const neonState = vi.hoisted(() => ({ hits: 1, calls: 0 }));
vi.mock("@neondatabase/serverless", () => ({
  neon: () => async () => {
    neonState.calls++;
    return [{ hits: neonState.hits }];
  },
}));

import * as route from "@/app/api/check/route";

const EXT = `chrome-extension://${"b".repeat(32)}`;
let n = 0;
const ip = () => `198.51.100.${(n++ % 250) + 1}`;
const req = (body: unknown, opts: { origin?: string | null; ip?: string; headers?: Record<string, string> } = {}) => {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": opts.ip ?? ip(), ...opts.headers };
  if (opts.origin !== null) headers.origin = opts.origin ?? EXT;
  return new Request("http://localhost/api/check", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
};
const sealed = "http://169.254.169.254/latest/";

afterEach(() => {
  vi.unstubAllEnvs();
  neonState.hits = 1;
  neonState.calls = 0;
});

describe("schema (R1.3)", () => {
  const bad = async (body: unknown) => {
    const r = await route.POST(req(body));
    expect(r.status).toBe(400);
    expect(r.headers.get("access-control-allow-origin")).toBe(EXT);
    return (await r.json()).error as string;
  };
  it("accepts 1 and 100 entries, refuses 0 and 101", async () => {
    expect((await route.POST(req({ urls: [sealed] }))).status).toBe(200);
    const hundred = Array.from({ length: 100 }, (_, i) => `http://10.0.0.${i}/`);
    expect((await route.POST(req({ urls: hundred }))).status).toBe(200);
    await bad({ urls: [] });
    await bad({ urls: [...hundred, "http://10.0.1.1/"] });
  });
  it("refuses 2,049 characters, non-URLs and extra keys without echoing them", async () => {
    const long = `http://10.0.0.1/${"a".repeat(2049 - 16)}`;
    expect(long).toHaveLength(2049);
    expect(await bad({ urls: [long] })).toMatch(/urls\.0/);
    expect((await route.POST(req({ urls: [`http://10.0.0.1/${"a".repeat(2048 - 16)}`] }))).status).toBe(200);
    const msg = await bad({ urls: [sealed, "ftp://secret-host.example/"] });
    expect(msg).toMatch(/urls\.1/);
    expect(msg).not.toContain("secret-host");
    const extra = await bad({ urls: [sealed], leakyKey: 1 });
    expect(extra).not.toContain("leakyKey");
    await bad({ urls: "http://a.example/" });
    await bad([sealed]);
  });
  it("answers malformed JSON with 400 'Send JSON.'", async () => {
    const r = await route.POST(req("{nope"));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("Send JSON.");
  });
});

describe("size cap (R1.3)", () => {
  it("413 by Content-Length", async () => {
    const r = await route.POST(req({ urls: [sealed] }, { headers: { "content-length": "262145" } }));
    expect(r.status).toBe(413);
    expect(r.headers.get("access-control-allow-origin")).toBe(EXT);
  });
  it("413 by bytes read", async () => {
    const r = await route.POST(req(`{"urls":["${"a".repeat(262_200)}"]}`));
    expect(r.status).toBe(413);
  });
});

describe("limiter (R1.4)", () => {
  it("429 with retry-after and the plain message, with ACAO", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:pw@db.example/neon");
    neonState.hits = 100000;
    const r = await route.POST(req({ urls: [sealed] }));
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect((await r.json()).error).toMatch(/^Too many checks\. Try again in \d+s\.$/);
    expect(r.headers.get("access-control-allow-origin")).toBe(EXT);
  });
  it("allows 3 per window in memory, then refuses", async () => {
    const same = "198.51.100.254";
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await route.POST(req({ urls: [sealed] }, { ip: same }))).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
  it("a refused origin spends no quota and reads no body", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:pw@db.example/neon");
    const r = req({ urls: [sealed] }, { origin: "https://evil.example" });
    const res = await route.POST(r);
    expect(res.status).toBe(403);
    expect(neonState.calls).toBe(0);
    expect(r.bodyUsed).toBe(false);
  });
});

describe("answers (R1.5 to R1.8)", () => {
  it("200 is one JSON object with no-store and nosniff", async () => {
    const r = await route.POST(req({ urls: [sealed, sealed, "http://127.0.0.1/"] }));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const body = await r.json();
    expect(Object.keys(body)).toEqual(["results"]);
    expect(body.results).toHaveLength(2);
    expect(body.results[0]).toMatchObject({ url: sealed, cls: "sealed" });
  });
  it("500 is static and carries ACAO", async () => {
    vi.resetModules();
    vi.doMock("@/lib/check/check", () => ({ checkUrls: async () => { throw new Error("db password hunter2"); } }));
    const fresh = await import("@/app/api/check/route");
    const r = await fresh.POST(req({ urls: [sealed] }));
    expect(r.status).toBe(500);
    expect((await r.json()).error).toBe("Couldn't check those links. Try again.");
    expect(r.headers.get("access-control-allow-origin")).toBe(EXT);
    vi.doUnmock("@/lib/check/check");
    vi.resetModules();
  });
  it("never writes to console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));
    await route.POST(req({ urls: [sealed] }));
    await route.POST(req("{nope"));
    await route.POST(req({ urls: [] }));
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});

describe("route surface (R1.1, R1.10)", () => {
  it("exports POST and OPTIONS only", () => {
    const exported = Object.keys(route).filter((k) => /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(k)).sort();
    expect(exported).toEqual(["OPTIONS", "POST"]);
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(60);
  });
  it("nothing else under app/ or components/ names /api/check", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(tsx?|mdx?|css)$/.test(f) && p !== join(process.cwd(), "app/api/check/route.ts") && readFileSync(p, "utf8").includes("/api/check")) hits.push(p);
      }
    };
    walk(join(process.cwd(), "app"));
    walk(join(process.cwd(), "components"));
    expect(hits).toEqual([]);
  });
});
