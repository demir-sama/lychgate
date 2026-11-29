// The Lens worker's logic (R5). `chrome` and `fetch` are arguments, so a test can run it with fakes.
// Importing this file does nothing: no listener, no request, no chrome call.
import { LYCHGATE_ORIGIN, API_PATH, MAX_URLS } from "./config.js";
import { buildRequestBody, canonicalKey, filterLinks } from "./urls.js";
import { mergeCache, planRequest } from "./cache.js";
import { describeError } from "./errors.js";
import { badgeModel, snapshotHrefOf } from "./badge.js";
import { deadList } from "./popup-model.js";

const CLASSES = ["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"];
const DEAD = ["tombstone", "ghost", "zombie", "drifted"];
const CACHE_KEY = "lens:cache";
export const SHOW_LIVING_KEY = "lens:showLiving";
const TIMEOUT_MS = 60_000;
const MAX_MARKS = 100;
const MAX_TEXT = 2000;
const UNREADABLE = "The Lens cannot read this page. Try an ordinary web page.";

/** @returns {Record<string, number>} */
function emptyCounts() {
  return Object.fromEntries(CLASSES.map((c) => [c, 0]));
}

/** @param {string} status @param {string} [error] */
function makeState(status, error) {
  /** @type {Record<string, any>} */
  const state = { status, counts: emptyCounts(), dead: [], total: 0, checked: 0, sent: 0 };
  if (error) state.error = error;
  return state;
}

/**
 * Checks the server's answer by hand, because a bad answer must not reach the page.
 * @param {unknown} body
 * @returns {{ url: string, cls: string, reason: string, snapshot?: { url: string, timestamp: string } }[] | null}
 */
export function validateResponse(body) {
  try {
    if (!body || typeof body !== "object") return null;
    const results = /** @type {{ results?: unknown }} */ (body).results;
    if (!Array.isArray(results) || results.length > MAX_URLS) return null;
    /** @type {any[]} */
    const out = [];
    for (const r of results) {
      if (!r || typeof r !== "object") return null;
      if (typeof r.url !== "string" || r.url.length > 2048) return null;
      if (typeof r.cls !== "string" || !CLASSES.includes(r.cls)) return null;
      if (typeof r.reason !== "string" || r.reason.length > MAX_TEXT) return null;
      /** @type {any} */
      const entry = { url: r.url, cls: r.cls, reason: r.reason };
      if (r.snapshot !== undefined) {
        const s = r.snapshot;
        if (!s || typeof s !== "object" || typeof s.url !== "string" || typeof s.timestamp !== "string") return null;
        if (s.url.length > 4096 || s.timestamp.length > 14) return null;
        entry.snapshot = { url: s.url, timestamp: s.timestamp };
      }
      out.push(entry);
    }
    return out;
  } catch {
    return null;
  }
}

/** @param {unknown} err */
function failureKind(err) {
  const name = err && typeof err === "object" ? /** @type {{ name?: unknown }} */ (err).name : "";
  return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
}

/**
 * @param {{ chrome: any, fetch: (input: any, init?: any) => Promise<any>, now: number, tabId: number, showLiving?: boolean }} deps
 * @returns {Promise<Record<string, any>>}
 */
