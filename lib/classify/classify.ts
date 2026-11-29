import type { FetchErrorKind } from "../fetch/http";

/** DNS failure codes that mean the name has no address (kept in sync with guard.ts NXDOMAIN_CODES). */
const NXDOMAIN = new Set(["ENOTFOUND", "ENODATA", "EAI_NONAME", "ENONAME"]);

export const LINK_CLASSES = ["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"] as const;
export type LinkClass = (typeof LINK_CLASSES)[number];
/** Classes that mean "the cited content is gone". */
export const DEAD_CLASSES: ReadonlySet<LinkClass> = new Set(["tombstone", "ghost"]);
/** Classes that should be offered a resurrection. */
export const NEEDS_RESURRECTION: ReadonlySet<LinkClass> = new Set(["tombstone", "ghost", "zombie", "drifted"]);

export const THRESHOLDS = {
  /** snapshot-vs-live cosine at/above which the content "matches" the citation */
  contentMatch: 0.8,
  /** snapshot-vs-live cosine below which we call the page drifted */
  drift: 0.35,
  /** live-vs-random-path cosine at/above which the page is a soft-404 */
  softProbe: 0.9,
  /** length ratio needed alongside softProbe similarity */
  softProbeLength: 0.8,
  /** below this much visible text an identical probe is more likely an SPA shell or stub than a soft-404 */
  softProbeMinText: 400,
};

export type Evidence = {
  /** the link itself points at an archive (web.archive.org/web/…, archive.today, …) */
  archived?: boolean;
  status?: number;
  error?: { kind: FetchErrorKind; code?: string; message: string };
  finalUrl?: string;
  redirectCount?: number;
  title?: string;
  notFoundText?: boolean;
  redirectedToRoot?: boolean;
  /** the link forwards to a different host and path (see signals.movedOffsite) */
  movedOffsite?: { host: string };
  /** live page vs a made-up sibling URL; liveTextLength = visible text chars of the live page */
  softProbe?: { status: number; similarity: number; lengthRatio: number; titleMatch: boolean; liveTextLength?: number };
  parked?: { signature: string };
  rdap?: { status: "found" | "not_found" | "unknown"; registered?: string };
  citeDate?: string;
  drift?: { similarity: number; snapshotTimestamp: string };
  /** the one sentence on a short 2xx page announcing that the thing cited has ended (see signals.detectEpitaph) */
  epitaph?: string;
};

export type Verdict = { cls: LinkClass; confidence: number; reasons: string[] };

const DAY_MS = 24 * 3600 * 1000;
const round = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number) => Math.round(n * 100);
const verdict = (cls: LinkClass, confidence: number, ...reasons: string[]): Verdict => ({ cls, confidence, reasons });

/** True when the domain was registered more than a day after the link was cited. */
function registeredAfterCite(ev: Evidence): boolean {
  if (!ev.rdap?.registered || !ev.citeDate) return false;
  const registered = Date.parse(ev.rdap.registered);
  const cited = Date.parse(ev.citeDate);
  if (Number.isNaN(registered) || Number.isNaN(cited)) return false;
  return registered > cited + DAY_MS; // one-day grace for timezones
}

function fromError(error: NonNullable<Evidence["error"]>, rdap: Evidence["rdap"]): Verdict {
  const { kind, code } = error;
  if (kind === "dns" && NXDOMAIN.has(code ?? "")) {
    if (rdap?.status === "not_found") {
      return verdict("tombstone", 0.97, "The domain no longer resolves and is not registered (RDAP 404). Anyone could buy it — a takeover risk if left linked.");
    }
    return verdict("tombstone", 0.85, `Domain does not resolve (${code ?? "DNS failure"}).`);
  }
  return verdict("restless", 0.3, `Could not confirm: ${kind}${code ? ` (${code})` : ""}. It may be down temporarily or blocking bots.`);
}

/** Verdict for a response that is not 2xx, or null for 2xx. */
function fromStatus(status: number): Verdict | null {
  if (status === 404 || status === 410) {
    return verdict("tombstone", status === 410 ? 0.99 : 0.95, `HTTP ${status} ${status === 410 ? "Gone" : "Not Found"}.`);
  }
  if (status === 429) {
    return verdict("restless", 0.3, "HTTP 429: the site is rate-limiting link checkers right now (we backed off and retried). Unconfirmed, not dead; re-scan later.");
  }
  if (status === 401 || status === 403 || status === 999 || status >= 500 || status === 0) {
    return verdict("restless", 0.3, `HTTP ${status || "no status"}: the server refused or failed. Often bot-blocking or a temporary outage, so we don't call it dead.`);
  }
  if (status >= 400) return verdict("restless", 0.4, `HTTP ${status}: unusual client error; needs a human look.`);
  if (status >= 300) return verdict("restless", 0.3, `HTTP ${status} without a usable redirect.`);
  return null;
}

