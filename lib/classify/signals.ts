/** Hosts that only ever serve domain-sale / parking pages. */
export const PARKING_HOSTS = [
  "sedo.com",
  "sedoparking.com",
  "dan.com",
  "afternic.com",
  "hugedomains.com",
  "parkingcrew.net",
  "bodis.com",
  "above.com",
  "undeveloped.com",
  "domainmarket.com",
  "buydomains.com",
  "parklogic.com",
  "dsultra.com",
  "atom.com",
  "squadhelp.com",
  "brandbucket.com",
  "namecheap-parking.com",
  "porkbun.com/parked",
];

/**
 * Text/markup signatures of parked or for-sale pages, kept specific to avoid false positives.
 * The two patterns that contain `.*` (`dan-com`, `bodis`) are listed here for the record but are
 * matched by `lineFollows` below: a regex with `.*` after a repeated literal is quadratic on a page
 * that repeats the literal.
 */
export const PARKED_PATTERNS: Array<{ id: string; re: RegExp }> = [
  { id: "for-sale-banner", re: /\bthis domain (name )?(is|may be) for sale\b/i },
  { id: "buy-this-domain", re: /\bbuy this domain\b/i },
  { id: "domain-for-sale", re: /\bthe domain [a-z0-9.-]+\.[a-z]{2,} (is|may be) for sale\b/i },
  { id: "inquire-domain", re: /\binquire about this domain\b/i },
  { id: "parked-free", re: /\bparked free,? courtesy of\b/i },
  { id: "parked-domain", re: /\bthis (web ?page|domain) is parked\b/i },
  { id: "godaddy-parked", re: /\bdomain (is )?parked (with|at|by) godaddy\b/i },
  { id: "sedo-parking", re: /sedoparking\.com|sedo\.com\/search\/details/i },
  { id: "parkingcrew", re: /parkingcrew\.net/i },
  { id: "bodis", re: /bodis\.com|\bbodis\b.*parking/i },
  { id: "dan-com", re: /\bdan\.com\b.*\b(buy|lander|for sale)\b/i },
  { id: "afternic", re: /\bafternic\b/i },
  { id: "hugedomains", re: /\bhugedomains\b/i },
  { id: "related-searches-lander", re: /\brelated searches\b[\s\S]{0,400}\bsponsored listings\b/i },
  { id: "registrar-placeholder", re: /\bthis domain (has been|was) (recently )?registered (at|with|by)\b/i },
];

const SAMPLE_CHARS = 200_000;
const LINE_END = /[\n\r\u2028\u2029]/g;

/**
 * True when `lead` is found as a whole word and `follow` matches later on the same line.
 * Only the first `lead` on a line is tried, since it leaves the longest tail. Linear in the text.
 */
function lineFollows(s: string, lead: RegExp, follow: RegExp): boolean {
  const re = new RegExp(lead.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const from = m.index + m[0].length;
    LINE_END.lastIndex = from;
    const nl = LINE_END.exec(s);
    const to = nl ? nl.index : s.length;
    if (follow.test(s.slice(from, to))) return true;
    re.lastIndex = Math.max(to, from);
  }
  return false;
}

function parkedBySignature(sample: string): string | null {
  for (const p of PARKED_PATTERNS) {
    if (p.id === "dan-com") {
      if (lineFollows(sample, /\bdan\.com\b/, /\b(?:buy|lander|for sale)\b/i)) return p.id;
    } else if (p.id === "bodis") {
      if (/bodis\.com/i.test(sample) || lineFollows(sample, /\bbodis\b/, /parking/i)) return p.id;
    } else if (p.re.test(sample)) return p.id;
  }
  return null;
}

function parkingHostOf(urls: string[]): string | null {
  for (const u of urls) {
    let host: string;
    let path: string;
    try {
      const p = new URL(u);
      host = p.hostname.toLowerCase();
      path = p.pathname;
    } catch {
      continue;
    }
    for (const entry of PARKING_HOSTS) {
      const slash = entry.indexOf("/");
      const entryHost = slash < 0 ? entry : entry.slice(0, slash);
      const entryPath = slash < 0 ? "" : entry.slice(slash);
      if ((host === entryHost || host.endsWith("." + entryHost)) && (!entryPath || path.startsWith(entryPath))) return entryHost;
    }
  }
  return null;
}

