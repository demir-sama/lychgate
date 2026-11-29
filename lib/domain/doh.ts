import { safeFetch, type SafeFetchOptions } from "../fetch/http";
import { TtlCache } from "../util/cache";

type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;
export type DohVerdict = "nxdomain" | "resolves" | "unknown";

/** DNS JSON API as served by dns.google. Status 3 is NXDOMAIN. */
export const DOH_ENDPOINT = "https://dns.google/resolve";

const RECORD_TYPES = ["A", "AAAA"] as const;
const ANSWER_TYPES = new Set([1, 28, 5]); // A, AAAA, CNAME

export function parseDohAnswer(json: unknown): DohVerdict {
  if (typeof json !== "object" || json === null) return "unknown";
  const { Status, Answer } = json as { Status?: unknown; Answer?: unknown };
  if (typeof Status !== "number") return "unknown";
  if (Status === 3) return "nxdomain";
  if (Status !== 0) return "unknown";
  const hasAddress = Array.isArray(Answer) && Answer.some((a: unknown) => typeof a === "object" && a !== null && ANSWER_TYPES.has((a as { type?: number }).type as number));
  return hasAddress ? "resolves" : "nxdomain";
}

const newCache = () => new TtlCache<Promise<DohVerdict>>(10 * 60_000, 2000);
let cache = newCache();

async function ask(host: string, deps: Deps): Promise<DohVerdict> {
  for (const type of RECORD_TYPES) {
    const res = await safeFetch(`${DOH_ENDPOINT}?name=${encodeURIComponent(host)}&type=${type}`, {
      ...deps,
      accept: "application/dns-json, application/json",
      readBody: true,
      maxBytes: 64 * 1024,
      timeoutMs: 5000,
    });
    if (res.status !== 200 || !res.body) return "unknown";
    let verdict: DohVerdict;
    try {
      verdict = parseDohAnswer(JSON.parse(res.body));
    } catch {
      return "unknown";
    }
    if (verdict !== "nxdomain") return verdict;
  }
  return "nxdomain";
}

/**
 * A second opinion for a transient resolver error. It only confirms NXDOMAIN: both the A and the AAAA
 * question must come back NXDOMAIN. Every other answer, error or malformed body is "unknown" or "resolves".
 * It never picks an address to connect to, so the SSRF guard's own resolution stays the only source of those.
 */
export function confirmViaDoh(hostname: string, deps: Deps = {}): Promise<DohVerdict> {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  const hit = cache.get(host);
  if (hit) return hit;
  const pending = ask(host, deps).catch((): DohVerdict => "unknown");
  cache.set(host, pending);
  return pending;
}

export function __clearDohCache(): void {
  cache = newCache();
}
