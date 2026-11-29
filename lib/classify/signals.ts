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

/** Text/markup signatures of parked or for-sale pages. Kept specific to avoid false positives. */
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

export function detectParked(input: { html?: string; finalUrl?: string; redirectUrls?: string[] }): { signature: string } | null {
  const urls = [input.finalUrl, ...(input.redirectUrls ?? [])].filter(Boolean) as string[];
  for (const u of urls) {
    let host = "";
    let path = "";
    try {
      const p = new URL(u);
      host = p.hostname.toLowerCase();
      path = p.pathname;
    } catch {
      continue;
    }
    for (const ph of PARKING_HOSTS) {
      const [phHost, phPath] = ph.split(/(?=\/)/);
      if ((host === phHost || host.endsWith("." + phHost)) && (!phPath || path.startsWith(phPath))) {
        return { signature: `redirects to parking host ${phHost}` };
      }
    }
  }
  const html = input.html ?? "";
  if (!html) return null;
  const sample = html.length > 200_000 ? html.slice(0, 200_000) : html;
  for (const p of PARKED_PATTERNS) if (p.re.test(sample)) return { signature: p.id };
  return null;
}

const NOT_FOUND_TITLE =
  /(^|\b)(404|410)(\b|$)|\bnot found\b|\bpage (cannot|can't|could not|couldn't) be found\b|\bpage (does not|doesn't) exist\b|\bno longer (available|exists)\b|\bpage unavailable\b|\bnothing (was )?found\b|\bpage (is )?missing\b|\boops\b/i;

/** Does the page *say* it is a not-found page? (title, or the very start of the visible text) */
export function looksLikeNotFound(title: string, text: string): boolean {
  if (NOT_FOUND_TITLE.test(title)) return true;
  const head = text.slice(0, 160);
  return /\b(404|page not found|page (does not|doesn't) exist|this page (is|has been) (removed|deleted))\b/i.test(head);
}

/** True when a deep link was redirected to the site root (classic soft-404 behaviour). */
export function redirectedToRoot(original: string, finalUrl: string | undefined): boolean {
  if (!finalUrl) return false;
  try {
    const a = new URL(original);
    const b = new URL(finalUrl);
    const deep = a.pathname.replace(/\/+$/, "").length > 0 || a.search.length > 1;
    const root = (b.pathname === "/" || b.pathname === "") && b.search === "";
    const sameSite = a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "");
    return deep && root && sameSite;
  } catch {
    return false;
  }
}

/**
 * True when a link now forwards to a different host AND a different path: the thing you cited
 * was folded into some other site (a retired service forwarding to a blog post). Same-path domain moves
 * (twitter.com/x -> x.com/x, http -> https, adding/removing www) are honest moves, not drift.
 */
export function movedOffsite(original: string, finalUrl: string | undefined): { host: string } | null {
  if (!finalUrl) return null;
  try {
    const a = new URL(original);
    const b = new URL(finalUrl);
    const host = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");
    if (host(a) === host(b)) return null;
    const path = (u: URL) => (u.pathname.replace(/\/+$/, "") || "/").toLowerCase();
    if (path(a) === path(b)) return null;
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
  for (const p of EPITAPH_PHRASES) {
    if (p.re.test(s)) return s.length > EPITAPH_MAX_SENTENCE ? s.slice(0, EPITAPH_MAX_SENTENCE) + "…" : s;
  }
  return null;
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
