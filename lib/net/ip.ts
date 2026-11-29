import ipaddr from "ipaddr.js";

/**
 * Address policy for outgoing requests. An address may be fetched only when it is plain global unicast.
 * Anything else is refused: private, loopback, link-local, CGNAT, multicast, reserved, documentation,
 * benchmarking, 6to4, Teredo, NAT64, unique-local, unspecified and broadcast addresses.
 *
 * IPv4-mapped and IPv4-compatible IPv6 addresses are judged by the IPv4 address they carry. The well-known
 * NAT64 prefix is always refused, whatever it carries.
 */

export type IpVerdict = { ok: true; normalized: string } | { ok: false; reason: string };

type Block = readonly [network: string, bits: number];

/** Refused even if the library ever classes them as unicast. */
const V4_BLOCKS: readonly Block[] = [
  ["0.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["169.254.0.0", 16], // link-local, holds the 169.254.169.254 metadata address
  ["192.0.0.0", 24], // IETF protocol assignments, holds 192.0.0.192
  ["198.18.0.0", 15], // benchmarking
  ["240.0.0.0", 4],
];

const V6_BLOCKS: readonly Block[] = [
  ["fd00:ec2::", 32], // AWS metadata
  ["64:ff9b:1::", 48], // local-use NAT64
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4
  ["2001::", 32], // Teredo
  ["100::", 64], // discard-only
];

const FAKE_IP_NET = ipaddr.IPv4.parse("198.18.0.0");
const NAT64_WKP = ipaddr.IPv6.parse("64:ff9b::");

/**
 * Local development only: a sandbox whose DNS proxy answers every lookup inside 198.18.0.0/15 can set
 * LYCHGATE_DEV_ALLOW_FAKE_IP=1. The switch is ignored in production and on Vercel.
 */
export function devFakeIpAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.LYCHGATE_DEV_ALLOW_FAKE_IP === "1" && env.NODE_ENV !== "production" && !env.VERCEL;
}

const refuse = (reason: string): IpVerdict => ({ ok: false, reason });

function judgeV4(addr: ipaddr.IPv4): IpVerdict {
  if (devFakeIpAllowed() && addr.match(FAKE_IP_NET, 15)) return { ok: true, normalized: addr.toString() };
  const range = addr.range();
  if (range !== "unicast") return refuse(`IPv4 ${range} address`);
  for (const [network, bits] of V4_BLOCKS) {
    if (addr.match(ipaddr.IPv4.parse(network), bits)) return refuse(`IPv4 reserved range ${network}/${bits}`);
  }
  return { ok: true, normalized: addr.toString() };
}

const quad = (bytes: number[]) => ipaddr.IPv4.parse(bytes.slice(12).join("."));

function judgeV6(addr: ipaddr.IPv6): IpVerdict {
  if (addr.isIPv4MappedAddress()) return judgeV4(addr.toIPv4Address());
  const bytes = addr.toByteArray();

  // ::a.b.c.d (deprecated IPv4-compatible), except :: and ::1
  const headZero = bytes.slice(0, 12).every((b) => b === 0);
  const tailIsUnspecifiedOrLoopback = bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0 && bytes[15] <= 1;
  if (headZero && !tailIsUnspecifiedOrLoopback) return judgeV4(quad(bytes));

  if (addr.match(NAT64_WKP, 96)) {
    const inner = judgeV4(quad(bytes));
    return inner.ok ? refuse("IPv6 NAT64 address") : inner;
  }

  const range = addr.range();
  if (range !== "unicast") return refuse(`IPv6 ${range} address`);
  for (const [network, bits] of V6_BLOCKS) {
    if (addr.match(ipaddr.IPv6.parse(network), bits)) return refuse(`IPv6 reserved range ${network}/${bits}`);
  }
  if ((bytes[0] & 0xe0) !== 0x20) return refuse("IPv6 outside global unicast 2000::/3");
  return { ok: true, normalized: addr.toNormalizedString() };
}

const unbracket = (s: string) => (s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1) : s);

export function checkIp(input: string): IpVerdict {
  const text = unbracket(input.trim());
  if (text.includes("%")) return refuse("IPv6 address with zone id");
  if (!ipaddr.isValid(text)) return refuse("not an IP address");
  // Only the dotted-quad form is accepted for IPv4. Hex, octal, decimal and short forms are refused
  // here; the URL parser has already rewritten them to dotted form before a hostname gets this far.
  if (text.includes(".") && !text.includes(":") && !ipaddr.IPv4.isValidFourPartDecimal(text)) {
    return refuse("non-canonical IPv4 literal");
  }
  const addr = ipaddr.parse(text);
  return addr.kind() === "ipv4" ? judgeV4(addr as ipaddr.IPv4) : judgeV6(addr as ipaddr.IPv6);
}

export function isPublicIp(input: string): boolean {
  return checkIp(input).ok;
}

export function isIpLiteral(host: string): boolean {
  return ipaddr.isValid(unbracket(host));
}