/**
 * Pure decision function: evidence in, verdict out. All network work happens
 * before this, so it is exhaustively unit/property testable.
 */
export function classify(ev: Evidence): Verdict {
  if (ev.error?.kind === "ssrf") return verdict("sealed", 1, `Refused to fetch: ${ev.error.message}`);

  const status = ev.status ?? 0;
  if (ev.archived && !ev.error && status >= 200 && status < 300 && !ev.notFoundText) {
    return verdict("living", 0.9, "Already points at an archived copy, which is frozen in time. Nothing to resurrect.");
  }
  if (ev.parked) {
    return verdict("zombie", 0.9, `Parked / for-sale page signature (${ev.parked.signature}). Someone else controls this domain now — do not send readers there.`);
  }
  if (registeredAfterCite(ev)) {
    return verdict(
      "zombie",
      0.8,
      `Domain registered ${ev.rdap!.registered!.slice(0, 10)}, after the link was cited (${ev.citeDate!.slice(0, 10)}). It was likely dropped and re-registered by a new owner.`,
    );
  }
  if (ev.error) return fromError(ev.error, ev.rdap);

  const failed = fromStatus(status);
  if (failed) return failed;

  // 2xx from here on.
  const drift = ev.drift;
  if (drift && drift.similarity >= THRESHOLDS.contentMatch) {
    return verdict("living", round(Math.min(0.99, 0.7 + drift.similarity * 0.3)), `Live, and ${pct(drift.similarity)}% similar to the snapshot from when it was cited.`);
  }

  const probe = ev.softProbe;
  const probeLooksSame =
    !!probe && probe.status >= 200 && probe.status < 300 && probe.similarity >= THRESHOLDS.softProbe && probe.lengthRatio >= THRESHOLDS.softProbeLength;
  const thinPage = (probe?.liveTextLength ?? Number.POSITIVE_INFINITY) < THRESHOLDS.softProbeMinText;
  if (probeLooksSame && thinPage && !ev.notFoundText && !ev.redirectedToRoot && !ev.epitaph) {
    return verdict("restless", 0.35, "Every URL on this site returns the same nearly-empty page (likely a JavaScript app shell), so we can't tell from the server whether this page still exists.");
  }

  const ghost: Array<[number, string]> = [];
  if (ev.epitaph) {
    const quote = ev.epitaph.length > 160 ? `${ev.epitaph.slice(0, 160)}…` : ev.epitaph;
    ghost.push([0.85, `Returns 200, but the page is an epitaph: "${quote}"`]);
  }
  if (probe && probeLooksSame && !thinPage) {
    ghost.push([
      0.8,
      `Looks the same as a made-up URL on the same site (${pct(probe.similarity)}% similar${probe.titleMatch ? ", same title" : ""}), so the server answers 200 for pages that don't exist.`,
    ]);
  }
  if (ev.notFoundText) ghost.push([0.75, `Returns 200 but the page says it is missing${ev.title ? ` ("${ev.title.slice(0, 80)}")` : ""}.`]);
  if (ev.redirectedToRoot) ghost.push([0.65, "A deep link now redirects to the site's home page."]);
  if (ghost.length > 0) {
    ghost.sort((a, b) => b[0] - a[0]);
    return { cls: "ghost", confidence: round(Math.min(0.95, ghost[0][0] + 0.08 * (ghost.length - 1))), reasons: ghost.map((g) => g[1]) };
  }

  if (drift && drift.similarity < THRESHOLDS.drift) {
    const confidence = 0.5 + (THRESHOLDS.drift - drift.similarity) / THRESHOLDS.drift / 2;
    return verdict(
      "drifted",
      round(Math.min(0.9, confidence)),
      `Live, but only ${pct(drift.similarity)}% similar to the snapshot from ${fmtTs(drift.snapshotTimestamp)}, near when it was cited. The page may no longer say what you cited.`,
    );
  }

  const redirects = ev.redirectCount ?? 1;
  if (ev.movedOffsite) {
    return verdict(
      "drifted",
      0.6,
      `Now forwards to a different site (${ev.movedOffsite.host}${ev.finalUrl ? `: ${ev.finalUrl.slice(0, 120)}` : ""}). Whatever you cited no longer lives at this address.`,
      `HTTP ${status} after ${redirects} redirect${redirects > 1 ? "s" : ""}.`,
    );
  }

  const reasons = [`HTTP ${status}${ev.redirectCount ? ` after ${ev.redirectCount} redirect${ev.redirectCount > 1 ? "s" : ""}` : ""}.`];
  if (drift) reasons.push(`${pct(drift.similarity)}% similar to the snapshot from when it was cited (some change, not enough to call it drifted).`);
  return { cls: "living", confidence: drift ? 0.7 : 0.8, reasons };
}

export function fmtTs(ts: string): string {
  if (!/^\d{8}/.test(ts)) return ts;
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
}
