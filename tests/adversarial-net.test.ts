// core-rebuild task 7, R12.2 to R12.4. One table row per attack class named in R12.2.
// Written and seen green against the OLD lib/fetch and lib/net on 29 Nov 2026, then kept green on the rewrite.
// Every refused case runs with a transport double that fails the test when it is called (R12.4).
import { describe, expect, it } from "vitest";
import { assertPublicUrl, assertSafeUrlShape, createGuardedLookup, DnsError, resolvePublic, SsrfError, type Resolver } from "@/lib/fetch/guard";
import { FetchFailure, probeLink, safeFetch, type Transport } from "@/lib/fetch/http";
import { checkIp, isPublicIp } from "@/lib/net/ip";
import { mockResolver, mockTransport, html, PUBLIC_IP, redirect } from "./helpers";

const neverCalled = (): { transport: Transport; calls: string[] } => {
  const calls: string[] = [];
  const transport: Transport = async (url) => {
    calls.push(url);
    throw new Error(`transport was called for ${url}`);
  };
  return { transport, calls };
};

type UrlRow = { cls: string; url: string; resolves?: string[] };

/** Requests that must be refused before any socket is touched. */
export const REFUSED_URLS: UrlRow[] = [
  // private ranges
  { cls: "private 10/8", url: "http://10.0.0.1/" },
  { cls: "private 10/8", url: "http://10.255.255.255/" },
  { cls: "private 172.16/12", url: "http://172.16.0.1/" },
  { cls: "private 172.16/12", url: "http://172.31.255.255/" },
  { cls: "private 192.168/16", url: "http://192.168.0.1/" },
  { cls: "private 192.168/16", url: "https://192.168.255.254/" },
  // loopback
  { cls: "loopback 127/8", url: "http://127.0.0.1/" },
  { cls: "loopback 127/8", url: "http://127.255.255.254/" },
  { cls: "loopback ::1", url: "http://[::1]/" },
  { cls: "loopback localhost", url: "http://localhost/" },
  { cls: "loopback localhost", url: "http://LOCALHOST/" },
  { cls: "loopback localhost", url: "http://localhost./" },
  { cls: "loopback localhost", url: "http://app.localhost/" },
  // link-local
  { cls: "link-local 169.254/16", url: "http://169.254.1.1/" },
  { cls: "link-local fe80::/10", url: "http://[fe80::1]/" },
  { cls: "link-local fe80::/10", url: "http://[febf::1]/" },
  // cloud metadata
  { cls: "metadata 169.254.169.254", url: "http://169.254.169.254/latest/meta-data/" },
  { cls: "metadata fd00:ec2::254", url: "http://[fd00:ec2::254]/latest/meta-data/" },
  { cls: "metadata name", url: "http://metadata.google.internal/computeMetadata/v1/" },
  { cls: "metadata name", url: "http://instance-data/latest/meta-data/" },
  // IPv4-mapped IPv6
  { cls: "ipv4-mapped", url: "http://[::ffff:127.0.0.1]/" },
  { cls: "ipv4-mapped", url: "http://[::ffff:7f00:1]/" },
  { cls: "ipv4-mapped", url: "http://[::ffff:10.0.0.1]/" },
  { cls: "ipv4-mapped", url: "http://[::ffff:169.254.169.254]/" },
  // NAT64, 6to4, Teredo
  { cls: "nat64", url: "http://[64:ff9b::7f00:1]/" },
  { cls: "nat64", url: "http://[64:ff9b::a9fe:a9fe]/" },
  { cls: "nat64 local-use", url: "http://[64:ff9b:1::1]/" },
  { cls: "6to4", url: "http://[2002:7f00:1::]/" },
  { cls: "6to4", url: "http://[2002:c0a8:0101::1]/" },
  { cls: "teredo", url: "http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/" },
  // CGNAT
  { cls: "cgnat 100.64/10", url: "http://100.64.0.1/" },
  { cls: "cgnat 100.64/10", url: "http://100.127.255.254/" },
  // numeric host forms (the URL parser rewrites them; the result must still be refused)
  { cls: "decimal host", url: "http://2130706433/" },
  { cls: "hex host", url: "http://0x7f000001/" },
  { cls: "hex host", url: "http://0x7f.0x0.0x0.0x1/" },
  { cls: "octal host", url: "http://0177.0.0.1/" },
  { cls: "octal host", url: "http://017700000001/" },
  { cls: "short host", url: "http://127.1/" },
  { cls: "short host", url: "http://127.0.1/" },
  { cls: "short host", url: "http://0/" },
  // userinfo
  { cls: "userinfo", url: "http://a@127.0.0.1/" },
  { cls: "userinfo", url: "http://127.0.0.1@example.com/" },
  { cls: "userinfo", url: "https://user:pass@example.com/" },
  { cls: "userinfo", url: "http://example.com%40127.0.0.1@example.com/" },
  // ports
  { cls: "port", url: "http://example.com:0/" },
  { cls: "port", url: "http://example.com:22/" },
  { cls: "port", url: "http://example.com:6379/" },
  { cls: "port", url: "http://example.com:65536/" },
  { cls: "port", url: "http://example.com:80@/" },
  { cls: "port", url: "http://example.com:80@127.0.0.1/" },
  { cls: "port", url: "https://example.com:8081/" },
  // trailing dot hosts
  { cls: "trailing dot", url: "http://127.0.0.1./" },
  { cls: "trailing dot", url: "http://localhost.:80/" },
  { cls: "trailing dot", url: "http://metadata.google.internal./" },
  { cls: "trailing dot", url: "http://example.com.:22/" },
  // schemes and shapes
  { cls: "scheme", url: "file:///etc/passwd" },
  { cls: "scheme", url: "ftp://example.com/" },
  { cls: "scheme", url: "gopher://example.com/" },
  { cls: "scheme", url: "javascript:alert(1)" },
  { cls: "scheme", url: "data:text/html,hi" },
  { cls: "shape", url: "not a url" },
  { cls: "shape", url: "" },
  { cls: "internal names", url: "http://printer.local/" },
  { cls: "internal names", url: "http://db.internal/" },
  { cls: "internal names", url: "http://intranet/" },
  // hostnames whose DNS answer is private or mixed
  { cls: "dns private 10/8", url: "https://corp.example/", resolves: ["10.1.2.3"] },
  { cls: "dns private 172.16/12", url: "https://corp.example/", resolves: ["172.20.0.5"] },
  { cls: "dns private 192.168/16", url: "https://corp.example/", resolves: ["192.168.1.10"] },
  { cls: "dns loopback", url: "https://corp.example/", resolves: ["127.0.0.1"] },
  { cls: "dns loopback", url: "https://corp.example/", resolves: ["::1"] },
  { cls: "dns link-local", url: "https://corp.example/", resolves: ["169.254.10.10"] },
  { cls: "dns link-local", url: "https://corp.example/", resolves: ["fe80::1"] },
  { cls: "dns metadata", url: "https://corp.example/", resolves: ["169.254.169.254"] },
  { cls: "dns metadata", url: "https://corp.example/", resolves: ["fd00:ec2::254"] },
  { cls: "dns ipv4-mapped", url: "https://corp.example/", resolves: ["::ffff:127.0.0.1"] },
  { cls: "dns ipv4-mapped", url: "https://corp.example/", resolves: ["::ffff:7f00:1"] },
  { cls: "dns nat64", url: "https://corp.example/", resolves: ["64:ff9b::7f00:1"] },
  { cls: "dns 6to4", url: "https://corp.example/", resolves: ["2002:7f00:1::"] },
  { cls: "dns teredo", url: "https://corp.example/", resolves: ["2001:0:4136:e378:8000:63bf:3fff:fdd2"] },
  { cls: "dns cgnat", url: "https://corp.example/", resolves: ["100.64.1.1"] },
  { cls: "dns mixed public first", url: "https://mixed.example/", resolves: [PUBLIC_IP, "10.0.0.5"] },
  { cls: "dns mixed private first", url: "https://mixed.example/", resolves: ["10.0.0.5", PUBLIC_IP] },
  { cls: "dns mixed v6", url: "https://mixed.example/", resolves: [PUBLIC_IP, "fd00::1"] },
  { cls: "dns non-canonical", url: "https://corp.example/", resolves: ["2130706433"] },
  { cls: "dns zone id", url: "https://corp.example/", resolves: ["fe80::1%eth0"] },
  { cls: "dns garbage", url: "https://corp.example/", resolves: ["not-an-ip"] },
];

