import fc from "fast-check";
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { __clearArchiveCaches } from "@/lib/archive/wayback";
import { analyzeTarget, backoffMs, MAX_RATE_RETRIES, ScanContext } from "@/lib/scan/analyze";
import { LINK_CLASSES, NEEDS_RESURRECTION } from "@/lib/classify/classify";
import { collect, healthScore, runScan, summarize } from "@/lib/scan/engine";
import { citeDatesFromHistory, fetchRaw, GitHubClient, isRepoName, MAX_MD_FILES, parseRepoInput, rankMarkdownPaths } from "@/lib/github/repo";
import type { LinkResult } from "@/lib/scan/types";
import { collectDocs, collectGitHub, collectMarkdown, collectSite, parseSitemap, REFUSED_MESSAGE } from "@/lib/scan/sources";
import { html, lorem, mockResolver, mockTransport, redirect, type Route } from "./helpers";
import { MAX_WAYBACK_LOOKUPS, WAYBACK_DETAIL_TEMPLATE, WAYBACK_TEMPLATE, wayBackCount, wayBackLine, wayBackTargets } from "@/lib/scan/wayback";

// core-rebuild task 5 pin test for lib/github/repo.ts, lib/scan/sources.ts, lib/scan/analyze.ts, lib/scan/engine.ts, lib/scan/wayback.ts.
// The recorded tables (EXP: wayback 13 rows, analyze 18, repo 72, collect 62, engine 21) were recorded from the OLD code on 29 Nov 2026
// by running the case code below through a throwaway script (not committed) with fake transports and resolvers, then pasting the answers.
// The suite passed on the old code before any of the five files was removed. No test here uses the live network.
// Timing (`ms`), the random probe address and engine-specific JSON messages are left out of the recorded answers.

type Routes = Record<string, Route | Response | number>;
type Out = { name: string; out: unknown };

const VINE = fs.readFileSync(new URL("./fixtures/vine.html", import.meta.url), "utf8");
const ARTICLE = lorem("article", 200);
const SHELL = lorem("shell", 150);
const BOOTSTRAP = { services: [[["com", "example"], ["https://rdap.test/"]]] };
const rdapAt = (d: string) => Response.json({ events: [{ eventAction: "registration", eventDate: d }] });
const cdxRoute: Route = (u) => {
  const url = u.searchParams.get("url")!;
  return Response.json([["timestamp", "statuscode", "original"], [u.searchParams.has("to") ? "20120520000000" : "20160101000000", "200", url]]);
};
const base = (): Routes => ({
  "https://data.iana.org/rdap/dns.json": Response.json(BOOTSTRAP),
  "https://rdap.test/domain/*": rdapAt("2000-01-01T00:00:00Z"),
  "https://web.archive.org/cdx/search/cdx*": cdxRoute,
});
const rnd = (v: number) => Math.round(v * 1000) / 1000;
const proj = (r: Awaited<ReturnType<typeof analyzeTarget>>) => ({
  cls: r.cls,
  confidence: r.confidence,
  reasons: r.reasons,
  status: r.status,
  finalUrl: r.finalUrl,
  redirects: r.redirects,
  title: r.title,
  citeSource: r.citeSource,
  snapshot: r.snapshot,
  drift: r.drift === undefined ? undefined : rnd(r.drift),
  epitaph: r.epitaph,
  rdapRegistered: r.rdapRegistered,
});
const msgOf = (e: unknown) => String((e as Error).message).replace(/JSON.*|Unexpected.*/, "<engine message>");

type ACase = { name: string; url: string; cite?: string; routes: () => Routes; hosts?: Record<string, string[] | null> };
const timeoutRoute: Route = () => {
  throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
};
export const ANALYZE_CASES: ACase[] = [
  { name: "living article", url: "https://live.example/post", routes: () => ({ "https://live.example/post": html(`<p>${ARTICLE}</p>`, "Post") }) },
  { name: "404 with a snapshot before the cite date", url: "https://dead.example/old", cite: "2012-06-01", routes: () => ({ "https://dead.example/old": 404 }) },
  { name: "200 whose title says not found", url: "https://soft.example/gone", routes: () => ({ "https://soft.example/gone": html(`<p>${lorem("x", 60)}</p>`, "Page Not Found") }) },
  { name: "soft-404 caught by the sibling probe", url: "https://shell.example/a/b", routes: () => ({ "https://shell.example/a/*": html(`<p>${SHELL}</p>`, "Shell") }) },
  { name: "epitaph homepage (Vine capture)", url: "https://vine.co/", cite: "2012-06-01", routes: () => ({ "https://vine.co/": new Response(VINE, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) }) },
  { name: "deep link redirected off-site", url: "https://old.example/blog/post", cite: "2012-06-01", routes: () => ({ "https://old.example/blog/post": redirect("https://other.example/news"), "https://other.example/news": html(`<p>${lorem("news", 100)}</p>`, "News") }) },
  { name: "same-path domain move", url: "https://twitter.example/jack", routes: () => ({ "https://twitter.example/jack": redirect("https://x.example/jack", 301), "https://x.example/jack": html(`<p>${ARTICLE}</p>`, "Jack") }) },
  { name: "parked for-sale page", url: "https://parked.example/", routes: () => ({ "https://parked.example/": html("<h1>This domain is for sale</h1>", "parked.example") }) },
  { name: "archive URL (frozen copy)", url: "https://web.archive.org/web/20130929001850/http://linuxnote.net/x", routes: () => ({ "https://web.archive.org/web/20130929001850/http://linuxnote.net/x": html("<h1>This domain is for sale</h1><p>" + lorem("old", 80) + "</p>", "Old") }) },
  { name: "bot-blocked 403", url: "https://guarded.example/page", routes: () => ({ "https://guarded.example/page": html("<p>Just a moment...</p>", "Just a moment...", 403) }) },
  { name: "timeout", url: "https://slow.example/page", routes: () => ({ "https://slow.example/page": timeoutRoute }) },
  { name: "sealed target (private address)", url: "https://internal.example/secret", hosts: { "internal.example": ["10.1.2.3"] }, routes: () => ({}) },
  { name: "domain does not resolve", url: "https://gone.example/", cite: "2012-06-01", hosts: { "gone.example": null }, routes: () => ({}) },
  { name: "drifted against the snapshot", url: "https://drift.example/article", cite: "2015-03-01", routes: () => ({ "https://drift.example/article": html(`<p>${lorem("brandnew", 200)}</p>`, "New"), "https://web.archive.org/web/20120520000000id_/https://drift.example/article": html(`<p>${lorem("original", 200)}</p>`) }) },
  { name: "server error 500", url: "https://broken.example/page", routes: () => ({ "https://broken.example/page": 500 }) },
  { name: "deep link redirected to the root", url: "https://moved.example/deep/link", routes: () => ({ "https://moved.example/deep/link": redirect("https://moved.example/"), "https://moved.example/": html(`<p>${lorem("home", 100)}</p>`, "Home") }) },
  { name: "registered after the cite date", url: "https://rebought.example/page", cite: "2012-06-01", routes: () => ({ "https://rebought.example/page": html(`<p>${ARTICLE}</p>`, "Page"), "https://rdap.test/domain/*": rdapAt("2020-05-05T00:00:00Z") }) },
  { name: "redirect into a private address", url: "https://redir.example/x", hosts: { "internal.example": ["10.1.2.3"] }, routes: () => ({ "https://redir.example/x": redirect("http://internal.example/secret") }) },
];

async function analyze(c: ACase) {
  __clearArchiveCaches();
  const calls: Array<{ url: string; method: string }> = [];
  const ctx = new ScanContext({ transport: mockTransport({ ...base(), ...c.routes() }, calls), resolver: mockResolver(c.hosts ?? {}) });
  const target = { url: c.url, occurrences: [{ doc: "README.md", line: 1 }], citeDate: c.cite, citeSource: c.cite ? ("user" as const) : ("none" as const) };
  const r = await analyzeTarget(target, ctx);
  const hosts = [...new Set(calls.map((x) => new URL(x.url).hostname))].sort();
  return { ...proj(r), occurrences: r.occurrences, citeDate: r.citeDate, probeBudgetLeft: ctx.probeBudget, driftBudgetLeft: ctx.driftBudget, hostsCalled: hosts };
}

// ---------------- repo input ----------------
export const REPO_INPUTS = [
  "owner/repo", "https://github.com/owner/repo", "https://github.com/owner/repo.git", "github.com/owner/repo/", "www.github.com/o/r",
  "https://github.com/o/r/tree/main/docs", "o/r/blob/master/README.md", "https://github.com/o/r/tree/main", "https://github.com/o/r/issues/3",
  "", "  o/r  ", "https://gitlab.com/o/r", "https://github.com/onlyowner", "o", "https://github.com/o/..", "javascript:alert(1)", "https://github.com/o/r r",
  "HTTPS://GITHUB.COM/Sotayamashita/awesome-css", "https://evil.example/github.com/o/r", "https://github.com.evil.example/o/r", "a/b/c/d/e", "-/_.", "./x", "o/.", "https://github.com/o/r?tab=readme#top",
];
export const NAMES = ["a", "A-b_c.d", ".", "..", "...", "", "x".repeat(100), "x".repeat(101), "a b", "a/b", "é", "-", ".github", "a\n", "node_modules"];
const attempt = <T>(f: () => T): T | { threw: string } => {
  try {
    return f();
  } catch (e) {
    return { threw: msgOf(e) };
  }
};
async function attemptAsync<T>(f: () => Promise<T>): Promise<T | { threw: string }> {
  try {
    return await f();
  } catch (e) {
    return { threw: `${(e as Error).name}: ${msgOf(e)}` };
  }
}

export const MD_PATHS = [
  "README.md", "docs/guide.md", "node_modules/x/README.md", "src/a.ts", "CHANGELOG.md", "LICENSE.md", "a/b/c/d.md", "docs/a/b.mdx", "notes.markdown",
  "Readme.MD", "docs/README.md", ".github/ISSUE_TEMPLATE/bug.md", ".github/PULL_REQUEST.md", "vendor/lib/README.md", "third_party/x.md", "dist/x.md", "history.md", "CODE_OF_CONDUCT.md", "doc/x.md", "z.md", "a.md", "docs/z.md",
];
export const RANK_CASES: Array<{ name: string; paths: string[]; within?: string; limit?: number }> = [
  { name: "everything", paths: MD_PATHS },
  { name: "within docs", paths: MD_PATHS, within: "docs" },
  { name: "within docs/", paths: MD_PATHS, within: "docs/" },
  { name: "within a file", paths: MD_PATHS, within: "docs/guide.md" },
  { name: "limit 3", paths: MD_PATHS, limit: 3 },
  { name: "limit 0", paths: MD_PATHS, limit: 0 },
  { name: "empty", paths: [] },
  { name: "no markdown", paths: ["a.ts", "b.png"] },
  { name: "30 notes", paths: Array.from({ length: 30 }, (_, i) => `notes/n${i}.md`) },
  { name: "ties by name", paths: ["b.md", "a.md", "c.md"] },
  { name: "within nothing", paths: MD_PATHS, within: "nope" },
  { name: "limit 50 of 30", paths: Array.from({ length: 30 }, (_, i) => `n${i}.md`), limit: 50 },
];

// ---------------- GitHub client ----------------
const ghHeaders = (extra: Record<string, string> = {}) => ({ "content-type": "application/json", ...extra });
const seenHeaders: Array<Record<string, string>> = [];
const GH_CASES: Array<{ name: string; run: () => Promise<unknown> }> = [];
const client = (routes: Routes, token = "", calls: Array<{ url: string; method: string }> = []) => new GitHubClient({ transport: mockTransport(routes, calls), resolver: mockResolver() }, token, 3);
GH_CASES.push(
  { name: "repo() canonical full_name", run: async () => (await client({ "https://api.github.com/repos/o/r": Response.json({ full_name: "Owner/Renamed" }) }).repo("o", "r")) },
  { name: "repo() without full_name", run: () => attemptAsync(() => client({ "https://api.github.com/repos/o/r": Response.json({}) }).repo("o", "r")) },
  { name: "repo() full_name without slash", run: () => attemptAsync(() => client({ "https://api.github.com/repos/o/r": Response.json({ full_name: "x" }) }).repo("o", "r")) },
  { name: "repo() 404", run: () => attemptAsync(() => client({ "https://api.github.com/repos/o/r": 404 }).repo("o", "r")) },
  { name: "repo() 500", run: () => attemptAsync(() => client({ "https://api.github.com/repos/o/r": 500 }).repo("o", "r")) },
  { name: "repo() 429", run: () => attemptAsync(() => client({ "https://api.github.com/repos/o/r": new Response("{}", { status: 429, headers: { "x-ratelimit-reset": "1700000000" } }) }).repo("o", "r")) },
  { name: "repo() 403 with none left", run: () => attemptAsync(() => client({ "https://api.github.com/repos/o/r": new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "0" } }) }).repo("o", "r")) },
  { name: "repo() 403 with calls left", run: () => attemptAsync(() => client({ "https://api.github.com/repos/o/r": new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "30" } }) }).repo("o", "r")) },
  { name: "repo() encodes the name", run: async () => { const calls: Array<{ url: string; method: string }> = []; await attemptAsync(() => client({}, "", calls).repo("o", "a b")); return calls.map((c) => c.url); } },
  {
    name: "rate-limit headers move canAfford",
    run: async () => {
      const c = client({ "https://api.github.com/repos/o/r": new Response(JSON.stringify({ full_name: "o/r" }), { status: 200, headers: ghHeaders({ "x-ratelimit-remaining": "4", "x-ratelimit-reset": "4102444800" }) }) });
      const before = [c.canAfford(), c.canAfford(2), c.calls];
      await c.repo("o", "r");
      return { before, remaining: c.remaining, resetAt: c.resetAt, calls: c.calls, afford1: c.canAfford(1), afford2: c.canAfford(2), reserve: c.reserve };
    },
  },
  {
    name: "listMarkdown ranks and scopes",
    run: async () => {
      const tree = { truncated: false, tree: [{ path: "README.md", type: "blob" }, { path: "docs", type: "tree" }, { path: "docs/a.md", type: "blob" }, { path: "src/x.ts", type: "blob" }, { path: "node_modules/p/README.md", type: "blob" }] };
      const calls: Array<{ url: string; method: string }> = [];
      const c = client({ "https://api.github.com/repos/o/r/git/trees/*": Response.json(tree) }, "", calls);
      return { all: await c.listMarkdown({ owner: "o", repo: "r" }), within: await c.listMarkdown({ owner: "o", repo: "r", ref: "dev/x", path: "docs" }), urls: calls.map((x) => x.url) };
    },
  },
  { name: "listMarkdown truncated flag", run: async () => (await client({ "https://api.github.com/repos/o/r/git/trees/*": Response.json({ truncated: true, tree: [{ path: "README.md", type: "blob" }] }) }).listMarkdown({ owner: "o", repo: "r" })) },
  {
    name: "fileCommits: dates, author before committer, sha only off HEAD",
    run: async () => {
      const list = [
        { sha: "c3", commit: { author: { date: "2020-01-01T00:00:00Z" }, committer: { date: "2020-01-02T00:00:00Z" } } },
        { sha: "c2", commit: { committer: { date: "2019-01-01T00:00:00Z" } } },
        { sha: "c1", commit: {} },
      ];
      const calls: Array<{ url: string; method: string }> = [];
      const c = client({ "https://api.github.com/repos/o/r/commits*": Response.json(list) }, "", calls);
      return { head: await c.fileCommits({ owner: "o", repo: "r" }, "HEAD", "docs/a b.md"), dev: await c.fileCommits({ owner: "o", repo: "r" }, "dev", "README.md"), urls: calls.map((x) => x.url) };
    },
  },
  {
    name: "token only when given, bearer",
    run: async () => {
      const seen: Array<string | undefined> = [];
      const route: Route = (_u, init) => {
        seen.push(new Headers(init.headers as HeadersInit).get("authorization") ?? undefined);
        return Response.json({ full_name: "o/r" });
      };
      await client({ "https://api.github.com/repos/o/r": route }, "").repo("o", "r");
      await client({ "https://api.github.com/repos/o/r": route }, "tok123").repo("o", "r");
      return seen;
    },
  },
);
void seenHeaders;

