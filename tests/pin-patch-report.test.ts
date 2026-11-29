import { createHash } from "node:crypto";
import { applyPatch } from "diff";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LinkClass } from "@/lib/classify/classify";
import { GitHubClient } from "@/lib/github/repo";
import { basisMap, basisOf, choiceSummary, defaultChoice, preferredChoice, reasonText, replacementMap, targetFor, type Choice, type Found } from "@/lib/patch/choice";
import { LOOKUP_CONCURRENCY, lookupButtonVisible, lookupTargets, MAX_LOOKUPS, runPool, seedChoices } from "@/lib/patch/lookups";
import { escapeForKind, patchMarkdown, unifiedDiff } from "@/lib/patch/patch";
import { framedSnapshotUrl, patchPreview } from "@/lib/patch/preview";
import {
  mapGithubUrl,
  MAX_SITEMAP_URLS,
  parseSitemap,
  rankCandidates,
  ReplacementInputSchema,
  slugScore,
  slugTokens,
  suggestReplacement,
  type VerifyResult,
} from "@/lib/patch/replacement";
import { badgeSvg, badgeTone, escapeXml, isReportId, newReportId, ReportInputSchema, REPORT_MAX_RESULTS, summarize, toShared } from "@/lib/report/report";
import type { Doc, LinkResult } from "@/lib/scan/types";
import { html, lorem, mockResolver, mockTransport, redirect } from "./helpers";

// core-rebuild task 6 pin test for lib/patch/{choice,replacement,lookups,preview,patch}.ts and
// lib/report/report.ts. Every table below (EXPECTED) was recorded from the OLD code on 29 Nov 2026 with
// `compute()` run by a throwaway script (not committed), then pasted. The whole suite passed on the old
// code before the files were rewritten. No test here uses the live network.

const CLASSES: LinkClass[] = ["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"];
const text = fc.oneof(fc.string(), fc.string({ unit: "binary", maxLength: 60 }));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const WB = (u: string) => `https://web.archive.org/web/2019/${u}`;

function mk(n: number, cls: LinkClass, snap: boolean | "after", extra: Partial<LinkResult> = {}): LinkResult {
  return {
    url: `https://a${n}.example/page`,
    cls,
    confidence: 0.9,
    reasons: ["x"],
    redirects: [],
    ms: 1,
    occurrences: [],
    snapshot: snap ? { url: WB(`https://a${n}.example/page`), timestamp: "20190101000000", beforeCite: snap === true } : undefined,
    ...extra,
  } as LinkResult;
}

// ------------------------------------------------------------------ inputs of the recorded tables

const PATCH_DOCS: Array<{ src: string; map: Array<[string, string]> }> = [
  { src: 'See [a](https://old.example/a) and [b](https://old.example/b "t").', map: [["https://old.example/a", WB("https://old.example/a")]] },
  { src: "[x]: https://old.example/a\n\nSee [x] and [y][x].", map: [["https://old.example/a", WB("https://old.example/a")]] },
  { src: "Mail <https://old.example/a> now", map: [["https://old.example/a", "https://new.example/a<b>"]] },
  { src: "visit https://old.example/a. Next sentence.", map: [["https://old.example/a", "https://new.example/a"]] },
  { src: '<a href="https://old.example/a?x=1&amp;y=2">q</a>', map: [["https://old.example/a?x=1&y=2", 'https://new.example/a?"q"\'s']] },
  { src: "![pic](https://old.example/i.png) text", map: [["https://old.example/i.png", "https://new.example/i.png"]] },
  { src: "one [a](https://old.example/a)\r\ntwo [a](https://old.example/a)\r\n", map: [["https://old.example/a", "https://new.example/a"]] },
  { src: "\uFEFF[a](https://old.example/a)", map: [["https://old.example/a", "https://new.example/a"]] },
  { src: "```\nhttps://old.example/a\n```\n[a](https://old.example/a)", map: [["https://old.example/a", "https://new.example/a"]] },
  { src: "[a](https://old.example/a)", map: [["https://old.example/a", "https://new.example/a (b"]] },
  { src: "[a](https://old.example/a)", map: [["https://old.example/a", "https://new.example/a(b)c"]] },
  { src: "[a](https://old.example/a)", map: [] },
  { src: "[a](https://old.example/a)", map: [["https://other.example/z", "https://new.example/z"]] },
  { src: "(https://old.example/a) and [b](https://old.example/b)", map: [["https://old.example/a", "https://new.example/a"], ["https://old.example/b", "https://new.example/b"]] },
  { src: "", map: [["https://old.example/a", "https://new.example/a"]] },
];

const DIFF_PAIRS: Array<[string, string, string]> = [
  ["a.md", "same\n", "same\n"],
  ["a.md", "one\ntwo\nthree\n", "one\n2\nthree\n"],
  ["docs/b.md", "x\n", "x\ny\n"],
  ["docs/b.md", "x\ny\n", "x\n"],
  ["a.md", "no newline", "no newline!"],
  ["dir with space/c.md", "[a](https://old.example/a)\n", "[a](https://new.example/a)\n"],
  ["a.md", "", "new\n"],
  ["a.md", "gone\n", ""],
  ["a.md", "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n", "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\nTWELVE\n"],
  ["a.md", "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nn\n", "A\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nN\n"],
  ["a.md", "crlf\r\nline\r\n", "crlf\r\nLINE\r\n"],
  ["a.md", "tab\there\n", "tab\tthere\n"],
];

const ESC_ROWS: Array<[string, "inline" | "image" | "definition" | "autolink" | "html" | "bare" | "reference"]> = [
  ["https://x.example/a b", "inline"],
  ["https://x.example/a(b)", "inline"],
  ["https://x.example/a(b", "inline"],
  ["https://x.example/a)b(", "image"],
  ["https://x.example/a)b", "definition"],
  ["https://x.example/<a>", "autolink"],
  ["https://x.example/<a>", "inline"],
  ['https://x.example/"q"\'s', "html"],
  ['https://x.example/"q"\'s', "bare"],
  ["https://x.example/a\tb\nc", "bare"],
  ["https://x.example/(a)(b)", "inline"],
  ["", "inline"],
  ["https://x.example/é", "autolink"],
];

const FRAMED = [
  "https://web.archive.org/web/20190101000000/https://a.example/",
  "https://web.archive.org/web/20190101000000if_/https://a.example/",
  "https://web.archive.org/web/20190101000000id_/https://a.example/",
  "https://web.archive.org/web/2019/https://a.example/",
  "https://web.archive.org/web/201901/https://a.example/x",
  "https://web.archive.org/web/123/https://a.example/",
  "https://web.archive.org/web/20190101000000/https://web.archive.org/web/2018/https://a.example/",
  "https://example.com/web/20190101000000/x",
  "",
  "not a url",
  "http://web.archive.org/web/20190101000000/http://a.example/",
  "https://web.archive.org/web/20190101000000js_/https://a.example/app.js",
];

const PREVIEW_DOCS: Doc[] = [
  { path: "README.md", content: "# T\n\n[a](https://old.example/a)\nplain\n[b](https://old.example/a) and https://old.example/a\n" } as Doc,
  { path: "docs/x.md", content: "line1\nline2 [a](https://old.example/a)\n" } as Doc,
];
const PREVIEW_ROWS: Array<{ url: string; occurrences: Array<{ doc: string; line: number }>; to: string }> = [
  { url: "https://old.example/a", occurrences: [{ doc: "README.md", line: 3 }], to: WB("https://old.example/a") },
  { url: "https://old.example/a", occurrences: [{ doc: "README.md", line: 3 }, { doc: "docs/x.md", line: 2 }], to: "https://new.example/a" },
  { url: "https://old.example/a", occurrences: [{ doc: "README.md", line: 4 }], to: "https://new.example/a" },
  { url: "https://old.example/a", occurrences: [{ doc: "README.md", line: 0 }], to: "https://new.example/a" },
  { url: "https://old.example/a", occurrences: [{ doc: "missing.md", line: 1 }], to: "https://new.example/a" },
  { url: "https://old.example/a", occurrences: [{ doc: "README.md", line: 99 }], to: "https://new.example/a" },
  { url: "https://old.example/a", occurrences: [{ doc: "README.md", line: 5 }], to: "https://new.example/a(b" },
  { url: "https://old.example/a", occurrences: [], to: "https://new.example/a" },
  { url: "https://old.example/a", occurrences: [1, 2, 3, 4, 5, 6].map(() => ({ doc: "README.md", line: 3 })), to: "https://new.example/a" },
  { url: "https://old.example/zzz", occurrences: [{ doc: "README.md", line: 3 }], to: "https://new.example/zzz" },
  { url: "https://old.example/a", occurrences: [{ doc: "docs/x.md", line: 2 }], to: "https://old.example/a" },
  { url: "https://old.example/a", occurrences: [{ doc: "docs/x.md", line: 1 }], to: "https://new.example/a" },
];

type FoundArg = Found | null | undefined;
const FOUND_OTHER: Found = { url: "https://moved.example/page", reason: "redirect", confidence: 0.9 };
const FOUND_SAME: Found = { url: "https://a1.example/page", reason: "sitemap", confidence: 0.5 };
const FOUNDS: Record<string, Found> = {
  rename: { url: "https://github.com/new/repo", reason: "github-rename", confidence: 0.95 },
  redirect: FOUND_OTHER,
  sitemap: { url: "https://moved.example/s", reason: "sitemap", confidence: 0.6 },
};

const REPORT_RESULTS: LinkResult[] = [
  mk(1, "ghost", true, { epitaph: "We have now placed Vine in an archived state.", reasons: ["a", "b"] }),
  mk(2, "ghost", true, { epitaph: "e".repeat(400) }),
  mk(3, "living", false, { epitaph: "not for living" }),
  mk(4, "tombstone", "after", { epitaph: "not for tombstone", reasons: Array.from({ length: 12 }, (_, i) => `reason ${i} ${"r".repeat(500)}`) }),
  mk(5, "drifted", true, { drift: 0.42, title: "T".repeat(300), citeDate: "2019-05-01", citeSource: "git" }),
  mk(6, "zombie", true, { rdapRegistered: "2021-01-01", status: 200, finalUrl: "https://z.example/" }),
  mk(7, "restless", false, { status: 403 }),
  mk(8, "sealed", false),
  mk(9, "ghost", false, { occurrences: Array.from({ length: 25 }, (_, i) => ({ doc: `d${i}${"x".repeat(400)}.md`, line: i + 1 })) }),
  mk(10, "ghost", false, { epitaph: undefined }),
  mk(11, "living", false, { redirects: [{ url: "https://r.example/", status: 301 }] as never, ms: 999 }),
  mk(12, "ghost", true, { epitaph: "x".repeat(300) }),
];

