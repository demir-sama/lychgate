import { Parser } from "htmlparser2";
import { getDomain } from "tldts";
import { z } from "zod";
import { fetchSnapshotHtml, findSnapshot } from "../archive/wayback";
import type { LinkClass } from "../classify/classify";
import { parseHtml } from "../classify/html";
import { assertPublicUrl, defaultResolver } from "../fetch/guard";
import { probeLink, safeFetch, type SafeFetchOptions } from "../fetch/http";
import { GitHubClient } from "../github/repo";
import { analyzeTarget, ScanContext } from "../scan/analyze";
import { canonicalUrl } from "../util/url";

/**
 * A live replacement for a link that moved (resurrection-engine R4). Sources in order: a GitHub
 * rename, a redirect on the same site, the site's own sitemap. Only an address that the scanner's
 * own check classed as Living is ever offered. No search service, no secret, and every request goes
 * through the SSRF guard.
 */

export const REPLACEMENT_BUDGET_MS = 15_000;
export const MAX_SITEMAP_URLS = 5000;
export const MAX_SITEMAP_BYTES = 512 * 1024;
export const MAX_VERIFIED_CANDIDATES = 3;
export const MIN_SLUG_SCORE = 0.4;

export type ReplacementReason = "github-rename" | "redirect" | "sitemap";
export type Replacement = { url: string; reason: ReplacementReason; confidence: number };
export type VerifyResult = { cls: LinkClass; title?: string };

export const ReplacementInputSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "url is required")
    .max(2048)
    .refine((u) => canonicalUrl(u) !== null, "must be an http(s) URL"),
});

type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;

export type ReplacementOptions = {
  deps?: Deps;
  signal?: AbortSignal;
  /** GitHub API client. Defaults to a `GitHubClient` over `deps` with no token. */
  github?: { canAfford(n?: number): boolean | number; repo(owner: string, repo: string): Promise<{ fullName: string }> };
  /** Class (and title) of a candidate. Defaults to the scanner's `analyzeTarget`. */
  verify?: (url: string) => Promise<VerifyResult>;
  /** Title of the old page from its newest Wayback copy. Defaults to a Wayback lookup. */
  refTitle?: (url: string) => Promise<string | null>;
};

// ------------------------------------------------------------------ ranking (pure)

const siteOf = (host: string) => getDomain(host, { allowPrivateDomains: true });
const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);

function segmentsOf(url: string): string[] {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return [];
  }
  const segs = pathname
    .split("/")
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  const last = segs.length - 1;
  if (last >= 0) segs[last] = segs[last].replace(/\.[A-Za-z0-9]{1,5}$/, "");
  return segs;
}

/** Lower-case words of the path, file extension dropped. */
export function slugTokens(url: string): string[] {
  return segmentsOf(url).flatMap(wordsOf);
}

/** Words of the last path segment, ignoring a trailing `index`. */
function tailTokens(url: string): string[] {
  const segs = segmentsOf(url);
  while (segs.length > 1 && segs[segs.length - 1].toLowerCase() === "index") segs.pop();
  return segs.length ? wordsOf(segs[segs.length - 1]) : [];
}

function jaccard(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 || B.size === 0) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / (A.size + B.size - shared);
}

/** 0 to 1: how much `candidate`'s path looks like `target`'s. The last segment weighs most. */
export function slugScore(target: string, candidate: string): number {
  return Math.min(1, 0.7 * jaccard(tailTokens(target), tailTokens(candidate)) + 0.3 * jaccard(slugTokens(target), slugTokens(candidate)));
}

/** Score descending, then address ascending: a total order, so input order never matters. */
const best = <T extends { url: string }>(score: (x: T) => number) => (a: T, b: T) => {
  const d = score(b) - score(a);
  if (d !== 0) return d;
  return a.url < b.url ? -1 : a.url > b.url ? 1 : 0;
};

/**
 * Same-site candidates for `target`, best first. Drops the target itself, site roots, other
 * registrable domains, non-http(s) addresses and anything scoring under MIN_SLUG_SCORE.
 */
