/** Punctuation that ends a sentence far more often than it ends a URL. */
const PROSE_TAIL = /[.,;:!?'"*_~]+$/;

/** Bracket pairs checked, in this order, when a bare URL ends with a closing bracket. */
const BRACKET_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["<", ">"],
];

function occurrences(text: string, ch: string): number {
  return text.split(ch).length - 1;
}

/** Cut prose punctuation, and closing brackets that have no opener, from the end of a bare URL. */
export function trimBareUrl(raw: string): string {
  let url = raw.replace(PROSE_TAIL, "");
  for (const [open, close] of BRACKET_PAIRS) {
    while (url.endsWith(close) && occurrences(url, open) < occurrences(url, close)) {
      url = url.slice(0, -1).replace(PROSE_TAIL, "");
    }
  }
  return url;
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function isWebProtocol(u: URL): boolean {
  return u.protocol === "http:" || u.protocol === "https:";
}

/** True when `raw` parses as an http or https URL that has a host. */
export function isHttpUrl(raw: string): boolean {
  const u = parseUrl(raw);
  return u !== null && isWebProtocol(u) && u.hostname !== "";
}

/**
 * The form used to de-duplicate links and to key caches. The scheme and host are lower case,
 * a default port, the fragment, trailing dots on the host and a bare "?" are gone, and an empty
 * path is "/". Path and query are left alone. Returns null for anything that is not an http(s) URL.
 * Idempotent: canonicalUrl(canonicalUrl(x)) equals canonicalUrl(x). Never throws.
 */
export function canonicalUrl(raw: string): string | null {
  try {
    const u = parseUrl(raw.trim());
    if (u === null || !isWebProtocol(u) || u.hostname === "") return null;
    u.hash = "";
    if (u.hostname.endsWith(".")) u.hostname = u.hostname.replace(/\.+$/, "");
    if (u.hostname === "") return null;
    if (u.search === "") u.search = ""; // a lone "?" has an empty `search`; setting it again removes the "?"
    // Parse the result once more so odd inputs settle on a fixed point.
    const settled = new URL(u.href);
    settled.hash = "";
    return settled.href;
  } catch {
    return null;
  }
}

/** Lower-case host name of `raw`, or null when it does not parse. */
export function hostOf(raw: string): string | null {
  const u = parseUrl(raw);
  return u === null ? null : u.hostname.toLowerCase();
}

/** Wayback Machine replay address. The `id_` flag asks for the original bytes without the toolbar. */
export function waybackUrl(timestamp: string, url: string, raw = false): string {
  return `https://web.archive.org/web/${timestamp}${raw ? "id_" : ""}/${url}`;
}

/** Services whose links are frozen copies already. */
const ARCHIVE_HOSTS: readonly string[] = ["archive.today", "archive.ph", "archive.is", "archive.li", "archive.md", "archive.vn", "webcitation.org", "perma.cc"];

/** True for a link that already points at an archived copy, so it is never "parked" or "drifted". */
export function isArchiveUrl(raw: string): boolean {
  const u = parseUrl(raw);
  if (u === null) return false;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "web.archive.org" || host === "wayback.archive.org") return /^\/web\/\d{4,14}/.test(u.pathname);
  return ARCHIVE_HOSTS.some((h) => host === h || host.endsWith("." + h));
}
