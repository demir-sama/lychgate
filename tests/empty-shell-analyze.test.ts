// Task 2 of empty-shell-snapshot: the scan keeps good captures and drops shells. Fake transport and resolver only.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { __clearArchiveCaches } from "@/lib/archive/wayback";
import { judgeCapture, LAST_ALIVE_MAX_FETCHES, SHELL_MAX_BYTES } from "@/lib/archive/last-alive";
import { parseHtml } from "@/lib/classify/html";
import { analyzeTarget, ScanContext } from "@/lib/scan/analyze";
import { html, lorem, mockResolver, mockTransport, type Route } from "./helpers";

const VINE = readFileSync(new URL("./fixtures/vine.html", import.meta.url), "utf8");
const MARK = "zzmarkerzz";
const page = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const target = (url: string, citeDate?: string) => ({ url, occurrences: [{ doc: "README.md", line: 1 }], citeDate, citeSource: citeDate ? ("user" as const) : ("none" as const) });

// ---- generated capture bodies (each checked with parseHtml so a wrong fixture fails loudly) ----
/** About 4.9 KB loader: title "Vine", empty mount point, spinner, bulk inside <script>. */
function loaderShell(n = 4883): string {
  const head = '<!DOCTYPE html><html><head><title>Vine</title></head><body><div id="app" class="loading"></div><script>';
  const tail = "</script></body></html>";
  return head + "x".repeat(Math.max(0, n - head.length - tail.length)) + tail;
}
/** Script-rendered real page: no readable text, bulk inside <script>, over SHELL_MAX_BYTES. */
function scriptApp(): string {
  return loaderShell(SHELL_MAX_BYTES + 5000);
}
/** 325 characters, meta refresh with a target, no text, no links. */
function ie6Stub(): string {
  const head = '<html><head><title>File has moved</title><meta http-equiv="refresh" content="0;URL=/windows/ie/ie6/default.mspx"></head><body><style>';
  const tail = "</style></body></html>";
  return head + "x".repeat(325 - head.length - tail.length) + tail;
}
/** Text and links: n words of text, a few anchors. */
function linkPage(words: number): string {
  return `<html><head><title>Old page</title></head><body><p>${MARK} ${lorem("w", words)}</p><a href="/a">a</a><a href="/b">b</a></body></html>`;
}

describe("generated fixtures are what they claim", () => {
  it("shell, app, stub and link pages", () => {
    const shell = parseHtml(loaderShell());
    expect(shell.text).toBe("");
    expect(shell.links).toHaveLength(0);
    expect(loaderShell().length).toBeGreaterThan(4800);
    expect(judgeCapture(loaderShell())).toBe("shell");
    expect(scriptApp().length).toBeGreaterThanOrEqual(SHELL_MAX_BYTES);
    expect(parseHtml(scriptApp()).text).toBe("");
    expect(judgeCapture(scriptApp())).toBe("alive");
    expect(ie6Stub()).toHaveLength(325);
    expect(parseHtml(ie6Stub()).metaRefresh).toBeDefined();
    expect(judgeCapture(ie6Stub())).toBe("alive");
    expect(judgeCapture(linkPage(150))).toBe("alive");
    expect(judgeCapture(VINE)).toBe("epitaph");
  });
});

// ---- a fake Wayback ----
type Kind = "app" | "shell" | "epitaph" | "link" | "stub";
type Archive = { original: string; rows: string[]; kinds: (ts: string) => Kind; listFails?: boolean };
const bodyOf = (k: Kind): string => (k === "app" ? scriptApp() : k === "shell" ? loaderShell() : k === "epitaph" ? VINE : k === "stub" ? ie6Stub() : linkPage(150));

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
    return page(bodyOf(a.kinds(ts)));
  };
  return { "https://web.archive.org/cdx/search/cdx*": cdx, "https://web.archive.org/web/*": raw };
}

async function run(url: string, routes: Record<string, Route | Response | number>, citeDate?: string) {
  const calls: Array<{ url: string; method: string }> = [];
  const ctx = new ScanContext({ transport: mockTransport(routes, calls), resolver: mockResolver() });
  const r = await analyzeTarget(target(url, citeDate), ctx);
  return { r, calls, ctx };
}
const reads = (calls: Array<{ url: string }>) => calls.filter((c) => /\/web\/\d{14}id_\//.test(c.url));
const stampsOf = (calls: Array<{ url: string }>) => reads(calls).map((c) => /(\d{14})id_/.exec(c.url)![1]);

/** One row per month, 2016-01 to 2019-12. */
const monthly = Array.from({ length: 48 }, (_, i) => `${2016 + Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, "0")}01000000`);
// Real pages up to and including 20170201004154, shells from 20170301002945; plus the 20180430154224 capture findSnapshot returns.
const vineRows = [...monthly.filter((t) => t < "20170201"), "20170201004154", "20170301002945", ...monthly.filter((t) => t > "20170301"), "20180430154224"].sort();
const vineKind = (ts: string): Kind => (ts <= "20170201004154" ? "app" : "shell");

beforeEach(() => __clearArchiveCaches());

describe("a vine-shaped archive", () => {
  it("offers the last real page, not the loader shell findSnapshot first returns", async () => {
    const archive: Archive = { original: "https://vine.co/", rows: vineRows, kinds: vineKind };
    const { r, calls } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.cls).toBe("ghost");
    expect(r.snapshot?.timestamp).toBe("20170201004154");
    expect(r.snapshot!.timestamp <= "20170201004154").toBe(true);
    expect(r.snapshot?.beforeCite).toBe(false);
    expect(r.onlyEpitaphs).toBeUndefined();
    // the body read back through the same fake is not a shell
    expect(judgeCapture(bodyOf(archive.kinds(r.snapshot!.timestamp)))).toBe("alive");
    const stamps = stampsOf(calls);
    expect(new Set(stamps).size).toBe(stamps.length);
    expect(stamps.length).toBeLessThanOrEqual(2 * LAST_ALIVE_MAX_FETCHES);
    expect(JSON.stringify(r)).not.toContain("loading");
  });

  it("a farewell newest and shells between: still the last real page", async () => {
    const rows = ["20160101000000", "20170201004154", "20170301002945", "20180430154224", "20261129000000"];
    const archive: Archive = { original: "https://vine.co/", rows, kinds: (ts) => (ts === "20261129000000" ? "epitaph" : vineKind(ts)) };
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.snapshot?.timestamp).toBe("20170201004154");
    expect(r.onlyEpitaphs).toBeUndefined();
  });
});