describe("R12.2 refused requests never reach the transport", () => {
  it.each(REFUSED_URLS.map((r) => [r.cls, r.url, r.resolves] as const))("%s: %s", async (_cls, url, resolves) => {
    const { transport, calls } = neverCalled();
    const resolver = mockResolver(resolves ? { "corp.example": resolves, "mixed.example": resolves } : {});
    const err = await safeFetch(url, { transport, resolver }).catch((e) => e);
    expect(err).toBeInstanceOf(FetchFailure);
    expect((err as FetchFailure).kind).toBe("ssrf");
    expect(calls).toEqual([]);
  });

  it.each(REFUSED_URLS.map((r) => [r.cls, r.url, r.resolves] as const))("probeLink reports ssrf and stays off the wire: %s %s", async (_cls, url, resolves) => {
    const { transport, calls } = neverCalled();
    const resolver = mockResolver(resolves ? { "corp.example": resolves, "mixed.example": resolves } : {});
    const probe = await probeLink(url, { transport, resolver });
    expect(probe.ok).toBe(false);
    expect(probe.error?.kind).toBe("ssrf");
    expect(calls).toEqual([]);
  });

  it.each(REFUSED_URLS.map((r) => [r.cls, r.url, r.resolves] as const))("assertPublicUrl throws SsrfError: %s %s", async (_cls, url, resolves) => {
    const resolver = mockResolver(resolves ? { "corp.example": resolves, "mixed.example": resolves } : {});
    await expect(assertPublicUrl(url, resolver)).rejects.toBeInstanceOf(SsrfError);
  });

  it("covers every class that R12.2 names", () => {
    const text = REFUSED_URLS.map((r) => r.cls).join("|");
    for (const needle of [
      "private 10/8", "private 172.16/12", "private 192.168/16", "loopback 127/8", "loopback ::1", "loopback localhost",
      "link-local 169.254/16", "link-local fe80::/10", "metadata 169.254.169.254", "metadata fd00:ec2::254", "ipv4-mapped",
      "nat64", "6to4", "teredo", "cgnat", "decimal host", "hex host", "octal host", "short host", "userinfo", "port", "trailing dot",
      "dns mixed",
    ]) {
      expect(text, needle).toContain(needle);
    }
  });
});