export function rankCandidates(target: string, urls: string[]): Array<{ url: string; score: number }> {
  const self = canonicalUrl(target);
  let site: string | null;
  try {
    site = siteOf(new URL(target).hostname);
  } catch {
    return [];
  }
  if (!site) return [];
  const kept = new Map<string, { url: string; score: number }>();
  for (const raw of urls) {
    const url = canonicalUrl(raw);
    if (!url || url === self || kept.has(url)) continue;
    const u = new URL(url);
    if ((u.pathname === "/" || u.pathname === "") && !u.search) continue;
    if (siteOf(u.hostname) !== site) continue;
    const score = slugScore(target, url);
    if (score >= MIN_SLUG_SCORE) kept.set(url, { url, score });
  }
  return [...kept.values()].sort(best((x) => x.score));
}

/** The `<loc>` values of a sitemap document, at most `maxUrls`. Never throws. */
export function parseSitemap(xml: string, maxUrls = MAX_SITEMAP_URLS): { kind: "urlset" | "index"; locs: string[] } {
  let kind: "urlset" | "index" = "urlset";
  const locs: string[] = [];
  let sawRoot = false;
  let text: string | null = null;
  const parser = new Parser(
    {
      onopentag(name) {
        const tag = name.toLowerCase();
        if (!sawRoot) {
          sawRoot = true;
          if (tag === "sitemapindex") kind = "index";
        }
        if (tag === "loc") text = "";
      },
      ontext(data) {
        if (text !== null) text += data;
      },
      onclosetag(name) {
        if (name.toLowerCase() !== "loc" || text === null) return;
        const value = text.trim();
        text = null;
        if (value && locs.length < maxUrls) locs.push(value);
      },
    },
    { xmlMode: true, decodeEntities: true },
  );
  try {
    parser.write(xml);
    parser.end();
  } catch {
    // keep what was read
  }
  return { kind, locs };
}

// ------------------------------------------------------------------ GitHub renames

const isRepoPart = (s: string) => /^[A-Za-z0-9_.-]{1,100}$/.test(s) && !/^\.+$/.test(s);

function githubParts(url: string): { owner: string; repo: string; rest: string; search: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
  const m = /^\/([^/]+)\/([^/]+)(\/.*)?$/.exec(u.pathname);
  if (!m || !isRepoPart(m[1]) || !isRepoPart(m[2])) return null;
  return { owner: m[1], repo: m[2], rest: m[3] ?? "", search: u.search };
}

/** The same GitHub address on the renamed repository (path and query kept), or null when the name is the same. */
export function mapGithubUrl(url: string, fullName: string): string | null {
  const from = githubParts(url);
  const to = /^([^/]+)\/([^/]+)$/.exec(fullName);
  if (!from || !to || !isRepoPart(to[1]) || !isRepoPart(to[2])) return null;
  if (`${from.owner}/${from.repo}`.toLowerCase() === fullName.toLowerCase()) return null;
  return `https://github.com/${fullName}${from.rest}${from.search}`;
}

// ------------------------------------------------------------------ sitemap lookup

