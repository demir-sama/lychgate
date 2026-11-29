import { findSnapshot, fetchSnapshotHtml, type Snapshot } from "../archive/wayback";
import { classify, NEEDS_RESURRECTION, type Evidence } from "../classify/classify";
import { cosineSimilarity, lengthRatio, parseHtml } from "../classify/html";
import { detectEpitaph, detectParked, looksLikeNotFound, movedOffsite, redirectedToRoot } from "../classify/signals";
import { lookupRdap } from "../domain/rdap";
import { HostLimiter, Semaphore } from "../fetch/limiter";
import { NXDOMAIN_CODES, TRANSIENT_DNS } from "../fetch/guard";
import { confirmViaDoh } from "../domain/doh";
import { probeLink, type LinkProbe, type SafeFetchOptions } from "../fetch/http";
import { isArchiveUrl } from "../util/url";
import type { LinkResult, Target } from "./types";

type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;

/** Shared per-scan state: limiters, budgets and per-directory soft-404 probe cache. */
export class ScanContext {
  readonly limiter = new HostLimiter(8, 24);
  readonly wayback = new Semaphore(4);
  readonly rdap = new Semaphore(3);
  readonly probes = new Map<string, Promise<{ status: number; title: string; text: string } | null>>();
  driftBudget = 40;
  probeBudget = 60;
  constructor(
    readonly deps: Deps = {},
    readonly signal?: AbortSignal,
  ) {}
}

function probeDirKey(url: URL) {
  const dir = url.pathname.replace(/[^/]*$/, "");
  return `${url.origin}${dir}`;
}

async function softProbe(ctx: ScanContext, target: URL) {
  const key = probeDirKey(target);
  let p = ctx.probes.get(key);
  if (!p) {
    if (ctx.probeBudget <= 0) return null;
    ctx.probeBudget--;
    const rand = Math.random().toString(36).slice(2, 10);
    const probeUrl = new URL(`lychgate-${rand}-not-a-real-page`, key).href;
    p = ctx.limiter.run(probeUrl, async () => {
      const r = await probeLink(probeUrl, { ...ctx.deps, wantBody: true, signal: ctx.signal });
      if (r.error || r.status === undefined) return null;
      const info = r.body ? parseHtml(r.body) : { title: "", text: "" };
      return { status: r.status, title: info.title, text: info.text };
    });
    ctx.probes.set(key, p);
  }
  return p;
}

/** Retries for 429/503 (rate limited / overloaded), so busy hosts like github.com aren't left "restless". */
export const MAX_RATE_RETRIES = 2;

/** Exponential backoff with jitter; honours Retry-After up to 8 s. */
export function backoffMs(attempt: number, retryAfterS?: number, jitter = Math.random()): number {
  const base = retryAfterS !== undefined ? retryAfterS * 1000 : 1500 * 2 ** attempt;
  return Math.min(8000, base) + Math.round(jitter * 400);
}

async function probeWithBackoff(url: string, ctx: ScanContext): Promise<LinkProbe> {
  for (let attempt = 0; ; attempt++) {
    const r = await ctx.limiter.run(url, () => probeLink(url, { ...ctx.deps, wantBody: true, signal: ctx.signal }), ctx.signal);
    const limited = r.status === 429 || r.status === 503;
    if (!limited || attempt >= MAX_RATE_RETRIES || ctx.signal?.aborted) return r;
    ctx.limiter.cool(url, backoffMs(attempt, r.retryAfter));
  }
}

const isDeep = (u: URL) => u.pathname.replace(/\/+$/, "").length > 0 || u.search.length > 1;

