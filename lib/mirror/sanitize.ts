/**
 * URL and text helpers for the readable copy (R2). Nothing from a snapshot reaches the output except
 * through these functions. Every pattern is bounded: no nested or overlapping unbounded quantifiers (R2.11).
 */

export const LIMITS = {
  url: 2048,
  depth: 32,
  blocks: 5000,
  images: 50,
  listLevels: 4,
  title: 200,
  alt: 300,
  rootMinText: 200,
  nodes: 50_000,
  cell: 500,
  cells: 100,
  rows: 500,
  code: 100_000,
  scriptText: 65_536,
} as const;

export const ARCHIVE_HOST = "web.archive.org";

// ASCII control characters, whitespace and the C1 range, which browsers ignore around and inside a scheme.
const CONTROL = /[\u0000-\u0020\u007f-\u009f]/g;
const LEADING_CONTROL = /^[\u0000-\u0020\u007f-\u009f]+/;
const ARCHIVE_PATH = /^\/web\/(\d{1,14})[a-z_]{0,3}\/(https?:\/{1,2}.+)$/is;

function wellFormed(s: string): string {
  const w = (s as string & { toWellFormed?: () => string }).toWellFormed;
  return typeof w === "function" ? w.call(s) : s;
}

/** Normalises a raw reference so that `java\tscript:` and padded schemes are seen as what a browser sees. */
function clean(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let s = wellFormed(raw).replace(LEADING_CONTROL, "");
  if (s.length > LIMITS.url || s === "") return null;
  const colon = s.indexOf(":");
  const firstSlash = s.search(/[/?#]/);
  if (colon >= 0 && (firstSlash < 0 || colon < firstSlash)) {
    s = s.slice(0, colon).replace(CONTROL, "") + s.slice(colon);
  }
  s = s.replace(/[\t\n\r]/g, "").trim();
  if (s === "" || s.startsWith("#")) return null;
  if (s.startsWith("//")) s = `https:${s}`;
  return s;
}

function resolveHttp(raw: string, base: string): URL | null {
  const s = clean(raw);
  if (s === null) return null;
  try {
    const u = new URL(s, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username !== "" || u.password !== "") return null;
    if (u.hostname === "" || u.href.length > LIMITS.url) return null;
    return u;
  } catch {
    return null;
  }
}

function httpOnly(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username !== "" || u.password !== "" || u.hostname === "") return null;
    return u.href.length <= LIMITS.url ? u : null;
  } catch {
    return null;
  }
}

/** For a Wayback replay address, the embedded original and the capture timestamp; else null. */
function archiveParts(u: URL): { original: string; timestamp: string } | null {
  if (u.hostname !== ARCHIVE_HOST) return null;
  const m = ARCHIVE_PATH.exec(u.pathname);
  if (!m) return null;
  const embedded = (m[2] as string).replace(/^(https?:)\/(?!\/)/i, "$1//") + u.search;
  const inner = httpOnly(embedded);
  return inner ? { original: inner.href, timestamp: m[1] as string } : null;
}

/** `https://web.archive.org/web/<digits><flag>/<http(s) URL>` gives the embedded URL (R2.4). */
export function unwrapArchive(u: URL): string | null {
  return archiveParts(u)?.original ?? null;
}

/** An absolute http(s) URL for a link, or null (R2.3 to R2.5). Never throws. */
export function safeHref(raw: string, base: string): string | null {
  try {
    const u = resolveHttp(raw, base);
    if (!u) return null;
    return unwrapArchive(u) ?? u.href;
  } catch {
    return null;
  }
}

/** The archive `im_` replay address of an image, or null (R2.6). Never throws. */
export function safeImageSrc(raw: string, base: string, snapshotTimestamp: string): string | null {
  try {
    if (typeof snapshotTimestamp !== "string" || !/^\d{14}$/.test(snapshotTimestamp)) return null;
    const u = resolveHttp(raw, base);
    if (!u) return null;
    const a = archiveParts(u);
    const ts = a && /^\d{14}$/.test(a.timestamp) ? a.timestamp : snapshotTimestamp;
    return `https://${ARCHIVE_HOST}/web/${ts}im_/${a ? a.original : u.href}`;
  } catch {
    return null;
  }
}

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"));
}

export const escapeAttr = escapeHtml;

/** Escapes text for Markdown so that no content character starts syntax, raw HTML or a link (R4.5). */
export function escapeMd(s: string): string {
  return wellFormed(String(s))
    .replace(/\s*[\r\n]+\s*/g, " ")
    .replace(/[\\`*_{}[\]()#+\-.!|<>~&@]/g, "\\$&")
    .replace(/:(?=\/\/)/g, "\\:");
}
