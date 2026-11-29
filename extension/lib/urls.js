// Link filtering for the Lens (R4). Pure, never throws, no import of lib/ code.
import { MAX_URLS } from "./config.js";

const MAX_LENGTH = 2048;
const ALLOWED_PORTS = new Set(["80", "443", "8080", "8443"]);
const PRIVATE_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa", ".corp", ".intranet"];

/**
 * Same rules as `canonicalUrl` in lib/util/url.ts (a test keeps them in step), which also drops the fragment.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function canonicalKey(raw) {
  try {
    if (typeof raw !== "string") return null;
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    u.hash = "";
    if (u.hostname.endsWith(".")) u.hostname = u.hostname.replace(/\.+$/, "");
    if (!u.hostname) return null;
    if (!u.search) u.search = "";
    const again = new URL(u.href);
    again.hash = "";
    return again.href;
  } catch {
    return null;
  }
}

/** @param {string} hostname */
function privateReason(hostname) {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (host.includes(":") || host.startsWith("[")) return "ip";
  if (/^\d+(\.\d+){0,3}$/.test(host)) return "ip";
  if (host === "localhost") return "private";
  if (PRIVATE_SUFFIXES.some((s) => host.endsWith(s))) return "private";
  if (!host.includes(".")) return "private";
  return null;
}

/**
 * @param {string[]} hrefs
 * @param {string} pageUrl
 * @returns {{ urls: string[], total: number, skipped: Record<string, number> }}
 */
export function filterLinks(hrefs, pageUrl) {
  /** @type {Record<string, number>} */
  const skipped = {};
  const skip = (/** @type {string} */ why) => {
    skipped[why] = (skipped[why] ?? 0) + 1;
  };
  try {
    if (!Array.isArray(hrefs)) return { urls: [], total: 0, skipped };
    let base = null;
    try {
      base = new URL(String(pageUrl));
    } catch {
      base = null;
    }
    const pageKey = base ? canonicalKey(base.href) : null;
    const seen = new Set();
    /** @type {string[]} */
    const eligible = [];
    for (const href of hrefs) {
      try {
        if (typeof href !== "string") {
          skip("other");
          continue;
        }
        if (href.length > MAX_LENGTH) {
          skip("long");
          continue;
        }
        const u = base ? new URL(href, base) : new URL(href);
        if (u.protocol !== "http:" && u.protocol !== "https:") {
          skip("scheme");
          continue;
        }
        if (u.href.length > MAX_LENGTH) {
          skip("long");
          continue;
        }
        if (u.username || u.password) {
          skip("private");
          continue;
        }
        if (u.port && !ALLOWED_PORTS.has(u.port)) {
          skip("private");
          continue;
        }
        if (privateReason(u.hostname)) {
          skip("private");
          continue;
        }
        const key = canonicalKey(u.href);
        if (!key || key.length > MAX_LENGTH) {
          skip("other");
          continue;
        }
        if (key === pageKey) {
          skip("same page");
          continue;
        }
        if (seen.has(key)) continue;
        seen.add(key);
        eligible.push(key);
      } catch {
        skip("other");
      }
    }
    return { urls: eligible.slice(0, MAX_URLS), total: eligible.length, skipped };
  } catch {
    return { urls: [], total: 0, skipped };
  }
}

/**
 * The JSON text of exactly { "urls": [...] }, at most 100 entries, no other key.
 * @param {string[]} urls
 * @returns {string}
 */
export function buildRequestBody(urls) {
  const list = Array.isArray(urls) ? urls.filter((u) => typeof u === "string").slice(0, MAX_URLS) : [];
  return JSON.stringify({ urls: list });
}