const SUMMARIZE_ROWS: LinkClass[][] = [
  [],
  ["living"],
  ["restless", "sealed"],
  ["tombstone"],
  ["living", "drifted"],
  ["living", "living", "tombstone"],
  ["drifted", "drifted", "ghost", "zombie"],
  ["living", "restless", "sealed", "ghost"],
  ["drifted"],
  ["ghost", "ghost", "ghost", "living", "living", "living", "living"],
  [...CLASSES],
  ["living", "living", "living", "drifted", "drifted", "tombstone", "zombie", "ghost", "restless"],
];

const validResult = { url: "https://a.example/", cls: "living", confidence: 1, reasons: ["ok"], occurrences: [{ doc: "README.md", line: 1 }] };
const REPORT_INPUTS: unknown[] = [
  { source: "owner/repo", results: [validResult] },
  { source: "", results: [validResult] },
  { source: "s".repeat(301), results: [validResult] },
  { source: "x", results: [] },
  { source: "x", results: Array.from({ length: 300 }, () => validResult) },
  { source: "x", results: Array.from({ length: 301 }, () => validResult) },
  { source: "x", results: [{ ...validResult, cls: "dead" }] },
  { source: "x", results: [{ ...validResult, confidence: 1.5 }] },
  { source: "x", results: [{ ...validResult, epitaph: "e".repeat(300) }] },
  { source: "x", results: [{ ...validResult, epitaph: "e".repeat(301) }] },
  { source: "x", results: [{ ...validResult, reasons: Array.from({ length: 9 }, () => "r") }] },
  { source: "x", results: [{ ...validResult, url: "u".repeat(2049) }] },
  { source: "x", results: [{ ...validResult, occurrences: Array.from({ length: 21 }, () => ({ doc: "d", line: 1 })) }] },
  { source: "x", results: [{ ...validResult, status: 200.5 }] },
  null,
  "text",
];

const REPLACEMENT_URLS = [
  "https://a.example/Blog/2019/My_First-Post.html?x=1",
  "https://a.example/",
  "https://a.example",
  "https://a.example/docs/index.html",
  "https://a.example/a%20b/c%E9",
  "https://a.example/a/b/c-d_e.f.g",
  "not a url",
  "",
  "https://a.example/ünï/çødé",
  "https://a.example/x/1",
  "https://kubernetes.io/docs/user-guide/kubectl-overview/",
  "https://a.example/a.longext/b.md",
];

const RANK_TARGET = "https://a.example/docs/old-page";
const RANK_LISTS: string[][] = [
  [],
  [RANK_TARGET],
  ["https://a.example/", "https://a.example/guide/old-page", "https://a.example/zzz/old-page"],
  ["https://www.a.example/guide/old-page", "https://a.example/guide/old-page"],
  ["https://other.org/docs/old-page"],
  ["ftp://a.example/docs/old-page", "not a url"],
  ["https://a.example/totally/different", "https://a.example/old"],
  ["https://a.example/docs/old-page#frag", "https://a.example/docs/old-page/"],
  ["https://a.example/a/old-page", "https://a.example/b/old-page", "https://a.example/c/old-page", "https://a.example/d/old-page", "https://a.example/e/old-page"],
  ["https://a.example/docs/old-page?x=1"],
  ["https://a.example/docs/old-page-new", "https://a.example/docs/page-old"],
  ["https://a.example/guide/old-page", "https://a.example/guide/old-page", "https://A.EXAMPLE/guide/old-page"],
];

const SITEMAPS: string[] = [
  `<urlset><url><loc>https://a.example/x</loc></url><url><loc> https://a.example/y </loc></url></urlset>`,
  `<sitemapindex><sitemap><loc>https://a.example/s1.xml</loc></sitemap></sitemapindex>`,
  `<?xml version="1.0"?><urlset><url><loc>https://a.example/a?x=1&amp;y=2</loc></url></urlset>`,
  `<urlset><url><loc><![CDATA[https://a.example/cdata]]></loc></url></urlset>`,
  "",
  "not xml at all",
  `<urlset><url><loc></loc></url><url><loc>   </loc></url></urlset>`,
  `<URLSET><URL><LOC>https://a.example/upper</LOC></URL></URLSET>`,
  `<urlset><url><loc>https://a.example/unclosed`,
  `<urlset><url><loc>https://a.example/1</loc></url><url><loc>https://a.example/2</loc></url><url><loc>https://a.example/3</loc></url></urlset>`,
  `<foo><loc>https://a.example/f</loc></foo>`,
  `<sitemapindex><sitemap><loc>https://a.example/s1.xml</loc></sitemap><sitemap><loc>https://a.example/s2.xml</loc></sitemap></sitemapindex>`,
];

const GH_ROWS: Array<[string, string]> = [
  ["https://github.com/old/repo", "new/repo"],
  ["https://github.com/old/repo/blob/main/x.md?plain=1", "new/repo"],
  ["https://github.com/Old/Repo/tree/main", "old/repo"],
  ["https://www.github.com/old/repo/issues/1", "new/other"],
  ["https://github.com/old", "new/repo"],
  ["https://github.com/old/repo", "no-slash"],
  ["https://github.com/old/repo", "a/b/c"],
  ["https://github.com/old/..", "new/repo"],
  ["https://github.com/old/repo", "../repo"],
  ["https://gitlab.com/old/repo", "new/repo"],
  ["not a url", "new/repo"],
  ["https://github.com/old/repo/", "new/repo"],
  ["https://github.com/o.ld/re-po_1", "n/r"],
];

const REPLACEMENT_INPUT_ROWS = ["https://a.example/x", "  https://a.example/x  ", "", "   ", "ftp://a.example/x", "not a url", "http://a.example", "https://a.example/" + "p".repeat(2100), "javascript:alert(1)", "//a.example/x", "HTTPS://A.EXAMPLE/X", "mailto:a@b.c"];

// ------------------------------------------------------------------ the replacement finder cases

