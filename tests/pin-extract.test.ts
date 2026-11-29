import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { extractFromText, extractMarkdownLinks } from "@/lib/extract/markdown";

// core-rebuild task 2 pin test for lib/extract/markdown.ts.
// The characterisation table below was recorded from the OLD code on 29 Nov 2026 with a throwaway
// script (not committed), then pasted. The suite passed on the old code before the file was rewritten.
// Row: [url, canonical, raw, start, end, line, kind]. The 300-link cap and the dedupe live in
// lib/scan/sources.ts, not here (task 5 pins them); this file pins that the extractor itself neither caps nor dedupes.

type Row = [string, string, string, number, number, number, string];
const rows = (src: string): Row[] => extractMarkdownLinks(src).map((o) => [o.url, o.canonical, o.raw, o.start, o.end, o.line, o.kind]);

const DOCS = [
  { name: "readme-head", src: "# Lychgate\n\n**Find every dead link, see how it died, and resurrect it in one click.**\n\nLychgate is a haunted graveyard for broken links, built for [Kiroween 2026](https://kiroween.devpost.com) (Costume Contest). Paste a website, a public GitHub repo or a Markdown list, and every link rises as one of:\n\n| Spirit | Meaning |\n| --- | --- |\n| Living | Healthy: the lantern is lit |\n| Tombstone | 404 / 410 / the domain no longer resolves |\n| Ghost | Soft-404: returns 200 but the content is gone, or a 200 that is only a eulogy for the thing you cited |\n| Drifted | Live, but no longer says what it said when it was cited |", links: [["https://kiroween.devpost.com","https://kiroween.devpost.com/","https://kiroween.devpost.com",163,191,5,"inline"]] as Row[] },
  { name: "lost-web", src: "# The lost web: links the whole world once shared\n\n- [A GeoCities home page](http://www.geocities.com/SiliconValley/Lakes/)\n- [Google Reader](https://www.google.com/reader/)\n- [Vine](https://vine.co/)\n- [Google+](https://plus.google.com/)\n- [del.icio.us popular bookmarks](http://del.icio.us/popular/)\n- [A Yahoo! Answers thread](https://answers.yahoo.com/question/index?qid=20120601000000AAexample)\n- [Internet Explorer 6 downloads](http://www.microsoft.com/windows/ie/ie6/)\n- [The original Space Jam site](https://www.spacejam.com/1996/)\n- [Wikipedia](https://www.wikipedia.org/)\n", links: [["http://www.geocities.com/SiliconValley/Lakes/","http://www.geocities.com/SiliconValley/Lakes/","http://www.geocities.com/SiliconValley/Lakes/",77,122,3,"inline"],["https://www.google.com/reader/","https://www.google.com/reader/","https://www.google.com/reader/",142,172,4,"inline"],["https://vine.co/","https://vine.co/","https://vine.co/",183,199,5,"inline"],["https://plus.google.com/","https://plus.google.com/","https://plus.google.com/",213,237,6,"inline"],["http://del.icio.us/popular/","http://del.icio.us/popular/","http://del.icio.us/popular/",273,300,7,"inline"],["https://answers.yahoo.com/question/index?qid=20120601000000AAexample","https://answers.yahoo.com/question/index?qid=20120601000000AAexample","https://answers.yahoo.com/question/index?qid=20120601000000AAexample",330,398,8,"inline"],["http://www.microsoft.com/windows/ie/ie6/","http://www.microsoft.com/windows/ie/ie6/","http://www.microsoft.com/windows/ie/ie6/",434,474,9,"inline"],["https://www.spacejam.com/1996/","https://www.spacejam.com/1996/","https://www.spacejam.com/1996/",508,538,10,"inline"],["https://www.wikipedia.org/","https://www.wikipedia.org/","https://www.wikipedia.org/",554,580,11,"inline"]] as Row[] },
  { name: "sample", src: "# Reading list\n\n- [dtach](https://github.com/bogner/dtach)\n- [HTML 4.01 spec](https://www.w3.org/TR/html4/)\n- [kubectl overview (moved)](https://kubernetes.io/docs/user-guide/kubectl-overview/)\n- [A page that never existed](https://www.w3.org/this/page/was/never/here)\n- [Unregistered domain](https://lychgate-demo-unregistered-domain-example.com/docs)\n- [Cloud metadata (refused)](http://169.254.169.254/latest/meta-data/)\n", links: [["https://github.com/bogner/dtach","https://github.com/bogner/dtach","https://github.com/bogner/dtach",26,57,3,"inline"],["https://www.w3.org/TR/html4/","https://www.w3.org/TR/html4/","https://www.w3.org/TR/html4/",78,106,4,"inline"],["https://kubernetes.io/docs/user-guide/kubectl-overview/","https://kubernetes.io/docs/user-guide/kubectl-overview/","https://kubernetes.io/docs/user-guide/kubectl-overview/",137,192,5,"inline"],["https://www.w3.org/this/page/was/never/here","https://www.w3.org/this/page/was/never/here","https://www.w3.org/this/page/was/never/here",224,267,6,"inline"],["https://lychgate-demo-unregistered-domain-example.com/docs","https://lychgate-demo-unregistered-domain-example.com/docs","https://lychgate-demo-unregistered-domain-example.com/docs",293,351,7,"inline"],["http://169.254.169.254/latest/meta-data/","http://169.254.169.254/latest/meta-data/","http://169.254.169.254/latest/meta-data/",382,422,8,"inline"]] as Row[] },
  { name: "inline-title", src: "[a](https://a.example/x \"title\") and [b](<https://b.example/y z>) and [c](https://c.example/p_(q))", links: [["https://a.example/x","https://a.example/x","https://a.example/x",4,23,1,"inline"],["https://b.example/y z","https://b.example/y%20z","https://b.example/y z",42,63,1,"inline"],["https://c.example/p_(q)","https://c.example/p_(q)","https://c.example/p_(q)",74,97,1,"inline"]] as Row[] },
  { name: "reference", src: "[ref]: https://r.example/doc\n\nsee [x][ref] and [ref]\n", links: [["https://r.example/doc","https://r.example/doc","https://r.example/doc",7,28,1,"definition"]] as Row[] },
  { name: "autolink", src: "<https://auto.example/a?b=1&c=2> and <mailto:a@b.c>", links: [["https://auto.example/a?b=1&c=2","https://auto.example/a?b=1&c=2","https://auto.example/a?b=1&c=2",1,31,1,"autolink"]] as Row[] },
  { name: "literal", src: "visit https://lit.example/page. and www.wwwlit.example/q, also (https://paren.example/z).", links: [["https://lit.example/page","https://lit.example/page","https://lit.example/page",6,30,1,"literal"],["http://www.wwwlit.example/q","http://www.wwwlit.example/q","www.wwwlit.example/q",36,56,1,"literal"],["https://paren.example/z","https://paren.example/z","https://paren.example/z",64,87,1,"literal"]] as Row[] },
  { name: "html-anchor", src: "<a href=\"https://h.example/a?x=1&amp;y=2\">h</a>\n\n<img src='https://h.example/i.png'>\n", links: [["https://h.example/a?x=1&y=2","https://h.example/a?x=1&y=2","https://h.example/a?x=1&amp;y=2",9,40,1,"html"],["https://h.example/i.png","https://h.example/i.png","https://h.example/i.png",59,82,3,"html"]] as Row[] },
  { name: "image", src: "![alt](https://img.example/i.png) text ![b](https://img.example/j.png)", links: [["https://img.example/i.png","https://img.example/i.png","https://img.example/i.png",7,32,1,"image"],["https://img.example/j.png","https://img.example/j.png","https://img.example/j.png",44,69,1,"image"]] as Row[] },
  { name: "bom", src: "﻿# T\n\n[a](https://bom.example/a) https://bom.example/b\n", links: [["https://bom.example/a","https://bom.example/a","https://bom.example/a",10,31,3,"inline"],["https://bom.example/b","https://bom.example/b","https://bom.example/b",33,54,3,"literal"]] as Row[] },
  { name: "crlf", src: "# T\r\n\r\n- [a](https://crlf.example/a)\r\n- <https://crlf.example/b>\r\n", links: [["https://crlf.example/a","https://crlf.example/a","https://crlf.example/a",13,35,3,"inline"],["https://crlf.example/b","https://crlf.example/b","https://crlf.example/b",41,63,4,"autolink"]] as Row[] },
  { name: "fenced", src: "```\nhttps://fence.example/a\n```\n\n    https://indent.example/b\n\n`https://code.example/c` and https://real.example/d\n", links: [["https://real.example/d","https://real.example/d","https://real.example/d",92,114,7,"literal"]] as Row[] },
  { name: "gfm-table", src: "| a | b |\n|---|---|\n| [x](https://t.example/x) | https://t.example/y |\n", links: [["https://t.example/x","https://t.example/x","https://t.example/x",26,45,3,"inline"],["https://t.example/y","https://t.example/y","https://t.example/y",49,68,3,"literal"]] as Row[] },
  { name: "escapes", src: "[a](https://e.example/a\\_b) [b](https://e.example/a&amp;b)", links: [["https://e.example/a_b","https://e.example/a_b","https://e.example/a\\_b",4,26,1,"inline"],["https://e.example/a&b","https://e.example/a&b","https://e.example/a&amp;b",32,57,1,"inline"]] as Row[] },
  { name: "relative-only", src: "[a](/rel) [b](#frag) [c](mailto:x@y.z) [d](ftp://f.example/)", links: [] as Row[] },
  { name: "empty", src: "", links: [] as Row[] },
  { name: "ctrl", src: "\u0000\u0001\u0002\u001f", links: [] as Row[] },
  { name: "emoji", src: "[😀](https://emoji.example/😀) https://emoji.example/ü", links: [["https://emoji.example/😀","https://emoji.example/%F0%9F%98%80","https://emoji.example/😀",5,29,1,"inline"],["https://emoji.example/ü","https://emoji.example/%C3%BC","https://emoji.example/ü",31,54,1,"literal"]] as Row[] },
];