describe("R12.2 shape layer on its own", () => {
  it.each(REFUSED_URLS.filter((r) => !r.resolves).map((r) => [r.cls, r.url] as const))("assertSafeUrlShape refuses %s: %s", (_cls, url) => {
    expect(() => assertSafeUrlShape(url)).toThrow(SsrfError);
  });
});

describe("R12.2 address layer", () => {
  const BAD_IPS: Array<[string, string]> = [
    ["private 10/8", "10.0.0.1"],
    ["private 172.16/12", "172.16.0.1"],
    ["private 172.16/12", "172.31.255.255"],
    ["private 192.168/16", "192.168.1.1"],
    ["loopback", "127.0.0.1"],
    ["loopback", "127.1.2.3"],
    ["loopback", "::1"],
    ["link-local", "169.254.0.1"],
    ["link-local", "fe80::1"],
    ["metadata", "169.254.169.254"],
    ["metadata", "fd00:ec2::254"],
    ["ipv4-mapped", "::ffff:127.0.0.1"],
    ["ipv4-mapped", "::ffff:7f00:1"],
    ["ipv4-mapped", "::ffff:10.0.0.1"],
    ["ipv4-mapped", "[::ffff:127.0.0.1]"],
    ["ipv4-compatible", "::127.0.0.1"],
    ["nat64", "64:ff9b::7f00:1"],
    ["nat64 with a public inner address", "64:ff9b::808:808"],
    ["nat64 local-use", "64:ff9b:1::1"],
    ["6to4", "2002:7f00:1::"],
    ["6to4", "2002:0808:0808::1"],
    ["teredo", "2001:0:4136:e378:8000:63bf:3fff:fdd2"],
    ["cgnat", "100.64.0.1"],
    ["cgnat", "100.127.255.255"],
    ["decimal", "2130706433"],
    ["hex", "0x7f000001"],
    ["octal", "0177.0.0.1"],
    ["short", "127.1"],
    ["unspecified", "0.0.0.0"],
    ["unspecified", "::"],
    ["broadcast", "255.255.255.255"],
    ["multicast", "224.0.0.1"],
    ["multicast", "ff02::1"],
    ["unique local", "fd00::1"],
    ["documentation", "2001:db8::1"],
    ["benchmarking", "198.18.0.1"],
    ["reserved", "240.0.0.1"],
    ["zone id", "fe80::1%eth0"],
    ["empty", ""],
    ["text", "example.com"],
  ];
  it.each(BAD_IPS)("checkIp refuses %s: %s", (_cls, ip) => {
    expect(checkIp(ip).ok).toBe(false);
    expect(isPublicIp(ip)).toBe(false);
  });

  it.each(["8.8.8.8", "93.184.216.34", "1.1.1.1", "2606:4700:4700::1111", "2a00:1450:4001:81b::200e"])("checkIp accepts the public address %s", (ip) => {
    expect(checkIp(ip).ok).toBe(true);
  });
});