type RCase = {
  input: string;
  routes?: Record<string, "404" | `redirect:${string}` | `xml:${string}` | `html:${string}` | `gh:${string}` | `ghredirect:${string}`>;
  verify?: "default" | "living" | Record<string, LinkClass>;
  gh?: boolean;
  refTitle?: string;
  aborted?: boolean;
  resolver?: Record<string, string[] | null>;
};
const urlsetXml = (urls: string[]) => `<?xml version="1.0"?><urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;
const indexXml = (urls: string[]) => `<?xml version="1.0"?><sitemapindex>${urls.map((u) => `<sitemap><loc>${u}</loc></sitemap>`).join("")}</sitemapindex>`;
const T = "https://a.example/blog/2019/getting-started-guide";
const API = "https://api.github.com/repos/old/repo";
const RCASES: RCase[] = [
  { input: "https://github.com/old/repo/blob/main/x.md", gh: true, verify: "living", routes: { [API]: "ghredirect:https://api.github.com/repositories/42", "https://api.github.com/repositories/42": "gh:new/repo" } },
  { input: "https://github.com/old/repo", gh: true, verify: { "https://github.com/new/repo": "tombstone" }, routes: { [API]: "gh:new/repo" } },
  { input: "https://github.com/Old/Repo/tree/main", gh: true, verify: "living", routes: { "https://api.github.com/repos/Old/Repo": "gh:old/repo" } },
  { input: "https://github.com/old/repo", gh: true, verify: "living", routes: { [API]: "404" } },
  { input: "https://a.example/old", routes: { "https://a.example/old": "redirect:/moved/new-page", "https://a.example/moved/new-page": `html:${lorem("x")}` } },
  { input: "https://a.example/old", routes: { "https://a.example/old": "redirect:/", "https://a.example/": "html:home" } },
  { input: "https://a.example/old", routes: { "https://a.example/old": "redirect:https://other.org/new", "https://other.org/new": `html:${lorem("y")}` } },
  { input: "https://a.example/old", routes: { "https://a.example/old": "redirect:/gone", "https://a.example/gone": "404" } },
  { input: T, verify: "living", routes: { "https://a.example/sitemap.xml": `xml:${urlsetXml(["https://a.example/about", "https://a.example/docs/getting-started-guide", "https://a.example/pricing"])}` } },
  { input: T, verify: "living", routes: { "https://a.example/sitemap.xml": `xml:${urlsetXml(["https://a.example/about", "https://a.example/pricing"])}` } },
  {
    input: T,
    verify: { "https://a.example/docs/getting-started-guide": "living" },
    routes: { "https://a.example/sitemap.xml": `xml:${urlsetXml(["https://a.example/docs/getting-started-guide", "https://a.example/guide/getting-started-guide", "https://a.example/zzz/getting-started-guide"])}` },
  },
  {
    input: "https://k.example/docs/user-guide/kubectl-overview/",
    verify: "living",
    routes: {
      "https://k.example/sitemap.xml": `xml:${indexXml(["https://k.example/en/sitemap.xml", "https://k.example/bn/sitemap.xml"])}`,
      "https://k.example/en/sitemap.xml": `xml:${urlsetXml(["https://k.example/docs/concepts/kubectl-overview/"])}`,
      "https://k.example/bn/sitemap.xml": `xml:${urlsetXml(["https://k.example/bn/docs/concepts/kubectl-overview/"])}`,
    },
  },
  {
    input: T,
    verify: { "https://a.example/docs/getting-started-guide": "living", "https://a.example/guide/getting-started-guide": "living" },
    refTitle: "Getting started guide",
    routes: { "https://a.example/sitemap.xml": `xml:${urlsetXml(["https://a.example/docs/getting-started-guide", "https://a.example/guide/getting-started-guide"])}` },
  },
  { input: "http://169.254.169.254/latest/meta-data" },
  { input: T, verify: "living", routes: { "https://a.example/sitemap.xml": "404" } },
  { input: "ftp://a.example/x", verify: "living" },
  { input: T, verify: "living", aborted: true },
  { input: T, verify: "living", resolver: { "a.example": null } },
  { input: "https://a.example/old", verify: "living", routes: { "https://a.example/old": "redirect:/moved/new-page?x=1", "https://a.example/moved/new-page?x=1": `html:${lorem("z")}` } },
];

// ------------------------------------------------------------------ sections (recorded)

const norm = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x)) as unknown;

async function runReplacement(c: RCase) {
  const calls: string[] = [];
  const routes: Record<string, Response | (() => Response)> = {};
  for (const [u, spec] of Object.entries(c.routes ?? {})) {
    const [kind, ...rest] = spec.split(":");
    const val = rest.join(":");
    routes[u] = kind === "404" ? () => new Response(null, { status: 404 }) : kind === "redirect" ? () => redirect(val, 301) : kind === "ghredirect" ? () => redirect(val, 301) : kind === "gh" ? () => new Response(JSON.stringify({ full_name: val }), { headers: { "content-type": "application/json", "x-ratelimit-remaining": "50" } }) : kind === "xml" ? () => new Response(val, { headers: { "content-type": "application/xml" } }) : () => html(val, "Page");
  }
  const rec: Array<{ url: string; method: string }> = [];
  const deps = { resolver: mockResolver(c.resolver ?? {}), transport: mockTransport(routes as never, rec) };
  const seen: string[] = [];
  const verify =
    c.verify === "living"
      ? async (u: string): Promise<VerifyResult> => (seen.push(u), { cls: "living", title: u.includes("guide/getting") ? "Getting started guide" : "Some page" })
      : c.verify && c.verify !== "default"
        ? async (u: string): Promise<VerifyResult> => (seen.push(u), { cls: (c.verify as Record<string, LinkClass>)[u] ?? "tombstone" })
        : undefined;
  const ac = new AbortController();
  if (c.aborted) ac.abort();
  const out = await suggestReplacement(c.input, {
    deps,
    signal: ac.signal,
    verify,
    github: c.gh ? new GitHubClient(deps, undefined) : undefined,
    refTitle: c.refTitle !== undefined ? async () => c.refTitle! : undefined,
  });
  // the soft-404 probe path is random; the table records it as <probe>
  calls.push(...rec.map((r) => r.url.replace(/lychgate-[a-z0-9]+-not-a-real-page/, "<probe>")));
  return { out, seen, calls };
}

const SECTIONS: Record<string, () => unknown | Promise<unknown>> = {
  patch: () => PATCH_DOCS.map((d) => patchMarkdown(d.src, new Map(d.map))),
  diff: () => DIFF_PAIRS.map(([p, a, b]) => unifiedDiff(p, a, b)),
  escape: () => ESC_ROWS.map(([u, kind]) => escapeForKind(u, { kind: kind as never, raw: u })),
  framed: () => FRAMED.map((u) => framedSnapshotUrl(u)),
  preview: () => PREVIEW_ROWS.map((r) => patchPreview(PREVIEW_DOCS, { url: r.url, occurrences: r.occurrences }, r.to)),
  choices: () => {
    const rows: unknown[] = [];
    for (const cls of CLASSES) {
      for (const snap of [false, true, "after" as const]) {
        const r = mk(1, cls, snap);
        const founds: FoundArg[] = [null, FOUND_OTHER, FOUND_SAME];
        rows.push([
          cls,
          snap,
          defaultChoice(r),
          founds.map((f) => preferredChoice(r, f)),
          (["snapshot", "replacement", "keep", undefined] as const).map((c) => targetFor(r, c, FOUND_OTHER)),
          (["snapshot", "replacement", "keep"] as const).map((c) => targetFor(r, c, null)),
        ]);
      }
    }
    return rows;
  },
  basis: () => {
    const rows: unknown[] = [];
    for (const choice of ["snapshot", "replacement", "keep"] as Choice[]) {
      for (const f of [null, ...Object.values(FOUNDS)] as FoundArg[]) {
        for (const r of [mk(1, "tombstone", true, { citeDate: "2019-05-01" }), mk(1, "tombstone", "after", { citeDate: "2019-05-01" }), mk(1, "ghost", true)]) {
          rows.push([choice, f?.reason ?? null, r.snapshot?.beforeCite ?? null, r.citeDate ?? null, basisOf(r, choice, f) ?? null]);
        }
      }
    }
    return rows;
  },
  maps: () => {
    const results = [mk(1, "tombstone", true), mk(2, "ghost", true), mk(3, "zombie", false), mk(4, "drifted", true), mk(5, "living", true), mk(6, "restless", true), mk(7, "tombstone", "after"), mk(8, "ghost", false)];
    const found: Record<string, Found> = { [results[2].url]: FOUNDS.rename, [results[1].url]: FOUNDS.redirect, [results[3].url]: FOUNDS.sitemap, [results[4].url]: FOUNDS.sitemap, [results[7].url]: { ...FOUNDS.redirect, url: results[7].url } };
    const sets: Array<Record<string, Choice>> = [
      {},
      Object.fromEntries(results.map((r) => [r.url, "snapshot" as Choice])),
      Object.fromEntries(results.map((r) => [r.url, "replacement" as Choice])),
      Object.fromEntries(results.map((r, i) => [r.url, (["snapshot", "replacement", "keep"] as Choice[])[i % 3]])),
    ];
    return sets.map((choices) => ({
      replacementMap: [...replacementMap(results, choices, found)],
      basisMap: [...basisMap(results, choices, found)],
      summary: ((s) => ({ snapshot: s.snapshot.map((r) => r.url), replacement: s.replacement.map((x) => [x.r.url, x.found.url]) }))(choiceSummary(results, choices, found)),
      reasons: (["github-rename", "redirect", "sitemap"] as const).map(reasonText),
    }));
  },
  lookups: () => {
    const results = [mk(1, "tombstone", true), mk(2, "ghost", true), mk(3, "living", true), mk(4, "drifted", true), mk(5, "zombie", false), mk(6, "restless", false)];
    const choices: Record<string, Choice> = { [results[0].url]: "snapshot", [results[1].url]: "replacement", [results[2].url]: "snapshot", [results[3].url]: "snapshot", [results[4].url]: "snapshot" };
    const f1: Found = FOUND_OTHER;
    const lk = (m: Record<string, unknown>) => m as never;
    const rows: unknown[] = [
      lookupTargets(results, choices, {}),
      lookupTargets(results, choices, {}, 2),
      lookupTargets(results, choices, {}, 0),
      lookupTargets(results, {}, {}),
      lookupTargets(results, choices, lk({ [results[0].url]: { state: "done", replacement: null, timedOut: false } })),
      lookupTargets(results, choices, lk({ [results[0].url]: { state: "loading" } })),
      lookupTargets(results, choices, lk({ [results[0].url]: { state: "error", message: "x" }, [results[1].url]: { state: "idle" } })),
      lookupTargets([], choices, {}),
      seedChoices(results, choices, new Set(), lk({ [results[0].url]: { state: "done", replacement: f1, timedOut: false } })),
      seedChoices(results, choices, new Set([results[0].url]), lk({ [results[0].url]: { state: "done", replacement: f1, timedOut: false } })),
      seedChoices(results, choices, new Set(), lk({ [results[1].url]: { state: "done", replacement: null, timedOut: true } })),
      seedChoices(results, choices, new Set(), lk({ [results[0].url]: { state: "loading" } })) === choices,
      seedChoices(results, choices, new Set(), {}) === choices,
      seedChoices(results, {}, new Set(), lk({ [results[4].url]: { state: "done", replacement: null, timedOut: false } })),
    ];
    const vis = [false, true].flatMap((running) => [false, true].flatMap((finished) => [0, 1, 5].map((targets) => [running, finished, targets, lookupButtonVisible({ running, finished, targets })])));
    return { rows, vis, consts: [MAX_LOOKUPS, LOOKUP_CONCURRENCY] };
  },
  shared: () => REPORT_RESULTS.map((r) => toShared(r)),
  summarize: () => SUMMARIZE_ROWS.map((cls) => summarize(cls.map((c) => ({ cls: c })))),
  report: () => {
    const fixed = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + 5) & 255);
    return {
      ids: [newReportId(fixed), newReportId(() => new Uint8Array(12)), newReportId(() => new Uint8Array(12).fill(255)), newReportId(() => new Uint8Array(3).fill(31)), newReportId(() => new Uint8Array(0))],
      isId: ["abcdefghijkm", "abcdefghijk", "abcdefghijkmn", "ABCDEFGHIJKM", "0123456789ab", "23456789abcd", "23456789abcl", "23456789abco", "23456789abc1", "", "23456789abc\n", "23456789abcd\n"].map((s) => [s, isReportId(s)]),
      xml: ["a&b", "<tag>", '"q"', "it's", "&amp;", "plain", "", "<>&\"'"].map(escapeXml),
      tone: [null, 0, 59, 60, 84, 85, 100].map((h) => badgeTone(h)),
      badge: [
        { health: 87, dead: 3 },
        { health: 100 },
        { health: 0, dead: 12 },
        { health: null },
        { health: 150 },
        { health: -5, dead: 1 },
        { health: 72.6 },
        { health: 59.4, label: "my <repo>" },
        { health: 85, label: "a&b", dead: 0 },
        { health: 60, label: "" },
        { health: 99, dead: 1000 },
        { health: 50, label: "WWW MMM iii" },
      ].map((o) => {
        const s = badgeSvg(o);
        return [s.length, sha(s), s.slice(s.indexOf("aria-label"), s.indexOf("<linearGradient"))];
      }),
      inputs: REPORT_INPUTS.map((i) => ReportInputSchema.safeParse(i).success),
      consts: [REPORT_MAX_RESULTS],
    };
  },
  slug: () => REPLACEMENT_URLS.map((u) => [slugTokens(u), slugScore(RANK_TARGET, u), slugScore(u, u)]),
  rank: () => RANK_LISTS.map((l) => rankCandidates(RANK_TARGET, l)),
  sitemap: () => [...SITEMAPS.map((s) => parseSitemap(s)), parseSitemap(SITEMAPS[9], 2), parseSitemap(SITEMAPS[9], 0)],
  github: () => GH_ROWS.map(([u, n]) => mapGithubUrl(u, n)),
  input: () => REPLACEMENT_INPUT_ROWS.map((u) => { const r = ReplacementInputSchema.safeParse({ url: u }); return r.success ? r.data.url : null; }),
  suggest: async () => {
    const out: unknown[] = [];
    for (const c of RCASES) out.push(await runReplacement(c));
    return out;
  },
};

export async function compute(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [k, fn] of Object.entries(SECTIONS)) out[k] = norm(await fn());
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const EXPECTED: Record<string, any> = {
 "patch": [
  {
   "content": "See [a](https://web.archive.org/web/2019/https://old.example/a) and [b](https://old.example/b \"t\").",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://web.archive.org/web/2019/https://old.example/a"
    }
   ]
  },
  {
   "content": "[x]: https://web.archive.org/web/2019/https://old.example/a\n\nSee [x] and [y][x].",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://web.archive.org/web/2019/https://old.example/a"
    }
   ]
  },
  {
   "content": "Mail <https://new.example/a%3Cb%3E> now",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://new.example/a%3Cb%3E"
    }
   ]
  },
  {
   "content": "visit https://new.example/a. Next sentence.",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://new.example/a"
    }
   ]
  },
  {
   "content": "<a href=\"https://new.example/a?%22q%22%27s\">q</a>",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a?x=1&amp;y=2",
     "to": "https://new.example/a?%22q%22%27s"
    }
   ]
  },
  {
   "content": "![pic](https://new.example/i.png) text",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/i.png",
     "to": "https://new.example/i.png"
    }
   ]
  },
  {
   "content": "one [a](https://new.example/a)\r\ntwo [a](https://new.example/a)\r\n",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://new.example/a"
    },
    {
     "line": 2,
     "from": "https://old.example/a",
     "to": "https://new.example/a"
    }
   ]
  },
  {
   "content": "﻿[a](https://new.example/a)",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://new.example/a"
    }
   ]
  },
  {
   "content": "```\nhttps://old.example/a\n```\n[a](https://new.example/a)",
   "changed": [
    {
     "line": 4,
     "from": "https://old.example/a",
     "to": "https://new.example/a"
    }
   ]
  },
  {
   "content": "[a](https://new.example/a%20%28b)",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://new.example/a%20%28b"
    }
   ]
  },
  {
   "content": "[a](https://new.example/a(b)c)",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://new.example/a(b)c"
    }
   ]
  },
  {
   "content": "[a](https://old.example/a)",
   "changed": []
  },
  {
   "content": "[a](https://old.example/a)",
   "changed": []
  },
  {
   "content": "(https://new.example/a) and [b](https://new.example/b)",
   "changed": [
    {
     "line": 1,
     "from": "https://old.example/a",
     "to": "https://new.example/a"
    },
    {
     "line": 1,
     "from": "https://old.example/b",
     "to": "https://new.example/b"
    }
   ]
  },
  {
   "content": "",
   "changed": []
  }
 ],
 "diff": [
  "",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -1,3 +1,3 @@\n one\n-two\n+2\n three\n",
  "===================================================================\n--- a/docs/b.md\n+++ b/docs/b.md\n@@ -1,1 +1,2 @@\n x\n+y\n",
  "===================================================================\n--- a/docs/b.md\n+++ b/docs/b.md\n@@ -1,2 +1,1 @@\n x\n-y\n",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -1,1 +1,1 @@\n-no newline\n\\ No newline at end of file\n+no newline!\n\\ No newline at end of file\n",
  "===================================================================\n--- a/dir with space/c.md\n+++ b/dir with space/c.md\n@@ -1,1 +1,1 @@\n-[a](https://old.example/a)\n+[a](https://new.example/a)\n",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -0,0 +1,1 @@\n+new\n",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -1,1 +0,0 @@\n-gone\n",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -9,4 +9,4 @@\n 9\n 10\n 11\n-12\n+TWELVE\n",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -1,4 +1,4 @@\n-a\n+A\n b\n c\n d\n@@ -11,4 +11,4 @@\n k\n l\n m\n-n\n+N\n",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -1,2 +1,2 @@\n crlf\r\n-line\r\n+LINE\r\n",
  "===================================================================\n--- a/a.md\n+++ b/a.md\n@@ -1,1 +1,1 @@\n-tab\there\n+tab\tthere\n"
 ],
 "escape": [
  "https://x.example/a%20b",
  "https://x.example/a(b)",
  "https://x.example/a%28b",
  "https://x.example/a%29b%28",
  "https://x.example/a%29b",
  "https://x.example/%3Ca%3E",
  "https://x.example/<a>",
  "https://x.example/%22q%22%27s",
  "https://x.example/\"q\"'s",
  "https://x.example/a%09b%0Ac",
  "https://x.example/(a)(b)",
  "",
  "https://x.example/é"
 ],
 "framed": [
  "https://web.archive.org/web/20190101000000if_/https://a.example/",
  "https://web.archive.org/web/20190101000000if_/https://a.example/",
  "https://web.archive.org/web/20190101000000if_/https://a.example/",
  "https://web.archive.org/web/2019if_/https://a.example/",
  "https://web.archive.org/web/201901if_/https://a.example/x",
  "https://web.archive.org/web/123/https://a.example/",
  "https://web.archive.org/web/20190101000000if_/https://web.archive.org/web/2018/https://a.example/",
  "https://example.com/web/20190101000000if_/x",
  "",
  "not a url",
  "http://web.archive.org/web/20190101000000if_/http://a.example/",
  "https://web.archive.org/web/20190101000000if_/https://a.example/app.js"
 ],
 "preview": [
  [
   {
    "where": "README.md:3",
    "before": "[a](https://old.example/a)",
    "after": "[a](https://web.archive.org/web/2019/https://old.example/a)"
   }
  ],
  [
   {
    "where": "README.md:3",
    "before": "[a](https://old.example/a)",
    "after": "[a](https://new.example/a)"
   },
   {
    "where": "docs/x.md:2",
    "before": "line2 [a](https://old.example/a)",
    "after": "line2 [a](https://new.example/a)"
   }
  ],
  [],
  [],
  [],
  [],
  [
   {
    "where": "README.md:5",
    "before": "[b](https://old.example/a) and https://old.example/a",
    "after": "[b](https://new.example/a%28b) and https://new.example/a(b"
   }
  ],
  [],
  [
   {
    "where": "README.md:3",
    "before": "[a](https://old.example/a)",
    "after": "[a](https://new.example/a)"
   },
   {
    "where": "README.md:3",
    "before": "[a](https://old.example/a)",
    "after": "[a](https://new.example/a)"
   },
   {
    "where": "README.md:3",
    "before": "[a](https://old.example/a)",
    "after": "[a](https://new.example/a)"
   },
   {
    "where": "README.md:3",
    "before": "[a](https://old.example/a)",
    "after": "[a](https://new.example/a)"
   }
  ],
  [],
  [],
  []
 ],
 "choices": [
  [
   "living",
   false,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "living",
   true,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "living",
   "after",
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "tombstone",
   false,
   "keep",
   [
    "keep",
    "replacement",
    "keep"
   ],
   [
    null,
    "https://moved.example/page",
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "tombstone",
   true,
   "snapshot",
   [
    "snapshot",
    "replacement",
    "snapshot"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "tombstone",
   "after",
   "snapshot",
   [
    "snapshot",
    "replacement",
    "snapshot"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "ghost",
   false,
   "keep",
   [
    "keep",
    "replacement",
    "keep"
   ],
   [
    null,
    "https://moved.example/page",
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "ghost",
   true,
   "snapshot",
   [
    "snapshot",
    "replacement",
    "snapshot"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "ghost",
   "after",
   "snapshot",
   [
    "snapshot",
    "replacement",
    "snapshot"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "drifted",
   false,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    "https://moved.example/page",
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "drifted",
   true,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "drifted",
   "after",
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "zombie",
   false,
   "keep",
   [
    "keep",
    "replacement",
    "keep"
   ],
   [
    null,
    "https://moved.example/page",
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "zombie",
   true,
   "snapshot",
   [
    "snapshot",
    "replacement",
    "snapshot"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "zombie",
   "after",
   "snapshot",
   [
    "snapshot",
    "replacement",
    "snapshot"
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    "https://moved.example/page",
    null,
    null
   ],
   [
    "https://web.archive.org/web/2019/https://a1.example/page",
    null,
    null
   ]
  ],
  [
   "restless",
   false,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "restless",
   true,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "restless",
   "after",
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "sealed",
   false,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "sealed",
   true,
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ],
  [
   "sealed",
   "after",
   "keep",
   [
    "keep",
    "keep",
    "keep"
   ],
   [
    null,
    null,
    null,
    null
   ],
   [
    null,
    null,
    null
   ]
  ]
 ],
 "basis": [
  [
   "snapshot",
   null,
   true,
   "2019-05-01",
   "snapshot-before-cite"
  ],
  [
   "snapshot",
   null,
   false,
   "2019-05-01",
   "snapshot-after-cite"
  ],
  [
   "snapshot",
   null,
   true,
   null,
   null
  ],
  [
   "snapshot",
   "github-rename",
   true,
   "2019-05-01",
   "snapshot-before-cite"
  ],
  [
   "snapshot",
   "github-rename",
   false,
   "2019-05-01",
   "snapshot-after-cite"
  ],
  [
   "snapshot",
   "github-rename",
   true,
   null,
   null
  ],
  [
   "snapshot",
   "redirect",
   true,
   "2019-05-01",
   "snapshot-before-cite"
  ],
  [
   "snapshot",
   "redirect",
   false,
   "2019-05-01",
   "snapshot-after-cite"
  ],
  [
   "snapshot",
   "redirect",
   true,
   null,
   null
  ],
  [
   "snapshot",
   "sitemap",
   true,
   "2019-05-01",
   "snapshot-before-cite"
  ],
  [
   "snapshot",
   "sitemap",
   false,
   "2019-05-01",
   "snapshot-after-cite"
  ],
  [
   "snapshot",
   "sitemap",
   true,
   null,
   null
  ],
  [
   "replacement",
   null,
   true,
   "2019-05-01",
   null
  ],
  [
   "replacement",
   null,
   false,
   "2019-05-01",
   null
  ],
  [
   "replacement",
   null,
   true,
   null,
   null
  ],
  [
   "replacement",
   "github-rename",
   true,
   "2019-05-01",
   "replacement-github-rename"
  ],
  [
   "replacement",
   "github-rename",
   false,
   "2019-05-01",
   "replacement-github-rename"
  ],
  [
   "replacement",
   "github-rename",
   true,
   null,
   "replacement-github-rename"
  ],
  [
   "replacement",
   "redirect",
   true,
   "2019-05-01",
   "replacement-redirect"
  ],
  [
   "replacement",
   "redirect",
   false,
   "2019-05-01",
   "replacement-redirect"
  ],
  [
   "replacement",
   "redirect",
   true,
   null,
   "replacement-redirect"
  ],
  [
   "replacement",
   "sitemap",
   true,
   "2019-05-01",
   "replacement-sitemap"
  ],
  [
   "replacement",
   "sitemap",
   false,
   "2019-05-01",
   "replacement-sitemap"
  ],
  [
   "replacement",
   "sitemap",
   true,
   null,
   "replacement-sitemap"
  ],
  [
   "keep",
   null,
   true,
   "2019-05-01",
   null
  ],
  [
   "keep",
   null,
   false,
   "2019-05-01",
   null
  ],
  [
   "keep",
   null,
   true,
   null,
   null
  ],
  [
   "keep",
   "github-rename",
   true,
   "2019-05-01",
   null
  ],
  [
   "keep",
   "github-rename",
   false,
   "2019-05-01",
   null
  ],
  [
   "keep",
   "github-rename",
   true,
   null,
   null
  ],
  [
   "keep",
   "redirect",
   true,
   "2019-05-01",
   null
  ],
  [
   "keep",
   "redirect",
   false,
   "2019-05-01",
   null
  ],
  [
   "keep",
   "redirect",
   true,
   null,
   null
  ],
  [
   "keep",
   "sitemap",
   true,
   "2019-05-01",
   null
  ],
  [
   "keep",
   "sitemap",
   false,
   "2019-05-01",
   null
  ],
  [
   "keep",
   "sitemap",
   true,
   null,
   null
  ]
 ],
 "maps": [
  {
   "replacementMap": [],
   "basisMap": [],
   "summary": {
    "snapshot": [],
    "replacement": []
   },
   "reasons": [
    "GitHub rename",
    "redirect on the same site",
    "same-site sitemap"
   ]
  },
  {
   "replacementMap": [
    [
     "https://a1.example/page",
     "https://web.archive.org/web/2019/https://a1.example/page"
    ],
    [
     "https://a2.example/page",
     "https://web.archive.org/web/2019/https://a2.example/page"
    ],
    [
     "https://a4.example/page",
     "https://web.archive.org/web/2019/https://a4.example/page"
    ],
    [
     "https://a7.example/page",
     "https://web.archive.org/web/2019/https://a7.example/page"
    ]
   ],
   "basisMap": [],
   "summary": {
    "snapshot": [
     "https://a1.example/page",
     "https://a2.example/page",
     "https://a4.example/page",
     "https://a7.example/page"
    ],
    "replacement": []
   },
   "reasons": [
    "GitHub rename",
    "redirect on the same site",
    "same-site sitemap"
   ]
  },
  {
   "replacementMap": [
    [
     "https://a2.example/page",
     "https://moved.example/page"
    ],
    [
     "https://a3.example/page",
     "https://github.com/new/repo"
    ],
    [
     "https://a4.example/page",
     "https://moved.example/s"
    ]
   ],
   "basisMap": [
    [
     "https://a2.example/page",
     "replacement-redirect"
    ],
    [
     "https://a3.example/page",
     "replacement-github-rename"
    ],
    [
     "https://a4.example/page",
     "replacement-sitemap"
    ]
   ],
   "summary": {
    "snapshot": [],
    "replacement": [
     [
      "https://a2.example/page",
      "https://moved.example/page"
     ],
     [
      "https://a3.example/page",
      "https://github.com/new/repo"
     ],
     [
      "https://a4.example/page",
      "https://moved.example/s"
     ]
    ]
   },
   "reasons": [
    "GitHub rename",
    "redirect on the same site",
    "same-site sitemap"
   ]
  },
  {
   "replacementMap": [
    [
     "https://a1.example/page",
     "https://web.archive.org/web/2019/https://a1.example/page"
    ],
    [
     "https://a2.example/page",
     "https://moved.example/page"
    ],
    [
     "https://a4.example/page",
     "https://web.archive.org/web/2019/https://a4.example/page"
    ],
    [
     "https://a7.example/page",
     "https://web.archive.org/web/2019/https://a7.example/page"
    ]
   ],
   "basisMap": [
    [
     "https://a2.example/page",
     "replacement-redirect"
    ]
   ],
   "summary": {
    "snapshot": [
     "https://a1.example/page",
     "https://a4.example/page",
     "https://a7.example/page"
    ],
    "replacement": [
     [
      "https://a2.example/page",
      "https://moved.example/page"
     ]
    ]
   },
   "reasons": [
    "GitHub rename",
    "redirect on the same site",
    "same-site sitemap"
   ]
  }
 ],
 "lookups": {
  "rows": [
   [
    "https://a1.example/page",
    "https://a2.example/page",
    "https://a4.example/page",
    "https://a5.example/page"
   ],
   [
    "https://a1.example/page",
    "https://a2.example/page"
   ],
   [],
   [],
   [
    "https://a2.example/page",
    "https://a4.example/page",
    "https://a5.example/page"
   ],
   [
    "https://a2.example/page",
    "https://a4.example/page",
    "https://a5.example/page"
   ],
   [
    "https://a1.example/page",
    "https://a2.example/page",
    "https://a4.example/page",
    "https://a5.example/page"
   ],
   [],
   {
    "https://a1.example/page": "replacement",
    "https://a2.example/page": "replacement",
    "https://a3.example/page": "snapshot",
    "https://a4.example/page": "snapshot",
    "https://a5.example/page": "snapshot"
   },
   {
    "https://a1.example/page": "snapshot",
    "https://a2.example/page": "replacement",
    "https://a3.example/page": "snapshot",
    "https://a4.example/page": "snapshot",
    "https://a5.example/page": "snapshot"
   },
   {
    "https://a1.example/page": "snapshot",
    "https://a2.example/page": "snapshot",
    "https://a3.example/page": "snapshot",
    "https://a4.example/page": "snapshot",
    "https://a5.example/page": "snapshot"
   },
   true,
   true,
   {}
  ],
  "vis": [
   [
    false,
    false,
    0,
    false
   ],
   [
    false,
    false,
    1,
    false
   ],
   [
    false,
    false,
    5,
    false
   ],
   [
    false,
    true,
    0,
    false
   ],
   [
    false,
    true,
    1,
    true
   ],
   [
    false,
    true,
    5,
    true
   ],
   [
    true,
    false,
    0,
    false
   ],
   [
    true,
    false,
    1,
    false
   ],
   [
    true,
    false,
    5,
    false
   ],
   [
    true,
    true,
    0,
    false
   ],
   [
    true,
    true,
    1,
    false
   ],
   [
    true,
    true,
    5,
    false
   ]
  ],
  "consts": [
   20,
   2
  ]
 },
 "shared": [
  {
   "url": "https://a1.example/page",
   "cls": "ghost",
   "confidence": 0.9,
   "reasons": [
    "a",
    "b"
   ],
   "occurrences": [],
   "snapshot": {
    "url": "https://web.archive.org/web/2019/https://a1.example/page",
    "timestamp": "20190101000000",
    "beforeCite": true
   },
   "epitaph": "We have now placed Vine in an archived state."
  },
  {
   "url": "https://a2.example/page",
   "cls": "ghost",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "occurrences": [],
   "snapshot": {
    "url": "https://web.archive.org/web/2019/https://a2.example/page",
    "timestamp": "20190101000000",
    "beforeCite": true
   },
   "epitaph": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
  },
  {
   "url": "https://a3.example/page",
   "cls": "living",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "occurrences": []
  },
  {
   "url": "https://a4.example/page",
   "cls": "tombstone",
   "confidence": 0.9,
   "reasons": [
    "reason 0 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
    "reason 1 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
    "reason 2 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
    "reason 3 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
    "reason 4 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
    "reason 5 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
    "reason 6 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
    "reason 7 rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr"
   ],
   "occurrences": [],
   "snapshot": {
    "url": "https://web.archive.org/web/2019/https://a4.example/page",
    "timestamp": "20190101000000",
    "beforeCite": false
   }
  },
  {
   "url": "https://a5.example/page",
   "cls": "drifted",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "title": "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT",
   "citeDate": "2019-05-01",
   "citeSource": "git",
   "occurrences": [],
   "snapshot": {
    "url": "https://web.archive.org/web/2019/https://a5.example/page",
    "timestamp": "20190101000000",
    "beforeCite": true
   },
   "drift": 0.42
  },
  {
   "url": "https://a6.example/page",
   "cls": "zombie",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "status": 200,
   "finalUrl": "https://z.example/",
   "occurrences": [],
   "snapshot": {
    "url": "https://web.archive.org/web/2019/https://a6.example/page",
    "timestamp": "20190101000000",
    "beforeCite": true
   },
   "rdapRegistered": "2021-01-01"
  },
  {
   "url": "https://a7.example/page",
   "cls": "restless",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "status": 403,
   "occurrences": []
  },
  {
   "url": "https://a8.example/page",
   "cls": "sealed",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "occurrences": []
  },
  {
   "url": "https://a9.example/page",
   "cls": "ghost",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "occurrences": [
    {
     "doc": "d0xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 1
    },
    {
     "doc": "d1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 2
    },
    {
     "doc": "d2xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 3
    },
    {
     "doc": "d3xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 4
    },
    {
     "doc": "d4xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 5
    },
    {
     "doc": "d5xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 6
    },
    {
     "doc": "d6xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 7
    },
    {
     "doc": "d7xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 8
    },
    {
     "doc": "d8xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 9
    },
    {
     "doc": "d9xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 10
    },
    {
     "doc": "d10xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 11
    },
    {
     "doc": "d11xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 12
    },
    {
     "doc": "d12xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 13
    },
    {
     "doc": "d13xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 14
    },
    {
     "doc": "d14xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 15
    },
    {
     "doc": "d15xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 16
    },
    {
     "doc": "d16xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 17
    },
    {
     "doc": "d17xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 18
    },
    {
     "doc": "d18xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 19
    },
    {
     "doc": "d19xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
     "line": 20
    }
   ]
  },
  {
   "url": "https://a10.example/page",
   "cls": "ghost",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "occurrences": []
  },
  {
   "url": "https://a11.example/page",
   "cls": "living",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "occurrences": []
  },
  {
   "url": "https://a12.example/page",
   "cls": "ghost",
   "confidence": 0.9,
   "reasons": [
    "x"
   ],
   "occurrences": [],
   "snapshot": {
    "url": "https://web.archive.org/web/2019/https://a12.example/page",
    "timestamp": "20190101000000",
    "beforeCite": true
   },
   "epitaph": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
  }
 ],
 "summarize": [
  {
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
  {
   "living": 1,
   "tombstone": 0,
   "ghost": 0,
   "drifted": 0,
   "zombie": 0,
   "restless": 0,
   "sealed": 0,
   "total": 1,
   "health": 100
  },
  {
   "living": 0,
   "tombstone": 0,
   "ghost": 0,
   "drifted": 0,
   "zombie": 0,
   "restless": 1,
   "sealed": 1,
   "total": 2,
   "health": 100
  },
  {
   "living": 0,
   "tombstone": 1,
   "ghost": 0,
   "drifted": 0,
   "zombie": 0,
   "restless": 0,
   "sealed": 0,
   "total": 1,
   "health": 0
  },
  {
   "living": 1,
   "tombstone": 0,
   "ghost": 0,
   "drifted": 1,
   "zombie": 0,
   "restless": 0,
   "sealed": 0,
   "total": 2,
   "health": 75
  },
  {
   "living": 2,
   "tombstone": 1,
   "ghost": 0,
   "drifted": 0,
   "zombie": 0,
   "restless": 0,
   "sealed": 0,
   "total": 3,
   "health": 67
  },
  {
   "living": 0,
   "tombstone": 0,
   "ghost": 1,
   "drifted": 2,
   "zombie": 1,
   "restless": 0,
   "sealed": 0,
   "total": 4,
   "health": 25
  },
  {
   "living": 1,
   "tombstone": 0,
   "ghost": 1,
   "drifted": 0,
   "zombie": 0,
   "restless": 1,
   "sealed": 1,
   "total": 4,
   "health": 50
  },
  {
   "living": 0,
   "tombstone": 0,
   "ghost": 0,
   "drifted": 1,
   "zombie": 0,
   "restless": 0,
   "sealed": 0,
   "total": 1,
   "health": 50
  },
  {
   "living": 4,
   "tombstone": 0,
   "ghost": 3,
   "drifted": 0,
   "zombie": 0,
   "restless": 0,
   "sealed": 0,
   "total": 7,
   "health": 57
  },
  {
   "living": 1,
   "tombstone": 1,
   "ghost": 1,
   "drifted": 1,
   "zombie": 1,
   "restless": 1,
   "sealed": 1,
   "total": 7,
   "health": 30
  },
  {
   "living": 3,
   "tombstone": 1,
   "ghost": 1,
   "drifted": 2,
   "zombie": 1,
   "restless": 1,
   "sealed": 0,
   "total": 9,
   "health": 50
  }
 ],
 "report": {
  "ids": [
   "7chnty5afkrw",
   "222222222222",
   "zzzzzzzzzzzz",
   "zzz",
   ""
  ],
  "isId": [
   [
    "abcdefghijkm",
    true
   ],
   [
    "abcdefghijk",
    false
   ],
   [
    "abcdefghijkmn",
    false
   ],
   [
    "ABCDEFGHIJKM",
    false
   ],
   [
    "0123456789ab",
    false
   ],
   [
    "23456789abcd",
    true
   ],
   [
    "23456789abcl",
    false
   ],
   [
    "23456789abco",
    false
   ],
   [
    "23456789abc1",
    false
   ],
   [
    "",
    false
   ],
   [
    "23456789abc\n",
    false
   ],
   [
    "23456789abcd\n",
    false
   ]
  ],
  "xml": [
   "a&amp;b",
   "&lt;tag&gt;",
   "&quot;q&quot;",
   "it&apos;s",
   "&amp;amp;",
   "plain",
   "",
   "&lt;&gt;&amp;&quot;&apos;"
  ],
  "tone": [
   "#6b7085",
   "#b0281c",
   "#b0281c",
   "#b07a12",
   "#b07a12",
   "#3f8f3a",
   "#3f8f3a"
  ],
  "badge": [
   [
    1038,
    "6b5988b56edba214",
    "aria-label=\"lychgate: 87% alive · 3 dead\"><title>lychgate: 87% alive · 3 dead</title>"
   ],
   [
    1011,
    "9c8862471c7da88f",
    "aria-label=\"lychgate: 100% alive\"><title>lychgate: 100% alive</title>"
   ],
   [
    1038,
    "6586fb1bff55599d",
    "aria-label=\"lychgate: 0% alive · 12 dead\"><title>lychgate: 0% alive · 12 dead</title>"
   ],
   [
    1026,
    "7815ebfb921d10c2",
    "aria-label=\"lychgate: report expired\"><title>lychgate: report expired</title>"
   ],
   [
    1011,
    "9c8862471c7da88f",
    "aria-label=\"lychgate: 100% alive\"><title>lychgate: 100% alive</title>"
   ],
   [
    1033,
    "29069af978e934d2",
    "aria-label=\"lychgate: 0% alive · 1 dead\"><title>lychgate: 0% alive · 1 dead</title>"
   ],
   [
    1008,
    "21f21e15f03c8957",
    "aria-label=\"lychgate: 73% alive\"><title>lychgate: 73% alive</title>"
   ],
   [
    1029,
    "a8b88fed4578cd90",
    "aria-label=\"my &lt;repo&gt;: 59% alive\"><title>my &lt;repo&gt;: 59% alive</title>"
   ],
   [
    1004,
    "bade8bd766aa8882",
    "aria-label=\"a&amp;b: 85% alive\"><title>a&amp;b: 85% alive</title>"
   ],
   [
    980,
    "3271bb5fe9a5557d",
    "aria-label=\": 60% alive\"><title>: 60% alive</title>"
   ],
   [
    1045,
    "9e230c2dc223a6d2",
    "aria-label=\"lychgate: 99% alive · 1000 dead\"><title>lychgate: 99% alive · 1000 dead</title>"
   ],
   [
    1021,
    "5a7f1800b3527a3f",
    "aria-label=\"WWW MMM iii: 50% alive\"><title>WWW MMM iii: 50% alive</title>"
   ]
  ],
  "inputs": [
   true,
   false,
   false,
   false,
   true,
   false,
   false,
   false,
   true,
   false,
   false,
   false,
   false,
   false,
   false,
   false
  ],
  "consts": [
   300
  ]
 },
 "slug": [
  [
   [
    "blog",
    "2019",
    "my",
    "first",
    "post"
   ],
   0,
   1
  ],
  [
   [],
   0,
   0
  ],
  [
   [],
   0,
   0
  ],
  [
   [
    "docs",
    "index"
   ],
   0.075,
   1
  ],
  [
   [
    "e9"
   ],
   0,
   1
  ],
  [
   [],
   0,
   0
  ],
  [
   [],
   0,
   0
  ],
  [
   [],
   0,
   0
  ],
  [
   [
    "ünï",
    "çødé"
   ],
   0,
   1
  ],
  [
   [],
   0,
   0
  ],
  [
   [
    "docs",
    "user",
    "guide",
    "kubectl",
    "overview"
   ],
   0.04285714285714285,
   1
  ],
  [
   [
    "longext"
   ],
   0,
   0.3
  ]
 ],
 "rank": [
  [],
  [],
  [
   {
    "url": "https://a.example/guide/old-page",
    "score": 0.85
   },
   {
    "url": "https://a.example/zzz/old-page",
    "score": 0.85
   }
  ],
  [
   {
    "url": "https://a.example/guide/old-page",
    "score": 0.85
   },
   {
    "url": "https://www.a.example/guide/old-page",
    "score": 0.85
   }
  ],
  [],
  [],
  [
   {
    "url": "https://a.example/old",
    "score": 0.44999999999999996
   }
  ],
  [
   {
    "url": "https://a.example/docs/old-page/",
    "score": 1
   }
  ],
  [
   {
    "url": "https://a.example/a/old-page",
    "score": 0.8999999999999999
   },
   {
    "url": "https://a.example/b/old-page",
    "score": 0.8999999999999999
   },
   {
    "url": "https://a.example/c/old-page",
    "score": 0.8999999999999999
   },
   {
    "url": "https://a.example/d/old-page",
    "score": 0.8999999999999999
   },
   {
    "url": "https://a.example/e/old-page",
    "score": 0.8999999999999999
   }
  ],
  [
   {
    "url": "https://a.example/docs/old-page?x=1",
    "score": 1
   }
  ],
  [
   {
    "url": "https://a.example/docs/page-old",
    "score": 1
   },
   {
    "url": "https://a.example/docs/old-page-new",
    "score": 0.6916666666666667
   }
  ],
  [
   {
    "url": "https://a.example/guide/old-page",
    "score": 0.85
   }
  ]
 ],
 "sitemap": [
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/x",
    "https://a.example/y"
   ]
  },
  {
   "kind": "index",
   "locs": [
    "https://a.example/s1.xml"
   ]
  },
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/a?x=1&y=2"
   ]
  },
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/cdata"
   ]
  },
  {
   "kind": "urlset",
   "locs": []
  },
  {
   "kind": "urlset",
   "locs": []
  },
  {
   "kind": "urlset",
   "locs": []
  },
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/upper"
   ]
  },
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/unclosed"
   ]
  },
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/1",
    "https://a.example/2",
    "https://a.example/3"
   ]
  },
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/f"
   ]
  },
  {
   "kind": "index",
   "locs": [
    "https://a.example/s1.xml",
    "https://a.example/s2.xml"
   ]
  },
  {
   "kind": "urlset",
   "locs": [
    "https://a.example/1",
    "https://a.example/2"
   ]
  },
  {
   "kind": "urlset",
   "locs": []
  }
 ],
 "github": [
  "https://github.com/new/repo",
  "https://github.com/new/repo/blob/main/x.md?plain=1",
  null,
  "https://github.com/new/other/issues/1",
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  "https://github.com/new/repo/",
  "https://github.com/n/r"
 ],
 "input": [
  "https://a.example/x",
  "https://a.example/x",
  null,
  null,
  null,
  null,
  "http://a.example",
  null,
  null,
  null,
  "HTTPS://A.EXAMPLE/X",
  null
 ],
 "suggest": [
  {
   "out": {
    "url": "https://github.com/new/repo/blob/main/x.md",
    "reason": "github-rename",
    "confidence": 0.95
   },
   "seen": [
    "https://github.com/new/repo/blob/main/x.md"
   ],
   "calls": [
    "https://api.github.com/repos/old/repo",
    "https://api.github.com/repositories/42"
   ]
  },
  {
   "out": null,
   "seen": [
    "https://github.com/new/repo"
   ],
   "calls": [
    "https://api.github.com/repos/old/repo",
    "https://github.com/old/repo",
    "https://github.com/old/repo"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": [
    "https://api.github.com/repos/Old/Repo",
    "https://github.com/Old/Repo/tree/main",
    "https://github.com/Old/Repo/tree/main"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": [
    "https://api.github.com/repos/old/repo",
    "https://github.com/old/repo",
    "https://github.com/old/repo"
   ]
  },
  {
   "out": {
    "url": "https://a.example/moved/new-page",
    "reason": "redirect",
    "confidence": 0.9
   },
   "seen": [],
   "calls": [
    "https://a.example/old",
    "https://a.example/moved/new-page",
    "https://a.example/moved/new-page",
    "https://a.example/moved/new-page",
    "https://a.example/moved/<probe>",
    "https://a.example/moved/<probe>"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": [
    "https://a.example/old",
    "https://a.example/",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": [
    "https://a.example/old",
    "https://other.org/new",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": [
    "https://a.example/old",
    "https://a.example/gone",
    "https://a.example/old",
    "https://a.example/gone",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": {
    "url": "https://a.example/docs/getting-started-guide",
    "reason": "sitemap",
    "confidence": 0.77
   },
   "seen": [
    "https://a.example/docs/getting-started-guide"
   ],
   "calls": [
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": [
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": {
    "url": "https://a.example/docs/getting-started-guide",
    "reason": "sitemap",
    "confidence": 0.77
   },
   "seen": [
    "https://a.example/guide/getting-started-guide",
    "https://a.example/docs/getting-started-guide",
    "https://a.example/zzz/getting-started-guide"
   ],
   "calls": [
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": {
    "url": "https://k.example/docs/concepts/kubectl-overview/",
    "reason": "sitemap",
    "confidence": 0.77
   },
   "seen": [
    "https://k.example/docs/concepts/kubectl-overview/"
   ],
   "calls": [
    "https://k.example/docs/user-guide/kubectl-overview/",
    "https://k.example/docs/user-guide/kubectl-overview/",
    "https://k.example/sitemap.xml",
    "https://k.example/en/sitemap.xml"
   ]
  },
  {
   "out": {
    "url": "https://a.example/guide/getting-started-guide",
    "reason": "sitemap",
    "confidence": 0.78
   },
   "seen": [
    "https://a.example/guide/getting-started-guide",
    "https://a.example/docs/getting-started-guide"
   ],
   "calls": [
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": []
  },
  {
   "out": null,
   "seen": [],
   "calls": [
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/blog/2019/getting-started-guide",
    "https://a.example/sitemap.xml"
   ]
  },
  {
   "out": null,
   "seen": [],
   "calls": []
  },
  {
   "out": null,
   "seen": [],
   "calls": []
  },
  {
   "out": null,
   "seen": [],
   "calls": []
  },
  {
   "out": {
    "url": "https://a.example/moved/new-page?x=1",
    "reason": "redirect",
    "confidence": 0.9
   },
   "seen": [
    "https://a.example/moved/new-page?x=1"
   ],
   "calls": [
    "https://a.example/old",
    "https://a.example/moved/new-page?x=1"
   ]
  }
 ]
};

