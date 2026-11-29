/**
 * Fetches the raw archived page of one snapshot (R1). The only upstream host is web.archive.org.
 * `safeFetch` keeps the SSRF guard in front of every hop; the transport wrapper below adds the host allowlist.
 */
import type { Resolver } from "../fetch/guard";
import { FetchFailure, safeFetch, type Transport, defaultTransport } from "../fetch/http";
import { isArchiveUrl } from "../util/url";
import { ARCHIVE_HOST, LIMITS } from "./sanitize";

export const MIRROR_MAX_BYTES = 1_048_576;
export const MIRROR_TIMEOUT_MS = 5_000;
export const MIRROR_MAX_REDIRECTS = 3;

export type FetchReason = "invalid" | "no-snapshot" | "not-html" | "refused" | "unavailable" | "archive-busy" | "timeout" | "redirect-stub";

export type SnapshotPage = {
  ok: true;
  html: string;
  snapshotTimestamp: string;
  /** The timestamp that was asked for. `served` is "exact" when it equals `snapshotTimestamp`, else "nearest". */
  requestedTimestamp?: string;
  served?: "exact" | "nearest";
  original: string;
  snapshotUrl: string;
  truncated: boolean;
};
export type SnapshotFailure = { ok: false; reason: FetchReason; message: string; snapshotUrl?: string };

export type MirrorDeps = { transport?: Transport; resolver?: Resolver; signal?: AbortSignal; timeoutMs?: number };

const TS14 = /^\d{14}$/;
// Bounded: one literal prefix, then a single run of non-space characters.
const ARCHIVE_REPLAY_PATH = /^\/web\/\d{1,14}[a-z_]{0,3}\/https?:\/{1,2}\S+$/i;
const FINAL_PATH = /^\/web\/(\d{14})[a-z_]{0,3}\/(https?:\/{1,2}.+)$/is;

export const MESSAGES: Record<FetchReason, string> = {
  invalid: "That address or snapshot date is not one Lychgate can rebuild.",
  "no-snapshot": "The Internet Archive has no capture for that address and date.",
  "not-html": "The archived page is not an HTML page, so there is nothing to rebuild.",
  refused: "The archive sent Lychgate somewhere it does not go, so the request was stopped.",
  unavailable: "The Internet Archive could not give this snapshot right now.",
  "archive-busy": "The Internet Archive is busy. Try again in a minute.",
  timeout: "The Internet Archive took too long to answer.",
  "redirect-stub": "The archived page is a redirect to a different address.",
};

/** The viewable archive address of a capture: no `id_` flag, so the archive's own frame is shown. */
export function viewableSnapshotUrl(timestamp: string, original: string): string {
  return `https://${ARCHIVE_HOST}/web/${timestamp}/${original}`;
}

export type ValidInput = { ok: true; url: string; timestamp: string } | { ok: false };

/** R1.2: a 14-digit timestamp and a plain http(s) address that is not an archive address. Never throws. */
export function validateMirrorInput(url: unknown, timestamp: unknown): ValidInput {
  try {
    if (typeof url !== "string" || typeof timestamp !== "string") return { ok: false };
    if (!TS14.test(timestamp)) return { ok: false };
    if (url.length === 0 || url.length > LIMITS.url) return { ok: false };
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false };
    if (u.username !== "" || u.password !== "" || u.hostname === "") return { ok: false };
    u.hash = "";
    if (u.href.length > LIMITS.url || isArchiveUrl(u.href)) return { ok: false };
    return { ok: true, url: u.href, timestamp };
  } catch {
    return { ok: false };
  }
}

/** R1.4: refuses any hop that is not the archive replay address, before the inner transport is called. */
export function allowlistTransport(inner: Transport): Transport {
  return async (url, init) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new FetchFailure("ssrf", "Only the Internet Archive replay address is allowed.", [], "MIRROR_HOST");
    }
    if (u.protocol !== "https:" || u.hostname !== ARCHIVE_HOST || u.port !== "" || !ARCHIVE_REPLAY_PATH.test(u.pathname + u.search)) {
      throw new FetchFailure("ssrf", "Only the Internet Archive replay address is allowed.", [], "MIRROR_HOST");
    }
    return inner(url, init);
  };
}