let rawN = 0;
const RAW_CASES: Array<{ name: string; run: () => Promise<unknown> }> = [
  {
    name: "fetchRaw 200, then served from cache",
    run: async () => {
      const calls: Array<{ url: string; method: string }> = [];
      const deps = { transport: mockTransport({ "https://raw.githubusercontent.com/o/rawcache1/HEAD/a%20b/README.md": new Response("hello", { status: 200 }) }, calls), resolver: mockResolver() };
      const r = { owner: "o", repo: "rawcache1" };
      return { first: await fetchRaw(r, "HEAD", "a b/README.md", deps), second: await fetchRaw(r, "HEAD", "a b/README.md", deps), urls: calls.map((c) => c.url) };
    },
  },
  { name: "fetchRaw 404 is null", run: async () => fetchRaw({ owner: "o", repo: `raw404-${rawN++}` }, "main", "x.md", { transport: mockTransport({}), resolver: mockResolver() }) },
  { name: "fetchRaw 500 throws", run: () => attemptAsync(() => fetchRaw({ owner: "o", repo: `raw500-${rawN++}` }, "main", "x.md", { transport: mockTransport({ "https://raw.githubusercontent.com/*": 500 }), resolver: mockResolver() })) },
  { name: "fetchRaw empty body is empty string", run: async () => fetchRaw({ owner: "o", repo: `rawempty-${rawN++}` }, "main", "x.md", { transport: mockTransport({ "https://raw.githubusercontent.com/*": new Response("", { status: 200 }) }), resolver: mockResolver() }) },
  {
    name: "fetchRaw encodes ref and path",
    run: async () => {
      const calls: Array<{ url: string; method: string }> = [];
      await fetchRaw({ owner: "o", repo: `rawenc-${rawN++}` }, "feat/x y", "d ir/é.md", { transport: mockTransport({}, calls), resolver: mockResolver() });
      return calls.map((c) => c.url.replace(/rawenc-\d+/, "rawenc-N"));
    },
  },
];

// ---------------- collectors ----------------
const MD_DOCS: Array<{ name: string; text: string; cite?: string }> = [
  { name: "plain list", text: "https://a.example/\nhttps://b.example/x\nhttps://a.example/" },
  { name: "markdown links with a cite date", text: "[a](https://a.example/p) and [b](https://b.example/q)\n\n[again](https://a.example/p)", cite: "2019-05-01" },
  { name: "reference and autolink", text: "See [ref][1] and <https://auto.example/z>.\n\n[1]: https://ref.example/page" },
  { name: "html anchors", text: '<a href="https://h.example/a">x</a> <img src="https://i.example/p.png">' },
  { name: "future cite date is dropped", text: "https://a.example/", cite: "2999-01-01" },
  { name: "pre-web cite date is dropped", text: "https://a.example/", cite: "1980-01-01" },
  { name: "garbage cite date is dropped", text: "https://a.example/", cite: "not a date" },
  { name: "cite date is normalised", text: "https://a.example/", cite: "2012-06-01" },
  { name: "no links", text: "just words" },
  { name: "empty", text: "" },
  { name: "fenced code is ignored", text: "```\nhttps://code.example/\n```\nhttps://live.example/" },
  { name: "the same link on three lines", text: "https://a.example/\n\nhttps://a.example/\n- https://a.example/" },
  { name: "tracking fragments fold together", text: "https://a.example/p#one https://a.example/p#two" },
  { name: "www, mailto and relative", text: "www.x.example/page [m](mailto:a@b.example) [r](./local.md)" },
];
const projCollected = (c: Awaited<ReturnType<typeof collectMarkdown>>) => ({
  source: c.source, found: c.found, capped: c.capped, warnings: c.warnings, docs: c.docs.map((d) => [d.path, d.content.length]),
  targets: c.targets.map((t) => [t.url, t.occurrences, t.citeDate, t.citeSource, t.citeExact]),
});
const SITEMAPS = [
  "<urlset><url><loc>https://a.example/1</loc></url><url><loc> https://a.example/2 </loc></url></urlset>",
  "<sitemapindex><sitemap><loc>https://a.example/s1.xml</loc></sitemap></sitemapindex>",
  "<SITEMAPINDEX ><LOC>https://a.example/s1.xml</LOC></SITEMAPINDEX>",
  "<urlset><url><loc>https://a.example/?a=1&amp;b=2</loc></url></urlset>",
  "", "not xml", "<loc></loc>", "<loc>has space</loc>", "<urlset><loc>https://a.example/a</loc><loc>https://a.example/b</loc></urlset>",
  "<sitemapindexfoo><loc>https://a.example/x</loc></sitemapindexfoo>", "<url><LOC>https://a.example/up</LOC></url>", "<urlset><loc>\nhttps://a.example/nl\n</loc></urlset>",
];