describe("recorded characterisation tables (old code, 29 Nov 2026)", () => {
  for (const key of Object.keys(SECTIONS)) {
    it(`${key} gives the recorded answers`, async () => {
      expect(norm(await SECTIONS[key]())).toEqual(EXPECTED[key]);
    });
  }
  it("each table has at least 12 rows", () => {
    for (const k of ["patch", "diff", "escape", "framed", "preview", "shared", "summarize", "slug", "rank", "sitemap", "github", "input"]) expect(EXPECTED[k].length).toBeGreaterThanOrEqual(12);
    expect(EXPECTED.choices.length).toBeGreaterThanOrEqual(12);
    expect(EXPECTED.basis.length).toBeGreaterThanOrEqual(12);
    expect(EXPECTED.suggest.length).toBeGreaterThanOrEqual(12);
    expect(EXPECTED.report.badge.length).toBeGreaterThanOrEqual(12);
  });
});

// ------------------------------------------------------------------ properties: patch and diff (R11.1, R11.2)

const urlOf = (n: number) => `https://h${n}.example/p${n}`;
const segArb = fc.oneof(
  // Prose starts with a letter so a line never begins with four spaces (an indented code block), as in tests/fix-plan.test.ts.
  fc.stringMatching(/^[A-Za-z][A-Za-z ,.]{0,11}$/).map((t) => ({ kind: "prose" as const, t })),
  fc.constant({ kind: "nl" as const, t: "\n" }),
  fc.integer({ min: 0, max: 4 }).map((n) => ({ kind: "link" as const, n, t: "" })),
);

