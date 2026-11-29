import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MESSAGES, allowlistTransport, fetchSnapshotPage, validateMirrorInput } from "@/lib/mirror/fetch";
import { html, mockResolver, mockTransport, redirect } from "./helpers";

const TS = "20120601123456";
const URL_ = "https://example.com/dir/page.html";
const UP = (ts: string, u: string) => `https://web.archive.org/web/${ts}id_/${u}`;
const page = (body = "<p>Hello</p>") => html(body, "T");

function run(routes: Parameters<typeof mockTransport>[0], url = URL_, ts = TS, extra: Record<string, unknown> = {}) {
  const calls: Array<{ url: string; method: string }> = [];
  const transport = mockTransport(routes, calls);
  return { calls, p: fetchSnapshotPage(url, ts, { transport, resolver: mockResolver(), ...extra }) };
}

describe("fetchSnapshotPage (R1)", () => {
  it("requests only the id_ address and reads the true capture from the final URL (R1.3, R1.8)", async () => {
    const { calls, p } = run({ [UP(TS, URL_)]: page() });
    const r = await p;
    expect(calls.map((c) => c.url)).toEqual([UP(TS, URL_)]);
    expect(r).toMatchObject({
      ok: true,
      snapshotTimestamp: TS,
      original: URL_,
      snapshotUrl: `https://web.archive.org/web/${TS}/${URL_}`,
      truncated: false,
    });
    expect((r as { html: string }).html).toContain("Hello");
  });

  it("follows a redirect inside the host and uses the nearer capture date (R1.5, R1.8)", async () => {
    const { calls, p } = run({
      [UP(TS, URL_)]: redirect(UP("20120603101010", URL_)),
      [UP("20120603101010", URL_)]: page(),
    });
    const r = await p;
    expect(calls).toHaveLength(2);
    expect(r).toMatchObject({ ok: true, snapshotTimestamp: "20120603101010", snapshotUrl: `https://web.archive.org/web/20120603101010/${URL_}` });
  });

  it.each([
    ["another host", "https://evil.test/x"],
    ["the metadata address", "http://169.254.169.254/latest/meta-data/"],
    ["a private address", "http://10.0.0.5/"],
    ["a non-replay path on the archive", "https://web.archive.org/save/https://example.com/"],
    ["the archive over http", `http://web.archive.org/web/${TS}id_/${URL_}`],
    ["another archive subdomain", `https://evil.web.archive.org/web/${TS}id_/${URL_}`],
  ])("refuses a redirect to %s and never calls the inner transport for it (R1.4, R7.5)", async (_n, to) => {
    const { calls, p } = run({ [UP(TS, URL_)]: redirect(to), [to]: page("<p>should not be read</p>") });
    const r = await p;
    expect(r).toMatchObject({ ok: false, reason: "refused" });
    expect(calls.map((c) => c.url)).toEqual([UP(TS, URL_)]);
  });

  it.each([
    [404, "no-snapshot"],
    [429, "archive-busy"],
    [500, "archive-busy"],
    [503, "archive-busy"],
    [403, "unavailable"],
    [410, "unavailable"],
    [400, "unavailable"],
  ])("maps upstream %i to %s (R1.6)", async (status, reason) => {
    const { p } = run({ [UP(TS, URL_)]: status });
    const r = await p;
    expect(r).toMatchObject({ ok: false, reason, snapshotUrl: `https://web.archive.org/web/${TS}/${URL_}` });
    expect((r as { message: string }).message).toBe(MESSAGES[reason as keyof typeof MESSAGES]);
  });

  it("maps a DNS failure and a transport error to unavailable, and an SSRF refusal to refused (R1.6)", async () => {
    const dns = await fetchSnapshotPage(URL_, TS, { transport: mockTransport({}), resolver: mockResolver({ "web.archive.org": null }) });
    expect(dns).toMatchObject({ ok: false, reason: "unavailable" });
    const boom = await fetchSnapshotPage(URL_, TS, {
      transport: async () => {
        throw new Error("socket hang up");
      },
      resolver: mockResolver(),
    });
    expect(boom).toMatchObject({ ok: false, reason: "unavailable" });
    const private_ = await fetchSnapshotPage(URL_, TS, { transport: mockTransport({}), resolver: mockResolver({ "web.archive.org": ["10.0.0.1"] }) });
    expect(private_).toMatchObject({ ok: false, reason: "refused" });
  });

  it("times out (R1.5)", async () => {
    const transport = (_u: string, init: { signal: AbortSignal }) =>
      new Promise<Response>((_res, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))));
    const r = await fetchSnapshotPage(URL_, TS, { transport, resolver: mockResolver(), timeoutMs: 30 });
    expect(r).toMatchObject({ ok: false, reason: "timeout" });
  });

  it("answers not-html for another content type and discards the body (R1.7)", async () => {
    const { p } = run({ [UP(TS, URL_)]: new Response("{}", { status: 200, headers: { "content-type": "application/json" } }) });
    expect(await p).toMatchObject({ ok: false, reason: "not-html" });
    const none = run({ [UP(TS, URL_)]: new Response("x", { status: 200 }) });
    expect(await none.p).toMatchObject({ ok: false, reason: "not-html" });
  });

  it("caps the body at 1 MiB and says so (R1.5)", async () => {
    const big = "a".repeat(1_048_576 + 5000);
    const { p } = run({ [UP(TS, URL_)]: new Response(big, { status: 200, headers: { "content-type": "text/html" } }) });
    const r = await p;
    expect(r).toMatchObject({ ok: true, truncated: true });
    expect((r as { html: string }).html.length).toBe(1_048_576);
  });

  it("returns redirect-stub when the archive recorded a different page (R1.9)", async () => {
    const other = "https://other.example.org/new";
    const { p } = run({ [UP(TS, URL_)]: redirect(UP(TS, other)), [UP(TS, other)]: page() });
    const r = await p;
    expect(r).toMatchObject({ ok: false, reason: "redirect-stub" });
    expect((r as { message: string }).message).toContain(other);
  });

  it("ignores scheme, a leading www. and a trailing slash when comparing (R1.9)", async () => {
    const { p } = run({ [UP(TS, "https://www.example.com/a")]: redirect(UP(TS, "http://example.com/a/")), [UP(TS, "http://example.com/a/")]: page() }, "https://www.example.com/a");
    expect(await p).toMatchObject({ ok: true, original: "http://example.com/a/" });
  });

  it("sends only default headers and an Accept of text/html (R1.10)", async () => {
    const seen: Array<Record<string, string>> = [];
    await fetchSnapshotPage(URL_, TS, {
      resolver: mockResolver(),
      transport: async (_u, init) => {
        seen.push(init.headers);
        return page();
      },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.accept).toBe("text/html");
    for (const k of Object.keys(seen[0]!)) expect(["user-agent", "accept", "accept-language"]).toContain(k.toLowerCase());
  });
});