const SITE_CASES: Array<{ name: string; input: string; opts?: { sitemap?: boolean; citeDate?: string }; routes: () => Routes; hosts?: Record<string, string[] | null> }> = [
  { name: "page with links", input: "https://s.example/page", routes: () => ({ "https://s.example/page": html('<a href="https://a.example/x">a</a><a href="/rel">r</a><a href="https://b.example/y#f">b</a><a href="mailto:x@y.example">m</a>') }) },
  { name: "bare host gets https", input: "s.example", routes: () => ({ "https://s.example/": html('<a href="https://a.example/x">a</a>') }) },
  { name: "cite date carried", input: "https://s.example/page", opts: { citeDate: "2018-01-01" }, routes: () => ({ "https://s.example/page": html('<a href="https://a.example/x">a</a>') }) },
  { name: "sitemap.xml pages", input: "https://s.example/", opts: { sitemap: true }, routes: () => ({ "https://s.example/sitemap.xml": new Response("<urlset><url><loc>https://s.example/p1</loc></url><url><loc>https://s.example/p2</loc></url></urlset>"), "https://s.example/": html('<a href="https://a.example/home">h</a>'), "https://s.example/p1": html('<a href="https://a.example/one">1</a><a href="https://a.example/home">h</a>'), "https://s.example/p2": html('<a href="https://a.example/two">2</a>') }) },
  { name: "sitemap url given directly", input: "https://s.example/map.xml", routes: () => ({ "https://s.example/map.xml": new Response("<urlset><url><loc>https://s.example/p1</loc></url></urlset>"), "https://s.example/p1": html('<a href="https://a.example/one">1</a>') }) },
  { name: "sitemap index reads the first child", input: "https://s.example/map.xml", routes: () => ({ "https://s.example/map.xml": new Response("<sitemapindex><sitemap><loc>https://s.example/c1.xml</loc></sitemap><sitemap><loc>https://s.example/c2.xml</loc></sitemap></sitemapindex>"), "https://s.example/c1.xml": new Response("<urlset><url><loc>https://s.example/p1</loc></url></urlset>"), "https://s.example/p1": html('<a href="https://a.example/one">1</a>') }) },
  { name: "more than 12 sitemap pages", input: "https://s.example/map.xml", routes: () => ({ "https://s.example/map.xml": new Response(`<urlset>${Array.from({ length: 15 }, (_, i) => `<url><loc>https://s.example/p${i}</loc></url>`).join("")}</urlset>`), "https://s.example/*": html('<a href="https://a.example/shared">x</a>') }) },
  { name: "no sitemap falls back to the page", input: "https://s.example/page", opts: { sitemap: true }, routes: () => ({ "https://s.example/sitemap.xml": 404, "https://s.example/page": html('<a href="https://a.example/x">a</a>') }) },
  { name: "sitemap with no pages", input: "https://s.example/map.xml", routes: () => ({ "https://s.example/map.xml": new Response("<urlset></urlset>") }) },
  { name: "page without links", input: "https://s.example/page", routes: () => ({ "https://s.example/page": html("<p>no links here</p>") }) },
  { name: "404 page", input: "https://s.example/page", routes: () => ({ "https://s.example/page": 404 }) },
  { name: "private address refused", input: "https://internal.example/page", hosts: { "internal.example": ["10.1.2.3"] }, routes: () => ({}) },
  { name: "unresolvable host", input: "https://gone.example/page", hosts: { "gone.example": null }, routes: () => ({}) },
  { name: "not a url", input: "http://", routes: () => ({}) },
  { name: "empty input", input: "   ", routes: () => ({}) },
  { name: "one page times out, one reads", input: "https://s.example/map.xml", routes: () => ({ "https://s.example/map.xml": new Response("<urlset><url><loc>https://s.example/slow</loc></url><url><loc>https://s.example/ok</loc></url></urlset>"), "https://s.example/slow": timeoutRoute, "https://s.example/ok": html('<a href="https://a.example/x">x</a>') }) },
];

function ghWorld(name: string, opts: { files?: Record<string, string>; history?: Record<string, Array<{ sha: string; date: string; content: string }>>; tree?: unknown; headers?: Record<string, string>; apiStatus?: number; treeStatus?: number } = {}) {
  const files = opts.files ?? { "README.md": "[a](https://a.example/x)\n[b](https://b.example/y)\n" };
  const calls: Array<{ url: string; method: string }> = [];
  const routes: Routes = {};
  const tree = opts.tree ?? { truncated: false, tree: Object.keys(files).map((path) => ({ path, type: "blob" })) };
  routes[`https://api.github.com/repos/o/${name}/git/trees/*`] = opts.treeStatus ? new Response("{}", { status: opts.treeStatus, headers: opts.headers }) : new Response(JSON.stringify(tree), { status: 200, headers: ghHeaders(opts.headers) });
  for (const [p, content] of Object.entries(files)) routes[`https://raw.githubusercontent.com/o/${name}/HEAD/${p.split("/").map(encodeURIComponent).join("/")}`] = new Response(content, { status: 200 });
  for (const [p, commits] of Object.entries(opts.history ?? {})) {
    routes[`https://api.github.com/repos/o/${name}/commits?path=${encodeURIComponent(p).replace(/%20/g, "+")}*`] = Response.json(commits.map((c) => ({ sha: c.sha, commit: { author: { date: c.date } } })));
    for (const c of commits) routes[`https://raw.githubusercontent.com/o/${name}/${c.sha}/${p.split("/").map(encodeURIComponent).join("/")}`] = new Response(c.content, { status: 200 });
  }
  if (!opts.history) routes[`https://api.github.com/repos/o/${name}/commits*`] = opts.apiStatus ? new Response("{}", { status: opts.apiStatus, headers: opts.headers }) : Response.json([]);
  return { deps: { transport: mockTransport(routes, calls), resolver: mockResolver() }, calls };
}
const projGh = (c: Awaited<ReturnType<typeof collectGitHub>>, calls: Array<{ url: string }>, statuses: string[]) => ({
  ...projectCollectedGh(c), statuses, calledHosts: [...new Set(calls.map((x) => new URL(x.url).hostname))].sort(),
});
const projectCollectedGh = (c: Awaited<ReturnType<typeof collectGitHub>>) => ({ ...projCollected(c), docPaths: c.docs.map((d) => d.path) });
const GH_COLLECT: Array<{ name: string; input: string; world: () => ReturnType<typeof ghWorld> }> = [
  { name: "readme, no history", input: "o/gh1", world: () => ghWorld("gh1") },
  {
    name: "history dates each link",
    input: "https://github.com/o/gh2",
    world: () => ghWorld("gh2", {
      files: { "README.md": "https://a.example/x https://b.example/y" },
      history: { "README.md": [
        { sha: "c3", date: "2020-03-01T00:00:00Z", content: "https://a.example/x https://b.example/y" },
        { sha: "c2", date: "2019-02-01T00:00:00Z", content: "https://a.example/x" },
        { sha: "c1", date: "2018-01-01T00:00:00Z", content: "nothing" },
      ] },
    }),
  },
  { name: "several markdown files, shared link", input: "o/gh3", world: () => ghWorld("gh3", { files: { "README.md": "https://a.example/x", "docs/guide.md": "https://a.example/x\nhttps://c.example/z", "src/x.ts": "https://nope.example/" } }) },
  { name: "tree truncated", input: "o/gh4", world: () => ghWorld("gh4", { tree: { truncated: true, tree: [{ path: "README.md", type: "blob" }] }, files: { "README.md": "https://a.example/x" } }) },
  { name: "no markdown files", input: "o/gh5", world: () => ghWorld("gh5", { tree: { truncated: false, tree: [{ path: "a.ts", type: "blob" }] } }) },
  { name: "repo not found", input: "o/gh6", world: () => ghWorld("gh6", { treeStatus: 404 }) },
  { name: "rate limited tree", input: "o/gh7", world: () => ghWorld("gh7", { treeStatus: 429 }) },
  { name: "history call rate limited", input: "o/gh8", world: () => ghWorld("gh8", { apiStatus: 429 }) },
  { name: "history call fails with 500", input: "o/gh9", world: () => ghWorld("gh9", { apiStatus: 500 }) },
  { name: "reserve of API calls is kept", input: "o/gh10", world: () => ghWorld("gh10", { headers: { "x-ratelimit-remaining": "3", "x-ratelimit-reset": "4102444800" } }) },
  { name: "not a repo", input: "not a repo", world: () => ghWorld("gh11") },
  { name: "a file in a sub path", input: "https://github.com/o/gh12/tree/main/docs", world: () => ghWorld("gh12", { files: { "docs/a.md": "https://a.example/x", "README.md": "https://b.example/y" } }) },
  { name: "unreadable file is skipped", input: "o/gh13", world: () => ghWorld("gh13", { tree: { truncated: false, tree: [{ path: "README.md", type: "blob" }, { path: "gone.md", type: "blob" }] }, files: { "README.md": "https://a.example/x" } }) },
];

const DOCS_CASES: Array<{ name: string; docs: Array<{ path: string; content: string }>; dates?: Record<string, Record<string, { date: string; exact: boolean }>>; source?: string }> = [
  { name: "two files, shared link, earliest date wins", docs: [{ path: "README.md", content: "https://a.example/x\nhttps://b.example/y" }, { path: "docs/a.md", content: "https://a.example/x" }], dates: { "README.md": { "https://a.example/x": { date: "2020-01-01T00:00:00Z", exact: true } }, "docs/a.md": { "https://a.example/x": { date: "2019-01-01T00:00:00Z", exact: false } } } },
  { name: "invalid date ignored", docs: [{ path: "README.md", content: "https://a.example/x" }], dates: { "README.md": { "https://a.example/x": { date: "garbage", exact: true } } } },
  { name: "future date ignored", docs: [{ path: "README.md", content: "https://a.example/x" }], dates: { "README.md": { "https://a.example/x": { date: "2999-01-01T00:00:00Z", exact: true } } } },
  { name: "custom source name", docs: [{ path: "README.md", content: "https://a.example/x" }], source: "my repo" },
  { name: "no docs", docs: [] },
  { name: "date keyed by raw text only", docs: [{ path: "README.md", content: "[a](https://a.example/x#frag)" }], dates: { "README.md": { "https://a.example/x#frag": { date: "2020-01-01T00:00:00Z", exact: true } } } },
];

// ---------------- engine ----------------
const HEALTH_ROWS: Array<Record<string, number>> = [
  { living: 0, tombstone: 0, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 },
  { living: 10, tombstone: 0, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 },
  { living: 0, tombstone: 10, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 },
  { living: 1, tombstone: 1, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 },
  { living: 1, tombstone: 0, ghost: 0, drifted: 1, zombie: 0, restless: 0, sealed: 0 },
  { living: 0, tombstone: 0, ghost: 0, drifted: 3, zombie: 0, restless: 0, sealed: 0 },
  { living: 0, tombstone: 0, ghost: 0, drifted: 0, zombie: 0, restless: 5, sealed: 5 },
  { living: 2, tombstone: 0, ghost: 1, drifted: 0, zombie: 0, restless: 9, sealed: 9 },
  { living: 1, tombstone: 0, ghost: 0, drifted: 0, zombie: 2, restless: 0, sealed: 0 },
  { living: 1, tombstone: 2, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 },
  { living: 5, tombstone: 1, ghost: 1, drifted: 1, zombie: 1, restless: 1, sealed: 1 },
  { living: 299, tombstone: 1, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 },
];
const WORLD_LINKS = ["https://live.example/post", "https://dead.example/old", "https://gone.example/", "https://internal.example/x", "https://broken.example/p"];
function world() {
  return {
    resolver: mockResolver({ "gone.example": null, "internal.example": ["10.1.2.3"] }),
    transport: mockTransport({ ...base(), "https://live.example/post": html(`<p>${ARTICLE}</p>`, "Post"), "https://dead.example/old": 404, "https://broken.example/p": 500 }),
  };
}
async function events(input: Parameters<typeof runScan>[0], opts: Parameters<typeof runScan>[1] = { deps: world(), budgetMs: 20_000 }) {
  __clearArchiveCaches();
  const out: Array<Record<string, any>> = [];
  for await (const e of runScan(input, opts)) out.push(e as Record<string, any>);
  return out;
}
const shape = (ev: Array<Record<string, any>>) => ev.map((e) => (e.type === "result" ? `result:${e.result.url}:${e.result.cls}` : e.type === "status" ? "status" : e.type));
const ENGINE_CASES: Array<{ name: string; input: any; opts?: () => Parameters<typeof runScan>[1] }> = [
  { name: "markdown, five links", input: { kind: "markdown", text: WORLD_LINKS.join("\n") } },
  { name: "markdown with a cite date", input: { kind: "markdown", text: WORLD_LINKS.join("\n"), citeDate: "2012-06-01" } },
  { name: "empty markdown", input: { kind: "markdown", text: "nothing here" } },
  { name: "docs input", input: { kind: "docs", docs: [{ path: "README.md", content: WORLD_LINKS.slice(0, 2).join("\n") }], source: "ws" } },
  { name: "site that is private", input: { kind: "site", url: "https://internal.example/p" } },
  { name: "github that is not a repo", input: { kind: "github", repo: "???" } },
  { name: "pre-aborted signal", input: { kind: "markdown", text: WORLD_LINKS.join("\n") }, opts: () => { const ac = new AbortController(); ac.abort(); return { deps: world(), budgetMs: 20_000, signal: ac.signal }; } },
];

export async function runAnalyze(): Promise<Out[]> {
  const out: Out[] = [];
  for (const c of ANALYZE_CASES) out.push({ name: c.name, out: await analyze(c) });
  return out;
}
export async function runRepo(): Promise<Out[]> {
  const out: Out[] = [];
  for (const s of REPO_INPUTS) out.push({ name: `parse ${JSON.stringify(s)}`, out: attempt(() => parseRepoInput(s)) });
  for (const s of NAMES) out.push({ name: `isRepoName ${JSON.stringify(s)}`, out: attempt(() => isRepoName(s)) });
  out.push({ name: "MAX_MD_FILES", out: MAX_MD_FILES });
  for (const c of RANK_CASES) out.push({ name: `rank ${c.name}`, out: attempt(() => rankMarkdownPaths(c.paths, c.within, c.limit)) });
  for (const c of GH_CASES) out.push({ name: c.name, out: await c.run() });
  for (const c of RAW_CASES) out.push({ name: c.name, out: await c.run() });
  return out;
}
export async function runCollect(): Promise<Out[]> {
  const out: Out[] = [];
  for (const d of MD_DOCS) out.push({ name: `markdown: ${d.name}`, out: projCollected(collectMarkdown(d.text, d.cite)) });
  for (const x of SITEMAPS) out.push({ name: `sitemap ${JSON.stringify(x.slice(0, 40))}`, out: parseSitemap(x) });
  for (const d of DOCS_CASES) out.push({ name: `docs: ${d.name}`, out: projCollected(collectDocs(d.docs, d.dates, d.source)) });
  for (const c of SITE_CASES) {
    const statuses: string[] = [];
    const calls: Array<{ url: string; method: string }> = [];
    const deps = { transport: mockTransport(c.routes(), calls), resolver: mockResolver(c.hosts ?? {}) };
    const r = await attemptAsync(async () => projCollected(await collectSite(c.input, c.opts, deps, (m) => statuses.push(m))));
    out.push({ name: `site: ${c.name}`, out: { r, statuses, urls: calls.map((x) => x.url) } });
  }
  out.push({ name: "REFUSED_MESSAGE", out: REFUSED_MESSAGE });
  for (const c of GH_COLLECT) {
    const w = c.world();
    const statuses: string[] = [];
    const r = await attemptAsync(async () => projectCollectedGh(await collectGitHub(c.input, w.deps, (m) => statuses.push(m))));
    out.push({ name: `github: ${c.name}`, out: { r, statuses, hosts: [...new Set(w.calls.map((x) => new URL(x.url).hostname))].sort(), calls: w.calls.length } });
  }
  void projGh;
  return out;
}
export async function runEngine(): Promise<Out[]> {
  const out: Out[] = [];
  for (const row of HEALTH_ROWS) out.push({ name: `health ${JSON.stringify(row)}`, out: healthScore(row as never) });
  for (const c of ENGINE_CASES) {
    const ev = await events(c.input, c.opts?.());
    const done = ev.find((e) => e.type === "done");
    const meta = ev.find((e) => e.type === "meta");
    out.push({
      name: c.name,
      out: {
        order: shape(ev).filter((s) => s !== "status").map((s) => (s.startsWith("result:") ? "result" : s)),
        sortedResults: shape(ev).filter((s) => s.startsWith("result:")).sort(),
        meta: meta && { source: meta.source, total: meta.total, found: meta.found, capped: meta.capped, warnings: meta.warnings },
        summary: done?.summary,
        error: ev.find((e) => e.type === "error")?.message,
        reasons: ev.filter((e) => e.type === "result").map((e) => [e.result.url, e.result.reasons]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      },
    });
  }
  const summarized = summarize([{ cls: "living" }, { cls: "living" }, { cls: "tombstone" }, { cls: "sealed" }] as never);
  out.push({ name: "summarize", out: summarized });
  out.push({ name: "summarize empty", out: summarize([]) });
  return out;
}

// ---------------- way back ----------------
const lr = (url: string, cls: string, snapshot = false) => ({ url, cls, confidence: 0.5, reasons: [], redirects: [], occurrences: [], ms: 0, snapshot: snapshot ? { timestamp: "20120101000000", url: "https://web.archive.org/web/20120101000000/" + url, beforeCite: true } : undefined }) as never;
const FOUND = { url: "https://new.example/", reason: "renamed", confidence: 0.9 } as never;
export const WB_CASES: Array<{ name: string; results: unknown[]; found?: Record<string, unknown>; lookups?: Record<string, unknown> }> = [
  { name: "no results", results: [] },
  { name: "all living", results: [lr("https://a/", "living"), lr("https://b/", "living")] },
  { name: "one tombstone with snapshot", results: [lr("https://a/", "tombstone", true)] },
  { name: "one tombstone, nothing", results: [lr("https://a/", "tombstone")] },
  { name: "tombstone with a found replacement", results: [lr("https://a/", "tombstone")], found: { "https://a/": FOUND } },
  { name: "found null does not count", results: [lr("https://a/", "tombstone")], found: { "https://a/": null } },
  { name: "drifted only", results: [lr("https://a/", "drifted", true), lr("https://b/", "drifted")] },
  { name: "mixed classes", results: [lr("https://a/", "tombstone", true), lr("https://b/", "ghost"), lr("https://c/", "zombie", true), lr("https://d/", "drifted", true), lr("https://e/", "restless"), lr("https://f/", "sealed"), lr("https://g/", "living")], found: { "https://b/": FOUND } },
  { name: "restless and sealed are not broken", results: [lr("https://a/", "restless", true), lr("https://b/", "sealed", true)] },
  { name: "duplicate url counted per result", results: [lr("https://a/", "ghost"), lr("https://a/", "ghost")], found: { "https://a/": FOUND } },
  { name: "lookups settled or running", results: [lr("https://a/", "tombstone"), lr("https://b/", "ghost"), lr("https://c/", "zombie"), lr("https://d/", "tombstone"), lr("https://e/", "drifted"), lr("https://f/", "tombstone", true)], lookups: { "https://a/": { state: "done" }, "https://b/": { state: "loading" }, "https://c/": { state: "error" }, "https://d/": { state: "idle" } } },
  { name: "twenty-five dead links", results: Array.from({ length: 25 }, (_, i) => lr(`https://d${i}/`, "tombstone")) },
];
export async function runWayback(): Promise<Out[]> {
  const out: Out[] = [];
  for (const c of WB_CASES) {
    const count = wayBackCount(c.results as never, (c.found ?? {}) as never);
    out.push({ name: c.name, out: { count, line: wayBackLine(count), targets: wayBackTargets(c.results as never, (c.lookups ?? {}) as never), targets3: wayBackTargets(c.results as never, (c.lookups ?? {}) as never, 3) } });
  }
  out.push({ name: "constants", out: [MAX_WAYBACK_LOOKUPS, WAYBACK_TEMPLATE, WAYBACK_DETAIL_TEMPLATE] });
  return out;
}
export const SECTIONS = { wayback: runWayback, analyze: runAnalyze, repo: runRepo, collect: runCollect, engine: runEngine };
export { world, events, shape, WORLD_LINKS, base, ARTICLE, SHELL, ghWorld, client, ghHeaders };

// --- recorded answers (old code, 29 Nov 2026) ---
const EXP = {
 "wayback": [
  {
   "name": "no results",
   "out": {
    "count": {
     "broken": 0,
     "dead": 0,
     "drifted": 0,
     "withWayBack": 0
    },
    "line": null,
    "targets": [],
    "targets3": []
   }
  },
  {
   "name": "all living",
   "out": {
    "count": {
     "broken": 0,
     "dead": 0,
     "drifted": 0,
     "withWayBack": 0
    },
    "line": null,
    "targets": [],
    "targets3": []
   }
  },
  {
   "name": "one tombstone with snapshot",
   "out": {
    "count": {
     "broken": 1,
     "dead": 1,
     "drifted": 0,
     "withWayBack": 1
    },
    "line": "1 of 1 broken links have a way back.",
    "targets": [],
    "targets3": []
   }
  },
  {
   "name": "one tombstone, nothing",
   "out": {
    "count": {
     "broken": 1,
     "dead": 1,
     "drifted": 0,
     "withWayBack": 0
    },
    "line": "0 of 1 broken links have a way back.",
    "targets": [
     "https://a/"
    ],
    "targets3": [
     "https://a/"
    ]
   }
  },
  {
   "name": "tombstone with a found replacement",
   "out": {
    "count": {
     "broken": 1,
     "dead": 1,
     "drifted": 0,
     "withWayBack": 1
    },
    "line": "1 of 1 broken links have a way back.",
    "targets": [
     "https://a/"
    ],
    "targets3": [
     "https://a/"
    ]
   }
  },
  {
   "name": "found null does not count",
   "out": {
    "count": {
     "broken": 1,
     "dead": 1,
     "drifted": 0,
     "withWayBack": 0
    },
    "line": "0 of 1 broken links have a way back.",
    "targets": [
     "https://a/"
    ],
    "targets3": [
     "https://a/"
    ]
   }
  },
  {
   "name": "drifted only",
   "out": {
    "count": {
     "broken": 2,
     "dead": 0,
     "drifted": 2,
     "withWayBack": 1
    },
    "line": "1 of 2 broken links have a way back (0 dead or unsafe, 2 drifted).",
    "targets": [
     "https://b/"
    ],
    "targets3": [
     "https://b/"
    ]
   }
  },
  {
   "name": "mixed classes",
   "out": {
    "count": {
     "broken": 4,
     "dead": 3,
     "drifted": 1,
     "withWayBack": 4
    },
    "line": "4 of 4 broken links have a way back (3 dead or unsafe, 1 drifted).",
    "targets": [
     "https://b/"
    ],
    "targets3": [
     "https://b/"
    ]
   }
  },
  {
   "name": "restless and sealed are not broken",
   "out": {
    "count": {
     "broken": 0,
     "dead": 0,
     "drifted": 0,
     "withWayBack": 0
    },
    "line": null,
    "targets": [],
    "targets3": []
   }
  },
  {
   "name": "duplicate url counted per result",
   "out": {
    "count": {
     "broken": 2,
     "dead": 2,
     "drifted": 0,
     "withWayBack": 2
    },
    "line": "2 of 2 broken links have a way back.",
    "targets": [
     "https://a/"
    ],
    "targets3": [
     "https://a/"
    ]
   }
  },
  {
   "name": "lookups settled or running",
   "out": {
    "count": {
     "broken": 6,
     "dead": 5,
     "drifted": 1,
     "withWayBack": 1
    },
    "line": "1 of 6 broken links have a way back (5 dead or unsafe, 1 drifted).",
    "targets": [
     "https://d/",
     "https://e/"
    ],
    "targets3": [
     "https://d/",
     "https://e/"
    ]
   }
  },
  {
   "name": "twenty-five dead links",
   "out": {
    "count": {
     "broken": 25,
     "dead": 25,
     "drifted": 0,
     "withWayBack": 0
    },
    "line": "0 of 25 broken links have a way back.",
    "targets": [
     "https://d0/",
     "https://d1/",
     "https://d2/",
     "https://d3/",
     "https://d4/",
     "https://d5/",
     "https://d6/",
     "https://d7/",
     "https://d8/",
     "https://d9/",
     "https://d10/",
     "https://d11/",
     "https://d12/",
     "https://d13/",
     "https://d14/",
     "https://d15/",
     "https://d16/",
     "https://d17/",
     "https://d18/",
     "https://d19/"
    ],
    "targets3": [
     "https://d0/",
     "https://d1/",
     "https://d2/"
    ]
   }
  },
  {
   "name": "constants",
   "out": [
    20,
    "{withWayBack} of {broken} broken links have a way back",
    " ({dead} dead or unsafe, {drifted} drifted)"
   ]
  }
 ],
 "analyze": [
  {
   "name": "living article",
   "out": {
    "cls": "living",
    "confidence": 0.8,
    "reasons": [
     "HTTP 200."
    ],
    "status": 200,
    "finalUrl": "https://live.example/post",
    "redirects": [],
    "title": "Post",
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 59,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "live.example"
    ]
   }
  },
  {
   "name": "404 with a snapshot before the cite date",
   "out": {
    "cls": "tombstone",
    "confidence": 0.95,
    "reasons": [
     "HTTP 404 Not Found."
    ],
    "status": 404,
    "finalUrl": "https://dead.example/old",
    "redirects": [],
    "citeSource": "user",
    "snapshot": {
     "timestamp": "20120520000000",
     "url": "https://web.archive.org/web/20120520000000/https://dead.example/old",
     "beforeCite": true
    },
    "rdapRegistered": "2000-01-01T00:00:00.000Z",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "citeDate": "2012-06-01",
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "data.iana.org",
     "dead.example",
     "rdap.test",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "200 whose title says not found",
   "out": {
    "cls": "ghost",
    "confidence": 0.75,
    "reasons": [
     "Returns 200 but the page says it is missing (\"Page Not Found\")."
    ],
    "status": 200,
    "finalUrl": "https://soft.example/gone",
    "redirects": [],
    "title": "Page Not Found",
    "citeSource": "none",
    "snapshot": {
     "timestamp": "20160101000000",
     "url": "https://web.archive.org/web/20160101000000/https://soft.example/gone",
     "beforeCite": false
    },
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "soft.example",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "soft-404 caught by the sibling probe",
   "out": {
    "cls": "ghost",
    "confidence": 0.8,
    "reasons": [
     "Looks the same as a made-up URL on the same site (100% similar, same title), so the server answers 200 for pages that don't exist."
    ],
    "status": 200,
    "finalUrl": "https://shell.example/a/b",
    "redirects": [],
    "title": "Shell",
    "citeSource": "none",
    "snapshot": {
     "timestamp": "20160101000000",
     "url": "https://web.archive.org/web/20160101000000/https://shell.example/a/b",
     "beforeCite": false
    },
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 59,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "shell.example",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "epitaph homepage (Vine capture)",
   "out": {
    "cls": "ghost",
    "confidence": 0.85,
    "reasons": [
     "Returns 200, but the page is an epitaph: \"We have now placed Vine in an archived state.\""
    ],
    "status": 200,
    "finalUrl": "https://vine.co/",
    "redirects": [],
    "title": "Vine",
    "citeSource": "user",
    "snapshot": {
     "timestamp": "20120520000000",
     "url": "https://web.archive.org/web/20120520000000/https://vine.co/",
     "beforeCite": true
    },
    "epitaph": "We have now placed Vine in an archived state.",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "citeDate": "2012-06-01",
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "vine.co",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "deep link redirected off-site",
   "out": {
    "cls": "drifted",
    "confidence": 0.6,
    "reasons": [
     "Now forwards to a different site (other.example: https://other.example/news). Whatever you cited no longer lives at this address.",
     "HTTP 200 after 1 redirect."
    ],
    "status": 200,
    "finalUrl": "https://other.example/news",
    "redirects": [
     {
      "from": "https://old.example/blog/post",
      "to": "https://other.example/news",
      "status": 302
     }
    ],
    "title": "News",
    "citeSource": "user",
    "snapshot": {
     "timestamp": "20120520000000",
     "url": "https://web.archive.org/web/20120520000000/https://old.example/blog/post",
     "beforeCite": true
    },
    "rdapRegistered": "2000-01-01T00:00:00.000Z",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "citeDate": "2012-06-01",
    "probeBudgetLeft": 59,
    "driftBudgetLeft": 39,
    "hostsCalled": [
     "old.example",
     "other.example",
     "rdap.test",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "same-path domain move",
   "out": {
    "cls": "living",
    "confidence": 0.8,
    "reasons": [
     "HTTP 200 after 1 redirect."
    ],
    "status": 200,
    "finalUrl": "https://x.example/jack",
    "redirects": [
     {
      "from": "https://twitter.example/jack",
      "to": "https://x.example/jack",
      "status": 301
     }
    ],
    "title": "Jack",
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 59,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "twitter.example",
     "x.example"
    ]
   }
  },
  {
   "name": "parked for-sale page",
   "out": {
    "cls": "zombie",
    "confidence": 0.9,
    "reasons": [
     "Parked / for-sale page signature (for-sale-banner). Someone else controls this domain now — do not send readers there."
    ],
    "status": 200,
    "finalUrl": "https://parked.example/",
    "redirects": [],
    "title": "parked.example",
    "citeSource": "none",
    "snapshot": {
     "timestamp": "20160101000000",
     "url": "https://web.archive.org/web/20160101000000/https://parked.example/",
     "beforeCite": false
    },
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "parked.example",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "archive URL (frozen copy)",
   "out": {
    "cls": "living",
    "confidence": 0.9,
    "reasons": [
     "Already points at an archived copy, which is frozen in time. Nothing to resurrect."
    ],
    "status": 200,
    "finalUrl": "https://web.archive.org/web/20130929001850/http://linuxnote.net/x",
    "redirects": [],
    "title": "Old",
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "web.archive.org"
    ]
   }
  },
  {
   "name": "bot-blocked 403",
   "out": {
    "cls": "restless",
    "confidence": 0.3,
    "reasons": [
     "HTTP 403: the server refused or failed. Often bot-blocking or a temporary outage, so we don't call it dead."
    ],
    "status": 403,
    "finalUrl": "https://guarded.example/page",
    "redirects": [],
    "title": "Just a moment...",
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "guarded.example"
    ]
   }
  },
  {
   "name": "timeout",
   "out": {
    "cls": "restless",
    "confidence": 0.3,
    "reasons": [
     "Could not confirm: timeout. It may be down temporarily or blocking bots."
    ],
    "redirects": [],
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "slow.example"
    ]
   }
  },
  {
   "name": "sealed target (private address)",
   "out": {
    "cls": "sealed",
    "confidence": 1,
    "reasons": [
     "Refused to fetch: internal.example resolves to blocked address 10.1.2.3: IPv4 private address"
    ],
    "redirects": [],
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": []
   }
  },
  {
   "name": "domain does not resolve",
   "out": {
    "cls": "tombstone",
    "confidence": 0.85,
    "reasons": [
     "Domain does not resolve (ENOTFOUND)."
    ],
    "redirects": [],
    "citeSource": "user",
    "snapshot": {
     "timestamp": "20120520000000",
     "url": "https://web.archive.org/web/20120520000000/https://gone.example/",
     "beforeCite": true
    },
    "rdapRegistered": "2000-01-01T00:00:00.000Z",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "citeDate": "2012-06-01",
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "rdap.test",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "drifted against the snapshot",
   "out": {
    "cls": "drifted",
    "confidence": 0.9,
    "reasons": [
     "Live, but only 0% similar to the snapshot from 2012-05-20, near when it was cited. The page may no longer say what you cited."
    ],
    "status": 200,
    "finalUrl": "https://drift.example/article",
    "redirects": [],
    "title": "New",
    "citeSource": "user",
    "snapshot": {
     "timestamp": "20120520000000",
     "url": "https://web.archive.org/web/20120520000000/https://drift.example/article",
     "beforeCite": true
    },
    "drift": 0,
    "rdapRegistered": "2000-01-01T00:00:00.000Z",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "citeDate": "2015-03-01",
    "probeBudgetLeft": 59,
    "driftBudgetLeft": 39,
    "hostsCalled": [
     "drift.example",
     "rdap.test",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "server error 500",
   "out": {
    "cls": "restless",
    "confidence": 0.3,
    "reasons": [
     "HTTP 500: the server refused or failed. Often bot-blocking or a temporary outage, so we don't call it dead."
    ],
    "status": 500,
    "finalUrl": "https://broken.example/page",
    "redirects": [],
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "broken.example"
    ]
   }
  },
  {
   "name": "deep link redirected to the root",
   "out": {
    "cls": "ghost",
    "confidence": 0.65,
    "reasons": [
     "A deep link now redirects to the site's home page."
    ],
    "status": 200,
    "finalUrl": "https://moved.example/",
    "redirects": [
     {
      "from": "https://moved.example/deep/link",
      "to": "https://moved.example/",
      "status": 302
     }
    ],
    "title": "Home",
    "citeSource": "none",
    "snapshot": {
     "timestamp": "20160101000000",
     "url": "https://web.archive.org/web/20160101000000/https://moved.example/deep/link",
     "beforeCite": false
    },
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "moved.example",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "registered after the cite date",
   "out": {
    "cls": "zombie",
    "confidence": 0.8,
    "reasons": [
     "Domain registered 2020-05-05, after the link was cited (2012-06-01). It was likely dropped and re-registered by a new owner."
    ],
    "status": 200,
    "finalUrl": "https://rebought.example/page",
    "redirects": [],
    "title": "Page",
    "citeSource": "user",
    "snapshot": {
     "timestamp": "20120520000000",
     "url": "https://web.archive.org/web/20120520000000/https://rebought.example/page",
     "beforeCite": true
    },
    "rdapRegistered": "2020-05-05T00:00:00.000Z",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "citeDate": "2012-06-01",
    "probeBudgetLeft": 59,
    "driftBudgetLeft": 39,
    "hostsCalled": [
     "rdap.test",
     "rebought.example",
     "web.archive.org"
    ]
   }
  },
  {
   "name": "redirect into a private address",
   "out": {
    "cls": "sealed",
    "confidence": 1,
    "reasons": [
     "Refused to fetch: internal.example resolves to blocked address 10.1.2.3: IPv4 private address"
    ],
    "redirects": [
     {
      "from": "https://redir.example/x",
      "to": "http://internal.example/secret",
      "status": 302
     }
    ],
    "citeSource": "none",
    "occurrences": [
     {
      "doc": "README.md",
      "line": 1
     }
    ],
    "probeBudgetLeft": 60,
    "driftBudgetLeft": 40,
    "hostsCalled": [
     "redir.example"
    ]
   }
  }
 ],
 "repo": [
  {
   "name": "parse \"owner/repo\"",
   "out": {
    "owner": "owner",
    "repo": "repo"
   }
  },
  {
   "name": "parse \"https://github.com/owner/repo\"",
   "out": {
    "owner": "owner",
    "repo": "repo"
   }
  },
  {
   "name": "parse \"https://github.com/owner/repo.git\"",
   "out": {
    "owner": "owner",
    "repo": "repo"
   }
  },
  {
   "name": "parse \"github.com/owner/repo/\"",
   "out": {
    "owner": "owner",
    "repo": "repo"
   }
  },
  {
   "name": "parse \"www.github.com/o/r\"",
   "out": {
    "owner": "o",
    "repo": "r"
   }
  },
  {
   "name": "parse \"https://github.com/o/r/tree/main/docs\"",
   "out": {
    "owner": "o",
    "repo": "r",
    "ref": "main",
    "path": "docs"
   }
  },
  {
   "name": "parse \"o/r/blob/master/README.md\"",
   "out": {
    "owner": "o",
    "repo": "r",
    "ref": "master",
    "path": "README.md"
   }
  },
  {
   "name": "parse \"https://github.com/o/r/tree/main\"",
   "out": {
    "owner": "o",
    "repo": "r",
    "ref": "main"
   }
  },
  {
   "name": "parse \"https://github.com/o/r/issues/3\"",
   "out": {
    "owner": "o",
    "repo": "r"
   }
  },
  {
   "name": "parse \"\"",
   "out": null
  },
  {
   "name": "parse \"  o/r  \"",
   "out": {
    "owner": "o",
    "repo": "r"
   }
  },
  {
   "name": "parse \"https://gitlab.com/o/r\"",
   "out": null
  },
  {
   "name": "parse \"https://github.com/onlyowner\"",
   "out": null
  },
  {
   "name": "parse \"o\"",
   "out": null
  },
  {
   "name": "parse \"https://github.com/o/..\"",
   "out": null
  },
  {
   "name": "parse \"javascript:alert(1)\"",
   "out": null
  },
  {
   "name": "parse \"https://github.com/o/r r\"",
   "out": null
  },
  {
   "name": "parse \"HTTPS://GITHUB.COM/Sotayamashita/awesome-css\"",
   "out": {
    "owner": "Sotayamashita",
    "repo": "awesome-css"
   }
  },
  {
   "name": "parse \"https://evil.example/github.com/o/r\"",
   "out": null
  },
  {
   "name": "parse \"https://github.com.evil.example/o/r\"",
   "out": null
  },
  {
   "name": "parse \"a/b/c/d/e\"",
   "out": {
    "owner": "a",
    "repo": "b"
   }
  },
  {
   "name": "parse \"-/_.\"",
   "out": {
    "owner": "-",
    "repo": "_."
   }
  },
  {
   "name": "parse \"./x\"",
   "out": null
  },
  {
   "name": "parse \"o/.\"",
   "out": null
  },
  {
   "name": "parse \"https://github.com/o/r?tab=readme#top\"",
   "out": {
    "owner": "o",
    "repo": "r"
   }
  },
  {
   "name": "isRepoName \"a\"",
   "out": true
  },
  {
   "name": "isRepoName \"A-b_c.d\"",
   "out": true
  },
  {
   "name": "isRepoName \".\"",
   "out": false
  },
  {
   "name": "isRepoName \"..\"",
   "out": false
  },
  {
   "name": "isRepoName \"...\"",
   "out": true
  },
  {
   "name": "isRepoName \"\"",
   "out": false
  },
  {
   "name": "isRepoName \"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"",
   "out": true
  },
  {
   "name": "isRepoName \"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"",
   "out": false
  },
  {
   "name": "isRepoName \"a b\"",
   "out": false
  },
  {
   "name": "isRepoName \"a/b\"",
   "out": false
  },
  {
   "name": "isRepoName \"é\"",
   "out": false
  },
  {
   "name": "isRepoName \"-\"",
   "out": true
  },
  {
   "name": "isRepoName \".github\"",
   "out": true
  },
  {
   "name": "isRepoName \"a\\n\"",
   "out": false
  },
  {
   "name": "isRepoName \"node_modules\"",
   "out": true
  },
  {
   "name": "MAX_MD_FILES",
   "out": 20
  },
  {
   "name": "rank everything",
   "out": [
    "docs/README.md",
    "Readme.MD",
    "README.md",
    "doc/x.md",
    "docs/guide.md",
    "docs/z.md",
    "a.md",
    "docs/a/b.mdx",
    "notes.markdown",
    "z.md",
    ".github/PULL_REQUEST.md",
    "a/b/c/d.md",
    "CHANGELOG.md",
    "CODE_OF_CONDUCT.md",
    "history.md",
    "LICENSE.md"
   ]
  },
  {
   "name": "rank within docs",
   "out": [
    "docs/README.md",
    "docs/guide.md",
    "docs/z.md",
    "docs/a/b.mdx"
   ]
  },
  {
   "name": "rank within docs/",
   "out": [
    "docs/README.md",
    "docs/guide.md",
    "docs/z.md",
    "docs/a/b.mdx"
   ]
  },
  {
   "name": "rank within a file",
   "out": [
    "docs/guide.md"
   ]
  },
  {
   "name": "rank limit 3",
   "out": [
    "docs/README.md",
    "Readme.MD",
    "README.md"
   ]
  },
  {
   "name": "rank limit 0",
   "out": []
  },
  {
   "name": "rank empty",
   "out": []
  },
  {
   "name": "rank no markdown",
   "out": []
  },
  {
   "name": "rank 30 notes",
   "out": [
    "notes/n0.md",
    "notes/n1.md",
    "notes/n10.md",
    "notes/n11.md",
    "notes/n12.md",
    "notes/n13.md",
    "notes/n14.md",
    "notes/n15.md",
    "notes/n16.md",
    "notes/n17.md",
    "notes/n18.md",
    "notes/n19.md",
    "notes/n2.md",
    "notes/n20.md",
    "notes/n21.md",
    "notes/n22.md",
    "notes/n23.md",
    "notes/n24.md",
    "notes/n25.md",
    "notes/n26.md"
   ]
  },
  {
   "name": "rank ties by name",
   "out": [
    "a.md",
    "b.md",
    "c.md"
   ]
  },
  {
   "name": "rank within nothing",
   "out": []
  },
  {
   "name": "rank limit 50 of 30",
   "out": [
    "n0.md",
    "n1.md",
    "n10.md",
    "n11.md",
    "n12.md",
    "n13.md",
    "n14.md",
    "n15.md",
    "n16.md",
    "n17.md",
    "n18.md",
    "n19.md",
    "n2.md",
    "n20.md",
    "n21.md",
    "n22.md",
    "n23.md",
    "n24.md",
    "n25.md",
    "n26.md",
    "n27.md",
    "n28.md",
    "n29.md",
    "n3.md",
    "n4.md",
    "n5.md",
    "n6.md",
    "n7.md",
    "n8.md",
    "n9.md"
   ]
  },
  {
   "name": "repo() canonical full_name",
   "out": {
    "fullName": "Owner/Renamed"
   }
  },
  {
   "name": "repo() without full_name",
   "out": {
    "threw": "Error: GitHub API gave no full_name for o/r"
   }
  },
  {
   "name": "repo() full_name without slash",
   "out": {
    "threw": "Error: GitHub API gave no full_name for o/r"
   }
  },
  {
   "name": "repo() 404",
   "out": {
    "threw": "NotFoundError: Not found on GitHub (/repos/o/r). Is the repo public?"
   }
  },
  {
   "name": "repo() 500",
   "out": {
    "threw": "Error: GitHub API HTTP 500 for /repos/o/r"
   }
  },
  {
   "name": "repo() 429",
   "out": {
    "threw": "RateLimitError: GitHub API rate limit reached; resets 2023-11-14T22:13:20.000Z"
   }
  },
  {
   "name": "repo() 403 with none left",
   "out": {
    "threw": "RateLimitError: GitHub API rate limit reached"
   }
  },
  {
   "name": "repo() 403 with calls left",
   "out": {
    "threw": "Error: GitHub API HTTP 403 for /repos/o/r"
   }
  },
  {
   "name": "repo() encodes the name",
   "out": [
    "https://api.github.com/repos/o/a%20b"
   ]
  },
  {
   "name": "rate-limit headers move canAfford",
   "out": {
    "before": [
     true,
     true,
     0
    ],
    "remaining": 4,
    "resetAt": 4102444800000,
    "calls": 1,
    "afford1": true,
    "afford2": false,
    "reserve": 3
   }
  },
  {
   "name": "listMarkdown ranks and scopes",
   "out": {
    "all": {
     "ref": "HEAD",
     "paths": [
      "README.md",
      "docs/a.md"
     ],
     "truncated": false
    },
    "within": {
     "ref": "dev/x",
     "paths": [
      "docs/a.md"
     ],
     "truncated": false
    },
    "urls": [
     "https://api.github.com/repos/o/r/git/trees/HEAD?recursive=1",
     "https://api.github.com/repos/o/r/git/trees/dev%2Fx?recursive=1"
    ]
   }
  },
  {
   "name": "listMarkdown truncated flag",
   "out": {
    "ref": "HEAD",
    "paths": [
     "README.md"
    ],
    "truncated": true
   }
  },
  {
   "name": "fileCommits: dates, author before committer, sha only off HEAD",
   "out": {
    "head": [
     {
      "sha": "c3",
      "date": "2020-01-01T00:00:00Z"
     },
     {
      "sha": "c2",
      "date": "2019-01-01T00:00:00Z"
     }
    ],
    "dev": [
     {
      "sha": "c3",
      "date": "2020-01-01T00:00:00Z"
     },
     {
      "sha": "c2",
      "date": "2019-01-01T00:00:00Z"
     }
    ],
    "urls": [
     "https://api.github.com/repos/o/r/commits?path=docs%2Fa+b.md&per_page=100",
     "https://api.github.com/repos/o/r/commits?path=README.md&per_page=100&sha=dev"
    ]
   }
  },
  {
   "name": "token only when given, bearer",
   "out": [
    null,
    "Bearer tok123"
   ]
  },
  {
   "name": "fetchRaw 200, then served from cache",
   "out": {
    "first": "hello",
    "second": "hello",
    "urls": [
     "https://raw.githubusercontent.com/o/rawcache1/HEAD/a%20b/README.md"
    ]
   }
  },
  {
   "name": "fetchRaw 404 is null",
   "out": null
  },
  {
   "name": "fetchRaw 500 throws",
   "out": {
    "threw": "Error: raw HTTP 500 for x.md"
   }
  },
  {
   "name": "fetchRaw empty body is empty string",
   "out": ""
  },
  {
   "name": "fetchRaw encodes ref and path",
   "out": [
    "https://raw.githubusercontent.com/o/rawenc-N/feat%2Fx%20y/d%20ir/%C3%A9.md"
   ]
  }
 ],
 "collect": [
  {
   "name": "markdown: plain list",
   "out": {
    "source": "Pasted Markdown",
    "found": 2,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      57
     ]
    ],
    "targets": [
     [
      "https://a.example/",
      [
       {
        "doc": "pasted.md",
        "line": 1
       },
       {
        "doc": "pasted.md",
        "line": 3
       }
      ],
      null,
      "none",
      null
     ],
     [
      "https://b.example/x",
      [
       {
        "doc": "pasted.md",
        "line": 2
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: markdown links with a cite date",
   "out": {
    "source": "Pasted Markdown",
    "found": 2,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      83
     ]
    ],
    "targets": [
     [
      "https://a.example/p",
      [
       {
        "doc": "pasted.md",
        "line": 1
       },
       {
        "doc": "pasted.md",
        "line": 3
       }
      ],
      "2019-05-01T00:00:00.000Z",
      "user",
      null
     ],
     [
      "https://b.example/q",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      "2019-05-01T00:00:00.000Z",
      "user",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: reference and autolink",
   "out": {
    "source": "Pasted Markdown",
    "found": 2,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      73
     ]
    ],
    "targets": [
     [
      "https://auto.example/z",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ],
     [
      "https://ref.example/page",
      [
       {
        "doc": "pasted.md",
        "line": 3
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: html anchors",
   "out": {
    "source": "Pasted Markdown",
    "found": 2,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      71
     ]
    ],
    "targets": [
     [
      "https://h.example/a",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ],
     [
      "https://i.example/p.png",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: future cite date is dropped",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      18
     ]
    ],
    "targets": [
     [
      "https://a.example/",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: pre-web cite date is dropped",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      18
     ]
    ],
    "targets": [
     [
      "https://a.example/",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: garbage cite date is dropped",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      18
     ]
    ],
    "targets": [
     [
      "https://a.example/",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: cite date is normalised",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      18
     ]
    ],
    "targets": [
     [
      "https://a.example/",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      "2012-06-01T00:00:00.000Z",
      "user",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: no links",
   "out": {
    "source": "Pasted Markdown",
    "found": 0,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      10
     ]
    ],
    "targets": []
   }
  },
  {
   "name": "markdown: empty",
   "out": {
    "source": "Pasted Markdown",
    "found": 0,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      0
     ]
    ],
    "targets": []
   }
  },
  {
   "name": "markdown: fenced code is ignored",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      51
     ]
    ],
    "targets": [
     [
      "https://live.example/",
      [
       {
        "doc": "pasted.md",
        "line": 4
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: the same link on three lines",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      59
     ]
    ],
    "targets": [
     [
      "https://a.example/",
      [
       {
        "doc": "pasted.md",
        "line": 1
       },
       {
        "doc": "pasted.md",
        "line": 3
       },
       {
        "doc": "pasted.md",
        "line": 4
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: tracking fragments fold together",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      47
     ]
    ],
    "targets": [
     [
      "https://a.example/p",
      [
       {
        "doc": "pasted.md",
        "line": 1
       },
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "markdown: www, mailto and relative",
   "out": {
    "source": "Pasted Markdown",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "pasted.md",
      58
     ]
    ],
    "targets": [
     [
      "http://www.x.example/page",
      [
       {
        "doc": "pasted.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "sitemap \"<urlset><url><loc>https://a.example/1</l\"",
   "out": {
    "pages": [
     "https://a.example/1",
     "https://a.example/2"
    ],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"<sitemapindex><sitemap><loc>https://a.ex\"",
   "out": {
    "pages": [],
    "sitemaps": [
     "https://a.example/s1.xml"
    ]
   }
  },
  {
   "name": "sitemap \"<SITEMAPINDEX ><LOC>https://a.example/s1\"",
   "out": {
    "pages": [],
    "sitemaps": [
     "https://a.example/s1.xml"
    ]
   }
  },
  {
   "name": "sitemap \"<urlset><url><loc>https://a.example/?a=1\"",
   "out": {
    "pages": [
     "https://a.example/?a=1&b=2"
    ],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"\"",
   "out": {
    "pages": [],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"not xml\"",
   "out": {
    "pages": [],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"<loc></loc>\"",
   "out": {
    "pages": [],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"<loc>has space</loc>\"",
   "out": {
    "pages": [],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"<urlset><loc>https://a.example/a</loc><l\"",
   "out": {
    "pages": [
     "https://a.example/a",
     "https://a.example/b"
    ],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"<sitemapindexfoo><loc>https://a.example/\"",
   "out": {
    "pages": [
     "https://a.example/x"
    ],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"<url><LOC>https://a.example/up</LOC></ur\"",
   "out": {
    "pages": [
     "https://a.example/up"
    ],
    "sitemaps": []
   }
  },
  {
   "name": "sitemap \"<urlset><loc>\\nhttps://a.example/nl\\n</loc\"",
   "out": {
    "pages": [
     "https://a.example/nl"
    ],
    "sitemaps": []
   }
  },
  {
   "name": "docs: two files, shared link, earliest date wins",
   "out": {
    "source": "workspace",
    "found": 2,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "README.md",
      39
     ],
     [
      "docs/a.md",
      19
     ]
    ],
    "targets": [
     [
      "https://a.example/x",
      [
       {
        "doc": "README.md",
        "line": 1
       },
       {
        "doc": "docs/a.md",
        "line": 1
       }
      ],
      "2019-01-01T00:00:00.000Z",
      "git",
      false
     ],
     [
      "https://b.example/y",
      [
       {
        "doc": "README.md",
        "line": 2
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "docs: invalid date ignored",
   "out": {
    "source": "workspace",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "README.md",
      19
     ]
    ],
    "targets": [
     [
      "https://a.example/x",
      [
       {
        "doc": "README.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "docs: future date ignored",
   "out": {
    "source": "workspace",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "README.md",
      19
     ]
    ],
    "targets": [
     [
      "https://a.example/x",
      [
       {
        "doc": "README.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "docs: custom source name",
   "out": {
    "source": "my repo",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "README.md",
      19
     ]
    ],
    "targets": [
     [
      "https://a.example/x",
      [
       {
        "doc": "README.md",
        "line": 1
       }
      ],
      null,
      "none",
      null
     ]
    ]
   }
  },
  {
   "name": "docs: no docs",
   "out": {
    "source": "workspace",
    "found": 0,
    "capped": false,
    "warnings": [],
    "docs": [],
    "targets": []
   }
  },
  {
   "name": "docs: date keyed by raw text only",
   "out": {
    "source": "workspace",
    "found": 1,
    "capped": false,
    "warnings": [],
    "docs": [
     [
      "README.md",
      29
     ]
    ],
    "targets": [
     [
      "https://a.example/x",
      [
       {
        "doc": "README.md",
        "line": 1
       }
      ],
      "2020-01-01T00:00:00.000Z",
      "git",
      true
     ]
    ]
   }
  },
  {
   "name": "site: page with links",
   "out": {
    "r": {
     "source": "s.example",
     "found": 3,
     "capped": false,
     "warnings": [],
     "docs": [],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "https://s.example/page",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://s.example/rel",
       [
        {
         "doc": "https://s.example/page",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://b.example/y",
       [
        {
         "doc": "https://s.example/page",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading links on https://s.example/page…"
    ],
    "urls": [
     "https://s.example/page"
    ]
   }
  },
  {
   "name": "site: bare host gets https",
   "out": {
    "r": {
     "source": "s.example",
     "found": 1,
     "capped": false,
     "warnings": [],
     "docs": [],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "https://s.example/",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading links on https://s.example/…"
    ],
    "urls": [
     "https://s.example/"
    ]
   }
  },
  {
   "name": "site: cite date carried",
   "out": {
    "r": {
     "source": "s.example",
     "found": 1,
     "capped": false,
     "warnings": [],
     "docs": [],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "https://s.example/page",
         "line": 0
        }
       ],
       "2018-01-01T00:00:00.000Z",
       "user",
       null
      ]
     ]
    },
    "statuses": [
     "Reading links on https://s.example/page…"
    ],
    "urls": [
     "https://s.example/page"
    ]
   }
  },
  {
   "name": "site: sitemap.xml pages",
   "out": {
    "r": {
     "source": "s.example",
     "found": 3,
     "capped": false,
     "warnings": [],
     "docs": [],
     "targets": [
      [
       "https://a.example/home",
       [
        {
         "doc": "https://s.example/",
         "line": 0
        },
        {
         "doc": "https://s.example/p1",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://a.example/one",
       [
        {
         "doc": "https://s.example/p1",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://a.example/two",
       [
        {
         "doc": "https://s.example/p2",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading sitemap https://s.example/sitemap.xml…",
     "Reading links on https://s.example/…",
     "Reading links on https://s.example/p1…",
     "Reading links on https://s.example/p2…"
    ],
    "urls": [
     "https://s.example/sitemap.xml",
     "https://s.example/",
     "https://s.example/p1",
     "https://s.example/p2"
    ]
   }
  },
  {
   "name": "site: sitemap url given directly",
   "out": {
    "r": {
     "source": "s.example",
     "found": 1,
     "capped": false,
     "warnings": [],
     "docs": [],
     "targets": [
      [
       "https://a.example/one",
       [
        {
         "doc": "https://s.example/p1",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading sitemap https://s.example/map.xml…",
     "Reading links on https://s.example/p1…"
    ],
    "urls": [
     "https://s.example/map.xml",
     "https://s.example/p1"
    ]
   }
  },
  {
   "name": "site: sitemap index reads the first child",
   "out": {
    "r": {
     "source": "s.example",
     "found": 1,
     "capped": false,
     "warnings": [],
     "docs": [],
     "targets": [
      [
       "https://a.example/one",
       [
        {
         "doc": "https://s.example/p1",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading sitemap https://s.example/map.xml…",
     "Reading links on https://s.example/p1…"
    ],
    "urls": [
     "https://s.example/map.xml",
     "https://s.example/c1.xml",
     "https://s.example/p1"
    ]
   }
  },
  {
   "name": "site: more than 12 sitemap pages",
   "out": {
    "r": {
     "source": "s.example",
     "found": 1,
     "capped": false,
     "warnings": [
      "Sitemap lists 15 pages; reading links from the first 12."
     ],
     "docs": [],
     "targets": [
      [
       "https://a.example/shared",
       [
        {
         "doc": "https://s.example/p0",
         "line": 0
        },
        {
         "doc": "https://s.example/p1",
         "line": 0
        },
        {
         "doc": "https://s.example/p2",
         "line": 0
        },
        {
         "doc": "https://s.example/p3",
         "line": 0
        },
        {
         "doc": "https://s.example/p4",
         "line": 0
        },
        {
         "doc": "https://s.example/p5",
         "line": 0
        },
        {
         "doc": "https://s.example/p6",
         "line": 0
        },
        {
         "doc": "https://s.example/p7",
         "line": 0
        },
        {
         "doc": "https://s.example/p8",
         "line": 0
        },
        {
         "doc": "https://s.example/p9",
         "line": 0
        },
        {
         "doc": "https://s.example/p10",
         "line": 0
        },
        {
         "doc": "https://s.example/p11",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading sitemap https://s.example/map.xml…",
     "Reading links on https://s.example/p0…",
     "Reading links on https://s.example/p1…",
     "Reading links on https://s.example/p2…",
     "Reading links on https://s.example/p3…",
     "Reading links on https://s.example/p4…",
     "Reading links on https://s.example/p5…",
     "Reading links on https://s.example/p6…",
     "Reading links on https://s.example/p7…",
     "Reading links on https://s.example/p8…",
     "Reading links on https://s.example/p9…",
     "Reading links on https://s.example/p10…",
     "Reading links on https://s.example/p11…"
    ],
    "urls": [
     "https://s.example/map.xml",
     "https://s.example/p0",
     "https://s.example/p1",
     "https://s.example/p2",
     "https://s.example/p3",
     "https://s.example/p4",
     "https://s.example/p5",
     "https://s.example/p6",
     "https://s.example/p7",
     "https://s.example/p8",
     "https://s.example/p9",
     "https://s.example/p10",
     "https://s.example/p11"
    ]
   }
  },
  {
   "name": "site: no sitemap falls back to the page",
   "out": {
    "r": {
     "source": "s.example",
     "found": 1,
     "capped": false,
     "warnings": [
      "No readable sitemap.xml; scanning just this page."
     ],
     "docs": [],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "https://s.example/page",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading sitemap https://s.example/sitemap.xml…",
     "Reading links on https://s.example/page…"
    ],
    "urls": [
     "https://s.example/sitemap.xml",
     "https://s.example/page"
    ]
   }
  },
  {
   "name": "site: sitemap with no pages",
   "out": {
    "r": {
     "threw": "Error: Couldn't read any pages from that sitemap."
    },
    "statuses": [
     "Reading sitemap https://s.example/map.xml…"
    ],
    "urls": [
     "https://s.example/map.xml"
    ]
   }
  },
  {
   "name": "site: page without links",
   "out": {
    "r": {
     "threw": "Error: No links found on that page."
    },
    "statuses": [
     "Reading links on https://s.example/page…"
    ],
    "urls": [
     "https://s.example/page"
    ]
   }
  },
  {
   "name": "site: 404 page",
   "out": {
    "r": {
     "threw": "Error: Lychgate couldn't read that page (HTTP 404)."
    },
    "statuses": [
     "Reading links on https://s.example/page…"
    ],
    "urls": [
     "https://s.example/page"
    ]
   }
  },
  {
   "name": "site: private address refused",
   "out": {
    "r": {
     "threw": "Error: Lychgate won't fetch private or internal addresses, so it never opened that page."
    },
    "statuses": [
     "Reading links on https://internal.example/page…"
    ],
    "urls": []
   }
  },
  {
   "name": "site: unresolvable host",
   "out": {
    "r": {
     "threw": "Error: Lychgate couldn't read that page (DNS lookup failed for gone.example (ENOTFOUND))."
    },
    "statuses": [
     "Reading links on https://gone.example/page…"
    ],
    "urls": []
   }
  },
  {
   "name": "site: not a url",
   "out": {
    "r": {
     "threw": "Error: Enter a full website URL, like https://example.com/page"
    },
    "statuses": [],
    "urls": []
   }
  },
  {
   "name": "site: empty input",
   "out": {
    "r": {
     "threw": "Error: Enter a full website URL, like https://example.com/page"
    },
    "statuses": [],
    "urls": []
   }
  },
  {
   "name": "site: one page times out, one reads",
   "out": {
    "r": {
     "source": "s.example",
     "found": 1,
     "capped": false,
     "warnings": [
      "Couldn't read https://s.example/slow: timed out"
     ],
     "docs": [],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "https://s.example/ok",
         "line": 0
        }
       ],
       null,
       "none",
       null
      ]
     ]
    },
    "statuses": [
     "Reading sitemap https://s.example/map.xml…",
     "Reading links on https://s.example/slow…",
     "Reading links on https://s.example/ok…"
    ],
    "urls": [
     "https://s.example/map.xml",
     "https://s.example/slow",
     "https://s.example/ok"
    ]
   }
  },
  {
   "name": "REFUSED_MESSAGE",
   "out": "Lychgate won't fetch private or internal addresses, so it never opened that page."
  },
  {
   "name": "github: readme, no history",
   "out": {
    "r": {
     "source": "github.com/o/gh1",
     "found": 2,
     "capped": false,
     "warnings": [],
     "docs": [
      [
       "README.md",
       50
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://b.example/y",
       [
        {
         "doc": "README.md",
         "line": 2
        }
       ],
       null,
       "none",
       null
      ]
     ],
     "docPaths": [
      "README.md"
     ]
    },
    "statuses": [
     "Reading o/gh1 file tree…",
     "Reading git history of README.md…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 3
   }
  },
  {
   "name": "github: history dates each link",
   "out": {
    "r": {
     "source": "github.com/o/gh2",
     "found": 2,
     "capped": false,
     "warnings": [],
     "docs": [
      [
       "README.md",
       39
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       "2019-02-01T00:00:00.000Z",
       "git",
       true
      ],
      [
       "https://b.example/y",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       "2020-03-01T00:00:00.000Z",
       "git",
       true
      ]
     ],
     "docPaths": [
      "README.md"
     ]
    },
    "statuses": [
     "Reading o/gh2 file tree…",
     "Reading git history of README.md…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 6
   }
  },
  {
   "name": "github: several markdown files, shared link",
   "out": {
    "r": {
     "source": "github.com/o/gh3",
     "found": 2,
     "capped": false,
     "warnings": [],
     "docs": [
      [
       "README.md",
       19
      ],
      [
       "docs/guide.md",
       39
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        },
        {
         "doc": "docs/guide.md",
         "line": 1
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://c.example/z",
       [
        {
         "doc": "docs/guide.md",
         "line": 2
        }
       ],
       null,
       "none",
       null
      ]
     ],
     "docPaths": [
      "README.md",
      "docs/guide.md"
     ]
    },
    "statuses": [
     "Reading o/gh3 file tree…",
     "Reading git history of README.md…",
     "Reading git history of docs/guide.md…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 5
   }
  },
  {
   "name": "github: tree truncated",
   "out": {
    "r": {
     "source": "github.com/o/gh4",
     "found": 1,
     "capped": false,
     "warnings": [
      "The repo tree was truncated by GitHub; some Markdown files may be missing."
     ],
     "docs": [
      [
       "README.md",
       19
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       null,
       "none",
       null
      ]
     ],
     "docPaths": [
      "README.md"
     ]
    },
    "statuses": [
     "Reading o/gh4 file tree…",
     "Reading git history of README.md…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 3
   }
  },
  {
   "name": "github: no markdown files",
   "out": {
    "r": {
     "threw": "Error: No Markdown files found in that repo."
    },
    "statuses": [
     "Reading o/gh5 file tree…"
    ],
    "hosts": [
     "api.github.com"
    ],
    "calls": 1
   }
  },
  {
   "name": "github: repo not found",
   "out": {
    "r": {
     "threw": "NotFoundError: Not found on GitHub (/repos/o/gh6/git/trees/HEAD). Is the repo public?"
    },
    "statuses": [
     "Reading o/gh6 file tree…"
    ],
    "hosts": [
     "api.github.com"
    ],
    "calls": 1
   }
  },
  {
   "name": "github: rate limited tree",
   "out": {
    "r": {
     "threw": "RateLimitError: GitHub API rate limit reached"
    },
    "statuses": [
     "Reading o/gh7 file tree…"
    ],
    "hosts": [
     "api.github.com"
    ],
    "calls": 1
   }
  },
  {
   "name": "github: history call rate limited",
   "out": {
    "r": {
     "source": "github.com/o/gh8",
     "found": 2,
     "capped": false,
     "warnings": [
      "GitHub API rate limit reached. Cite dates are unknown for the rest of the files, so drift checks are skipped for them."
     ],
     "docs": [
      [
       "README.md",
       50
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://b.example/y",
       [
        {
         "doc": "README.md",
         "line": 2
        }
       ],
       null,
       "none",
       null
      ]
     ],
     "docPaths": [
      "README.md"
     ]
    },
    "statuses": [
     "Reading o/gh8 file tree…",
     "Reading git history of README.md…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 3
   }
  },
  {
   "name": "github: history call fails with 500",
   "out": {
    "r": {
     "source": "github.com/o/gh9",
     "found": 2,
     "capped": false,
     "warnings": [
      "Couldn't read git history (GitHub API HTTP 500 for /repos/o/gh9/commits?path=README.md&per_page=100); drift checks skipped where dates are missing."
     ],
     "docs": [
      [
       "README.md",
       50
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://b.example/y",
       [
        {
         "doc": "README.md",
         "line": 2
        }
       ],
       null,
       "none",
       null
      ]
     ],
     "docPaths": [
      "README.md"
     ]
    },
    "statuses": [
     "Reading o/gh9 file tree…",
     "Reading git history of README.md…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 3
   }
  },
  {
   "name": "github: reserve of API calls is kept",
   "out": {
    "r": {
     "source": "github.com/o/gh10",
     "found": 2,
     "capped": false,
     "warnings": [
      "Saving the last GitHub API calls: cite dates unavailable for some files."
     ],
     "docs": [
      [
       "README.md",
       50
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       null,
       "none",
       null
      ],
      [
       "https://b.example/y",
       [
        {
         "doc": "README.md",
         "line": 2
        }
       ],
       null,
       "none",
       null
      ]
     ],
     "docPaths": [
      "README.md"
     ]
    },
    "statuses": [
     "Reading o/gh10 file tree…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 2
   }
  },
  {
   "name": "github: not a repo",
   "out": {
    "r": {
     "threw": "Error: That doesn't look like a public GitHub repo (try owner/repo or https://github.com/owner/repo)."
    },
    "statuses": [],
    "hosts": [],
    "calls": 0
   }
  },
  {
   "name": "github: a file in a sub path",
   "out": {
    "r": {
     "source": "github.com/o/gh12",
     "found": 0,
     "capped": false,
     "warnings": [],
     "docs": [],
     "targets": [],
     "docPaths": []
    },
    "statuses": [
     "Reading o/gh12 file tree…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 2
   }
  },
  {
   "name": "github: unreadable file is skipped",
   "out": {
    "r": {
     "source": "github.com/o/gh13",
     "found": 1,
     "capped": false,
     "warnings": [],
     "docs": [
      [
       "README.md",
       19
      ]
     ],
     "targets": [
      [
       "https://a.example/x",
       [
        {
         "doc": "README.md",
         "line": 1
        }
       ],
       null,
       "none",
       null
      ]
     ],
     "docPaths": [
      "README.md"
     ]
    },
    "statuses": [
     "Reading o/gh13 file tree…",
     "Reading git history of README.md…"
    ],
    "hosts": [
     "api.github.com",
     "raw.githubusercontent.com"
    ],
    "calls": 4
   }
  }
 ],
 "engine": [
  {
   "name": "health {\"living\":0,\"tombstone\":0,\"ghost\":0,\"drifted\":0,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 100
  },
  {
   "name": "health {\"living\":10,\"tombstone\":0,\"ghost\":0,\"drifted\":0,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 100
  },
  {
   "name": "health {\"living\":0,\"tombstone\":10,\"ghost\":0,\"drifted\":0,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 0
  },
  {
   "name": "health {\"living\":1,\"tombstone\":1,\"ghost\":0,\"drifted\":0,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 50
  },
  {
   "name": "health {\"living\":1,\"tombstone\":0,\"ghost\":0,\"drifted\":1,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 75
  },
  {
   "name": "health {\"living\":0,\"tombstone\":0,\"ghost\":0,\"drifted\":3,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 50
  },
  {
   "name": "health {\"living\":0,\"tombstone\":0,\"ghost\":0,\"drifted\":0,\"zombie\":0,\"restless\":5,\"sealed\":5}",
   "out": 100
  },
  {
   "name": "health {\"living\":2,\"tombstone\":0,\"ghost\":1,\"drifted\":0,\"zombie\":0,\"restless\":9,\"sealed\":9}",
   "out": 67
  },
  {
   "name": "health {\"living\":1,\"tombstone\":0,\"ghost\":0,\"drifted\":0,\"zombie\":2,\"restless\":0,\"sealed\":0}",
   "out": 33
  },
  {
   "name": "health {\"living\":1,\"tombstone\":2,\"ghost\":0,\"drifted\":0,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 33
  },
  {
   "name": "health {\"living\":5,\"tombstone\":1,\"ghost\":1,\"drifted\":1,\"zombie\":1,\"restless\":1,\"sealed\":1}",
   "out": 61
  },
  {
   "name": "health {\"living\":299,\"tombstone\":1,\"ghost\":0,\"drifted\":0,\"zombie\":0,\"restless\":0,\"sealed\":0}",
   "out": 100
  },
  {
   "name": "markdown, five links",
   "out": {
    "order": [
     "meta",
     "result",
     "result",
     "result",
     "result",
     "result",
     "done"
    ],
    "sortedResults": [
     "result:https://broken.example/p:restless",
     "result:https://dead.example/old:tombstone",
     "result:https://gone.example/:tombstone",
     "result:https://internal.example/x:sealed",
     "result:https://live.example/post:living"
    ],
    "meta": {
     "source": "Pasted Markdown",
     "total": 5,
     "found": 5,
     "capped": false,
     "warnings": []
    },
    "summary": {
     "living": 1,
     "tombstone": 2,
     "ghost": 0,
     "drifted": 0,
     "zombie": 0,
     "restless": 1,
     "sealed": 1,
     "total": 5,
     "health": 33
    },
    "reasons": [
     [
      "https://broken.example/p",
      [
       "HTTP 500: the server refused or failed. Often bot-blocking or a temporary outage, so we don't call it dead."
      ]
     ],
     [
      "https://dead.example/old",
      [
       "HTTP 404 Not Found."
      ]
     ],
     [
      "https://gone.example/",
      [
       "Domain does not resolve (ENOTFOUND)."
      ]
     ],
     [
      "https://internal.example/x",
      [
       "Refused to fetch: internal.example resolves to blocked address 10.1.2.3: IPv4 private address"
      ]
     ],
     [
      "https://live.example/post",
      [
       "HTTP 200."
      ]
     ]
    ]
   }
  },
  {
   "name": "markdown with a cite date",
   "out": {
    "order": [
     "meta",
     "result",
     "result",
     "result",
     "result",
     "result",
     "done"
    ],
    "sortedResults": [
     "result:https://broken.example/p:restless",
     "result:https://dead.example/old:tombstone",
     "result:https://gone.example/:tombstone",
     "result:https://internal.example/x:sealed",
     "result:https://live.example/post:living"
    ],
    "meta": {
     "source": "Pasted Markdown",
     "total": 5,
     "found": 5,
     "capped": false,
     "warnings": []
    },
    "summary": {
     "living": 1,
     "tombstone": 2,
     "ghost": 0,
     "drifted": 0,
     "zombie": 0,
     "restless": 1,
     "sealed": 1,
     "total": 5,
     "health": 33
    },
    "reasons": [
     [
      "https://broken.example/p",
      [
       "HTTP 500: the server refused or failed. Often bot-blocking or a temporary outage, so we don't call it dead."
      ]
     ],
     [
      "https://dead.example/old",
      [
       "HTTP 404 Not Found."
      ]
     ],
     [
      "https://gone.example/",
      [
       "Domain does not resolve (ENOTFOUND)."
      ]
     ],
     [
      "https://internal.example/x",
      [
       "Refused to fetch: internal.example resolves to blocked address 10.1.2.3: IPv4 private address"
      ]
     ],
     [
      "https://live.example/post",
      [
       "HTTP 200."
      ]
     ]
    ]
   }
  },
  {
   "name": "empty markdown",
   "out": {
    "order": [
     "meta",
     "done"
    ],
    "sortedResults": [],
    "meta": {
     "source": "Pasted Markdown",
     "total": 0,
     "found": 0,
     "capped": false,
     "warnings": []
    },
    "summary": {
     "living": 0,
     "tombstone": 0,
     "ghost": 0,
     "drifted": 0,
     "zombie": 0,
     "restless": 0,
     "sealed": 0,
     "total": 0,
     "health": 100
    },
    "reasons": []
   }
  },
  {
   "name": "docs input",
   "out": {
    "order": [
     "meta",
     "result",
     "result",
     "done"
    ],
    "sortedResults": [
     "result:https://dead.example/old:tombstone",
     "result:https://live.example/post:living"
    ],
    "meta": {
     "source": "ws",
     "total": 2,
     "found": 2,
     "capped": false,
     "warnings": []
    },
    "summary": {
     "living": 1,
     "tombstone": 1,
     "ghost": 0,
     "drifted": 0,
     "zombie": 0,
     "restless": 0,
     "sealed": 0,
     "total": 2,
     "health": 50
    },
    "reasons": [
     [
      "https://dead.example/old",
      [
       "HTTP 404 Not Found."
      ]
     ],
     [
      "https://live.example/post",
      [
       "HTTP 200."
      ]
     ]
    ]
   }
  },
  {
   "name": "site that is private",
   "out": {
    "order": [
     "error"
    ],
    "sortedResults": [],
    "error": "Lychgate won't fetch private or internal addresses, so it never opened that page.",
    "reasons": []
   }
  },
  {
   "name": "github that is not a repo",
   "out": {
    "order": [
     "error"
    ],
    "sortedResults": [],
    "error": "That doesn't look like a public GitHub repo (try owner/repo or https://github.com/owner/repo).",
    "reasons": []
   }
  },
  {
   "name": "pre-aborted signal",
   "out": {
    "order": [
     "meta",
     "result",
     "result",
     "result",
     "result",
     "result",
     "done"
    ],
    "sortedResults": [
     "result:https://broken.example/p:restless",
     "result:https://dead.example/old:restless",
     "result:https://gone.example/:tombstone",
     "result:https://internal.example/x:sealed",
     "result:https://live.example/post:restless"
    ],
    "meta": {
     "source": "Pasted Markdown",
     "total": 5,
     "found": 5,
     "capped": false,
     "warnings": []
    },
    "summary": {
     "living": 0,
     "tombstone": 1,
     "ghost": 0,
     "drifted": 0,
     "zombie": 0,
     "restless": 3,
     "sealed": 1,
     "total": 5,
     "health": 0
    },
    "reasons": [
     [
      "https://broken.example/p",
      [
       "Scan time budget ran out before this link finished."
      ]
     ],
     [
      "https://dead.example/old",
      [
       "Scan time budget ran out before this link finished."
      ]
     ],
     [
      "https://gone.example/",
      [
       "Domain does not resolve (ENOTFOUND)."
      ]
     ],
     [
      "https://internal.example/x",
      [
       "Refused to fetch: internal.example resolves to blocked address 10.1.2.3: IPv4 private address"
      ]
     ],
     [
      "https://live.example/post",
      [
       "Scan time budget ran out before this link finished."
      ]
     ]
    ]
   }
  },
  {
   "name": "summarize",
   "out": {
    "living": 2,
    "tombstone": 1,
    "ghost": 0,
    "drifted": 0,
    "zombie": 0,
    "restless": 0,
    "sealed": 1,
    "total": 4,
    "health": 67
   }
  },
  {
   "name": "summarize empty",
   "out": {
    "living": 0,
    "tombstone": 0,
    "ghost": 0,
    "drifted": 0,
    "zombie": 0,
    "restless": 0,
    "sealed": 0,
    "total": 0,
    "health": 100
   }
  }
 ]
} as unknown as Record<string, Out[]>;

// ---------------- the pin test ----------------
const normalise = <T,>(v: T): T => JSON.parse(JSON.stringify(v ?? null));
const alnum = fc.stringMatching(/^[A-Za-z][A-Za-z0-9_-]{0,20}$/);
const anyText = fc.oneof(fc.string({ maxLength: 300 }), fc.string({ unit: "grapheme", maxLength: 100 }), fc.string({ unit: "binary", maxLength: 100 }));
const unique = <T,>(a: T[]) => new Set(a).size === a.length;

describe("recorded tables (old code, 29 Nov 2026)", () => {
  for (const [key, run] of Object.entries(SECTIONS)) {
    it(`${key}: every recorded row gives the recorded answer`, async () => {
      const got = normalise(await run());
      const want = (EXP as Record<string, Out[]>)[key];
      expect(got.length).toBeGreaterThanOrEqual(12 > want.length ? want.length : 12);
      expect(got.map((r) => r.name)).toEqual(want.map((r) => r.name));
      for (let i = 0; i < want.length; i++) expect(got[i].out, want[i].name).toEqual(want[i].out);
    }, 60_000);
  }
});

describe("lib/github/repo.ts properties", () => {
  it("isRepoName and parseRepoInput never throw", () => {
    fc.assert(fc.property(anyText, (s) => {
      expect(typeof isRepoName(s)).toBe("boolean");
      const r = parseRepoInput(s);
      expect(r === null || typeof r.owner === "string").toBe(true);
    }), { numRuns: 400 });
  });
  it("isRepoName is the rule: 1 to 100 of letters, digits, _ . -, and not . or ..", () => {
    fc.assert(fc.property(anyText, (s) => {
      expect(isRepoName(s)).toBe(/^[A-Za-z0-9_.-]{1,100}$/.test(s) && s !== "." && s !== "..");
    }), { numRuns: 400 });
  });
  it("a parsed repo always has a valid repo name and an owner of name characters", () => {
    fc.assert(fc.property(anyText, (s) => {
      const r = parseRepoInput(s);
      if (r) {
        expect(isRepoName(r.repo)).toBe(true);
        expect(/^[A-Za-z0-9_.-]{1,100}$/.test(r.owner)).toBe(true);
      }
    }), { numRuns: 400 });
  });
  it("owner/repo, the https form and the .git form agree", () => {
    fc.assert(fc.property(alnum, alnum.filter((n) => !/\.git$/.test(n)), (o, r) => {
      const want = { owner: o, repo: r };
      expect(parseRepoInput(`${o}/${r}`)).toEqual(want);
      expect(parseRepoInput(`https://github.com/${o}/${r}`)).toEqual(want);
      expect(parseRepoInput(`https://github.com/${o}/${r}.git`)).toEqual(want);
      expect(parseRepoInput(`https://github.com/${o}/${r}/tree/main/a/b`)).toEqual({ ...want, ref: "main", path: "a/b" });
    }), { numRuns: 100 });
  });
  it("rankMarkdownPaths keeps only Markdown, never more than the limit, none from vendored directories", () => {
    const path = fc.array(fc.constantFrom("docs", "a", "node_modules", "vendor", "src", "x.md", "README.md", "b.mdx", "c.ts", "dist"), { minLength: 1, maxLength: 4 }).map((p) => p.join("/"));
    fc.assert(fc.property(fc.array(path, { maxLength: 40 }), fc.integer({ min: 0, max: 30 }), (paths, limit) => {
      const out = rankMarkdownPaths(paths, undefined, limit);
      expect(out.length).toBeLessThanOrEqual(limit);
      for (const p of out) {
        expect(paths).toContain(p);
        expect(/\.(md|markdown|mdx)$/i.test(p)).toBe(true);
        expect(/(^|\/)(node_modules|vendor|\.git|dist|build|third_party)\//i.test(p)).toBe(false);
      }
      expect(rankMarkdownPaths(paths).length).toBeLessThanOrEqual(MAX_MD_FILES);
    }), { numRuns: 200 });
  });
  it("rankMarkdownPaths does not depend on the order of its input", () => {
    fc.assert(fc.property(fc.uniqueArray(fc.stringMatching(/^[a-c]{1,3}(\/[a-c]{1,3}){0,2}\.md$/), { maxLength: 25 }), fc.nat(1000), (paths, k) => {
      const rot = paths.length ? paths.slice(k % paths.length).concat(paths.slice(0, k % paths.length)) : paths;
      expect(rankMarkdownPaths(rot, undefined, 100)).toEqual(rankMarkdownPaths(paths, undefined, 100));
    }), { numRuns: 100 });
  });
  it("rankMarkdownPaths puts a README before everything of the same depth", () => {
    fc.assert(fc.property(fc.uniqueArray(fc.stringMatching(/^[a-z]{1,6}\.md$/), { maxLength: 15 }), (names) => {
      const out = rankMarkdownPaths([...names, "README.md"]);
      expect(out[0]).toBe("README.md");
    }), { numRuns: 60 });
  });
  it("citeDatesFromHistory finds the oldest commit of the unbroken run that holds the link", async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 14 }), fc.nat(100), async (n, kk) => {
      const k = kk % n; // present in commits[0..k], absent after
      const commits = Array.from({ length: n }, (_, i) => ({ sha: `s${i}`, date: new Date(Date.UTC(2020 - i, 0, 1)).toISOString() }));
      const reads: string[] = [];
      const out = await citeDatesFromHistory(["https://x.example/"], commits, async (sha) => {
        reads.push(sha);
        return Number(sha.slice(1)) <= k ? "see https://x.example/ here" : "nothing";
      });
      expect(out.get("https://x.example/")).toEqual({ date: commits[k].date, exact: k < n - 1 || n < 100, sha: `s${k}` });
      expect(unique(reads)).toBe(true);
      expect(reads.length).toBeLessThanOrEqual(2 + Math.ceil(Math.log2(n + 1)));
    }), { numRuns: 120 });
  });
  it("citeDatesFromHistory skips a link that is not at the newest commit and never throws on failing reads", async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }), async (fails) => {
      const commits = fails.map((_, i) => ({ sha: `s${i}`, date: `20${10 + i}-01-01T00:00:00Z` }));
      const out = await citeDatesFromHistory(["u"], commits, async (sha) => {
        if (fails[Number(sha.slice(1))]) throw new Error("x");
        return "u";
      });
      expect(out.size).toBeLessThanOrEqual(1);
    }), { numRuns: 60 });
    const out = await citeDatesFromHistory(["u"], [{ sha: "a", date: "2020-01-01T00:00:00Z" }], async () => "other");
    expect(out.size).toBe(0);
  });
  it("GitHubClient sends no authorization unless it was given a token", async () => {
    await fc.assert(fc.asyncProperty(fc.option(alnum, { nil: undefined }), async (tok) => {
      let auth: string | null = "unset";
      const route: Route = (_u, init) => {
        auth = new Headers(init.headers as HeadersInit).get("authorization");
        return Response.json({ full_name: "o/r" });
      };
      await client({ "https://api.github.com/repos/o/r": route }, tok ?? "").repo("o", "r");
      expect(auth).toBe(tok ? `Bearer ${tok}` : null);
    }), { numRuns: 30 });
  });
  it("GitHubClient only calls api.github.com and raw.githubusercontent.com", async () => {
    const w = ghWorld("hostcheck1");
    await collectGitHub("o/hostcheck1", w.deps);
    for (const c of w.calls) expect(["api.github.com", "raw.githubusercontent.com"]).toContain(new URL(c.url).hostname);
  });
});

describe("lib/scan/sources.ts properties", () => {
  it("collectMarkdown never throws and obeys the 300 cap", () => {
    fc.assert(fc.property(anyText, (s) => {
      const c = collectMarkdown(s);
      expect(c.targets.length).toBeLessThanOrEqual(300);
      expect(c.found).toBeGreaterThanOrEqual(c.targets.length);
      expect(c.capped).toBe(c.found > 300);
    }), { numRuns: 300 });
  });
  it("targets are unique canonical addresses and every occurrence is counted once", () => {
    const urls = fc.array(fc.tuple(fc.integer({ min: 0, max: 12 }), fc.constantFrom("a", "b")), { maxLength: 40 });
    fc.assert(fc.property(urls, (pairs) => {
      const text = pairs.map(([n, h]) => `https://${h}.example/p${n}`).join("\n");
      const c = collectMarkdown(text);
      const set = new Set(pairs.map(([n, h]) => `https://${h}.example/p${n}`));
      expect(c.targets.map((t) => t.url).sort()).toEqual([...set].sort());
      expect(c.targets.reduce((n, t) => n + t.occurrences.length, 0)).toBe(pairs.length);
      expect(c.found).toBe(set.size);
      for (const t of c.targets) for (const o of t.occurrences) expect(o.line).toBeGreaterThanOrEqual(1);
    }), { numRuns: 100 });
  });
  it("320 unique links give 300 targets, found 320, capped, with the warning", () => {
    const text = Array.from({ length: 320 }, (_, i) => `https://h${i}.example/`).join("\n");
    const c = collectMarkdown(text);
    expect(c.targets).toHaveLength(300);
    expect(c.found).toBe(320);
    expect(c.capped).toBe(true);
    expect(c.warnings).toEqual(["Found 320 unique links; checking the first 300."]);
    expect(c.targets[0].url).toBe("https://h0.example/");
    expect(c.targets[299].url).toBe("https://h299.example/");
  });
  it("exactly 300 links is not capped", () => {
    const c = collectMarkdown(Array.from({ length: 300 }, (_, i) => `https://h${i}.example/`).join("\n"));
    expect(c.capped).toBe(false);
    expect(c.warnings).toEqual([]);
  });
  it("a user cite date is kept only when it is a real date between 1991 and tomorrow", () => {
    fc.assert(fc.property(anyText, (d) => {
      const t = collectMarkdown("https://a.example/", d).targets[0];
      if (t.citeDate !== undefined) {
        expect(t.citeSource).toBe("user");
        const ms = Date.parse(t.citeDate);
        expect(ms).toBeGreaterThanOrEqual(Date.parse("1991-01-01"));
        expect(ms).toBeLessThanOrEqual(Date.now() + 86400_000);
        expect(new Date(ms).toISOString()).toBe(t.citeDate);
      } else expect(t.citeSource).toBe("none");
    }), { numRuns: 200 });
  });
  it("parseSitemap never throws and returns pages or child sitemaps, never both", () => {
    fc.assert(fc.property(anyText, (s) => {
      const r = parseSitemap(s);
      expect(r.pages.length === 0 || r.sitemaps.length === 0).toBe(true);
    }), { numRuns: 300 });
    fc.assert(fc.property(fc.array(fc.webUrl(), { maxLength: 10 }), (urls) => {
      const r = parseSitemap(`<urlset>${urls.map((u) => `<url><loc>${u.replace(/&/g, "&amp;")}</loc></url>`).join("")}</urlset>`);
      expect(r.pages).toEqual(urls.filter((u) => !/\s/.test(u)));
    }), { numRuns: 60 });
  });
  it("collectDocs never throws, keeps documents, and dates a link by the earliest valid date", () => {
    fc.assert(fc.property(fc.array(anyText, { maxLength: 4 }), (contents) => {
      const docs = contents.map((content, i) => ({ path: `d${i}.md`, content }));
      const c = collectDocs(docs);
      expect(c.docs).toEqual(docs);
      expect(c.source).toBe("workspace");
      expect(c.targets.length).toBeLessThanOrEqual(300);
    }), { numRuns: 100 });
    const c = collectDocs([{ path: "a.md", content: "https://x.example/" }, { path: "b.md", content: "https://x.example/" }], {
      "a.md": { "https://x.example/": { date: "2021-01-01T00:00:00Z", exact: true } },
      "b.md": { "https://x.example/": { date: "2019-01-01T00:00:00Z", exact: false } },
    });
    expect(c.targets[0]).toMatchObject({ citeDate: "2019-01-01T00:00:00.000Z", citeSource: "git", citeExact: false });
  });
  it("collectSite resolves or rejects with an Error for any text, and never reaches a private address", async () => {
    await fc.assert(fc.asyncProperty(anyText, async (s) => {
      const calls: Array<{ url: string; method: string }> = [];
      const deps = { transport: mockTransport({ "https://*": html('<a href="https://a.example/x">x</a>') }, calls), resolver: mockResolver({ "internal.example": ["10.0.0.1"] }) };
      try {
        const c = await collectSite(s, {}, deps);
        expect(c.targets.length).toBeGreaterThan(0);
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
      }
      for (const c of calls) expect(new URL(c.url).hostname).not.toBe("internal.example");
    }), { numRuns: 80 });
  });
  it("a private site is refused with the fixed message and no request", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const deps = { transport: mockTransport({}, calls), resolver: mockResolver({ "internal.example": ["10.1.2.3"] }) };
    await expect(collectSite("https://internal.example/", {}, deps)).rejects.toThrow(REFUSED_MESSAGE);
    expect(calls).toEqual([]);
  });
});

describe("lib/scan/analyze.ts", () => {
  const results = () => Promise.all(ANALYZE_CASES.map(async (c) => [c.name, await analyze(c)] as const));
  it("every recorded page is judged by its evidence: a 2xx with matching content is never dead", async () => {
    for (const [name, r] of await results()) {
      if (/living article|same-path/.test(name)) expect(["living"], name).toContain(r.cls);
    }
  });
  it("a refused target makes no request except to the guard's own resolver", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const ctx = new ScanContext({ transport: mockTransport({}, calls), resolver: mockResolver({ "internal.example": ["10.1.2.3"] }) });
    const r = await analyzeTarget({ url: "https://internal.example/x", occurrences: [], citeSource: "none" }, ctx);
    expect(r.cls).toBe("sealed");
    expect(calls.filter((c) => new URL(c.url).hostname === "internal.example")).toEqual([]);
  });
  it("every class of page yields a verdict with confidence in 0..1 and keeps its occurrences and cite date", async () => {
    for (const [name, r] of await results()) {
      expect(r.confidence, name).toBeGreaterThan(0);
      expect(r.confidence, name).toBeLessThanOrEqual(1);
      expect(r.reasons.length, name).toBeGreaterThan(0);
      expect(r.occurrences, name).toEqual([{ doc: "README.md", line: 1 }]);
    }
  });
  it("only an epitaph ghost carries the sentence", async () => {
    for (const [name, r] of await results()) if (r.epitaph !== undefined) expect([r.cls, name]).toEqual(["ghost", "epitaph homepage (Vine capture)"]);
  });
  it("an archive address is never judged by banners or home redirects", async () => {
    const r = await analyze(ANALYZE_CASES.find((c) => /archive URL/.test(c.name))!);
    expect(r.cls).toBe("living");
  });
  it("drift is judged for deep links only: a homepage never fetches a snapshot for comparison", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const ctx = new ScanContext({ transport: mockTransport({ ...base(), "https://h.example/": html(`<p>${ARTICLE}</p>`) }, calls), resolver: mockResolver() });
    __clearArchiveCaches();
    await analyzeTarget({ url: "https://h.example/", occurrences: [], citeDate: "2012-06-01", citeSource: "user" }, ctx);
    expect(calls.filter((c) => /web\.archive\.org/.test(c.url))).toEqual([]);
    expect(ctx.driftBudget).toBe(40);
  });
  it("the soft-404 probe is spent once per directory and its budget is 60", async () => {
    const ctx = new ScanContext({ transport: mockTransport({ "https://s.example/d/*": html(`<p>${ARTICLE}</p>`, "Same") }), resolver: mockResolver() });
    expect([ctx.probeBudget, ctx.driftBudget]).toEqual([60, 40]);
    __clearArchiveCaches();
    for (const p of ["a", "b", "c"]) await analyzeTarget({ url: `https://s.example/d/${p}`, occurrences: [], citeSource: "none" }, ctx);
    expect(ctx.probeBudget).toBe(59);
  });
  it("backoffMs honours Retry-After up to 8 s and adds at most 400 ms of jitter", () => {
    fc.assert(fc.property(fc.nat(5), fc.option(fc.nat(100), { nil: undefined }), fc.double({ min: 0, max: 1, noNaN: true }), (a, ra, j) => {
      const ms = backoffMs(a, ra, j);
      expect(ms).toBeGreaterThanOrEqual(Math.min(8000, ra !== undefined ? ra * 1000 : 1500 * 2 ** a));
      expect(ms).toBeLessThanOrEqual(8400);
    }), { numRuns: 100 });
    expect(MAX_RATE_RETRIES).toBe(2);
  });
});

describe("lib/scan/engine.ts", () => {
  const counts = fc.record({ living: fc.nat(500), tombstone: fc.nat(500), ghost: fc.nat(500), drifted: fc.nat(500), zombie: fc.nat(500), restless: fc.nat(500), sealed: fc.nat(500) });
  it("healthScore is 0..100, 100 when nothing is scored, and ignores restless and sealed", () => {
    fc.assert(fc.property(counts, (c) => {
      const h = healthScore(c);
      expect(Number.isInteger(h) && h >= 0 && h <= 100).toBe(true);
      expect(healthScore({ ...c, restless: c.restless + 7, sealed: c.sealed + 3 })).toBe(h);
      const scored = c.living + c.drifted + c.tombstone + c.ghost + c.zombie;
      if (!scored) expect(h).toBe(100);
      else expect(h).toBe(Math.round(((c.living + c.drifted * 0.5) / scored) * 100));
    }), { numRuns: 200 });
  });
  it("summarize counts every class once, total is their sum, health comes from the counts", () => {
    fc.assert(fc.property(fc.array(fc.constantFrom(...LINK_CLASSES)), (classes) => {
      const s = summarize(classes.map((cls) => ({ cls })) as never);
      expect(s.total).toBe(classes.length);
      expect(LINK_CLASSES.reduce((n, c) => n + s[c], 0)).toBe(s.total);
      expect(s.health).toBe(healthScore(s));
    }), { numRuns: 100 });
  });
  it("events come as status*, one meta, one result per link, then one done (generated link lists)", async () => {
    const link = fc.integer({ min: 0, max: 9 }).map((i) => ["https://live.example/post", "https://dead.example/old", "https://gone.example/", "https://internal.example/x", "https://broken.example/p"][i % 5] + (i >= 5 ? `?q=${i}` : ""));
    await fc.assert(fc.asyncProperty(fc.array(link, { minLength: 1, maxLength: 8 }), async (links) => {
      const ev = await events({ kind: "markdown", text: links.join("\n") });
      const types = ev.map((e) => e.type);
      const firstNonStatus = types.findIndex((t) => t !== "status");
      expect(types.slice(0, firstNonStatus).every((t) => t === "status")).toBe(true);
      expect(types[firstNonStatus]).toBe("meta");
      expect(types.at(-1)).toBe("done");
      expect(types.filter((t) => t === "meta" || t === "done" || t === "error")).toEqual(["meta", "done"]);
      const meta = ev[firstNonStatus];
      const res = ev.filter((e) => e.type === "result").map((e) => e.result);
      expect(res).toHaveLength(meta.total);
      expect(meta.total).toBe(new Set(links).size);
      const done = ev.at(-1)!;
      expect(done.summary).toEqual(summarize(res));
      expect(done.summary.total).toBe(meta.total);
      expect(unique(res.map((r) => r.url))).toBe(true);
    }), { numRuns: 12 });
  }, 60_000);
  it("a scan of 320 links checks 300 of them, says so, and the summary adds up", async () => {
    const text = Array.from({ length: 320 }, (_, i) => `https://host${i}.example/page`).join("\n");
    const ev = await events({ kind: "markdown", text }, { deps: { resolver: mockResolver(), transport: mockTransport({ "https://*": 404 }) }, budgetMs: 60_000 });
    const meta = ev.find((e) => e.type === "meta")!;
    expect([meta.total, meta.found, meta.capped]).toEqual([300, 320, true]);
    expect(meta.warnings).toEqual(["Found 320 unique links; checking the first 300."]);
    expect(ev.filter((e) => e.type === "result")).toHaveLength(300);
    const done = ev.at(-1)!;
    expect(done.type).toBe("done");
    expect(done.summary.total).toBe(300);
    expect(LINK_CLASSES.reduce((n, c) => n + done.summary[c], 0)).toBe(300);
  }, 120_000);
  it("an input that cannot be collected ends with one error event and nothing else but status", async () => {
    const ev = await events({ kind: "github", repo: "not a repo" });
    expect(ev.at(-1)!.type).toBe("error");
    expect(ev.filter((e) => e.type !== "status" && e.type !== "error")).toEqual([]);
    // a document with no links is not an error: meta with total 0, then done
    const empty = await events({ kind: "markdown", text: "no links" });
    expect(empty.map((e) => e.type)).toEqual(["meta", "done"]);
  });
  it("collect sends each kind to its collector", async () => {
    const deps = world();
    expect((await collect({ kind: "markdown", text: "https://a.example/" }, deps, () => {})).source).toBe("Pasted Markdown");
    expect((await collect({ kind: "docs", docs: [{ path: "a.md", content: "https://a.example/" }] }, deps, () => {})).source).toBe("workspace");
    expect((await collect({ kind: "docs", docs: [], source: "mine" }, deps, () => {})).source).toBe("mine");
  });
  it("a scan stops reaching links when the caller aborts, and still ends with done", async () => {
    const ac = new AbortController();
    ac.abort();
    const ev = await events({ kind: "markdown", text: WORLD_LINKS.join("\n") }, { deps: world(), budgetMs: 20_000, signal: ac.signal });
    expect(ev.at(-1)!.type).toBe("done");
  });
});

describe("lib/scan/wayback.ts properties", () => {
  const result = fc.record({
    url: fc.integer({ min: 0, max: 30 }).map((i) => `https://x${i}.example/`),
    cls: fc.constantFrom(...LINK_CLASSES),
    snap: fc.boolean(),
  }).map(({ url, cls, snap }) => ({ url, cls, confidence: 0.5, reasons: [], redirects: [], occurrences: [], ms: 0, snapshot: snap ? { timestamp: "20120101000000", url: "https://web.archive.org/x", beforeCite: true } : undefined }) as never as LinkResult);
  const foundMap = fc.dictionary(fc.integer({ min: 0, max: 30 }).map((i) => `https://x${i}.example/`), fc.option(fc.constant({ url: "https://n.example/", reason: "r", confidence: 0.9 } as never), { nil: null }));
  it("broken = dead + drifted, withWayBack <= broken, dead is tombstone + ghost + zombie", () => {
    fc.assert(fc.property(fc.array(result, { maxLength: 60 }), foundMap, (rs, f) => {
      const c = wayBackCount(rs, f);
      expect(c.broken).toBe(c.dead + c.drifted);
      expect(c.withWayBack).toBeLessThanOrEqual(c.broken);
      expect(c.dead).toBe(rs.filter((r) => ["tombstone", "ghost", "zombie"].includes(r.cls)).length);
      expect(c.drifted).toBe(rs.filter((r) => r.cls === "drifted").length);
    }), { numRuns: 200 });
  });
  it("wayBackLine has no percent sign, says nothing when nothing is broken, and agrees with the count", () => {
    fc.assert(fc.property(fc.array(result, { maxLength: 60 }), foundMap, (rs, f) => {
      const c = wayBackCount(rs, f);
      const line = wayBackLine(c);
      if (c.broken <= 0) {
        expect(line).toBeNull();
      } else {
        expect(line!.includes("%")).toBe(false);
        expect(line!.startsWith(`${c.withWayBack} of ${c.broken} broken links have a way back`)).toBe(true);
        expect(line!.endsWith(".")).toBe(true);
        expect(line!.includes("drifted")).toBe(c.drifted > 0);
      }
    }), { numRuns: 200 });
  });
  it("the templates hold no digit and no percent sign", () => {
    expect(/[0-9%]/.test(WAYBACK_TEMPLATE + WAYBACK_DETAIL_TEMPLATE)).toBe(false);
  });
  it("wayBackTargets asks for at most the limit, only dead links with no snapshot and no answer, each once", () => {
    const state = fc.constantFrom(undefined, "idle", "loading", "done", "error");
    fc.assert(fc.property(fc.array(result, { maxLength: 60 }), fc.dictionary(fc.integer({ min: 0, max: 30 }).map((i) => `https://x${i}.example/`), state.map((s) => (s ? { state: s } : undefined))), fc.integer({ min: 0, max: 25 }), (rs, lookups, limit) => {
      const t = wayBackTargets(rs, lookups as never, limit);
      expect(t.length).toBeLessThanOrEqual(limit);
      expect(unique(t)).toBe(true);
      for (const u of t) {
        const r = rs.find((x) => x.url === u && !x.snapshot && NEEDS_RESURRECTION.has(x.cls));
        expect(r).toBeDefined();
        expect(["done", "loading", "error"]).not.toContain((lookups as Record<string, { state?: string } | undefined>)[u]?.state);
      }
      expect(wayBackTargets(rs, lookups as never).length).toBeLessThanOrEqual(MAX_WAYBACK_LOOKUPS);
    }), { numRuns: 200 });
  });
});
