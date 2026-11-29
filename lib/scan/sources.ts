import { parseHtml } from "../classify/html";
import { extractMarkdownLinks } from "../extract/markdown";
import { classifyError, safeFetch, type SafeFetchOptions } from "../fetch/http";
import { citeDatesFromHistory, fetchRaw, GitHubClient, parseRepoInput, RateLimitError } from "../github/repo";
import { canonicalUrl } from "../util/url";
import { MAX_LINKS, type Doc, type DocDates, type Target } from "./types";

type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;
export type Collected = { source: string; targets: Target[]; found: number; capped: boolean; docs: Doc[]; warnings: string[] };

const DAY_MS = 86_400_000;
const EARLIEST_CITE = Date.parse("1991-01-01");

/** An ISO date between 1991 and tomorrow, or undefined. */
function validDate(s?: string): string | undefined {
  if (!s) return undefined;
  const ms = Date.parse(s);
  if (Number.isNaN(ms) || ms > Date.now() + DAY_MS || ms < EARLIEST_CITE) return undefined;
  return new Date(ms).toISOString();
}

function finish(targets: Map<string, Target>, source: string, docs: Doc[], warnings: string[]): Collected {
  const all = [...targets.values()];
  const capped = all.length > MAX_LINKS;
  if (capped) warnings.push(`Found ${all.length} unique links; checking the first ${MAX_LINKS}.`);
  return { source, targets: all.slice(0, MAX_LINKS), found: all.length, capped, docs, warnings };
}

function targetFor(map: Map<string, Target>, url: string, fresh: () => Target): Target {
  let t = map.get(url);
  if (!t) {
    t = fresh();
    map.set(url, t);
  }
  return t;
}

/** Pasted Markdown or a plain list of URLs. */
export function collectMarkdown(text: string, citeDate?: string): Collected {
  const cite = validDate(citeDate);
  const targets = new Map<string, Target>();
  for (const link of extractMarkdownLinks(text)) {
    const t = targetFor(targets, link.canonical, () => ({ url: link.canonical, occurrences: [], citeDate: cite, citeSource: cite ? "user" : "none" }));
    t.occurrences.push({ doc: "pasted.md", line: link.line });
  }
  return finish(targets, "Pasted Markdown", [{ path: "pasted.md", content: text }], []);
}

/** Files read from a local workspace (the Action): links per document, cite dates from local git. */
export function collectDocs(docs: Doc[], dates: DocDates = {}, source = "workspace"): Collected {
  const targets = new Map<string, Target>();
  for (const doc of docs) {
    const datesByRaw = dates[doc.path] ?? {};
    for (const link of extractMarkdownLinks(doc.content)) {
      const t = targetFor(targets, link.canonical, () => ({ url: link.canonical, occurrences: [], citeSource: "none" }));
      t.occurrences.push({ doc: doc.path, line: link.line });
      const dated = datesByRaw[link.raw];
      const when = dated ? validDate(dated.date) : undefined;
      if (dated && when && (!t.citeDate || when < t.citeDate)) {
        t.citeDate = when;
        t.citeSource = "git";
        t.citeExact = dated.exact;
      }
    }
  }
  return finish(targets, source, docs, []);
}

const MAX_MARKDOWN_BYTES = 3 * 1024 * 1024;

/** Public GitHub repo: README + Markdown files, cite dates from git history. */
export async function collectGitHub(repoInput: string, deps: Deps = {}, onStatus?: (m: string) => void): Promise<Collected> {
  const repo = parseRepoInput(repoInput);
  if (!repo) throw new Error("That doesn't look like a public GitHub repo (try owner/repo or https://github.com/owner/repo).");

  const gh = new GitHubClient(deps);
  const warnings: string[] = [];
  onStatus?.(`Reading ${repo.owner}/${repo.repo} file tree…`);
  const { ref, paths, truncated } = await gh.listMarkdown(repo);
  if (truncated) warnings.push("The repo tree was truncated by GitHub; some Markdown files may be missing.");
  if (!paths.length) throw new Error("No Markdown files found in that repo.");

  const docs: Doc[] = [];
  const targets = new Map<string, Target>();
  let historyOk = true;
  let bytes = 0;

  for (const path of paths) {
    const content = await fetchRaw(repo, ref, path, deps).catch(() => null);
    if (content === null) continue;
    bytes += content.length;
    if (bytes > MAX_MARKDOWN_BYTES) {
      warnings.push("Stopped reading files after 3 MB of Markdown.");
      break;
    }
    docs.push({ path, content });
    const links = extractMarkdownLinks(content);
    if (!links.length) continue;

    let dates = new Map<string, { date: string; exact: boolean }>();
    if (historyOk && gh.canAfford(1)) {
      try {
        onStatus?.(`Reading git history of ${path}…`);
        const commits = await gh.fileCommits(repo, ref, path);
        const raws = [...new Set(links.map((l) => l.raw))];
        dates = await citeDatesFromHistory(raws, commits, (sha) => fetchRaw(repo, sha, path, deps));
      } catch (err) {
        historyOk = false;
        warnings.push(
          err instanceof RateLimitError
            ? `${err.message}. Cite dates are unknown for the rest of the files, so drift checks are skipped for them.`
            : `Couldn't read git history (${(err as Error).message}); drift checks skipped where dates are missing.`,
        );
      }
    } else if (historyOk) {
      historyOk = false;
      warnings.push("Saving the last GitHub API calls: cite dates unavailable for some files.");
    }

    for (const link of links) {
      const t = targetFor(targets, link.canonical, () => ({ url: link.canonical, occurrences: [], citeSource: "none" }));
      t.occurrences.push({ doc: path, line: link.line });
      const dated = dates.get(link.raw);
      if (dated && (!t.citeDate || dated.date < t.citeDate)) {
        t.citeDate = new Date(dated.date).toISOString();
        t.citeSource = "git";
        t.citeExact = dated.exact;
      }
    }
  }
  return finish(targets, `github.com/${repo.owner}/${repo.repo}`, docs, warnings);
}

