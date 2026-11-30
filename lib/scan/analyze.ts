import { findLastAlive } from "../archive/last-alive";
import { fetchSnapshotHtml, findSnapshot, type Snapshot } from "../archive/wayback";
import { classify, NEEDS_RESURRECTION, type Evidence } from "../classify/classify";
import { cosineSimilarity, lengthRatio, parseHtml } from "../classify/html";
import { detectEpitaph, detectParked, looksLikeNotFound, movedOffsite, redirectedToRoot } from "../classify/signals";
import { confirmViaDoh } from "../domain/doh";
import { lookupRdap } from "../domain/rdap";
import { NXDOMAIN_CODES, TRANSIENT_DNS } from "../fetch/guard";
import { probeLink, type LinkProbe, type SafeFetchOptions } from "../fetch/http";
import { HostLimiter, Semaphore } from "../fetch/limiter";
import { isArchiveUrl } from "../util/url";
import type { LinkResult, Target } from "./types";

const DEAD_CLASSES = new Set(["tombstone", "ghost", "zombie"]);
type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;
type ProbePage = { status: number; title: string; text: string } | null;

/** Shared per-scan state: limiters, budgets and per-directory soft-404 probe cache. */
export class ScanContext {
  readonly limiter = new HostLimiter(8, 24);
  readonly wayback = new Semaphore(4);
  readonly rdap = new Semaphore(3);
  readonly probes = new Map<string, Promise<ProbePage>>();
  driftBudget = 40;
  lastAliveBudget = 40;
  probeBudget = 60;
  constructor(
    readonly deps: Deps = {},
    readonly signal?: AbortSignal,
  ) {}
}

/** Retries for 429/503 (rate limited / overloaded), so busy hosts like github.com aren't left "restless". */
export const MAX_RATE_RETRIES = 2;

/** Exponential backoff with jitter; honours Retry-After up to 8 s. */
export function backoffMs(attempt: number, retryAfterS?: number, jitter = Math.random()): number {
  const base = retryAfterS !== undefined ? retryAfterS * 1000 : 1500 * 2 ** attempt;
  return Math.min(8000, base) + Math.round(jitter * 400);
}

/** The directory a page lives in, so one made-up sibling stands for every page there. */
function directoryKey(url: URL): string {
  return `${url.origin}${url.pathname.replace(/[^/]*$/, "")}`;
}

/** A deep link has a path or a query; a bare host does not. */
function isDeep(url: URL): boolean {
  return url.pathname.replace(/\/+$/, "").length > 0 || url.search.length > 1;
}

/** Ask for a page that cannot exist next to this one. At most `probeBudget` directories per scan. */
function softProbe(ctx: ScanContext, target: URL): Promise<ProbePage> | null {
  const key = directoryKey(target);
  const cached = ctx.probes.get(key);
  if (cached) return cached;
  if (ctx.probeBudget <= 0) return null;
  ctx.probeBudget--;
  const probeUrl = new URL(`lychgate-${Math.random().toString(36).slice(2, 10)}-not-a-real-page`, key).href;
  const pending = ctx.limiter.run(probeUrl, async (): Promise<ProbePage> => {
    const r = await probeLink(probeUrl, { ...ctx.deps, wantBody: true, signal: ctx.signal });
    if (r.error || r.status === undefined) return null;
    const page = r.body ? parseHtml(r.body) : { title: "", text: "" };
    return { status: r.status, title: page.title, text: page.text };
  });
  ctx.probes.set(key, pending);
  return pending;
}

async function probeWithBackoff(url: string, ctx: ScanContext): Promise<LinkProbe> {
  for (let attempt = 0; ; attempt++) {
    const r = await ctx.limiter.run(url, () => probeLink(url, { ...ctx.deps, wantBody: true, signal: ctx.signal }), ctx.signal);
    const busy = r.status === 429 || r.status === 503;
    if (!busy || attempt >= MAX_RATE_RETRIES || ctx.signal?.aborted) return r;
    ctx.limiter.cool(url, backoffMs(attempt, r.retryAfter));
  }
}

/**
 * The platform resolver can answer EBUSY/EAI_AGAIN for names that do not exist. Ask DNS-over-HTTPS
 * for a second opinion, and use it only to confirm NXDOMAIN (never to choose an address).
 */
async function confirmDnsFailure(probe: LinkProbe, host: string, ctx: ScanContext): Promise<void> {
  if (probe.error?.kind !== "dns" || !TRANSIENT_DNS.has(probe.error.code ?? "") || ctx.signal?.aborted) return;
  const second = await ctx.rdap.run(() => confirmViaDoh(host, ctx.deps));
  if (second === "nxdomain") {
    probe.error = { kind: "dns", code: "ENOTFOUND", message: `Domain does not resolve (confirmed over DNS-over-HTTPS after ${probe.error.code})` };
  }
}