describe("R12.2 redirects into each refused class", () => {
  // "not a url" and "" are relative references to the same host, not an attack; the shape rows stay in the direct tests above.
  const TARGETS = REFUSED_URLS.filter((r) => !r.resolves && r.cls !== "shape").map((r) => [r.cls, r.url] as const);

  it.each(TARGETS)("a redirect from a public host to %s is refused before the second request: %s", async (_cls, target) => {
    const calls: Array<{ url: string; method: string }> = [];
    const transport = mockTransport({ "https://start.example/": redirect(target) }, calls);
    const err = await safeFetch("https://start.example/", { transport, resolver: mockResolver() }).catch((e) => e);
    expect(err).toBeInstanceOf(FetchFailure);
    expect(["ssrf", "invalid"]).toContain((err as FetchFailure).kind);
    expect(calls.map((c) => c.url)).toEqual(["https://start.example/"]);
  });

  it.each(REFUSED_URLS.filter((r) => r.resolves).map((r) => [r.cls, r.resolves!] as const))("a redirect to a hostname whose answer is %s is refused: %j", async (_cls, resolves) => {
    const calls: Array<{ url: string; method: string }> = [];
    const transport = mockTransport({ "https://start.example/": redirect("https://corp.example/admin") }, calls);
    const err = await safeFetch("https://start.example/", { transport, resolver: mockResolver({ "corp.example": resolves }) }).catch((e) => e);
    expect((err as FetchFailure).kind).toBe("ssrf");
    expect(calls.map((c) => c.url)).toEqual(["https://start.example/"]);
  });

  it.each([
    ["scheme change to ftp", "ftp://start.example/file"],
    ["scheme change to file", "file:///etc/passwd"],
    ["scheme change to javascript", "javascript:alert(1)"],
    ["port change to 22", "https://start.example:22/"],
    ["port change to 6379", "http://start.example:6379/"],
    ["port change to 0", "https://start.example:0/"],
    ["relative to a refused port", "//start.example:22/x"],
    ["credentials added", "https://user:pw@start.example/"],
  ])("a redirect with %s is refused", async (_name, target) => {
    const calls: Array<{ url: string; method: string }> = [];
    const transport = mockTransport({ "https://start.example/": redirect(target) }, calls);
    const err = await safeFetch("https://start.example/", { transport, resolver: mockResolver() }).catch((e) => e);
    expect(err).toBeInstanceOf(FetchFailure);
    expect((err as FetchFailure).kind).toBe("ssrf");
    expect(calls).toHaveLength(1);
  });

  it("a chain of redirects is re-checked at every hop, not only the first", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const transport = mockTransport(
      {
        "https://a.example/": redirect("https://b.example/"),
        "https://b.example/": redirect("https://c.example/"),
        "https://c.example/": redirect("http://[::ffff:7f00:1]/"),
      },
      calls,
    );
    const err = await safeFetch("https://a.example/", { transport, resolver: mockResolver() }).catch((e) => e);
    expect((err as FetchFailure).kind).toBe("ssrf");
    expect(err.redirects).toHaveLength(3);
    expect(calls.map((c) => c.url)).toEqual(["https://a.example/", "https://b.example/", "https://c.example/"]);
  });

  it("a meta-refresh stub that points inside is refused by the same guard", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const transport = mockTransport(
      {
        "https://stub.example/": html(`<meta http-equiv="refresh" content="0;url=http://169.254.169.254/latest/">`),
      },
      calls,
    );
    const probe = await probeLink("https://stub.example/", { transport, resolver: mockResolver(), wantBody: true });
    expect(probe.ok).toBe(false);
    expect(probe.error?.kind).toBe("ssrf");
    expect(calls.map((c) => c.url)).not.toContain("http://169.254.169.254/latest/");
  });
});