describe("every capture dead", () => {
  it("shells and epitaphs mixed give no snapshot and onlyEpitaphs", async () => {
    const rows = ["20170301002945", "20180430154224", "20261101000000", "20261129000000"];
    const archive: Archive = { original: "https://vine.co/", rows, kinds: (ts) => (ts >= "20261101" ? "epitaph" : "shell") };
    const { r, calls } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) }, "2012-06-01");
    expect(r.cls).toBe("ghost");
    expect(r.snapshot).toBeUndefined();
    expect(r.onlyEpitaphs).toBe(true);
    expect(stampsOf(calls).length).toBeLessThanOrEqual(2 * LAST_ALIVE_MAX_FETCHES);
    expect(JSON.stringify(r)).not.toContain("loading");
  });

  it("only shells: the same", async () => {
    const rows = ["20170301002945", "20180430154224"];
    const archive: Archive = { original: "https://vine.co/", rows, kinds: () => "shell" };
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) });
    expect(r.snapshot).toBeUndefined();
    expect(r.onlyEpitaphs).toBe(true);
  });

  it("a list failure after a shell first capture offers none and does not claim onlyEpitaphs", async () => {
    const rows = ["20160101000000", "20180430154224"];
    const archive: Archive = { original: "https://vine.co/", rows, kinds: (ts) => (ts === "20180430154224" ? "shell" : "app"), listFails: true };
    const { r } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) });
    expect(r.cls).toBe("ghost");
    expect(r.snapshot).toBeUndefined();
    expect(r.onlyEpitaphs).toBeUndefined();
  });
});

describe("lost-web preset shapes keep their snapshots", () => {
  const cases: Array<{ name: string; url: string; kind: Kind; ts: string; cite: string; before: boolean; gone: Route | Response }> = [
    { name: "ie6 redirect stub", url: "http://www.microsoft.com/windows/ie/ie6/", kind: "stub", ts: "20070520022904", cite: "2012-06-01", before: true, gone: page("gone", 404) },
    { name: "geocities-shaped page of about 1,350 characters", url: "http://www.geocities.com/SiliconValley/Lakes/", kind: "link", ts: "20000929044227", cite: "2012-06-01", before: true, gone: page("gone", 404) },
    { name: "del.icio.us-shaped page of about 5,700 characters", url: "http://del.icio.us/popular", kind: "link", ts: "20060221111722", cite: "2012-06-01", before: true, gone: page("gone", 404) },
    { name: "plus.google.com-shaped long page, after the cite date", url: "https://plus.google.com/", kind: "link", ts: "20190101000000", cite: "2012-06-01", before: false, gone: page("gone", 404) },
  ];
  for (const c of cases) {
    it(`${c.name}: kept, one body read`, async () => {
      const words = c.name.startsWith("geocities") ? 150 : 600;
      const archive: Archive = { original: c.url, rows: [c.ts], kinds: () => (c.kind === "link" ? "link" : c.kind) };
      const routes = { [c.url]: c.gone, ...archiveRoutes(archive) };
      // the body for "link" kind is linkPage(150); a longer page has the same verdict, checked here
      expect(judgeCapture(c.kind === "link" ? linkPage(words) : bodyOf(c.kind))).toBe("alive");
      const { r, calls } = await run(c.url, routes, c.cite);
      expect(r.cls).toBe("tombstone");
      expect(r.snapshot?.timestamp).toBe(c.ts);
      expect(r.snapshot?.beforeCite).toBe(c.before);
      expect(r.onlyEpitaphs).toBeUndefined();
      expect(reads(calls)).toHaveLength(1);
      const json = JSON.stringify(r);
      expect(json).not.toContain(MARK);
      expect(json).not.toContain("word");
    });
  }
});

describe("bounds", () => {
  it("many shells: reads per chooseLastAlive call stay within the cap and one per timestamp", async () => {
    const rows = Array.from({ length: 60 }, (_, i) => `${2012 + Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, "0")}01000000`);
    const archive: Archive = { original: "https://vine.co/", rows, kinds: (ts) => (ts >= rows[30] ? "shell" : "link") };
    const { r, calls } = await run("https://vine.co/", { "https://vine.co/": page(VINE), ...archiveRoutes(archive) });
    expect(r.snapshot?.timestamp).toBe(rows[29]);
    const stamps = stampsOf(calls);
    expect(new Set(stamps).size).toBe(stamps.length);
    expect(stamps.length).toBeLessThanOrEqual(LAST_ALIVE_MAX_FETCHES + 1);
    const json = JSON.stringify(r);
    expect(json).not.toContain(MARK);
    expect(json).not.toContain("loading");
  });

  it("a living link makes no Wayback request", async () => {
    const { r, calls } = await run("https://example.com/", { "https://example.com/": html(lorem("a", 200), "Example") }, "2012-06-01");
    expect(r.cls).toBe("living");
    expect(calls.filter((c) => /archive\.org/.test(c.url))).toEqual([]);
  });
});
