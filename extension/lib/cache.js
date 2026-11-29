// Session cache planning for the Lens (R5.2, R5.3). Pure.
import { CACHE_TTL_MS } from "./config.js";
import { canonicalKey } from "./urls.js";

/** @param {unknown} entry @param {number} now */
function fresh(entry, now) {
  if (!entry || typeof entry !== "object") return false;
  const e = /** @type {{ at?: unknown, result?: unknown }} */ (entry);
  return typeof e.at === "number" && Number.isFinite(e.at) && e.result !== undefined && now - e.at < CACHE_TTL_MS;
}

/**
 * @param {string[]} urls
 * @param {Record<string, { result: any, at: number }>} cache
 * @param {number} now
 * @returns {{ hits: { url: string, result: any }[], misses: string[] }}
 */
export function planRequest(urls, cache, now) {
  /** @type {{ url: string, result: any }[]} */
  const hits = [];
  /** @type {string[]} */
  const misses = [];
  const store = cache && typeof cache === "object" ? cache : {};
  for (const url of urls) {
    const key = canonicalKey(url) ?? url;
    const entry = Object.prototype.hasOwnProperty.call(store, key) ? store[key] : undefined;
    if (fresh(entry, now)) hits.push({ url, result: entry.result });
    else misses.push(url);
  }
  return { hits, misses };
}

/**
 * @param {Record<string, { result: any, at: number }>} cache
 * @param {{ url: string }[]} results
 * @param {number} now
 * @param {number} [max]
 * @returns {Record<string, { result: any, at: number }>}
 */
export function mergeCache(cache, results, now, max = 1000) {
  /** @type {Map<string, { result: any, at: number }>} */
  const map = new Map();
  const old = cache && typeof cache === "object" ? cache : {};
  for (const [key, entry] of Object.entries(old)) {
    if (fresh(entry, now)) map.set(key, { result: entry.result, at: entry.at });
  }
  for (const result of results) {
    const key = result && typeof result.url === "string" ? canonicalKey(result.url) : null;
    if (!key) continue;
    map.delete(key);
    map.set(key, { result, at: now });
  }
  // Oldest first (stable: Map keeps insertion order for equal stamps).
  const ordered = [...map.entries()].sort((a, b) => a[1].at - b[1].at);
  const kept = ordered.slice(Math.max(0, ordered.length - Math.max(0, max)));
  return Object.fromEntries(kept);
}
