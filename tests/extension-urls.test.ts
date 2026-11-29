import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { canonicalKey, filterLinks, buildRequestBody } from "../extension/lib/urls.js";
import { MAX_URLS } from "../extension/lib/config.js";
import { canonicalUrl } from "../lib/util/url";

const PAGE = "https://Example.com/a/b?x=1#sec";

function urlsOf(hrefs: string[], page = PAGE) {
  return filterLinks(hrefs, page).urls;
}

describe("filterLinks: scheme rules (R4.2)", () => {
  it("keeps http and https", () => {
    expect(urlsOf(["http://news.example.org/a", "https://news.example.org/b"])).toEqual([
      "http://news.example.org/a",
      "https://news.example.org/b",
    ]);
  });

  it.each([
    "mailto:a@example.org",
    "tel:+123456",
    "javascript:alert(1)",
    "data:text/html,hi",
    "blob:https://example.org/abc",
    "file:///etc/passwd",
    "ftp://example.org/x",
    "chrome://settings",
    "chrome-extension://abcdefghijklmnopabcdefghijklmnop/x.html",
    "about:blank",
    "http://",
    "",
  ])("skips %s", (href) => {
    expect(urlsOf([href])).toEqual([]);
  });
});

describe("filterLinks: private targets (R4.4)", () => {
  it.each([
    "http://localhost/x",
    "http://app.localhost/",
    "http://printer.local/",
    "http://svc.internal/",
    "http://nas.lan/",
    "http://router.home.arpa/",
    "http://wiki.corp/",
    "http://hr.intranet/",
    "http://intranet/",
    "http://127.0.0.1/",
    "http://8.8.8.8/",
    "http://[::1]/",
    "http://[2001:db8::1]/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://user:pw@news.example.org/",
    "http://news.example.org:3000/",
    "http://news.example.org:22/",
    "https://news.example.org/" + "a".repeat(2100),
  ])("skips %s", (href) => {
    expect(urlsOf([href])).toEqual([]);
  });

  it("keeps the allowed ports", () => {
    const hrefs = [
      "http://news.example.org:8080/",
      "https://news.example.org:8443/",
      "https://news.example.org:80/",
      "http://news.example.org:443/",
    ];
    expect(urlsOf(hrefs)).toHaveLength(4);
  });

  it("counts the reasons it skipped", () => {
    const r = filterLinks(["mailto:a@b.co", "http://localhost/", "#top", "https://news.example.org/"], PAGE);
    expect(r.urls).toEqual(["https://news.example.org/"]);
    const skipped = Object.values(r.skipped).reduce((a, b) => a + b, 0);
    expect(skipped).toBe(3);
  });
});

describe("filterLinks: the page itself (R4.3)", () => {
  it.each([
    "#top",
    "#",
    "https://example.com/a/b?x=1",
    "https://example.com/a/b?x=1#other",
    "https://EXAMPLE.com./a/b?x=1#z",
    "https://example.com:443/a/b?x=1",
    "/a/b?x=1",
  ])("skips the self link %s", (href) => {
    expect(urlsOf([href])).toEqual([]);
  });

  it("keeps a different query or path", () => {
    expect(urlsOf(["https://example.com/a/b?x=2", "https://example.com/a/b/"])).toHaveLength(2);
  });

  it("treats no link as a self link when the page address does not parse", () => {
    expect(urlsOf(["https://news.example.org/x"], "not a url")).toEqual(["https://news.example.org/x"]);
  });
});

describe("filterLinks: order, uniqueness, cap (R4.5)", () => {
  it("is unique by canonical key in order of first appearance", () => {
    const r = filterLinks(
      ["https://b.example.org/", "https://a.example.org/#x", "https://B.example.org/", "https://a.example.org/"],
      PAGE,
    );
    expect(r.urls).toEqual(["https://b.example.org/", "https://a.example.org/"]);
    expect(r.total).toBe(2);
  });

  it("cuts to 100 and reports the total", () => {
    const hrefs = Array.from({ length: 150 }, (_, i) => `https://site${i}.example.org/`);
    const r = filterLinks(hrefs, PAGE);
    expect(r.urls).toHaveLength(MAX_URLS);
    expect(r.urls[0]).toBe("https://site0.example.org/");
    expect(r.urls[99]).toBe("https://site99.example.org/");
    expect(r.total).toBe(150);
  });
});

