import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/report/route";

const neonState = vi.hoisted(() => ({ hits: 1 }));
vi.mock("@neondatabase/serverless", () => ({ neon: () => async () => [{ hits: neonState.hits }] }));
import { ReportInputSchema, badgeSvg, escapeXml, isReportId, newReportId, summarize, toShared } from "@/lib/report/report";
import type { LinkResult } from "@/lib/scan/types";

const CLASSES = ["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"] as const;

const result = (over: Partial<LinkResult> = {}): LinkResult => ({
  url: "https://example.com/a",
  cls: "tombstone",
  confidence: 0.9,
  reasons: ["Answered 404 Not Found."],
  status: 404,
  redirects: [{ status: 301, from: "http://example.com/a", to: "https://example.com/a" }],
  occurrences: [{ doc: "README.md", line: 3 }],
  snapshot: { timestamp: "20190501000000", url: "https://web.archive.org/web/20190501000000/https://example.com/a", beforeCite: true },
  ms: 120,
  ...over,
});

describe("shared reports (graveyard-ui R6.1)", () => {
  it("toShared drops redirects and timings and passes the schema", () => {
    const s = toShared(result());
    expect(s).not.toHaveProperty("redirects");
    expect(s).not.toHaveProperty("ms");
    expect(ReportInputSchema.safeParse({ source: "owner/repo", results: [s] }).success).toBe(true);
  });

  it("rejects unknown classes, empty reports and oversized ones", () => {
    const s = toShared(result());
    expect(ReportInputSchema.safeParse({ source: "x", results: [{ ...s, cls: "vampire" }] }).success).toBe(false);
    expect(ReportInputSchema.safeParse({ source: "x", results: [] }).success).toBe(false);
    expect(ReportInputSchema.safeParse({ source: "x", results: Array(301).fill(s) }).success).toBe(false);
  });

  it("property: health is recomputed server-side, stays in 0..100, and ignores restless/sealed", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...CLASSES), { maxLength: 300 }), (classes) => {
        const sum = summarize(classes.map((cls) => ({ cls })));
        expect(sum.total).toBe(classes.length);
        expect(sum.health).toBeGreaterThanOrEqual(0);
        expect(sum.health).toBeLessThanOrEqual(100);
        const withNoise = summarize([...classes, "restless", "sealed"].map((cls) => ({ cls: cls as (typeof CLASSES)[number] })));
        expect(withNoise.health).toBe(sum.health);
      }),
    );
  });

  it("all-living is 100, all-dead is 0, drifted counts half", () => {
    expect(summarize([{ cls: "living" }]).health).toBe(100);
    expect(summarize([{ cls: "tombstone" }, { cls: "zombie" }]).health).toBe(0);
    expect(summarize([{ cls: "drifted" }]).health).toBe(50);
  });

  it("ids are 12 readable characters and validated strictly", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newReportId()));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(isReportId(id)).toBe(true);
    expect(isReportId("abc")).toBe(false);
    expect(isReportId("../../etc/pw")).toBe(false);
    expect(isReportId("0000000000oo")).toBe(false);
  });
});

describe("README badge", () => {
  it("property: output is XML-safe for any label", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: -50, max: 200 }), (label, health) => {
        const svg = badgeSvg({ health, label });
        const text = svg.replace(/<[^>]+>/g, "");
        expect(text).not.toMatch(/[<>]/);
        expect(svg).toContain(escapeXml(label));
        const pct = Number(/(\d+)% alive/.exec(svg)![1]);
        expect(pct).toBeGreaterThanOrEqual(0);
        expect(pct).toBeLessThanOrEqual(100);
      }),
    );
  });

  it("colour tracks health and expired reports are grey", () => {
    expect(badgeSvg({ health: 95 })).toContain("#3f8f3a");
    expect(badgeSvg({ health: 70 })).toContain("#b07a12");
    expect(badgeSvg({ health: 10, dead: 4 })).toContain("4 dead");
    expect(badgeSvg({ health: null })).toContain("report expired");
  });
});

describe("shared reports carry the epitaph (epitaph R7.5, R8.1)", () => {
  const sentence = "Dear Vine Community, we have placed Vine in an archived state.";
  it("accepts an epitaph of up to 300 characters and rejects a longer one", () => {
    const s = toShared(result({ cls: "ghost", epitaph: sentence }));
    expect(s.epitaph).toBe(sentence);
    expect(ReportInputSchema.safeParse({ source: "x", results: [s] }).success).toBe(true);
    expect(ReportInputSchema.safeParse({ source: "x", results: [{ ...s, epitaph: "a".repeat(300) }] }).success).toBe(true);
    expect(ReportInputSchema.safeParse({ source: "x", results: [{ ...s, epitaph: "a".repeat(301) }] }).success).toBe(false);
  });

  it("toShared cuts the detector's 301-character cut sentence to 300", () => {
    expect(toShared(result({ cls: "ghost", epitaph: "a".repeat(300) + "…" })).epitaph).toHaveLength(300);
  });

  it("leaves the field out when there is none", () => {
    expect(toShared(result()).epitaph).toBeUndefined();
  });

  it("still recomputes health on the server", () => {
    const ok = toShared(result({ cls: "ghost", epitaph: sentence }));
    const parsed = ReportInputSchema.parse({ source: "x", results: [ok, { ...toShared(result({ cls: "living" })) }], health: 100 } as unknown);
    expect(summarize(parsed.results).health).toBe(50);
  });
});

describe("shared reports carry onlyEpitaphs (last-alive-snapshot R5.2)", () => {
  it("accepts true, accepts it omitted, refuses false and a string", () => {
    const s = toShared(result({ cls: "ghost", snapshot: undefined, onlyEpitaphs: true }));
    expect(s.onlyEpitaphs).toBe(true);
    const parse = (extra: unknown) => ReportInputSchema.safeParse({ source: "x", results: [{ ...s, onlyEpitaphs: extra }] }).success;
    expect(parse(true)).toBe(true);
    expect(parse(undefined)).toBe(true);
    expect(parse(false)).toBe(false);
    expect(parse("true")).toBe(false);
  });

  it("a result without it is unchanged", () => {
    const s = toShared(result());
    expect(s.onlyEpitaphs).toBeUndefined();
    expect(Object.keys(s)).toContain("url");
    expect(ReportInputSchema.safeParse({ source: "x", results: [s] }).success).toBe(true);
  });

  it("still recomputes health on the server", () => {
    const a = toShared(result({ cls: "ghost", snapshot: undefined, onlyEpitaphs: true }));
    const b = toShared(result({ cls: "living" }));
    const parsed = ReportInputSchema.parse({ source: "x", results: [a, b], health: 100 } as unknown);
    expect(summarize(parsed.results).health).toBe(50);
  });
});

describe("POST /api/report: shared limiter verdict (R3.9, R3.10)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    neonState.hits = 1;
  });
  it("answers 429 with retry-after when the store says refused", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:pw@db.example/neon");
    neonState.hits = 100000;
    const res = await POST(new Request("http://localhost/api/report", { method: "POST", headers: { "x-forwarded-for": "198.51.100.204" }, body: "{}" }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });
});
