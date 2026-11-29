import { safeFetch, type SafeFetchOptions } from "../fetch/http";
import { TtlCache } from "../util/cache";

type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;

export type RepoRef = { owner: string; repo: string; ref?: string; path?: string };
export type CommitInfo = { sha: string; date: string };

const NAME_CHARS = "A-Za-z0-9_.-";
const NAME = new RegExp(`^[${NAME_CHARS}]{1,100}$`);
const SHORTHAND = new RegExp(`^[${NAME_CHARS}]+/[${NAME_CHARS}]+(/.*)?$`);
const GITHUB_HOST = /^(www\.)?github\.com$/i;
const GITHUB_PREFIX = /^(www\.)?github\.com\//i;

const isDots = (s: string) => s === "." || s === "..";

/** GitHub owner/repo name rule, shared with `lib/fix/plan.ts`. */
export function isRepoName(s: string): boolean {
  return NAME.test(s) && !isDots(s);
}

/** Accepts `owner/repo`, `https://github.com/owner/repo`, `.../tree/<ref>/<path>`, `.../blob/<ref>/<file>`. */
export function parseRepoInput(input: string): RepoRef | null {
  let text = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  if (GITHUB_PREFIX.test(text)) text = `https://${text}`;
  else if (SHORTHAND.test(text)) text = `https://github.com/${text}`;

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (!GITHUB_HOST.test(url.hostname)) return null;

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length < 2) return null;
  const [owner, repo, kind, ref, ...rest] = segments;
  if (!NAME.test(owner) || !NAME.test(repo) || isDots(repo)) return null;
  if ((kind === "tree" || kind === "blob") && ref) {
    return { owner, repo, ref, path: rest.length ? rest.join("/") : undefined };
  }
  return { owner, repo };
}

export const MAX_MD_FILES = 20;
const MARKDOWN = /\.(md|markdown|mdx)$/i;
const VENDORED = /(^|\/)(node_modules|vendor|\.git|dist|build|third_party|\.github\/ISSUE_TEMPLATE)\//i;

