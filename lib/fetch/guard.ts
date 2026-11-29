import { lookup as dnsLookup } from "node:dns/promises";
import { checkIp, isIpLiteral } from "../net/ip";

export type ResolvedAddress = { address: string; family: 4 | 6 };
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

/** Resolver errors worth a retry: serverless resolvers answer EBUSY or EAI_AGAIN under load. */
export const TRANSIENT_DNS = new Set(["EAI_AGAIN", "EBUSY", "ETIMEOUT", "ESERVFAIL", "ECONNREFUSED", "ETIMEDOUT", "EAI_FAIL", "EAI_SYSTEM"]);
/** Codes that mean "this name has no address". They are the only DNS failures treated as dead. */
export const NXDOMAIN_CODES = new Set(["ENOTFOUND", "ENODATA", "EAI_NONAME", "ENONAME"]);

export const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);

const DNS_RETRIES = 2;
const DNS_RETRY_STEP_MS = 150;
const DNS_CACHE_MS = 30_000;
const DNS_CACHE_MAX = 2000;

const INTERNAL_SUFFIXES = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home.arpa", ".corp", ".onion"];
const INTERNAL_NAMES = new Set(["localhost", "metadata", "metadata.google.internal", "instance-data", "instance-data.ec2.internal"]);

export class SsrfError extends Error {
  readonly code = "SSRF_BLOCKED";
  constructor(message: string) {
    super(message);
    this.name = "SsrfError";
  }
}

export class DnsError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "DnsError";
    this.code = code;
  }
}

const codeOf = (err: unknown): string => (err as { code?: string } | null | undefined)?.code ?? "";

async function systemLookup(hostname: string): Promise<ResolvedAddress[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const found = await dnsLookup(hostname, { all: true, verbatim: true });
      return found.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));
    } catch (err) {
      if (attempt >= DNS_RETRIES || !TRANSIENT_DNS.has(codeOf(err))) throw err;
      await new Promise((r) => setTimeout(r, DNS_RETRY_STEP_MS * (attempt + 1)));
    }
  }
}

const answers = new Map<string, { until: number; pending: Promise<ResolvedAddress[]> }>();

/**
 * System resolver with a 30 s cache per host. The cache makes the pre-flight check and the connect-time
 * check see the same answer, and halves resolver load during a scan. A failed lookup is not kept.
 */
export const defaultResolver: Resolver = (hostname) => {
  const key = hostname.toLowerCase();
  const now = Date.now();
  const cached = answers.get(key);
  if (cached && cached.until > now) return cached.pending;
  if (answers.size > DNS_CACHE_MAX) answers.clear();
  const pending = systemLookup(key);
  answers.set(key, { until: now + DNS_CACHE_MS, pending });
  pending.catch(() => answers.delete(key));
  return pending;
};

/** Shape checks that need no DNS. Throws SsrfError, returns the parsed URL. */
export function assertSafeUrlShape(input: string | URL): URL {
  let url: URL;
  try {
    url = new URL(typeof input === "string" ? input : input.href);
  } catch {
    throw new SsrfError("not a valid absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SsrfError(`scheme ${url.protocol} is not allowed`);
  if (url.username || url.password) throw new SsrfError("credentials in URL are not allowed");
  if (!ALLOWED_PORTS.has(url.port)) throw new SsrfError(`port ${url.port} is not allowed`);

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) throw new SsrfError("empty host");
  if (isIpLiteral(host)) {
    const verdict = checkIp(host);
    if (!verdict.ok) throw new SsrfError(`blocked address ${host}: ${verdict.reason}`);
    return url;
  }
  if (INTERNAL_NAMES.has(host) || INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new SsrfError(`blocked internal hostname ${host}`);
  }
  if (!host.includes(".")) throw new SsrfError(`single-label hostname ${host} is not allowed`);
  return url;
}

/**
 * Resolve a host and require EVERY returned address to be public. One private address in the answer
 * refuses the host, which defeats mixed answers used for DNS rebinding.
 */
export async function resolvePublic(hostname: string, resolver: Resolver = defaultResolver): Promise<ResolvedAddress[]> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIpLiteral(host)) {
    const verdict = checkIp(host);
    if (!verdict.ok) throw new SsrfError(`blocked address ${host}: ${verdict.reason}`);
    return [{ address: host, family: host.includes(":") ? 6 : 4 }];
  }

  let found: ResolvedAddress[];
  try {
    found = await resolver(host);
  } catch (err) {
    const code = (err as { code?: string } | null | undefined)?.code ?? "EDNS";
    throw new DnsError(`DNS lookup failed for ${host} (${code})`, code);
  }
  if (!found.length) throw new DnsError(`no DNS records for ${host}`, "ENODATA");
  for (const a of found) {
    const verdict = checkIp(a.address);
    if (!verdict.ok) throw new SsrfError(`${host} resolves to blocked address ${a.address}: ${verdict.reason}`);
  }
  return found;
}

/** Full pre-flight check: URL shape, then DNS. */
export async function assertPublicUrl(input: string | URL, resolver: Resolver = defaultResolver): Promise<URL> {
  const url = assertSafeUrlShape(input);
  await resolvePublic(url.hostname, resolver);
  return url;
}

type LookupResult = string | Array<{ address: string; family: number }>;
type LookupCallback = (err: NodeJS.ErrnoException | null, address?: LookupResult, family?: number) => void;

/**
 * A dns.lookup-compatible function for undici's `connect.lookup`. It runs when the socket connects, so the
 * address that was validated is the address that is dialled. That closes the rebinding gap between the
 * pre-flight check and the connection.
 */
export function createGuardedLookup(resolver: Resolver = defaultResolver) {
  return function guardedLookup(hostname: string, options: unknown, callback?: LookupCallback) {
    let done = callback;
    let opts = options as { all?: boolean; family?: number } | number | undefined;
    if (typeof options === "function") {
      done = options as LookupCallback;
      opts = undefined;
    }
    const wantAll = typeof opts === "object" && opts !== null && opts.all === true;
    const family = typeof opts === "number" ? opts : typeof opts === "object" && opts ? opts.family : undefined;

    resolvePublic(hostname, resolver).then(
      (addrs) => {
        const wanted = family === 4 || family === 6 ? addrs.filter((a) => a.family === family) : addrs;
        const list = wanted.length ? wanted : addrs;
        if (wantAll) done!(null, list.map((a) => ({ address: a.address, family: a.family })));
        else done!(null, list[0].address, list[0].family);
      },
      (err: NodeJS.ErrnoException) => {
        if (!err.code) err.code = "ESSRF";
        done!(err);
      },
    );
  };
}