const anyText = fc.oneof(fc.string(), fc.string({ unit: "binary", maxLength: 80 }), fc.string({ unit: "grapheme" }));
const mdPiece = fc.constantFrom("[a](https://x.example/a)", "<https://x.example/b>", "https://x.example/c", "text", "\n", "\r\n", " ", "![i](https://x.example/i.png)", "[r]: https://x.example/r", "<a href=\"https://x.example/h\">", "`", "```\n", "    ", "- ", "| a |\n|---|\n");
const mdDoc = fc.array(mdPiece, { maxLength: 14 }).map((p) => p.join(""));

describe("recorded characterisation table", () => {
  it("has at least 12 non-trivial documents", () => {
    expect(DOCS.filter((d) => d.links.length > 0).length).toBeGreaterThanOrEqual(12);
  });
  for (const d of DOCS) {
    it(`${d.name}`, () => {
      expect(rows(d.src)).toEqual(d.links);
    });
  }
});

describe("properties", () => {
  it("never throws for any string", () => {
    fc.assert(fc.property(anyText, (s) => { expect(Array.isArray(extractMarkdownLinks(s))).toBe(true); }), { numRuns: 300 });
    fc.assert(fc.property(mdDoc, (s) => { expect(Array.isArray(extractMarkdownLinks(s))).toBe(true); }), { numRuns: 300 });
  });
  it("returns an empty list for the empty string and for control characters", () => {
    expect(extractMarkdownLinks("")).toEqual([]);
    fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 8 }).map((n) => String.fromCharCode(n)), { maxLength: 40 }), (a) => { expect(extractMarkdownLinks(a.join(""))).toEqual([]); }));
  });
  it("spans address the original string", () => {
    fc.assert(fc.property(mdDoc, (s) => {
      for (const o of extractMarkdownLinks(s)) {
        expect(o.start).toBeGreaterThanOrEqual(0);
        expect(o.end).toBeGreaterThan(o.start);
        expect(s.slice(o.start, o.end)).toBe(o.raw);
      }
    }), { numRuns: 300 });
  });
  it("results are ordered by start and lines are 1-based and match the offset", () => {
    fc.assert(fc.property(mdDoc, (s) => {
      const out = extractMarkdownLinks(s);
      for (let i = 1; i < out.length; i++) expect(out[i].start).toBeGreaterThanOrEqual(out[i - 1].start);
      for (const o of out) expect(o.line).toBe(s.slice(0, o.start).split("\n").length);
    }), { numRuns: 300 });
  });
  it("with a byte-order mark every span is the span without it, shifted by one", () => {
    fc.assert(fc.property(mdDoc, (s) => {
      const plain = extractMarkdownLinks(s);
      const bom = extractMarkdownLinks("\uFEFF" + s);
      expect(bom.length).toBe(plain.length);
      bom.forEach((o, i) => {
        expect(o.start).toBe(plain[i].start + 1);
        expect(o.end).toBe(plain[i].end + 1);
        expect(o.raw).toBe(plain[i].raw);
        expect(o.url).toBe(plain[i].url);
        expect(o.line).toBe(plain[i].line);
        expect(("\uFEFF" + s).slice(o.start, o.end)).toBe(o.raw);
      });
    }), { numRuns: 300 });
  });
  it("finds no link inside a fenced or indented code block or inline code", () => {
    fc.assert(fc.property(fc.webUrl({ validSchemes: ["https"] }), (u) => {
      expect(extractMarkdownLinks("```\n" + u + "\n```\n")).toEqual([]);
      expect(extractMarkdownLinks("para\n\n    " + u + "\n")).toEqual([]);
      expect(extractMarkdownLinks("`" + u + "`")).toEqual([]);
    }), { numRuns: 100 });
  });
  it("does not cap or dedupe", () => {
    const one = "[a](https://dup.example/a)\n";
    expect(extractMarkdownLinks(one.repeat(400))).toHaveLength(400);
  });
  it("extractFromText equals extractMarkdownLinks", () => {
    fc.assert(fc.property(anyText, (s) => { expect(extractFromText(s)).toEqual(extractMarkdownLinks(s)); }), { numRuns: 100 });
  });
  it("every canonical value is an http(s) URL", () => {
    fc.assert(fc.property(mdDoc, (s) => { for (const o of extractMarkdownLinks(s)) expect(o.canonical).toMatch(/^https?:\/\//); }), { numRuns: 200 });
  });
});
