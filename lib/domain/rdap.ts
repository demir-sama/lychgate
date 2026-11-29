import { getDomain, getPublicSuffix } from "tldts";
import { safeFetch, type SafeFetchOptions } from "../fetch/http";
import { TtlCache } from "../util/cache";

export type RdapResult = { status: "found" | "not_found" | "unknown"; registered?: string; domain?: string; server?: string; note?: string };
type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;

const DAY = 24 * 3600_000;
const BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json";

export function registrableDomain(host: string): string | null {
  try {
    return getDomain(host, { allowPrivateDomains: false }) ?? null;
  } catch {
    return null;
  }
}

/** The registration date of an RDAP domain object as an ISO string, or undefined. */
export function parseRdapRegistration(json: unknown): string | undefined {
  const events = (json as { events?: unknown } | null | undefined)?.events;
  if (!Array.isArray(events)) return undefined;
  for (const e of events as unknown[]) {
    if (typeof e !== "object" || e === null) continue;
    const { eventAction, eventDate } = e as { eventAction?: unknown; eventDate?: unknown };
    if (eventAction !== "registration" || typeof eventDate !== "string") continue;
    const t = Date.parse(eventDate);
    return Number.isNaN(t) ? undefined : new Date(t).toISOString();
  }
  return undefined;
}

/** The RDAP base URL for a TLD from the IANA bootstrap registry: https preferred, always with a trailing slash. */
export function serverForTld(bootstrap: unknown, tld: string): string | null {
  const services = (bootstrap as { services?: unknown } | null | undefined)?.services;
  if (!Array.isArray(services)) return null;
  const wanted = tld.toLowerCase();
  for (const entry of services as unknown[]) {
    if (!Array.isArray(entry)) continue;
    const [tlds, urls] = entry as [unknown, unknown];
    if (!Array.isArray(tlds) || !Array.isArray(urls)) continue;
    if (!tlds.some((t) => typeof t === "string" && t.toLowerCase() === wanted)) continue;
    const pick = urls.find((u) => typeof u === "string" && u.startsWith("https://")) ?? urls[0];
    if (typeof pick !== "string" || !pick) return null;
    return pick.endsWith("/") ? pick : pick + "/";
  }
  return null;
}

let bootstrap: Promise<unknown> | null = null;
let bootstrapAt = 0;

function getBootstrap(deps: Deps): Promise<unknown> {
  if (bootstrap && Date.now() - bootstrapAt <= DAY) return bootstrap;
  bootstrapAt = Date.now();
  const pending = safeFetch(BOOTSTRAP_URL, { ...deps, readBody: true, timeoutMs: 10_000, accept: "application/json", maxBytes: 1024 * 1024 })
    .then((r): unknown => {
      if (r.status !== 200) throw new Error(`IANA bootstrap HTTP ${r.status}`);
      return JSON.parse(r.body ?? "{}");
    })
    .catch((e: unknown) => {
      bootstrap = null;
      throw e;
    });
  bootstrap = pending;
  return pending;
}

const cache = new TtlCache<Promise<RdapResult>>(12 * 3600_000, 2000);

async function lookup(domain: string, deps: Deps): Promise<RdapResult> {
  try {
    const tld = getPublicSuffix(domain, { allowPrivateDomains: false })?.split(".").pop();
    if (!tld) return { status: "unknown", domain, note: "no TLD" };
    const server = serverForTld(await getBootstrap(deps), tld);
    if (!server) return { status: "unknown", domain, note: `no RDAP service for .${tld}` };
    const res = await safeFetch(`${server}domain/${encodeURIComponent(domain)}`, { ...deps, readBody: true, timeoutMs: 8_000, accept: "application/rdap+json, application/json" });
    if (res.status === 404) return { status: "not_found", domain, server };
    if (res.status !== 200) return { status: "unknown", domain, server, note: `RDAP HTTP ${res.status}` };
    return { status: "found", domain, server, registered: parseRdapRegistration(JSON.parse(res.body ?? "{}")) };
  } catch (err) {
    return { status: "unknown", domain, note: err instanceof Error ? err.message : String(err) };
  }
}

/** Look up a host's registrable domain in RDAP. Never rejects; any doubt is status "unknown". */
export function lookupRdap(host: string, deps: Deps = {}): Promise<RdapResult> {
  const domain = registrableDomain(host);
  if (!domain) return Promise.resolve({ status: "unknown", note: "no registrable domain" });
  return cache.wrap(domain, () => lookup(domain, deps));
}
