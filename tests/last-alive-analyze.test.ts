import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { __clearArchiveCaches } from "@/lib/archive/wayback";
import { findLastAlive, LAST_ALIVE_MAX_FETCHES } from "@/lib/archive/last-alive";
import { analyzeTarget, ScanContext } from "@/lib/scan/analyze";
import { html, lorem, mockResolver, mockTransport, redirect, type Route } from "./helpers";

const VINE = readFileSync(new URL("./fixtures/vine.html", import.meta.url), "utf8");
const MARK = "zzmarkerzz";
const page = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const longPage = () => `<!doctype html><html><head><title>Old</title></head><body><p>${MARK} ${lorem("old", 300)}</p></body></html>`;
const target = (url: string, citeDate?: string) => ({ url, occurrences: [{ doc: "README.md", line: 1 }], citeDate, citeSource: citeDate ? ("user" as const) : ("none" as const) });

type Archive = { rows: string[]; epitaphs: Set<string>; listFails?: boolean; original: string };

/** A fake Wayback: CDX (plain, `to`-bounded and monthly list) and the raw `id_` bodies. */
function archiveRoutes(a: Archive): Record<string, Route> {
  const cdx: Route = (u) => {
    const head = ["timestamp", "statuscode", "original"];
    const body = (rows: string[]) => new Response(JSON.stringify([head, ...rows.map((t) => [t, "200", a.original])]), { status: 200, headers: { "content-type": "application/json" } });
    if (u.searchParams.has("collapse")) return a.listFails ? new Response("boom", { status: 500 }) : body(a.rows);
    const to = u.searchParams.get("to");
    const rows = to ? a.rows.filter((t) => t <= to) : a.rows;
    return body(rows.slice(-3));
  };
  const raw: Route = (u) => {
    const ts = /\/web\/(\d{14})id_\//.exec(u.pathname)?.[1] ?? "";
    return page(a.epitaphs.has(ts) ? VINE : longPage());
  };
  return { "https://web.archive.org/cdx/search/cdx*": cdx, "https://web.archive.org/web/*": raw };
}