describe("patchMarkdown (R11.1, R11.2)", () => {
  it("changes only the targeted URLs and the diff applies", () => {
    fc.assert(
      fc.property(fc.array(segArb, { maxLength: 20 }), fc.array(fc.integer({ min: 0, max: 4 }), { maxLength: 5 }), (segs, targeted) => {
        const hit = new Set(targeted);
        const map = new Map([...hit].map((n) => [urlOf(n), WB(urlOf(n))] as [string, string]));
        let before = "";
        let after = "";
        let expectedChanges = 0;
        for (const s of segs) {
          if (s.kind === "link") {
            before += `[l](${urlOf(s.n)})`;
            if (hit.has(s.n)) {
              after += `[l](${WB(urlOf(s.n))})`;
              expectedChanges++;
            } else after += `[l](${urlOf(s.n)})`;
          } else {
            before += s.t;
            after += s.t;
          }
        }
        const res = patchMarkdown(before, map);
        expect(res.content).toBe(after);
        expect(res.changed).toHaveLength(expectedChanges);
        const diff = unifiedDiff("a.md", before, res.content);
        if (before === res.content) expect(diff).toBe("");
        else expect(applyPatch(before, diff)).toBe(res.content);
      }),
      { numRuns: 200 },
    );
  });

  it("an empty map returns the same text; any string and any map never throw", () => {
    fc.assert(
      fc.property(text, fc.array(fc.tuple(text, text), { maxLength: 4 }), (src, pairs) => {
        expect(patchMarkdown(src, new Map()).content).toBe(src);
        const r = patchMarkdown(src, new Map(pairs));
        expect(typeof r.content).toBe("string");
      }),
      { numRuns: 150 },
    );
  });

  it("escapeForKind, framedSnapshotUrl and unifiedDiff never throw", () => {
    fc.assert(
      fc.property(text, text, text, fc.constantFrom("inline", "image", "definition", "autolink", "html", "bare", "reference"), (a, b, p, kind) => {
        expect(typeof escapeForKind(a, { kind: kind as never, raw: a })).toBe("string");
        expect(typeof framedSnapshotUrl(a)).toBe("string");
        expect(typeof unifiedDiff(p, a, b)).toBe("string");
        if (a === b) expect(unifiedDiff(p, a, b)).toBe("");
      }),
      { numRuns: 150 },
    );
  });

  it("escapeForKind leaves no whitespace in what it writes", () => {
    fc.assert(
      fc.property(text, fc.constantFrom("inline", "image", "definition", "autolink", "html", "bare"), (a, kind) => {
        expect(/\s/.test(escapeForKind(a, { kind: kind as never, raw: a }))).toBe(false);
      }),
      { numRuns: 150 },
    );
  });

  it("patchPreview shows at most four lines and never throws", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ doc: fc.constantFrom("README.md", "docs/x.md", "nope.md"), line: fc.integer({ min: -2, max: 8 }) }), { maxLength: 9 }), text, (occurrences, to) => {
        const rows = patchPreview(PREVIEW_DOCS, { url: "https://old.example/a", occurrences }, to);
        expect(rows.length).toBeLessThanOrEqual(4);
        for (const r of rows) expect(r.before).not.toBe(r.after);
      }),
      { numRuns: 100 },
    );
  });
});