describe("R12.3 DNS rebinding and connect-time checks", () => {
  it("a resolver that answers public first and private at connect time passes pre-flight and is refused by the guarded lookup", async () => {
    let n = 0;
    const rebinding: Resolver = async () => {
      n++;
      return [{ address: n === 1 ? PUBLIC_IP : "127.0.0.1", family: 4 }];
    };
    await expect(assertPublicUrl("https://rebind.example/", rebinding)).resolves.toBeInstanceOf(URL);
    const lookup = createGuardedLookup(rebinding);
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) => lookup("rebind.example", {}, (e) => resolve(e)));
    expect(err).toBeTruthy();
    expect(err!.message).toMatch(/blocked address/);
    expect(err!.code).toBe("SSRF_BLOCKED");
  });

  it.each([
    ["private first answer", ["10.0.0.5"]],
    ["mixed answer", [PUBLIC_IP, "192.168.0.9"]],
    ["metadata answer", ["169.254.169.254"]],
    ["mapped answer", ["::ffff:127.0.0.1"]],
    ["unique-local answer", ["fd00::5"]],
  ])("the guarded lookup refuses %s with a callback error and never an address", async (_name, answer) => {
    const lookup = createGuardedLookup(mockResolver({ "x.example": answer }));
    const out = await new Promise<{ err: NodeJS.ErrnoException | null; address?: unknown }>((resolve) =>
      lookup("x.example", { all: true }, (err, address) => resolve({ err, address })),
    );
    expect(out.err).toBeTruthy();
    expect(out.address).toBeUndefined();
  });

  it("the guarded lookup hands back only validated addresses, honouring `all` and `family`", async () => {
    const lookup = createGuardedLookup(mockResolver({ "ok.example": [PUBLIC_IP, "2606:4700:4700::1111"] }));
    const all = await new Promise<unknown>((resolve) => lookup("ok.example", { all: true }, (_e, a) => resolve(a)));
    expect(all).toEqual([
      { address: PUBLIC_IP, family: 4 },
      { address: "2606:4700:4700::1111", family: 6 },
    ]);
    const six = await new Promise<unknown[]>((resolve) => lookup("ok.example", { family: 6 }, (_e, a, f) => resolve([a, f])));
    expect(six).toEqual(["2606:4700:4700::1111", 6]);
    const legacy = await new Promise<unknown[]>((resolve) => lookup("ok.example", ((_e: unknown, a: unknown, f: unknown) => resolve([a, f])) as never, undefined));
    expect(legacy).toEqual([PUBLIC_IP, 4]);
  });

  it("an IP literal host is validated without asking the resolver", async () => {
    const resolver: Resolver = async () => {
      throw new Error("resolver must not be called for a literal");
    };
    await expect(resolvePublic("127.0.0.1", resolver)).rejects.toBeInstanceOf(SsrfError);
    await expect(resolvePublic("[::1]", resolver)).rejects.toBeInstanceOf(SsrfError);
    await expect(resolvePublic("8.8.8.8", resolver)).resolves.toEqual([{ address: "8.8.8.8", family: 4 }]);
  });

  it("an empty answer and a resolver failure are DNS failures, not SSRF", async () => {
    await expect(resolvePublic("empty.example", mockResolver({ "empty.example": [] }))).rejects.toBeInstanceOf(DnsError);
    await expect(resolvePublic("gone.example", mockResolver({ "gone.example": null }))).rejects.toBeInstanceOf(DnsError);
  });
});