export async function analyzeTarget(target: Target, ctx: ScanContext): Promise<LinkResult> {
  const t0 = Date.now();
  const url = new URL(target.url);
  const citeDate = target.citeDate ? new Date(target.citeDate) : null;
  const probe = await probeWithBackoff(target.url, ctx);
  // The platform resolver can answer EBUSY/EAI_AGAIN for names that don't exist. Ask DNS-over-HTTPS
  // for a second opinion, and only accept it to *confirm* NXDOMAIN (never to choose an IP).
  if (probe.error?.kind === "dns" && TRANSIENT_DNS.has(probe.error.code ?? "") && !ctx.signal?.aborted) {
    const second = await ctx.rdap.run(() => confirmViaDoh(url.hostname, ctx.deps));
    if (second === "nxdomain") {
      probe.error = { kind: "dns", code: "ENOTFOUND", message: `Domain does not resolve (confirmed over DNS-over-HTTPS after ${probe.error.code})` };
    }
  }
  const archived = isArchiveUrl(target.url);
  const ev: Evidence = {
    archived,
    status: probe.status,
    error: probe.error,
    finalUrl: probe.finalUrl,
    redirectCount: probe.redirects.length,
    citeDate: target.citeDate,
  };
  let liveText = "";
  if (probe.body) {
    const info = parseHtml(probe.body);
    ev.title = info.title || undefined;
    liveText = info.text;
    if (probe.ok) ev.notFoundText = looksLikeNotFound(info.title, info.text);
    // A short farewell page is judged on any URL, homepages included. Archived copies are frozen, so skipped.
    if (probe.ok && !archived) {
      const e = detectEpitaph(info.title, info.text);
      if (e) ev.epitaph = e;
    }
  }
  // Archived copies are frozen: their old "for sale" banners or home redirects say nothing about today.
  if ((probe.ok || probe.body) && !archived) {
    const parked = detectParked({ html: probe.body, finalUrl: probe.finalUrl, redirectUrls: probe.redirects.map((r) => r.to) });
    if (parked) ev.parked = parked;
  }
  if (probe.ok && !archived) ev.redirectedToRoot = redirectedToRoot(target.url, probe.finalUrl);
  if (probe.ok && !archived && probe.redirects.length) ev.movedOffsite = movedOffsite(target.url, probe.finalUrl) ?? undefined;

  // Soft-404 probe: does a made-up sibling URL look the same?
  if (probe.ok && probe.body && !archived && !ev.parked && !ev.notFoundText && !ev.epitaph && !ev.redirectedToRoot && isDeep(url) && !ctx.signal?.aborted) {
    const sp = await softProbe(ctx, url).catch(() => null);
    if (sp) {
      const liveLen = liveText.length;
      ev.softProbe = {
        status: sp.status,
        similarity: cosineSimilarity(liveText, sp.text),
        lengthRatio: lengthRatio(liveLen, sp.text.length),
        titleMatch: !!ev.title && ev.title === sp.title,
        liveTextLength: liveLen,
      };
    }
  }

  // RDAP: takeover check when we know the cite date, or when DNS says the domain is gone.
  const dnsDead = probe.error?.kind === "dns" && NXDOMAIN_CODES.has(probe.error.code ?? "");
  if ((citeDate || dnsDead) && !ctx.signal?.aborted && probe.error?.kind !== "ssrf") {
    const r = await ctx.rdap.run(() => lookupRdap(url.hostname, ctx.deps));
    ev.rdap = { status: r.status, registered: r.registered };
  }

  // Drift: compare live text with the snapshot from (just before) the cite date.
  let snapshot: Snapshot | null = null;
  let beforeCite = !!citeDate;
  const ghostish = ev.notFoundText || ev.redirectedToRoot || ev.parked;
  // Home pages are expected to change, so drift is only judged for deep links.
  if (probe.ok && probe.body && citeDate && !archived && isDeep(url) && !ghostish && ctx.driftBudget > 0 && !ctx.signal?.aborted) {
    ctx.driftBudget--;
    const found = await ctx.wayback.run(() => findSnapshot(target.url, citeDate, ctx.deps));
    snapshot = found.snapshot;
    if (snapshot) {
      const html = await ctx.wayback.run(() => fetchSnapshotHtml(snapshot!, ctx.deps)).catch(() => null);
      if (html) {
        const then = parseHtml(html).text;
        if (then.length > 200 && liveText.length > 0) ev.drift = { similarity: cosineSimilarity(then, liveText), snapshotTimestamp: snapshot.timestamp };
      }
    }
  }

  const verdict = classify(ev);

  // Resurrection candidate for anything dead / drifted / hijacked.
  if (NEEDS_RESURRECTION.has(verdict.cls) && !snapshot && !ctx.signal?.aborted) {
    const found = await ctx.wayback.run(() => findSnapshot(target.url, citeDate, ctx.deps));
    snapshot = found.snapshot;
    if (!snapshot && citeDate) {
      const latest = await ctx.wayback.run(() => findSnapshot(target.url, null, ctx.deps));
      snapshot = latest.snapshot;
      beforeCite = false;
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
    snapshot: snapshot ? { timestamp: snapshot.timestamp, url: snapshot.url, beforeCite: beforeCite && !!citeDate } : undefined,
    drift: ev.drift?.similarity,
    epitaph: verdict.cls === "ghost" ? ev.epitaph : undefined,
    rdapRegistered: ev.rdap?.registered,
    ms: Date.now() - t0,
  };
}