const LOC = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;

export function parseSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  const locs = [...xml.matchAll(LOC)].map((m) => m[1].replace(/&amp;/g, "&"));
  return isIndex ? { pages: [], sitemaps: locs } : { pages: locs, sitemaps: [] };
}

const MAX_SITEMAP_PAGES = 12;

type PageFailure = { page: string; kind: string; reason: string };
type PageText = { body: string; finalUrl: string };

async function getText(url: string, deps: Deps, onFail?: (f: PageFailure) => void): Promise<PageText | null> {
  const res = await safeFetch(url, { ...deps, readBody: true, maxBytes: 2 * 1024 * 1024 });
  if (res.status !== 200) {
    onFail?.({ page: url, kind: "http", reason: `HTTP ${res.status}` });
    return null;
  }
  return { body: res.body ?? "", finalUrl: res.finalUrl };
}

export const REFUSED_MESSAGE = "Lychgate won't fetch private or internal addresses, so it never opened that page.";

/** Pages to read: the sitemap's first 12 (through the first child of an index), plus the start page. */
async function sitemapPages(start: string, viaSitemap: boolean, isXml: boolean, deps: Deps, warnings: string[], onStatus?: (m: string) => void): Promise<string[]> {
  if (!isXml && !viaSitemap) return [];
  const sitemapUrl = isXml ? start : new URL("/sitemap.xml", start).href;
  onStatus?.(`Reading sitemap ${sitemapUrl}…`);
  const sitemap = await getText(sitemapUrl, deps).catch(() => null);
  if (!sitemap) {
    warnings.push("No readable sitemap.xml; scanning just this page.");
    return [];
  }
  let parsed = parseSitemap(sitemap.body);
  if (parsed.sitemaps.length) {
    const child = await getText(parsed.sitemaps[0], deps).catch(() => null);
    parsed = child ? parseSitemap(child.body) : { pages: [], sitemaps: [] };
  }
  if (parsed.pages.length > MAX_SITEMAP_PAGES) {
    warnings.push(`Sitemap lists ${parsed.pages.length} pages; reading links from the first ${MAX_SITEMAP_PAGES}.`);
  }
  return parsed.pages.filter((p) => canonicalUrl(p)).slice(0, MAX_SITEMAP_PAGES);
}

/** A website page (its links), or a sitemap (links on up to 12 of its pages). */
export async function collectSite(input: string, opts: { sitemap?: boolean; citeDate?: string } = {}, deps: Deps = {}, onStatus?: (m: string) => void): Promise<Collected> {
  const trimmed = input.trim();
  const start = canonicalUrl(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  if (!start) throw new Error("Enter a full website URL, like https://example.com/page");

  const cite = validDate(opts.citeDate);
  const warnings: string[] = [];
  const isXml = /\.xml(\?|$)/i.test(new URL(start).pathname);
  const pages = await sitemapPages(start, !!opts.sitemap, isXml, deps, warnings, onStatus);
  if (!isXml && !pages.includes(start)) pages.unshift(start);
  if (!pages.length) throw new Error("Couldn't read any pages from that sitemap.");

  const targets = new Map<string, Target>();
  const failures: PageFailure[] = [];
  let pagesRead = 0;

  for (const page of pages) {
    onStatus?.(`Reading links on ${page}…`);
    let got: PageText | null;
    try {
      got = await getText(page, deps, (f) => failures.push(f));
    } catch (err) {
      const c = classifyError(err);
      failures.push({ page, kind: c.kind, reason: c.message });
      warnings.push(`Couldn't read ${page}: ${(err as Error).message}`);
      continue;
    }
    if (!got) {
      warnings.push(`Couldn't read ${page} (non-200).`);
      continue;
    }
    pagesRead++;
    for (const href of parseHtml(got.body, got.finalUrl).links) {
      const url = canonicalUrl(href);
      if (!url) continue;
      const t = targetFor(targets, url, () => ({ url, occurrences: [], citeDate: cite, citeSource: cite ? "user" : "none" }));
      if (!t.occurrences.some((o) => o.doc === page)) t.occurrences.push({ doc: page, line: 0 });
    }
  }

  if (!pagesRead && failures.length) {
    if (failures.every((f) => f.kind === "ssrf")) throw new Error(REFUSED_MESSAGE);
    throw new Error(`Lychgate couldn't read that page (${failures[0].reason}).`);
  }
  if (!targets.size) throw new Error("No links found on that page.");
  return finish(targets, new URL(start).hostname, [], warnings);
}