async function readSitemap(url: string, ctx: ScanContext) {
  try {
    const res = await ctx.limiter.run(
      url,
      () => safeFetch(url, { ...ctx.deps, signal: ctx.signal, readBody: true, maxBytes: MAX_SITEMAP_BYTES, accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" }),
      ctx.signal,
    );
    return res.status === 200 && res.body ? parseSitemap(res.body) : null;
  } catch {
    return null;
  }
}

/** One sitemap fetch, plus at most one child when it is an index (same host, best slug match, never deeper). */
async function sitemapUrls(target: string, ctx: ScanContext): Promise<string[]> {
  const { origin, hostname } = new URL(target);
  const rootUrl = `${origin}/sitemap.xml`;
  const root = await readSitemap(rootUrl, ctx);
  if (!root) return [];
  if (root.kind === "urlset") return root.locs;
  const host = hostname.toLowerCase();
  const wanted = slugTokens(target);
  const children: Array<{ url: string; score: number }> = [];
  for (const loc of root.locs) {
    const url = canonicalUrl(loc);
    if (!url || url === rootUrl) continue;
    const u = new URL(url);
    if (u.hostname.toLowerCase() !== host || /\.gz$/i.test(u.pathname)) continue;
    children.push({ url, score: jaccard(slugTokens(url), wanted) });
  }
  // Equal scores keep the index's own order, because sites list their main sitemap first.
  children.sort((a, b) => b.score - a.score);
  if (children.length === 0) return [];
  const child = await readSitemap(children[0].url, ctx);
  return child?.kind === "urlset" ? child.locs : [];
}

async function oldTitleFromWayback(target: string, ctx: ScanContext): Promise<string | null> {
  const { snapshot } = await ctx.wayback.run(() => findSnapshot(target, null, ctx.deps));
  if (!snapshot) return null;
  const page = await ctx.wayback.run(() => fetchSnapshotHtml(snapshot, ctx.deps));
  return page ? parseHtml(page).title || null : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One living replacement for `input`, or null. Never throws: a failing source is "no candidate"
 * (R4.10). Only an address that `verify` classed as living is returned (R4.7).
 */
export async function suggestReplacement(input: string, opts: ReplacementOptions = {}): Promise<Replacement | null> {
  try {
    const target = canonicalUrl(input);
    if (!target || opts.signal?.aborted) return null;
    const deps = opts.deps ?? {};
    // A sealed or unresolvable target gets no further request.
    await assertPublicUrl(target, deps.resolver ?? defaultResolver);

    const ctx = new ScanContext(deps, opts.signal);
    const verify =
      opts.verify ??
      (async (url: string): Promise<VerifyResult> => {
        const r = await analyzeTarget({ url, occurrences: [], citeSource: "none" }, ctx);
        return { cls: r.cls, title: r.title };
      });
    const check = (url: string) => verify(url).catch((): VerifyResult => ({ cls: "restless" }));
    const isLiving = async (url: string) => (await check(url)).cls === "living";
    const here = new URL(target);
    const onGithub = /^(www\.)?github\.com$/i.test(here.hostname);

    // R4.1, R4.2: a renamed GitHub repository.
    const repo = onGithub ? githubParts(target) : null;
    if (repo) {
      const client = opts.github ?? new GitHubClient(deps);
      if (client.canAfford()) {
        try {
          const { fullName } = await client.repo(repo.owner, repo.repo);
          const moved = mapGithubUrl(target, fullName);
          if (moved && (await isLiving(moved))) return { url: moved, reason: "github-rename", confidence: 0.95 };
        } catch {
          // rate limit, missing repository, network: nothing from this source
        }
      }
    }

    // R4.3: a redirect inside the same site, to a page that is not the root.
    try {
      const probe = await ctx.limiter.run(target, () => probeLink(target, { ...deps, signal: opts.signal }), opts.signal);
      const landed = probe.ok && probe.finalUrl ? canonicalUrl(probe.finalUrl) : null;
      if (landed && landed !== target) {
        const l = new URL(landed);
        const isRoot = (l.pathname === "/" || l.pathname === "") && !l.search;
        const site = siteOf(l.hostname);
        if (!isRoot && site && site === siteOf(here.hostname) && (await isLiving(landed))) return { url: landed, reason: "redirect", confidence: 0.9 };
      }
    } catch {
      // nothing from this source
    }

    // R4.4 to R4.6: the site's sitemap.
    if (onGithub) return null;
    const ranked = rankCandidates(target, await sitemapUrls(target, ctx)).slice(0, MAX_VERIFIED_CANDIDATES);
    const verdicts = await Promise.all(ranked.map(async (c) => ({ ...c, v: await check(c.url) })));
    const alive = verdicts.filter((c) => c.v.cls === "living");
    if (alive.length === 0) return null;
    let oldTitle: string | null = null;
    if (alive.length > 1) oldTitle = await (opts.refTitle ?? ((u: string) => oldTitleFromWayback(u, ctx)))(target).catch(() => null);
    const pick = alive
      .map((c) => ({ url: c.url, score: oldTitle && c.v.title ? 0.7 * c.score + 0.3 * jaccard(wordsOf(oldTitle), wordsOf(c.v.title)) : c.score }))
      .sort(best((x) => x.score))[0];
    return { url: pick.url, reason: "sitemap", confidence: round2(Math.min(0.85, 0.3 + 0.55 * pick.score)) };
  } catch {
    return null;
  }
}