function rankScore(path: string): number {
  const parts = path.split("/");
  const base = parts[parts.length - 1].toLowerCase();
  let score = parts.length * 10;
  if (base.startsWith("readme")) score -= 100;
  if (/^docs?\//i.test(path)) score -= 20;
  if (/changelog|history|license|code_of_conduct/i.test(base)) score += 50;
  return score;
}

/** Rank Markdown paths: README first, then docs/, then shallow paths. */
export function rankMarkdownPaths(paths: string[], within?: string, limit: number = MAX_MD_FILES): string[] {
  const scope = within ? within.replace(/\/?$/, "/") : undefined;
  const kept = paths.filter((p) => MARKDOWN.test(p) && !VENDORED.test(p) && (!scope || p === within || p.startsWith(scope)));
  const scored = kept.map((p) => ({ p, s: rankScore(p) }));
  scored.sort((a, b) => a.s - b.s || a.p.localeCompare(b.p));
  return scored.slice(0, limit).map((x) => x.p);
}

export class RateLimitError extends Error {
  constructor(readonly resetAt: number) {
    super(`GitHub API rate limit reached${resetAt ? `; resets ${new Date(resetAt).toISOString()}` : ""}`);
    this.name = "RateLimitError";
  }
}

export class NotFoundError extends Error {
  constructor(path: string) {
    super(`Not found on GitHub (${path.split("?")[0]}). Is the repo public?`);
    this.name = "NotFoundError";
  }
}

type TreeAnswer = { tree: Array<{ path: string; type: string }>; truncated: boolean };
type CommitAnswer = Array<{ sha: string; commit: { committer?: { date?: string }; author?: { date?: string } } }>;

/** GitHub REST client: unauthenticated by default, tracks rate limit headers. */
export class GitHubClient {
  remaining = Number.POSITIVE_INFINITY;
  resetAt = 0;
  calls = 0;

  constructor(
    private deps: Deps = {},
    private token = process.env.GITHUB_TOKEN,
    /** keep this many API calls in reserve; below it we skip optional calls */
    readonly reserve = 3,
  ) {}

  canAfford(n = 1) {
    return this.remaining - n >= this.reserve || (this.resetAt && Date.now() > this.resetAt);
  }

  private noteLimits(headers: Headers) {
    const remaining = headers.get("x-ratelimit-remaining");
    const reset = headers.get("x-ratelimit-reset");
    if (remaining !== null) this.remaining = Number(remaining);
    if (reset !== null) this.resetAt = Number(reset) * 1000;
  }

  private async api<T>(path: string): Promise<T> {
    const headers: Record<string, string> = { "x-github-api-version": "2022-11-28" };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    const res = await safeFetch(`https://api.github.com${path}`, {
      ...this.deps,
      readBody: true,
      timeoutMs: 10_000,
      accept: "application/vnd.github+json",
      headers,
      maxBytes: 4 * 1024 * 1024,
    });
    this.calls++;
    this.noteLimits(res.headers);
    const limited = res.status === 429 || (res.status === 403 && this.remaining === 0);
    if (limited) throw new RateLimitError(this.resetAt);
    if (res.status === 404) throw new NotFoundError(path);
    if (res.status !== 200) throw new Error(`GitHub API HTTP ${res.status} for ${path}`);
    return JSON.parse(res.body ?? "null") as T;
  }

  /**
   * Canonical `full_name` of a repository. GitHub answers a renamed repo with a 301 to
   * `/repositories/{id}`, which the guarded fetch follows, so this is how a rename shows up.
   */
  async repo(owner: string, repo: string): Promise<{ fullName: string }> {
    const info = await this.api<{ full_name?: unknown }>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
    const name = info?.full_name;
    if (typeof name !== "string" || !name.includes("/")) throw new Error(`GitHub API gave no full_name for ${owner}/${repo}`);
    return { fullName: name };
  }

  async listMarkdown(r: RepoRef): Promise<{ ref: string; paths: string[]; truncated: boolean }> {
    const ref = r.ref ?? "HEAD";
    const answer = await this.api<TreeAnswer>(`/repos/${r.owner}/${r.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
    const blobs = answer.tree.filter((t) => t.type === "blob").map((t) => t.path);
    return { ref, paths: rankMarkdownPaths(blobs, r.path), truncated: answer.truncated };
  }

  async fileCommits(r: RepoRef, ref: string, path: string): Promise<CommitInfo[]> {
    const query = new URLSearchParams({ path, per_page: "100" });
    if (ref !== "HEAD") query.set("sha", ref);
    const list = await this.api<CommitAnswer>(`/repos/${r.owner}/${r.repo}/commits?${query}`);
    const infos = list.map((c) => ({ sha: c.sha, date: c.commit.author?.date ?? c.commit.committer?.date ?? "" }));
    return infos.filter((c) => c.date);
  }
}

const rawCache = new TtlCache<Promise<string | null>>(3600_000, 500);

/** raw.githubusercontent.com is not counted against the REST API quota. */
export function fetchRaw(r: RepoRef, ref: string, path: string, deps: Deps = {}): Promise<string | null> {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const url = `https://raw.githubusercontent.com/${r.owner}/${r.repo}/${encodeURIComponent(ref)}/${encodedPath}`;
  return rawCache.wrap(url, async () => {
    const res = await safeFetch(url, { ...deps, readBody: true, timeoutMs: 10_000, accept: "text/plain", maxBytes: 1024 * 1024 });
    if (res.status === 404) return null;
    if (res.status !== 200) throw new Error(`raw HTTP ${res.status} for ${path}`);
    return res.body ?? "";
  });
}

type CiteDate = { date: string; exact: boolean; sha: string };

/**
 * Git-history cite date for each URL ("when was this link added?"), unauthenticated.
 * Commits are newest first. A URL present at the newest commit is binary-searched back
 * through the file's history, reading the file at each commit SHA. A link that was removed
 * and added again reports the most recent addition. If the URL is in the oldest listed
 * commit, that commit's date is an upper bound (`exact: false`).
 */
export async function citeDatesFromHistory(
  urls: string[],
  commits: CommitInfo[],
  contentAt: (sha: string) => Promise<string | null>,
): Promise<Map<string, CiteDate>> {
  const found = new Map<string, CiteDate>();
  if (!commits.length) return found;

  const reads = new Map<string, Promise<string | null>>();
  const read = (i: number) => {
    const sha = commits[i].sha;
    let p = reads.get(sha);
    if (!p) {
      p = contentAt(sha).catch(() => null);
      reads.set(sha, p);
    }
    return p;
  };
  const holds = (text: string | null, url: string) => text !== null && text.includes(url);

  for (const url of urls) {
    const newest = await read(0);
    if (newest !== null && !newest.includes(url)) continue;
    // present at `present`, absent at `absent` (commits.length means "before history")
    let present = 0;
    let absent = commits.length;
    while (absent - present > 1) {
      const mid = (present + absent) >> 1;
      if (holds(await read(mid), url)) present = mid;
      else absent = mid;
    }
    found.set(url, { date: commits[present].date, exact: absent < commits.length || commits.length < 100, sha: commits[present].sha });
  }
  return found;
}