describe("input validation (R1.2)", () => {
  const bad: Array<[string, unknown, unknown]> = [
    ["short timestamp", URL_, "2012"],
    ["letters in timestamp", URL_, "2012060112345a"],
    ["15 digits", URL_, "201206011234567"],
    ["ftp", "ftp://example.com/", TS],
    ["javascript", "javascript:alert(1)", TS],
    ["credentials", "https://u:p@example.com/", TS],
    ["not a URL", "example", TS],
    ["empty", "", TS],
    ["too long", "https://example.com/" + "a".repeat(2100), TS],
    ["an archive address", `https://web.archive.org/web/${TS}/${URL_}`, TS],
    ["archive.today", "https://archive.ph/abcd", TS],
    ["number", 5, TS],
    ["number timestamp", URL_, 20120601123456],
  ];
  it.each(bad)("refuses %s before any request", async (_n, url, ts) => {
    const calls: Array<{ url: string; method: string }> = [];
    const r = await fetchSnapshotPage(url as string, ts as string, { transport: mockTransport({}, calls), resolver: mockResolver() });
    expect(r).toMatchObject({ ok: false, reason: "invalid" });
    expect(calls).toHaveLength(0);
  });

  it("accepts a plain address and drops the fragment", () => {
    expect(validateMirrorInput("https://example.com/a#frag", TS)).toEqual({ ok: true, url: "https://example.com/a", timestamp: TS });
  });

  it("never throws and makes no call for any invalid input (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string(), fc.constant(undefined), fc.constant(null), fc.integer()), fc.oneof(fc.string(), fc.stringMatching(/^\d{14}$/)), async (url, ts) => {
        const calls: Array<{ url: string; method: string }> = [];
        const v = validateMirrorInput(url, ts);
        const r = await fetchSnapshotPage(url as string, ts, { transport: mockTransport({}, calls), resolver: mockResolver() });
        if (!v.ok) {
          expect(r).toMatchObject({ ok: false, reason: "invalid" });
          expect(calls).toHaveLength(0);
        }
        expect(typeof r.ok).toBe("boolean");
      }),
      { numRuns: 150 },
    );
  });
});

describe("allowlistTransport (R1.4)", () => {
  it("lets only the replay address through", async () => {
    const calls: string[] = [];
    const t = allowlistTransport(async (u) => {
      calls.push(u);
      return new Response("ok");
    });
    const init = { method: "GET" as const, headers: {}, signal: new AbortController().signal };
    await t(UP(TS, URL_), init);
    await expect(t("https://example.com/", init)).rejects.toMatchObject({ kind: "ssrf" });
    await expect(t("https://web.archive.org:8443/web/1/https://a.test/", init)).rejects.toMatchObject({ kind: "ssrf" });
    await expect(t("nonsense", init)).rejects.toMatchObject({ kind: "ssrf" });
    expect(calls).toEqual([UP(TS, URL_)]);
  });
});