// ------------------------------------------------------------------ properties: choices and lookups (R11.3, R11.5)

const itemArb = fc.record({ cls: fc.constantFrom(...CLASSES), snap: fc.constantFrom<boolean | "after">(true, false, "after"), choice: fc.constantFrom<Choice>("snapshot", "replacement", "keep"), rep: fc.boolean() });

describe("choices (R11.3)", () => {
  it("preferredChoice never says replacement without a found value that differs from the link, and only for dead classes", () => {
    fc.assert(
      fc.property(itemArb, fc.constantFrom<FoundArg>(null, undefined, FOUND_OTHER, FOUND_SAME), (it, f) => {
        const r = mk(1, it.cls, it.snap);
        const c = preferredChoice(r, f);
        if (c === "replacement") expect(f && f.url !== r.url).toBeTruthy();
        if (!["tombstone", "ghost", "zombie"].includes(it.cls)) expect(c).toBe("keep");
        if (c === "snapshot") expect(r.snapshot).toBeTruthy();
        expect(["snapshot", "replacement", "keep"]).toContain(defaultChoice(r));
        expect(defaultChoice(r)).not.toBe("replacement");
      }),
      { numRuns: 200 },
    );
  });

  it("replacementMap and basisMap only hold links the patch moves, and every target differs from its key", () => {
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 12 }), (items) => {
        const results = items.map((x, i) => mk(i, x.cls, x.snap));
        const choices = Object.fromEntries(items.map((x, i) => [results[i].url, x.choice]));
        const found = Object.fromEntries(items.map((x, i) => [results[i].url, x.rep ? FOUNDS.redirect : null]));
        const m = replacementMap(results, choices, found);
        for (const [k, v] of m) {
          expect(v).not.toBe(k);
          expect(targetFor(results.find((r) => r.url === k)!, choices[k], found[k])).toBe(v);
        }
        for (const k of basisMap(results, choices, found).keys()) expect(m.has(k)).toBe(true);
        const s = choiceSummary(results, choices, found);
        expect(s.snapshot.length + s.replacement.length).toBe(m.size);
      }),
      { numRuns: 150 },
    );
  });
});