export async function analyzeTarget(target: Target, ctx: ScanContext): Promise<LinkResult> {
  const startedAt = Date.now();
  const url = new URL(target.url);
  const citeDate = target.citeDate ? new Date(target.citeDate) : null;
  const aborted = () => !!ctx.signal?.aborted;

  const probe = await probeWithBackoff(target.url, ctx);
  await confirmDnsFailure(probe, url.hostname, ctx);

  const archived = isArchiveUrl(target.url);
  const ev: Evidence = {
    archived,
    status: probe.status,
    error: probe.error,
    finalUrl: probe.finalUrl,
    redirectCount: probe.redirects.length,
    citeDate: target.citeDate,
  };

  // What the page says. A short farewell is judged on any URL, homepages included.
  let liveText = "";
  if (probe.body) {
    const page = parseHtml(probe.body);
    ev.title = page.title || undefined;
    liveText = page.text;
    if (probe.ok) ev.notFoundText = looksLikeNotFound(page.title, page.text);
    if (probe.ok && !archived) {
      const epitaph = detectEpitaph(page.title, page.text);
      if (epitaph) ev.epitaph = epitaph;
    }
  }

  // Archived copies are frozen: their old "for sale" banners or home redirects say nothing about today.
  if (!archived) {
    if (probe.ok || probe.body) {
      const parked = detectParked({ html: probe.body, finalUrl: probe.finalUrl, redirectUrls: probe.redirects.map((r) => r.to) });
      if (parked) ev.parked = parked;
    }
    if (probe.ok) {
      ev.redirectedToRoot = redirectedToRoot(target.url, probe.finalUrl);
      if (probe.redirects.length) ev.movedOffsite = movedOffsite(target.url, probe.finalUrl) ?? undefined;
    }
  }

  // Soft-404 probe: does a made-up sibling URL look the same?
  const canProbe = probe.ok && probe.body && !archived && !ev.parked && !ev.notFoundText && !ev.epitaph && !ev.redirectedToRoot && isDeep(url) && !aborted();
  if (canProbe) {
    const sibling = await softProbe(ctx, url)?.catch(() => null);
    if (sibling) {
      ev.softProbe = {
        status: sibling.status,
        similarity: cosineSimilarity(liveText, sibling.text),
        lengthRatio: lengthRatio(liveText.length, sibling.text.length),
        titleMatch: !!ev.title && ev.title === sibling.title,
        liveTextLength: liveText.length,
      };
    }
  }

  // RDAP: takeover check when we know the cite date, or when DNS says the domain is gone.
  const dnsGone = probe.error?.kind === "dns" && NXDOMAIN_CODES.has(probe.error.code ?? "");
  if ((citeDate || dnsGone) && !aborted() && probe.error?.kind !== "ssrf") {
    const r = await ctx.rdap.run(() => lookupRdap(url.hostname, ctx.deps));
    ev.rdap = { status: r.status, registered: r.registered };
  }

  // Drift: compare live text with the snapshot from (just before) the cite date. Home pages are expected to change.
  let snapshot: Snapshot | null = null;
  let beforeCite = !!citeDate;
  const looksGone = ev.notFoundText || ev.redirectedToRoot || ev.parked;
  if (probe.ok && probe.body && citeDate && !archived && isDeep(url) && !looksGone && ctx.driftBudget > 0 && !aborted()) {
    ctx.driftBudget--;
    snapshot = (await ctx.wayback.run(() => findSnapshot(target.url, citeDate, ctx.deps))).snapshot;
    if (snapshot) {
      const found = snapshot;
      const pastHtml = await ctx.wayback.run(() => fetchSnapshotHtml(found, ctx.deps)).catch(() => null);
      if (pastHtml) {
        const then = parseHtml(pastHtml).text;
        if (then.length > 200 && liveText.length > 0) ev.drift = { similarity: cosineSimilarity(then, liveText), snapshotTimestamp: found.timestamp };
      }
    }
  }

  const verdict = classify(ev);

  // A way back for anything dead, drifted or hijacked. Dead links get the newest capture that is not a farewell notice;
  // drifted links (and dead ones past the budget) get the capture nearest before the cite date, else the latest.
  let onlyEpitaphs = false;
  if (NEEDS_RESURRECTION.has(verdict.cls) && !snapshot && !aborted()) {
    if (DEAD_CLASSES.has(verdict.cls) && ctx.lastAliveBudget > 0) {
      ctx.lastAliveBudget--;
      const alive = await ctx.wayback.run(() => findLastAlive(target.url, citeDate, ctx.deps));
      snapshot = alive.snapshot;
      beforeCite = alive.beforeCite;
      onlyEpitaphs = alive.onlyEpitaphs;
    } else {
      snapshot = (await ctx.wayback.run(() => findSnapshot(target.url, citeDate, ctx.deps))).snapshot;
      if (!snapshot && citeDate) {
        snapshot = (await ctx.wayback.run(() => findSnapshot(target.url, null, ctx.deps))).snapshot;
        beforeCite = false;
      }
    }
  }

  return {
    url: target.url,
    cls: verdict.cls,
    confidence: verdict.confidence,
    reasons: verdict.reasons,
    status: probe.status,
    finalUrl: probe.finalUrl,
    redirects: probe.redirects,
    title: ev.title,
    citeDate: target.citeDate,
    citeSource: target.citeSource,
    occurrences: target.occurrences,
    onlyEpitaphs: onlyEpitaphs && !snapshot ? true : undefined,
    snapshot: snapshot ? { timestamp: snapshot.timestamp, url: snapshot.url, beforeCite: beforeCite && !!citeDate } : undefined,
    drift: ev.drift?.similarity,
    epitaph: verdict.cls === "ghost" ? ev.epitaph : undefined,
    rdapRegistered: ev.rdap?.registered,
    ms: Date.now() - startedAt,
  };
}
