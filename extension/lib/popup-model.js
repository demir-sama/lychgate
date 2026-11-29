// Pure parts of the popup (R7.3, R7.4, R7.6).
import { LYCHGATE_ORIGIN, MIRROR_AVAILABLE } from "./config.js";

const CHIPS = [
  ["living", "Living"],
  ["tombstone", "Tombstone"],
  ["ghost", "Ghost"],
  ["drifted", "Drifted"],
  ["zombie", "Zombie"],
  ["restless", "Restless"],
  ["sealed", "Sealed"],
];

const RANK = { zombie: 0, tombstone: 1, ghost: 2, drifted: 3 };

/**
 * @param {Record<string, number> | null | undefined} counts
 * @returns {{ cls: string, label: string, count: number }[]}
 */
export function chipModel(counts) {
  const c = counts && typeof counts === "object" ? counts : {};
  return CHIPS.map(([cls, label]) => {
    const n = Object.prototype.hasOwnProperty.call(c, cls) ? Number(c[cls]) : 0;
    return { cls, label, count: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 };
  });
}

/**
 * Dead mark classes only, worst first, then by address. Returns a new array.
 * @template {{ url: string, cls: string }} T
 * @param {T[]} dead
 * @returns {T[]}
 */
export function deadList(dead) {
  if (!Array.isArray(dead)) return [];
  return dead
    .filter((d) => d && typeof d.url === "string" && Object.prototype.hasOwnProperty.call(RANK, d.cls))
    .slice()
    .sort((a, b) => {
      const r = RANK[/** @type {keyof typeof RANK} */ (a.cls)] - RANK[/** @type {keyof typeof RANK} */ (b.cls)];
      if (r !== 0) return r;
      return a.url < b.url ? -1 : a.url > b.url ? 1 : 0;
    });
}

/**
 * @param {string} origin
 * @param {string} timestamp
 * @param {string} url
 * @returns {string}
 */
export function mirrorHref(origin, timestamp, url) {
  return `${origin}/mirror/${timestamp}/${encodeURIComponent(url)}`;
}

/**
 * @param {unknown} s
 * @param {number} n
 * @returns {string}
 */
export function truncate(s, n) {
  if (typeof s !== "string" || !(n >= 1)) return "";
  if (s.length <= n) return s;
  let head = s.slice(0, n - 1);
  const last = head.charCodeAt(head.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1);
  return head + "…";
}

/**
 * Reads the `tabId` query parameter: a positive integer written in plain digits, else null (R7.1).
 * @param {unknown} search
 * @returns {number | null}
 */
export function parseTabId(search) {
  try {
    if (typeof search !== "string") return null;
    const q = search.startsWith("?") ? search.slice(1) : search;
    for (const part of q.split("&")) {
      const eq = part.indexOf("=");
      if (eq < 0 || part.slice(0, eq) !== "tabId") continue;
      const v = part.slice(eq + 1);
      if (!/^[1-9][0-9]{0,9}$/.test(v)) return null;
      const n = Number(v);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * The "Resurrect a readable copy" button, or null while the /mirror/ route is not available (R7.6).
 * @param {{ url: string, snapshotHref?: string | null }} item
 * @param {boolean} [available]
 * @returns {{ label: string, href: string } | null}
 */
export function mirrorButton(item, available = MIRROR_AVAILABLE) {
  if (!available || !item || typeof item.url !== "string" || typeof item.snapshotHref !== "string") return null;
  const m = /^https:\/\/web\.archive\.org\/web\/(\d{4,14})[a-z_]*\/https?:\/\//.exec(item.snapshotHref);
  if (!m) return null;
  return { label: "Resurrect a readable copy", href: mirrorHref(LYCHGATE_ORIGIN, m[1], item.url) };
}