describe("lookups (R11.5)", () => {
  it("lookupTargets holds at most the limit and only askable, chosen, unasked links", () => {
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 40 }), fc.integer({ min: 0, max: 30 }), fc.array(fc.constantFrom("idle", "loading", "done", "error", "none"), { maxLength: 40 }), (items, limit, states) => {
        const results = items.map((x, i) => mk(i, x.cls, x.snap));
        const choices = Object.fromEntries(items.map((x, i) => [results[i].url, x.choice]));
        const lookups: Record<string, unknown> = {};
        results.forEach((r, i) => { const s = states[i] ?? "none"; if (s !== "none") lookups[r.url] = { state: s }; });
        const out = lookupTargets(results, choices, lookups as never, limit);
        expect(out.length).toBeLessThanOrEqual(limit);
        expect(lookupTargets(results, choices, lookups as never).length).toBeLessThanOrEqual(MAX_LOOKUPS);
        for (const u of out) {
          const r = results.find((x) => x.url === u)!;
          expect(["tombstone", "ghost", "zombie", "drifted"]).toContain(r.cls);
          expect(choices[u]).not.toBe("keep");
          expect(["done", "loading"]).not.toContain((lookups[u] as { state?: string } | undefined)?.state);
        }
      }),
      { numRuns: 150 },
    );
  });

  it("runPool runs every item, at most n at once, and one failure does not stop the others", async () => {
    for (const n of [1, 2, 3]) {
      let live = 0;
      let peak = 0;
      const done: number[] = [];
      await runPool([1, 2, 3, 4, 5, 6, 7], n, async (i) => {
        live++;
        peak = Math.max(peak, live);
        await new Promise((r) => setTimeout(r, 2));
        live--;
        if (i === 3) throw new Error("boom");
        done.push(i);
      });
      expect(peak).toBeLessThanOrEqual(n);
      expect(done.sort()).toEqual([1, 2, 4, 5, 6, 7]);
    }
    await expect(runPool([], 2, async () => {})).resolves.toBeUndefined();
    await expect(runPool([1], 0, async () => {})).resolves.toBeUndefined();
  });

  it("seedChoices never overwrites a touched choice and returns the same object when nothing changes", () => {
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 15 }), fc.array(fc.boolean(), { maxLength: 15 }), (items, touchedFlags) => {
        const results = items.map((x, i) => mk(i, x.cls, x.snap));
        const choices = Object.fromEntries(items.map((x, i) => [results[i].url, x.choice])) as Record<string, Choice>;
        const touched = new Set(results.filter((_, i) => touchedFlags[i]).map((r) => r.url));
        const lookups = Object.fromEntries(items.map((x, i) => [results[i].url, { state: "done", replacement: x.rep ? FOUNDS.redirect : null, timedOut: false }]));
        const next = seedChoices(results, choices, touched, lookups as never);
        for (const u of touched) expect(next[u]).toBe(choices[u]);
        if (next === choices) for (const r of results) if (!touched.has(r.url)) expect(choices[r.url] ?? "keep").toBe(preferredChoice(r, lookups[r.url].replacement));
        expect(seedChoices(results, choices, touched, {})).toBe(choices);
      }),
      { numRuns: 150 },
    );
  });
});