const sameTarget = (a: string, b: string): boolean => {
  const norm = (s: string) => {
    try {
      const u = new URL(s);
      u.hash = "";
      return `${u.hostname.replace(/^www\./, "")}${u.port}${u.pathname.replace(/\/+$/, "")}${u.search}`;
    } catch {
      return s;
    }
  };
  return norm(a) === norm(b);
};

const fail = (reason: FetchReason, snapshotUrl?: string, message = MESSAGES[reason]): SnapshotFailure =>
  snapshotUrl === undefined ? { ok: false, reason, message } : { ok: false, reason, message, snapshotUrl };

/** Fetches `https://web.archive.org/web/<timestamp>id_/<url>`. Never throws (R1.1). */
export async function fetchSnapshotPage(url: string, timestamp: string, deps: MirrorDeps = {}): Promise<SnapshotPage | SnapshotFailure> {
  try {
    const v = validateMirrorInput(url, timestamp);
    if (!v.ok) return fail("invalid");
    const viewable = viewableSnapshotUrl(v.timestamp, v.url);
    const upstream = `https://${ARCHIVE_HOST}/web/${v.timestamp}id_/${v.url}`;

    let res;
    try {
      res = await safeFetch(upstream, {
        readBody: true,
        timeoutMs: deps.timeoutMs ?? MIRROR_TIMEOUT_MS,
        maxBytes: MIRROR_MAX_BYTES,
        maxRedirects: MIRROR_MAX_REDIRECTS,
        accept: "text/html",
        transport: allowlistTransport(deps.transport ?? defaultTransport),
        resolver: deps.resolver,
        signal: deps.signal,
      });
    } catch (err) {
      if (err instanceof FetchFailure) {
        if (err.kind === "ssrf") return fail("refused", viewable);
        if (err.kind === "timeout") return fail("timeout", viewable);
      }
      return fail("unavailable", viewable);
    }

    if (res.status === 404) return fail("no-snapshot", viewable);
    if (res.status === 429 || res.status >= 500) return fail("archive-busy", viewable);
    if (res.status !== 200) return fail("unavailable", viewable);
    if (!res.contentType.includes("text/html")) return fail("not-html", viewable);

    let final: URL;
    try {
      final = new URL(res.finalUrl);
    } catch {
      return fail("unavailable", viewable);
    }
    const m = FINAL_PATH.exec(final.pathname);
    if (!m) return fail("unavailable", viewable);
    let originalUrl: URL;
    try {
      originalUrl = new URL((m[2] as string).replace(/^(https?:)\/(?!\/)/i, "$1//") + final.search);
    } catch {
      return fail("unavailable", viewable);
    }
    if (originalUrl.protocol !== "http:" && originalUrl.protocol !== "https:") return fail("unavailable", viewable);
    originalUrl.hash = "";
    const original = originalUrl.href;
    const snapshotTimestamp = m[1] as string;

    if (!sameTarget(original, v.url)) {
      const shown = original.length > 200 ? `${original.slice(0, 200)}…` : original;
      return fail("redirect-stub", viewableSnapshotUrl(snapshotTimestamp, original), `${MESSAGES["redirect-stub"]} The archive recorded it as pointing to ${shown}.`);
    }

    return {
      ok: true,
      html: res.body ?? "",
      snapshotTimestamp,
      requestedTimestamp: v.timestamp,
      served: snapshotTimestamp === v.timestamp ? "exact" : "nearest",
      original,
      snapshotUrl: viewableSnapshotUrl(snapshotTimestamp, original),
      truncated: res.truncated === true,
    };
  } catch {
    return fail("unavailable");
  }
}
