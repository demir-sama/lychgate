import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  LIMITS,
  escapeAttr,
  escapeHtml,
  escapeMd,
  safeHref,
  safeImageSrc,
  unwrapArchive,
} from "@/lib/mirror/sanitize";

const BASE = "https://example.com/dir/page.html";
const TS = "20120601123456";

describe("safeHref tables (R2.3 to R2.5)", () => {
  const dropped: Array<[string, string]> = [
    ["javascript", "javascript:alert(1)"],
    ["mixed case", "JaVaScRiPt:alert(1)"],
    ["tab in scheme", "java\tscript:alert(1)"],
    ["newline in scheme", "java\nscript:alert(1)"],
    ["control in scheme", "java\u0001script:alert(1)"],
    ["leading control and space", " \u0001javascript:alert(1)"],
    ["data", "data:text/html,<script>alert(1)</script>"],
    ["vbscript", "vbscript:msgbox(1)"],
    ["file", "file:///etc/passwd"],
    ["blob", "blob:https://example.com/x"],
    ["mailto", "mailto:a@example.com"],
    ["tel", "tel:+123"],
    ["ftp", "ftp://example.com/x"],
    ["credentials", "https://user:pw@example.org/x"],
    ["user only", "https://user@example.org/x"],
    ["empty", ""],
    ["blank", "   "],
    ["fragment only", "#top"],
    ["unparsable", "http://"],
    ["too long", "https://example.org/" + "a".repeat(LIMITS.url)],
  ];
  it.each(dropped)("drops %s", (_n, raw) => {
    expect(safeHref(raw, BASE)).toBeNull();
  });

  const kept: Array<[string, string, string]> = [
    ["absolute", "https://example.org/a?b=1#c", "https://example.org/a?b=1#c"],
    ["relative path", "/plants/roses", "https://example.com/plants/roses"],
    ["relative file", "other.html", "https://example.com/dir/other.html"],
    ["protocol-relative becomes https", "//cdn.example.net/p", "https://cdn.example.net/p"],
    ["http stays http", "http://example.org/", "http://example.org/"],
  ];
  it.each(kept)("keeps %s", (_n, raw, want) => {
    expect(safeHref(raw, BASE)).toBe(want);
  });

  it("unwraps an archive replay address to the original (R2.4)", () => {
    expect(safeHref("https://web.archive.org/web/20120101000000/http://old.example/p?q=1", BASE)).toBe("http://old.example/p?q=1");
    expect(safeHref("/web/20120101000000id_/https://old.example/p", "https://web.archive.org/web/2012/https://old.example/")).toBe(
      "https://old.example/p",
    );
  });

  it("keeps other archive addresses as ordinary links", () => {
    expect(safeHref("https://web.archive.org/static/x.css", BASE)).toBe("https://web.archive.org/static/x.css");
  });
});

describe("unwrapArchive", () => {
  it.each([
    ["https://web.archive.org/web/20120101000000/http://a.example/x", "http://a.example/x"],
    ["https://web.archive.org/web/20120101000000if_/https://a.example/x?y=2", "https://a.example/x?y=2"],
    ["https://web.archive.org/web/2012/https:/a.example/x", "https://a.example/x"],
  ])("unwraps %s", (u, want) => {
    expect(unwrapArchive(new URL(u))).toBe(want);
  });
  it.each([
    "https://web.archive.org/static/x.css",
    "https://web.archive.org/web/20120101000000/javascript:alert(1)",
    "https://example.com/web/20120101000000/http://a.example/",
  ])("returns null for %s", (u) => {
    expect(unwrapArchive(new URL(u))).toBeNull();
  });
});

describe("safeImageSrc tables (R2.6)", () => {
  it("rewrites a source to the archive im_ form with the snapshot timestamp", () => {
    expect(safeImageSrc("/img/a.jpg", BASE, TS)).toBe(`https://web.archive.org/web/${TS}im_/https://example.com/img/a.jpg`);
    expect(safeImageSrc("//cdn.example.net/leaf.png", BASE, TS)).toBe(`https://web.archive.org/web/${TS}im_/https://cdn.example.net/leaf.png`);
  });
  it("re-wraps an archive address with its own timestamp and the im_ flag", () => {
    expect(safeImageSrc("https://web.archive.org/web/20100101000000/http://old.example/a.png", BASE, TS)).toBe(
      "https://web.archive.org/web/20100101000000im_/http://old.example/a.png",
    );
    expect(safeImageSrc("/web/20100101000000im_/http://old.example/a.png", "https://web.archive.org/web/2010/http://old.example/", TS)).toBe(
      "https://web.archive.org/web/20100101000000im_/http://old.example/a.png",
    );
  });
  it.each(["data:image/png;base64,AAAA", "javascript:alert(1)", "java\tscript:alert(1)", "", "blob:https://example.com/x", "https://u:p@example.com/a.png"])(
    "returns null for %j",
    (raw) => {
      expect(safeImageSrc(raw, BASE, TS)).toBeNull();
    },
  );
  it("returns null for a bad timestamp", () => {
    expect(safeImageSrc("/a.png", BASE, "2012")).toBeNull();
  });
});