// ------------------------------------------------------------------ properties: report (R11.6)

describe("report.ts (R11.6)", () => {
  it("summarize recomputes health from the classes alone", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...CLASSES), { maxLength: 60 }), (cls) => {
        const s = summarize(cls.map((c) => ({ cls: c })));
        const n = (c: LinkClass) => cls.filter((x) => x === c).length;
        expect(s.total).toBe(cls.length);
        for (const c of CLASSES) expect(s[c]).toBe(n(c));
        const scored = n("living") + n("drifted") + n("tombstone") + n("ghost") + n("zombie");
        expect(s.health).toBe(scored ? Math.round(((n("living") + n("drifted") * 0.5) / scored) * 100) : 100);
        expect(s.health).toBeGreaterThanOrEqual(0);
        expect(s.health).toBeLessThanOrEqual(100);
      }),
      { numRuns: 150 },
    );
  });

  it("toShared caps the epitaph at 300 and keeps it for ghosts only; the schema refuses more", () => {
    fc.assert(
      fc.property(fc.constantFrom(...CLASSES), fc.string({ maxLength: 700 }), (cls, e) => {
        const s = toShared(mk(1, cls, false, { epitaph: e }));
        if (cls !== "ghost") expect(s.epitaph).toBeUndefined();
        else expect(s.epitaph).toBe(e.slice(0, 300));
        expect(ReportInputSchema.safeParse({ source: "x", results: [{ ...s, occurrences: [] }] }).success).toBe(true);
        expect(ReportInputSchema.safeParse({ source: "x", results: [{ ...s, occurrences: [], epitaph: e.length > 300 ? e : "e".repeat(301) }] }).success).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it("toShared bounds reasons, occurrences and strings", () => {
    for (const r of REPORT_RESULTS) {
      const s = toShared(r);
      expect(s.reasons.length).toBeLessThanOrEqual(8);
      expect(s.occurrences.length).toBeLessThanOrEqual(20);
      for (const x of s.reasons) expect(x.length).toBeLessThanOrEqual(400);
      if (s.title) expect(s.title.length).toBeLessThanOrEqual(200);
    }
  });

  it("every generated id is accepted by isReportId; isReportId, escapeXml and badgeSvg never throw", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 12, maxLength: 12 }), text, fc.option(fc.double({ noNaN: true, min: -1e6, max: 1e6 }), { nil: null }), text, (bytes, s, health, label) => {
        expect(isReportId(newReportId(() => bytes))).toBe(true);
        expect(typeof isReportId(s)).toBe("boolean");
        expect(/[<>"']/.test(escapeXml(s))).toBe(false);
        const svg = badgeSvg({ health, label });
        expect(svg.startsWith("<svg")).toBe(true);
        // The SVG itself holds tags, so check the label text where it is embedded: escaped, never raw.
        expect(svg).toContain(`<title>${escapeXml(label)}: `);
        if (/[<>"'&]/.test(label)) expect(svg).not.toContain(`<title>${label}: `);
      }),
      {
        numRuns: 150,
        examples: [
          [Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), "", null, "<"],
          [Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), "", null, "&\"'>"],
        ],
      },
    );
  });
});

// ------------------------------------------------------------------ properties: replacement helpers (R11.4)

describe("replacement helpers (R11.4)", () => {
  it("slugScore stays in 0..1, a path scores 1 against itself unless it has no words, nothing throws", () => {
    fc.assert(
      fc.property(text, text, (a, b) => {
        const s = slugScore(a, b);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
        expect(Array.isArray(slugTokens(a))).toBe(true);
        expect(Array.isArray(rankCandidates(a, [b]))).toBe(true);
        expect(mapGithubUrl(a, b) === null || typeof mapGithubUrl(a, b) === "string").toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  it("rankCandidates is sorted by score then URL, scores are at least 0.4, and the input order does not matter", () => {
    const seg = fc.stringMatching(/^[a-z0-9]{1,6}(-[a-z0-9]{1,6}){0,2}$/);
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom("a.example", "www.a.example", "b.example"), seg, seg), { maxLength: 12 }), (parts) => {
        const urls = parts.map(([h, a, b]) => `https://${h}/${a}/${b}`);
        const r = rankCandidates(RANK_TARGET, urls);
        for (let i = 1; i < r.length; i++) expect(r[i - 1].score > r[i].score || (r[i - 1].score === r[i].score && r[i - 1].url < r[i].url)).toBe(true);
        for (const x of r) expect(x.score).toBeGreaterThanOrEqual(0.4);
        expect(rankCandidates(RANK_TARGET, [...urls].reverse())).toEqual(r);
      }),
      { numRuns: 100 },
    );
  });

  it("parseSitemap never throws for any string and keeps at most maxUrls", () => {
    fc.assert(
      fc.property(text, fc.integer({ min: 0, max: 5 }), (s, max) => {
        const r = parseSitemap(s, max);
        expect(r.locs.length).toBeLessThanOrEqual(max);
        expect(["urlset", "index"]).toContain(r.kind);
        expect(parseSitemap(s).locs.length).toBeLessThanOrEqual(MAX_SITEMAP_URLS);
      }),
      { numRuns: 150 },
    );
  });

  it("suggestReplacement never throws for any string and never makes a request for a refused target", async () => {
    await fc.assert(
      fc.asyncProperty(text, async (s) => {
        const calls: Array<{ url: string; method: string }> = [];
        const deps = { resolver: mockResolver(), transport: mockTransport({}, calls) };
        const r = await suggestReplacement(s, { deps, verify: async () => ({ cls: "tombstone" }) });
        expect(r === null || typeof r.url === "string").toBe(true);
      }),
      { numRuns: 40 },
    );
    const calls: Array<{ url: string; method: string }> = [];
    const sealed = mockTransport({}, calls);
    expect(await suggestReplacement("http://169.254.169.254/x", { deps: { resolver: mockResolver(), transport: sealed } })).toBeNull();
    expect(calls).toEqual([]);
  });

  it("a replacement is only ever a URL that verify called living", async () => {
    for (const c of RCASES) {
      const { out, seen } = await runReplacement(c);
      if (out && c.verify && c.verify !== "default") expect(seen).toContain(out.url);
    }
  });
});
