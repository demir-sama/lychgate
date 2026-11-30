import { safeFetch, type SafeFetchOptions } from "../fetch/http";
import { TtlCache } from "../util/cache";
import { waybackUrl } from "../util/url";

export type Snapshot = { timestamp: string; status: string; original: string; url: string };
export type ArchiveDeps = Pick<SafeFetchOptions, "transport" | "resolver">;

const SIX_HOURS = 6 * 3600_000;
const FOURTEEN_DIGITS = /^\d{14}$/;
const STAMP = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?$/;

const cdxCache = new TtlCache<Promise<Snapshot[]>>(SIX_HOURS, 3000);
const textCache = new TtlCache<Promise<string | null>>(SIX_HOURS, 300);

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** yyyymmddhhmmss for a Date, in UTC. */
export function toWaybackTimestamp(d: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return (
    pad(d.getUTCFullYear(), 4) + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds())
  );
}

/** Parse a Wayback timestamp of 8, 10, 12 or 14 digits (missing parts are zero). */
export function fromWaybackTimestamp(ts: string): Date | null {
  const m = STAMP.exec(ts);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? "0", m[5] ?? "0", m[6] ?? "0"].map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
}

/**
 * The snapshot to resurrect from. With a cite date: the latest 200 capture at or before it, or null.
 * Without one: the latest 200 capture.
 */
export function pickSnapshot(snaps: Snapshot[], citeDate?: Date | null): Snapshot | null {
  const limit = citeDate ? toWaybackTimestamp(citeDate) : null;
  let best: Snapshot | null = null;
  for (const s of snaps) {
    if (s.status !== "200" || !FOURTEEN_DIGITS.test(s.timestamp)) continue;
    if (limit !== null && s.timestamp > limit) continue;
    if (best === null || s.timestamp > best.timestamp) best = s;
  }
  return best;
}

/** Parse CDX `output=json` (the first row names the columns). Any other shape gives an empty list. */
export function parseCdx(json: unknown): Snapshot[] {
  if (!Array.isArray(json) || json.length < 2) return [];
  const header: unknown = json[0];
  if (!Array.isArray(header)) return [];
  const ti = header.indexOf("timestamp");
  const si = header.indexOf("statuscode");
  const oi = header.indexOf("original");
  if (ti < 0 || oi < 0) return [];
  const out: Snapshot[] = [];
  for (const row of json.slice(1) as unknown[]) {
    if (!Array.isArray(row)) continue;
    const timestamp: unknown = row[ti];
    const original: unknown = row[oi];
    if (typeof timestamp !== "string" || typeof original !== "string") continue;
    const rawStatus: unknown = si >= 0 ? row[si] : "200";
    out.push({ timestamp, status: typeof rawStatus === "string" ? rawStatus : "", original, url: waybackUrl(timestamp, original) });
  }
  return out;
}

async function cdxQuery(url: string, params: Record<string, string>, deps: ArchiveDeps): Promise<Snapshot[]> {
  const q = new URLSearchParams({ url, output: "json", fl: "timestamp,statuscode,original", filter: "statuscode:200", ...params });
  const res = await safeFetch(`https://web.archive.org/cdx/search/cdx?${q}`, {
    ...deps,
    readBody: true,
    timeoutMs: 12_000,
    accept: "application/json",
    maxBytes: 256 * 1024,
  });
  if (res.status !== 200) throw new Error(`CDX HTTP ${res.status}`);
  const body = (res.body ?? "").trim();
  if (!body) return [];
  return parseCdx(JSON.parse(body));
}

/** Availability API: the closest capture to a timestamp, on either side. */
async function availability(url: string, ts: string | undefined, deps: ArchiveDeps): Promise<Snapshot[]> {
  const q = new URLSearchParams({ url });
  if (ts) q.set("timestamp", ts);
  const res = await safeFetch(`https://archive.org/wayback/available?${q}`, { ...deps, readBody: true, timeoutMs: 10_000, accept: "application/json" });
  if (res.status !== 200) throw new Error(`availability HTTP ${res.status}`);
  const parsed: unknown = JSON.parse(res.body ?? "{}");
  const closest = (parsed as { archived_snapshots?: { closest?: { status?: unknown; timestamp?: unknown; available?: unknown } } } | null)?.archived_snapshots?.closest;
  if (!closest || typeof closest.timestamp !== "string" || !closest.timestamp || !closest.available) return [];
  const status = typeof closest.status === "string" ? closest.status : "200";
  return [{ timestamp: closest.timestamp, status, original: url, url: waybackUrl(closest.timestamp, url) }];
}

/**
 * Best snapshot for `url`: the latest 200 at or before `citeDate`, or the latest 200 overall.
 * CDX answers are cached per (url, cite day). When CDX fails, the availability API is the fallback.
 */
export async function findSnapshot(
  url: string,
  citeDate: Date | null | undefined,
  deps: ArchiveDeps = {},
): Promise<{ snapshot: Snapshot | null; source: "cdx" | "availability" | "none"; error?: string }> {
  const stamp = citeDate ? toWaybackTimestamp(citeDate) : undefined;
  const key = `${url}|${stamp ? stamp.slice(0, 8) : "latest"}`;
  try {
    const snaps = await cdxCache.wrap(key, () => cdxQuery(url, stamp ? { to: stamp, limit: "-3" } : { limit: "-3" }, deps));
    const snapshot = pickSnapshot(snaps, citeDate);
    if (snapshot) return { snapshot, source: "cdx" };
    if (citeDate) return { snapshot: null, source: "none" };
  } catch (cdxErr) {
    try {
      const snaps = await availability(url, stamp, deps);
      return { snapshot: pickSnapshot(snaps, citeDate), source: snaps.length ? "availability" : "none" };
    } catch (availErr) {
      return { snapshot: null, source: "none", error: `${messageOf(cdxErr)}; ${messageOf(availErr)}` };
    }
  }
  return { snapshot: null, source: "none" };
}

const LIST_LIMIT = 240;

/**
 * Up to 240 monthly captures (one row per month, status 200) in the order CDX gives them.
 * One CDX query, cached apart from `findSnapshot`. Rejects on failure: the availability API returns one capture and cannot list.
 */
export async function listCaptures(url: string, deps: ArchiveDeps = {}): Promise<Snapshot[]> {
  return cdxCache.wrap(`${url}|monthly`, () => cdxQuery(url, { collapse: "timestamp:6", limit: `-${LIST_LIMIT}` }, deps));
}

/** The raw archived page (no Wayback toolbar), capped at 512 KB and cached. Null when the archive does not answer 200. */
export async function fetchSnapshotHtml(snap: Snapshot, deps: ArchiveDeps = {}): Promise<string | null> {
  return textCache.wrap(`${snap.timestamp}|${snap.original}`, async () => {
    const res = await safeFetch(waybackUrl(snap.timestamp, snap.original, true), { ...deps, readBody: true, timeoutMs: 12_000, maxBytes: 512 * 1024 });
    return res.status === 200 ? (res.body ?? null) : null;
  });
}

/** Test helper: forget every cached archive answer. */
export function __clearArchiveCaches(): void {
  (cdxCache as unknown as { map: Map<string, unknown> }).map.clear();
  (textCache as unknown as { map: Map<string, unknown> }).map.clear();
}