async function run(url: string, routes: Record<string, Route | Response | number>, citeDate?: string, tweak?: (ctx: ScanContext) => void) {
  const calls: Array<{ url: string; method: string }> = [];
  const ctx = new ScanContext({ transport: mockTransport(routes, calls), resolver: mockResolver() });
  tweak?.(ctx);
  const r = await analyzeTarget(target(url, citeDate), ctx);
  return { r, calls, ctx };
}
const reads = (calls: Array<{ url: string }>) => calls.filter((c) => /\/web\/\d{14}id_\//.test(c.url));
const lists = (calls: Array<{ url: string }>) => calls.filter((c) => c.url.includes("/cdx/") && c.url.includes("collapse="));

beforeEach(() => __clearArchiveCaches());

describe("findLastAlive in analyzeTarget (R4, R5.1, R9)", () => {
  it("vine: newest captures are eulogies, an older long page is offered, not the eulogy", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20160101000000", "20161201000000", "20261101000000", "20261129000000"], epitaphs: new Set(["20261101000000", "20261129000000"]) };
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.cls).toBe("ghost");
    expect(r.snapshot?.timestamp).toBe("20161201000000");
    expect(r.snapshot?.beforeCite).toBe(false);
    expect(r.onlyEpitaphs).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain(MARK);
  });

  it("a before-cite capture that is alive is kept: one body read, no list query", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20120520000000", "20161201000000", "20261129000000"], epitaphs: new Set(["20261129000000"]) };
    const { r, calls } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.snapshot).toMatchObject({ timestamp: "20120520000000", beforeCite: true });
    expect(r.onlyEpitaphs).toBeUndefined();
    expect(reads(calls)).toHaveLength(1);
    expect(lists(calls)).toHaveLength(0);
  });

  it("every capture an epitaph: no snapshot and onlyEpitaphs", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20261101000000", "20261129000000"], epitaphs: new Set(["20261101000000", "20261129000000"]) };
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.cls).toBe("ghost");
    expect(r.snapshot).toBeUndefined();
    expect(r.onlyEpitaphs).toBe(true);
  });

  it("every capture an epitaph and no cite date: the same", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20261101000000", "20261129000000"], epitaphs: new Set(["20261101000000", "20261129000000"]) };
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) });
    expect(r.snapshot).toBeUndefined();
    expect(r.onlyEpitaphs).toBe(true);
  });

  it("no cite date and an alive newest capture behaves as today: beforeCite false, one body read", async () => {
    const original = "https://example.com/missing";
    const archive: Archive = { original, rows: ["20180101000000", "20190101000000"], epitaphs: new Set() };
    const { r, calls } = await run(original, { [original]: page("nope", 404), ...archiveRoutes(archive) });
    expect(r.cls).toBe("tombstone");
    expect(r.snapshot).toMatchObject({ timestamp: "20190101000000", beforeCite: false });
    expect(r.onlyEpitaphs).toBeUndefined();
    expect(reads(calls)).toHaveLength(1);
    expect(lists(calls)).toHaveLength(0);
  });

  it("a list failure with no first capture falls back to the latest capture", async () => {
    const original = "https://example.com/missing";
    const archive: Archive = { original, rows: ["20160101000000"], epitaphs: new Set(), listFails: true };
    // With a cite date earlier than every capture, the bounded query is empty and the list fails.
    const { r } = await run(original, { [original]: page("nope", 404), ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.snapshot).toMatchObject({ timestamp: "20160101000000", beforeCite: false });
    expect(r.onlyEpitaphs).toBeUndefined();
  });

  it("a list failure with an epitaph first capture offers none and does not claim onlyEpitaphs", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20160101000000", "20261129000000"], epitaphs: new Set(["20261129000000"]), listFails: true };
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) });
    expect(r.cls).toBe("ghost");
    expect(r.snapshot).toBeUndefined();
    expect(r.onlyEpitaphs).toBeUndefined();
  });

  it("lastAliveBudget 0 uses today's calls: the latest capture, no body read, no list", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20160101000000", "20261129000000"], epitaphs: new Set(["20261129000000"]) };
    const { r, calls } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, undefined, (c) => {
      c.lastAliveBudget = 0;
    });
    expect(r.snapshot?.timestamp).toBe("20261129000000");
    expect(reads(calls)).toHaveLength(0);
    expect(lists(calls)).toHaveLength(0);
  });

  it("each dead link spends one unit of the budget, which starts at 40", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20160101000000"], epitaphs: new Set() };
    const { ctx } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) });
    expect(new ScanContext().lastAliveBudget).toBe(40);
    expect(ctx.lastAliveBudget).toBe(39);
  });

  it("a living link makes no Wayback request", async () => {
    const { r, calls } = await run("https://example.com/", { "https://example.com/": html(lorem("a", 200), "Example") }, "2012-06-01");
    expect(r.cls).toBe("living");
    expect(calls.filter((c) => /archive\.org/.test(c.url))).toEqual([]);
  });

  it("a drifted link keeps today's requests: no list query, budget untouched", async () => {
    const original = "https://plus.example/";
    const archive: Archive = { original, rows: ["20120520000000"], epitaphs: new Set() };
    const post = html(`<p>${lorem("news", 400)} The old community product has been shut down in a long retrospective.</p>`, "Update");
    const { r, calls, ctx } = await run(original, { [original]: redirect("https://blog.example.org/2023/post"), "https://blog.example.org/2023/post": post, ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.cls).toBe("drifted");
    expect(r.snapshot?.timestamp).toBe("20120520000000");
    expect(lists(calls)).toHaveLength(0);
    expect(ctx.lastAliveBudget).toBe(40);
  });

  it("a ghost whose drift step already found a snapshot keeps it", async () => {
    const original = "https://ghost.example/gone/page";
    const same = html(`<p>${lorem("g", 300)}</p>`, "Gone");
    const archive: Archive = { original, rows: ["20120520000000", "20261129000000"], epitaphs: new Set(["20261129000000"]) };
    const { r, ctx } = await run(original, { [original]: same, "https://ghost.example/gone/*": same, ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.cls).toBe("ghost");
    expect(r.snapshot).toMatchObject({ timestamp: "20120520000000", beforeCite: true });
    expect(ctx.lastAliveBudget).toBe(40);
  });

  it("an aborted scan makes no last-alive request", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: ["20160101000000"], epitaphs: new Set() };
    const calls: Array<{ url: string; method: string }> = [];
    const ac = new AbortController();
    ac.abort();
    const ctx = new ScanContext({ transport: mockTransport({ "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, calls), resolver: mockResolver() }, ac.signal);
    const r = await analyzeTarget(target("https://vine.co/", "2012-06-01"), ctx);
    expect(r.snapshot).toBeUndefined();
    expect(reads(calls)).toHaveLength(0);
  });

  it("many eulogies: body reads stay within the bound and the result carries no page text", async () => {
    const rows = Array.from({ length: 60 }, (_, i) => `${2012 + Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, "0")}01000000`);
    const epitaphs = new Set(rows.slice(30));
    const archive: Archive = { original: "https://vine.co/", rows, epitaphs };
    const { r, calls } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) });
    expect(r.snapshot).toBeDefined();
    expect(epitaphs.has(r.snapshot!.timestamp)).toBe(false);
    expect(r.snapshot!.timestamp).toBe(rows[29]);
    const stamps = reads(calls).map((c) => /(\d{14})id_/.exec(c.url)![1]);
    expect(new Set(stamps).size).toBe(stamps.length);
    expect(stamps.length).toBeLessThanOrEqual(1 + LAST_ALIVE_MAX_FETCHES);
    const json = JSON.stringify(r);
    expect(json).not.toContain(MARK);
    expect(json).not.toContain("lorem");
  });
});

describe("findLastAlive directly (R4.1)", () => {
  it("never throws, even when every request fails", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const deps = { transport: mockTransport({ "https://web.archive.org/*": 500 }, calls), resolver: mockResolver() };
    const out = await findLastAlive("https://x.example/", new Date("2012-06-01"), deps);
    expect(out).toEqual({ snapshot: null, beforeCite: false, onlyEpitaphs: false });
  });

  it("uses the injected body reader", async () => {
    const archive: Archive = { original: "https://x.example/", rows: ["20160101000000", "20170101000000"], epitaphs: new Set() };
    const deps = { transport: mockTransport(archiveRoutes(archive)), resolver: mockResolver() };
    const seen: string[] = [];
    const out = await findLastAlive("https://x.example/", null, deps, async (s) => {
      seen.push(s.timestamp);
      return s.timestamp === "20170101000000" ? VINE : longPage();
    });
    expect(out.snapshot?.timestamp).toBe("20160101000000");
    expect(out.onlyEpitaphs).toBe(false);
    expect(seen).toContain("20170101000000");
  });
});