describe("filterLinks: properties (R4.6)", () => {
  const privateHrefs = ["http://127.0.0.1/", "http://localhost/", "http://[::1]/", "http://intranet/", "http://a.lan/"];
  const hrefArb = fc.oneof(fc.webUrl(), fc.constantFrom(...privateHrefs), fc.string(), fc.webUrl({ withFragments: true }));

  it("never throws, whatever the input", () => {
    fc.assert(
      fc.property(fc.array(fc.string()), fc.string(), (hrefs, page) => {
        const r = filterLinks(hrefs, page);
        expect(Array.isArray(r.urls)).toBe(true);
      }),
    );
    expect(() => filterLinks(null as unknown as string[], PAGE)).not.toThrow();
    expect(() => filterLinks([1, null, {}] as unknown as string[], PAGE)).not.toThrow();
  });

  it("returns at most 100, with total at least the length, and no private or IP entry", () => {
    fc.assert(
      fc.property(fc.array(hrefArb, { maxLength: 250 }), fc.oneof(fc.webUrl(), fc.string()), (hrefs, page) => {
        const r = filterLinks(hrefs, page);
        expect(r.urls.length).toBeLessThanOrEqual(100);
        expect(r.total).toBeGreaterThanOrEqual(r.urls.length);
        const keys = new Set<string>();
        for (const entry of r.urls) {
          const u = new URL(entry);
          expect(["http:", "https:"]).toContain(u.protocol);
          const host = u.hostname.replace(/\.+$/, "");
          expect(host).toContain(".");
          expect(host.includes(":") || host.startsWith("[")).toBe(false);
          expect(/^\d+(\.\d+){0,3}$/.test(host)).toBe(false);
          expect(host === "localhost" || host.endsWith(".localhost")).toBe(false);
          expect(/\.(local|internal|lan|corp|intranet)$|\.home\.arpa$/.test(host)).toBe(false);
          expect(u.username + u.password).toBe("");
          if (u.port) expect(["80", "443", "8080", "8443"]).toContain(u.port);
          expect(entry.length).toBeLessThanOrEqual(2048);
          expect(keys.has(entry)).toBe(false);
          keys.add(entry);
        }
      }),
    );
  });
});

describe("canonicalKey (R4.7)", () => {
  it("equals canonicalUrl with the fragment dropped, and is idempotent", () => {
    fc.assert(
      fc.property(fc.webUrl({ withFragments: true, withQueryParameters: true }), (u) => {
        const noFragment = u.split("#")[0];
        const key = canonicalKey(u);
        expect(key).toBe(canonicalUrl(noFragment));
        expect(key).toBe(canonicalUrl(u));
        expect(canonicalKey(key as string)).toBe(key);
      }),
    );
  });

  it("agrees with canonicalUrl on arbitrary strings (null for non-http)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(canonicalKey(s)).toBe(canonicalUrl(s));
      }),
    );
    expect(canonicalKey("mailto:a@b.co")).toBeNull();
    expect(canonicalKey("https://Example.com./x#y")).toBe("https://example.com/x");
  });
});

describe("buildRequestBody (R4.8)", () => {
  it("is exactly {urls:[...]}", () => {
    expect(buildRequestBody(["https://a.example.org/"])).toBe('{"urls":["https://a.example.org/"]}');
  });

  it("parses to exactly the key urls, at most 100, and never holds the page address", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.webUrl({ withFragments: true }), fc.string()), { maxLength: 250 }), fc.webUrl(), (hrefs, page) => {
        const withSelf = [...hrefs, page, page + "#frag"];
        const { urls } = filterLinks(withSelf, page);
        const body = JSON.parse(buildRequestBody(urls));
        expect(Object.keys(body)).toEqual(["urls"]);
        expect(body.urls.length).toBeLessThanOrEqual(100);
        const pageKey = canonicalKey(page);
        for (const entry of body.urls as string[]) expect(canonicalKey(entry)).not.toBe(pageKey);
        expect(body.urls.some((e: string) => e.includes("#"))).toBe(false);
      }),
    );
  });

  it("cuts a longer list to 100", () => {
    const many = Array.from({ length: 130 }, (_, i) => `https://s${i}.example.org/`);
    expect(JSON.parse(buildRequestBody(many)).urls).toHaveLength(100);
  });
});