export async function runLens({ chrome, fetch: doFetch, now, tabId, showLiving = false }) {
  const stateKey = `lens:${tabId}`;
  /** @param {Record<string, any>} state */
  const save = async (state) => {
    try {
      await chrome.storage.session.set({ [stateKey]: state });
    } catch {
      // The popup also gets the state as the answer to its message.
    }
    return state;
  };

  await save(makeState("checking"));

  // 1. Read the links of the page the person clicked on.
  /** @type {{ pageUrl: string, anchors: { i: number, href: string }[] }} */
  let page;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    const [first] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => /** @type {any} */ (self).__lychgateLens.collect(),
    });
    const got = first && first.result;
    if (!got || typeof got.pageUrl !== "string" || !Array.isArray(got.anchors)) throw new Error("no page");
    page = got;
  } catch {
    return save(makeState("unreadable", UNREADABLE));
  }

  // 2. Filter.
  const hrefs = page.anchors.filter((a) => a && typeof a.href === "string").map((a) => a.href);
  const filtered = filterLinks(hrefs, page.pageUrl);
  if (filtered.urls.length === 0) return save(makeState("empty"));

  // 3. Cache, then one request for the misses only.
  let cache = {};
  try {
    const got = await chrome.storage.session.get(CACHE_KEY);
    if (got && typeof got[CACHE_KEY] === "object" && got[CACHE_KEY]) cache = got[CACHE_KEY];
  } catch {
    cache = {};
  }
  const plan = planRequest(filtered.urls, cache, now);
  /** @type {Map<string, any>} */
  const byKey = new Map();
  for (const h of plan.hits) byKey.set(/** @type {string} */ (canonicalKey(h.url)), h.result);

  if (plan.misses.length > 0) {
    let res;
    try {
      res = await doFetch(LYCHGATE_ORIGIN + API_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: buildRequestBody(plan.misses),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      return save(makeState("error", describeError(failureKind(err))));
    }
    if (!res.ok) {
      const retry = Number(res.headers && res.headers.get ? res.headers.get("retry-after") : NaN);
      return save(makeState("error", describeError(res.status, retry)));
    }
    /** @type {unknown} */
    let body;
    try {
      body = await res.json();
    } catch {
      return save(makeState("error", describeError(502)));
    }
    const results = validateResponse(body);
    if (!results) return save(makeState("error", describeError(502)));
    const asked = new Set(plan.misses.map((u) => canonicalKey(u)));
    const fresh = results.filter((r) => asked.has(canonicalKey(r.url)));
    for (const r of fresh) byKey.set(/** @type {string} */ (canonicalKey(r.url)), r);
    try {
      await chrome.storage.session.set({ [CACHE_KEY]: mergeCache(cache, fresh, now) });
    } catch {
      // A cache that cannot be written only costs a request next time.
    }
  }

  // 4. Join in the order of the filtered list.
  /** @type {any[]} */
  const joined = [];
  for (const u of filtered.urls) {
    const r = byKey.get(/** @type {string} */ (canonicalKey(u)));
    if (r) joined.push(r);
  }
  const counts = emptyCounts();
  for (const r of joined) counts[r.cls] += 1;

  // 5. Marks for the anchors whose link has a result.
  /** @type {{ i: number, href: string, model: any }[]} */
  const marks = [];
  for (const a of page.anchors) {
    if (marks.length >= MAX_MARKS) break;
    if (!a || typeof a.href !== "string") continue;
    const key = canonicalKey(a.href);
    const r = key ? byKey.get(key) : undefined;
    if (!r) continue;
    const model = badgeModel(r, { showLiving });
    if (model) marks.push({ i: a.i, href: a.href, model });
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (/** @type {any} */ m, /** @type {any} */ o) => /** @type {any} */ (self).__lychgateLens.mark(m, o),
      args: [marks, { showLiving }],
    });
  } catch {
    return save(makeState("unreadable", UNREADABLE));
  }

  // 6. State for the popup. No page URL, title or text.
  const dead = deadList(joined.filter((r) => DEAD.includes(r.cls)))
    .slice(0, MAX_MARKS)
    .map((r) => ({ url: r.url, cls: r.cls, reason: r.reason, snapshotHref: snapshotHrefOf(r.snapshot) }));
  return save({
    status: "done",
    counts,
    dead,
    total: filtered.total,
    checked: joined.length,
    sent: plan.misses.length,
  });
}

/**
 * The only message the worker answers (R5.8): `{ type: "scan", tabId }` from the extension's own pages.
 * @param {{ chrome: any, fetch: (input: any, init?: any) => Promise<any>, now: () => number }} deps
 */
export function createMessageHandler({ chrome, fetch: doFetch, now }) {
  return (/** @type {any} */ message, /** @type {any} */ sender, /** @type {(r: unknown) => void} */ respond) => {
    try {
      // Extension pages only (a popup opened in a tab has `sender.tab`); content scripts and web pages carry another url.
      if (!sender || sender.id !== chrome.runtime.id) return false;
      if (typeof sender.url !== "string" || !sender.url.startsWith(`chrome-extension://${chrome.runtime.id}/`)) return false;
      if (!message || typeof message !== "object" || message.type !== "scan") return false;
      const tabId = message.tabId;
      if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 1) return false;
      (async () => {
        let showLiving = message.showLiving === true;
        if (typeof message.showLiving !== "boolean") {
          try {
            const got = await chrome.storage.local.get(SHOW_LIVING_KEY);
            showLiving = !!got && got[SHOW_LIVING_KEY] === true;
          } catch {
            showLiving = false;
          }
        }
        respond(await runLens({ chrome, fetch: doFetch, now: now(), tabId, showLiving }));
      })().catch(() => respond(makeState("error", describeError(500))));
      return true;
    } catch {
      return false;
    }
  };
}