export function detectParked(input: { html?: string; finalUrl?: string; redirectUrls?: string[] }): { signature: string } | null {
  const urls = [input.finalUrl, ...(input.redirectUrls ?? [])].filter(Boolean) as string[];
  const host = parkingHostOf(urls);
  if (host) return { signature: `redirects to parking host ${host}` };
  const html = input.html ?? "";
  if (!html) return null;
  const id = parkedBySignature(html.length > SAMPLE_CHARS ? html.slice(0, SAMPLE_CHARS) : html);
  return id ? { signature: id } : null;
}

const NOT_FOUND_TITLE =
  /(^|\b)(404|410)(\b|$)|\bnot found\b|\bpage (cannot|can't|could not|couldn't) be found\b|\bpage (does not|doesn't) exist\b|\bno longer (available|exists)\b|\bpage unavailable\b|\bnothing (was )?found\b|\bpage (is )?missing\b|\boops\b/i;
const NOT_FOUND_HEAD = /\b(404|page not found|page (does not|doesn't) exist|this page (is|has been) (removed|deleted))\b/i;

/** Does the page *say* it is a not-found page? (title, or the very start of the visible text) */
export function looksLikeNotFound(title: string, text: string): boolean {
  if (NOT_FOUND_TITLE.test(title)) return true;
  return NOT_FOUND_HEAD.test(text.slice(0, 160));
}

const bareHost = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");

/** True when a deep link was redirected to the site root (classic soft-404 behaviour). */
export function redirectedToRoot(original: string, finalUrl: string | undefined): boolean {
  if (!finalUrl) return false;
  try {
    const a = new URL(original);
    const b = new URL(finalUrl);
    const deep = a.pathname.replace(/\/+$/, "").length > 0 || a.search.length > 1;
    const atRoot = (b.pathname === "/" || b.pathname === "") && b.search === "";
    return deep && atRoot && a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "");
  } catch {
    return false;
  }
}

/**
 * True when a link now forwards to a different host AND a different path: the thing you cited
 * was folded into some other site. Same-path domain moves (http -> https, adding or removing www,
 * one brand's domain to another's with the same path) are honest moves, not drift.
 */
export function movedOffsite(original: string, finalUrl: string | undefined): { host: string } | null {
  if (!finalUrl) return null;
  try {
    const a = new URL(original);
    const b = new URL(finalUrl);
    if (bareHost(a) === bareHost(b)) return null;
    const pathOf = (u: URL) => (u.pathname.replace(/\/+$/, "") || "/").toLowerCase();
    if (pathOf(a) === pathOf(b)) return null;
    return { host: b.hostname };
  } catch {
    return null;
  }
}

export const EPITAPH_MAX_TEXT = 1200;
export const EPITAPH_MAX_SENTENCE = 300;

/**
 * Phrases a farewell page uses to say the thing you cited has ended. Single literal phrases with
 * no nested or unbounded repetition, so they stay linear on the (capped) text they see.
 */
export const EPITAPH_PHRASES: Array<{ id: string; re: RegExp }> = [
  // Community or product notices: "... placed the service in an archived state".
  { id: "archived-state", re: /\barchived state\b/i },
  // Site or forum farewells: "X has shut down" / "has been shut down".
  { id: "shut-down", re: /\bhas (?:been )?shut down\b/i },
  // Product pages left up after the end: "has been discontinued".
  { id: "discontinued", re: /\bhas been discontinued\b/i },
  // Status pages, telecom and API notices: "no longer in service".
  { id: "out-of-service", re: /\bno longer in service\b/i },
  // Company blog farewells: "we've sunset" / "we have sunset".
  { id: "sunset", re: /\bwe(?:'ve| have) sunset\b/i },
  // SaaS farewells: "the service has ended".
  { id: "service-ended", re: /\bservice has ended\b/i },
  // Shops, forums and sites: "permanently closed".
  { id: "closed", re: /\bpermanently closed\b/i },
];

function epitaphSentence(raw: string): string | null {
  const s = raw.replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (!EPITAPH_PHRASES.some((p) => p.re.test(s))) return null;
  return s.length > EPITAPH_MAX_SENTENCE ? s.slice(0, EPITAPH_MAX_SENTENCE) + "…" : s;
}

/**
 * The one sentence on a short page that announces the service has ended, or null.
 * Long documents (postmortems, news, docs) are never epitaphs, whatever they mention.
 */
export function detectEpitaph(title: string, text: string): string | null {
  try {
    if (text.length >= EPITAPH_MAX_TEXT) return null;
    for (const piece of text.split(/(?<=[.!?])\s+/)) {
      const hit = epitaphSentence(piece);
      if (hit) return hit;
    }
    return epitaphSentence(title.slice(0, EPITAPH_MAX_TEXT));
  } catch {
    return null;
  }
}