describe("escapers (R2.8)", () => {
  it("escapes the five characters", () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
    expect(escapeAttr).toBe(escapeHtml);
  });
  it("escapes Markdown syntax anywhere in a line", () => {
    expect(escapeMd("# h [x](y) *a* _b_ `c` > q 1. - + | ~ ! <b>")).toBe(
      "\\# h \\[x\\]\\(y\\) \\*a\\* \\_b\\_ \\`c\\` \\> q 1\\. \\- \\+ \\| \\~ \\! \\<b\\>",
    );
  });
  it("breaks bare addresses and mail addresses", () => {
    expect(escapeMd("see http://evil.example and a@b.example")).toBe("see http\\://evil\\.example and a\\@b\\.example");
  });
  it("turns line breaks into spaces", () => {
    expect(escapeMd("a\r\n    b\nc")).toBe("a b c");
  });
});

const anyString = fc.oneof(fc.string({ maxLength: 120 }), fc.string({ unit: "binary", maxLength: 120 }), fc.string({ unit: "grapheme", maxLength: 60 }));

describe("properties", () => {
  it("safeHref returns null or an http(s) URL without credentials, and never throws", () => {
    fc.assert(
      fc.property(anyString, fc.constantFrom(BASE, "http://example.org/a/b", "https://web.archive.org/web/2012/http://x.example/"), (raw, base) => {
        const r = safeHref(raw, base);
        if (r === null) return true;
        const u = new URL(r);
        return (u.protocol === "http:" || u.protocol === "https:") && u.username === "" && u.password === "" && r.length <= LIMITS.url;
      }),
      { numRuns: 400 },
    );
  });

  it("safeHref never lets a script scheme through, however it is padded", () => {
    const pad = fc.string({ unit: fc.constantFrom("\t", "\n", "\r", " ", "\u0000", "\u0001", "\u001f", "\u007f", "\u0085"), maxLength: 3 });
    fc.assert(
      fc.property(pad, pad, fc.constantFrom("javascript", "JAVASCRIPT", "vbscript", "data"), (a, b, scheme) => {
        const mid = scheme.split("").join(b);
        return safeHref(`${a}${mid}:alert(1)`, BASE) === null;
      }),
      { numRuns: 300 },
    );
  });

  it("safeImageSrc is null or lives on web.archive.org with the im_ flag", () => {
    fc.assert(
      fc.property(anyString, (raw) => {
        const r = safeImageSrc(raw, BASE, TS);
        if (r === null) return true;
        const u = new URL(r);
        return u.protocol === "https:" && u.hostname === "web.archive.org" && /^\/web\/\d{14}im_\/https?:\/\//.test(u.pathname) && u.username === "";
      }),
      { numRuns: 400 },
    );
  });

  it("nothing throws on arbitrary inputs, including bad bases and timestamps", () => {
    fc.assert(
      fc.property(anyString, anyString, anyString, (a, b, c) => {
        safeHref(a, b);
        safeImageSrc(a, b, c);
        escapeHtml(a);
        escapeMd(a);
        return true;
      }),
      { numRuns: 300 },
    );
  });

  it("escapeHtml leaves none of <>\"' and no bare &", () => {
    fc.assert(
      fc.property(anyString, (s) => {
        const out = escapeHtml(s);
        return !/[<>"']/.test(out) && !/&(?!(?:amp|lt|gt|quot|#39);)/.test(out);
      }),
      { numRuns: 400 },
    );
  });

  it("escapeMd leaves no unescaped Markdown or HTML metacharacter and no line break", () => {
    fc.assert(
      fc.property(anyString, (s) => {
        const out = escapeMd(s);
        if (/[\r\n]/.test(out)) return false;
        // escapeMd escapes the backslash too, so every backslash starts a two-character escape
        return !/[`*_{}[\]()#+\-.!|<>~&@\\]/.test(out.replace(/\\[\s\S]/g, ""));
      }),
      { numRuns: 400 },
    );
  });
});
