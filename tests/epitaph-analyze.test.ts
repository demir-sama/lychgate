import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { __clearArchiveCaches } from "@/lib/archive/wayback";
import { parseHtml } from "@/lib/classify/html";
import { analyzeTarget, ScanContext } from "@/lib/scan/analyze";
import { html, lorem, mockResolver, mockTransport, redirect, type Route } from "./helpers";

const VINE = readFileSync(new URL("./fixtures/vine.html", import.meta.url), "utf8");
const page = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const target = (url: string, citeDate?: string) => ({ url, occurrences: [{ doc: "README.md", line: 1 }], citeDate, citeSource: citeDate ? ("user" as const) : ("none" as const) });

const CDX = "https://web.archive.org/cdx/search/cdx*";
/** CDX answers: `before` for a query with a `to` bound, `latest` otherwise. */
const cdx = (before: string | null, latest: string | null, original: string): Route => (u) => {
  const ts = u.searchParams.has("to") ? before : latest;
  const rows = ts ? [["timestamp", "statuscode", "original"], [ts, "200", original]] : [["timestamp", "statuscode", "original"]];
  return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
};

async function run(url: string, routes: Record<string, Route | Response | number>, citeDate?: string) {
  const calls: Array<{ url: string; method: string }> = [];
  const ctx = new ScanContext({ transport: mockTransport(routes, calls), resolver: mockResolver() });
  const r = await analyzeTarget(target(url, citeDate), ctx);
  return { r, calls, ctx };
}
const archiveCalls = (calls: Array<{ url: string }>) => calls.filter((c) => /web\.archive\.org|archive\.org\/wayback/.test(c.url));

beforeEach(() => __clearArchiveCaches());

describe("Vine fixture (epitaph R3, R4)", () => {
  it("fixture is a real capture and is short visible text", () => {
    expect(VINE.trimStart().startsWith("<!--")).toBe(true);
    expect(VINE.split("-->")[0].toLowerCase()).toContain("real capture");
    expect(parseHtml(VINE).text.length).toBeLessThan(1200);
  });

  it("classifies the homepage as a ghost and carries the sentence", async () => {
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), [CDX]: cdx("20120520000000", "20160101000000", "https://vine.co/") }, "2012-06-01");
    expect(r.cls).toBe("ghost");
    expect(r.epitaph).toBeTruthy();
    expect(r.epitaph).toContain("archived state");
    expect(r.epitaph).toBe("We have now placed Vine in an archived state.");
    expect(r.reasons[0]).toContain(r.epitaph!);
  });

  it("attaches the pre-cite snapshot when the archive has one", async () => {
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), [CDX]: cdx("20120520000000", "20160101000000", "https://vine.co/") }, "2012-06-01");
    expect(r.snapshot?.beforeCite).toBe(true);
    expect(r.snapshot?.timestamp).toBe("20120520000000");
  });

  it("falls back to the latest capture with beforeCite false", async () => {
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), [CDX]: cdx(null, "20160101000000", "https://vine.co/") }, "2012-06-01");
    expect(r.cls).toBe("ghost");
    expect(r.snapshot?.beforeCite).toBe(false);
    expect(r.snapshot?.timestamp).toBe("20160101000000");
  });

  it("does not spend the soft-404 probe budget", async () => {
    const { ctx, calls } = await run("https://vine.co/", { "https://vine.co/": page(VINE) }, "2012-06-01");
    expect(ctx.probeBudget).toBe(60);
    expect(calls.some((c) => c.url.includes("not-a-real-page"))).toBe(false);
  });

  it("skips the soft-404 probe for a deep epitaph page too", async () => {
    const { r, ctx } = await run("https://shop.example/gone/", { "https://shop.example/gone/": page(VINE) });
    expect(r.cls).toBe("ghost");
    expect(ctx.probeBudget).toBe(60);
  });
});

describe("healthy homepage and regressions (R2.6, R3.5, R4.2)", () => {
  it("a healthy homepage with a cite date makes no Wayback request", async () => {
    const { r, calls } = await run("https://example.com/", { "https://example.com/": html(lorem("a", 200), "Example Domain") }, "2012-06-01");
    expect(r.cls).toBe("living");
    expect(r.epitaph).toBeUndefined();
    expect(r.snapshot).toBeUndefined();
    expect(archiveCalls(calls)).toEqual([]);
    expect(r.reasons[0]).toBe("HTTP 200.");
  });

  it("a redirect to a long blog post stays drifted with its snapshot", async () => {
    const post = html(`<p>${lorem("news", 400)} The old community product has been shut down in a long retrospective.</p>`, "Update");
    const { r } = await run(
      "https://plus.example/",
      { "https://plus.example/": redirect("https://blog.example.org/2023/post"), "https://blog.example.org/2023/post": post, [CDX]: cdx("20120520000000", "20120520000000", "https://plus.example/") },
      "2012-06-01",
    );
    expect(r.cls).toBe("drifted");
    expect(r.epitaph).toBeUndefined();
    expect(r.snapshot).toBeDefined();
  });

  it("twitter.com/user to x.com/user stays living", async () => {
    const { r } = await run("https://twitter.example/user", { "https://twitter.example/user": redirect("https://x.example/user"), "https://x.example/user": html(lorem("t", 200), "User") });
    expect(r.cls).toBe("living");
  });

  it("a parked page is a zombie", async () => {
    const { r } = await run("https://parked.example/", { "https://parked.example/": html("<p>This domain is for sale. Buy this domain today.</p>", "parked.example") });
    expect(r.cls).toBe("zombie");
  });

  it("a 404 is a tombstone", async () => {
    const { r } = await run("https://example.com/missing", { "https://example.com/missing": page("nope", 404) });
    expect(r.cls).toBe("tombstone");
  });

  it("an archive URL stays living even when its copy is a farewell", async () => {
    const u = "https://web.archive.org/web/20120601000000/https://vine.co/";
    const { r } = await run(u, { [u]: page(VINE) });
    expect(r.cls).toBe("living");
    expect(r.epitaph).toBeUndefined();
  });
});
