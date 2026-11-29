import { fromMarkdown } from "mdast-util-from-markdown";
import fc from "fast-check";
import { parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";
import { extractReadable } from "@/lib/mirror/extract";
import type { Block, Mirror } from "@/lib/mirror/model";
import {
  PALETTE,
  SHORTENED_NOTE,
  TRUNCATED_NOTE,
  bannerText,
  mirrorFilename,
  mirrorPath,
  renderHtmlPage,
  renderMarkdown,
  renderNoticePage,
} from "@/lib/mirror/render";
import { MIRROR_ORIGINAL as original, MIRROR_TS as ts, fixture } from "./mirror-helpers";

const snapshotUrl = `https://web.archive.org/web/${ts}/${original}`;
const mk = (blocks: Block[], extra: Partial<Mirror> = {}): Mirror => ({
  title: "A title",
  lang: "en",
  blocks,
  words: 3,
  truncated: false,
  snapshotTimestamp: ts,
  original,
  snapshotUrl,
  ...extra,
});
const p = (v: string): Block => ({ t: "p", v: [{ t: "text", v }] });
const fromFixture = (name: string): Mirror => {
  const x = extractReadable(fixture(name), { original, snapshotTimestamp: ts });
  return mk(x.blocks, { title: x.title, lang: x.lang, words: x.words });
};

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("bannerText (R4.1)", () => {
  it("is exactly the sentence, with the UTC date and the original address", () => {
    expect(bannerText("20120601123456", "https://example.com/a?b=1")).toBe(
      "Resurrected from the Internet Archive snapshot of 2012-06-01. Original address: https://example.com/a?b=1. This is a readable copy, not the original site.",
    );
  });
});

describe("renderHtmlPage (R4.2 to R4.4)", () => {
  const out = renderHtmlPage(fromFixture("article.html"), { inputLength: fixture("article.html").length });
  const doc = parseDocument(out);
  const all = (n: unknown, acc: any[] = []): any[] => {
    const x = n as any;
    if (x.type === "tag" || x.type === "style" || x.type === "script") acc.push(x);
    for (const c of x.children ?? []) all(c, acc);
    return acc;
  };
  const els = all(doc);

  it("opens with a banner region holding the exact banner text and a link to the snapshot", () => {
    const header = els.find((e) => e.name === "header");
    expect(header.attribs.role).toBe("note");
    const text = JSON.stringify(header, (k, v) => (k === "parent" || k === "prev" || k === "next" ? undefined : v));
    expect(text).toContain(bannerText(ts, original).replace(/&/g, "&"));
    const a = els.find((e) => e.name === "a" && e.attribs.href === snapshotUrl);
    expect(a).toBeTruthy();
    expect(out.indexOf("<header")).toBeLessThan(out.indexOf("<main"));
    expect(out).toContain("View the snapshot at the Internet Archive");
  });

  it("shows the original address as text, never as a link", () => {
    for (const a of els.filter((e) => e.name === "a")) expect(a.attribs.href).not.toBe(original);
    expect(out).toContain(`Original address: ${original}.`);
  });

  it("has the meta tags, a lang, one h1, one style and no script or stylesheet link", () => {
    expect(out).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(out).toContain('<meta name="referrer" content="no-referrer">');
    expect(out).toMatch(/<html lang="en-GB">/);
    expect(out).toMatch(/<title>.* \(readable copy\)<\/title>/);
    expect(els.filter((e) => e.name === "h1")).toHaveLength(1);
    expect(els.filter((e) => e.name === "style")).toHaveLength(1);
    expect(els.some((e) => e.name === "script" || e.name === "link" || e.name === "iframe")).toBe(false);
    expect(out).not.toMatch(/@import|url\(|@font-face/);
  });

  it("gives every written link the full rel and no target (R2.5)", () => {
    for (const a of els.filter((e) => e.name === "a")) {
      expect(a.attribs.rel).toBe("noopener noreferrer nofollow ugc");
      expect(a.attribs.target).toBeUndefined();
    }
    expect(els.some((e) => e.name === "img")).toBe(true);
    for (const i of els.filter((e) => e.name === "img")) expect(i.attribs.src).toMatch(/^https:\/\/web\.archive\.org\/web\/\d{14}im_\//);
  });

  it("styles both themes from the palette at 4.5:1 or better and keeps content inside the viewport", () => {
    for (const theme of [PALETTE.night, PALETTE.daylight]) {
      expect(contrast(theme.text, theme.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.accent, theme.background)).toBeGreaterThanOrEqual(4.5);
      for (const v of Object.values(theme)) expect(out).toContain(v);
    }
    expect(out).toContain("prefers-color-scheme:light");
    expect(out).toMatch(/img\{max-width:100%/);
    expect(out).toMatch(/\.scroll\{overflow-x:auto/);
    expect(out).toMatch(/overflow-wrap:anywhere/);
    expect(out).not.toMatch(/animation|transition/);
  });

  it("escapes the title and the original in the banner", () => {
    const o = renderHtmlPage(mk([p("x".repeat(250))], { title: "<b>&\"'", original: "https://example.com/?a=1&b=<2>" }));
    expect(o).not.toContain("<b>");
    expect(o).toContain("&lt;b&gt;&amp;&quot;&#39;");
    expect(o).toContain("https://example.com/?a=1&amp;b=&lt;2&gt;");
  });

  it("says when the page was cut at 1 MB (R4.7)", () => {
    expect(renderHtmlPage(mk([p("hello")], { truncated: true }))).toContain(TRUNCATED_NOTE);
    expect(renderHtmlPage(mk([p("hello")]))).not.toContain(TRUNCATED_NOTE);
  });

  it("falls back to a title and drops an invalid lang or timestamp without throwing", () => {
    const o = renderHtmlPage(mk([p("hello")], { title: "", lang: "x\"><script>", snapshotTimestamp: "bad" }));
    expect(o).toContain("<h1>Untitled page</h1>");
    expect(o).toContain('<html lang="en">');
    expect(o).not.toContain("/web/bad");
  });
});

describe("renderMarkdown (R4.5)", () => {
  const out = renderMarkdown(fromFixture("article.html"), { inputLength: fixture("article.html").length });
  it("starts with the banner as a block quote and the snapshot link", () => {
    const lines = out.split("\n");
    expect(lines[0]!.startsWith("> Resurrected from the Internet Archive snapshot of 2012\\-06\\-01")).toBe(true);
    expect(lines[1]).toBe(`> [View the snapshot at the Internet Archive](<${snapshotUrl}>)`);
    expect(lines[2]).toBe("");
  });
  it("parses without raw HTML and with only http(s) link and image URLs", () => {
    const tree = fromMarkdown(out);
    const urls: string[] = [];
    let html = 0;
    const walk = (n: any) => {
      if (n.type === "html") html++;
      if (n.type === "link" || n.type === "image") urls.push(n.url);
      for (const c of n.children ?? []) walk(c);
    };
    walk(tree);
    expect(html).toBe(0);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u).toMatch(/^https?:\/\//);
  });
  it("shows the banner text after parsing, escaped on disk", () => {
    const tree: any = fromMarkdown(out);
    const first = tree.children[0];
    expect(first.type).toBe("blockquote");
    const text = JSON.stringify(first);
    expect(text).toContain("Resurrected from the Internet Archive snapshot of 2012-06-01");
  });
});

describe("size bound and notes (R4.6, R7.2)", () => {
  const hostile = fc.array(fc.constantFrom("<", "&", ">", '"', "'", "a", " "), { minLength: 1, maxLength: 400 }).map((a) => a.join(""));
  it("never exceeds the bound on text made of < and & (property)", () => {
    fc.assert(
      fc.property(fc.array(hostile, { minLength: 1, maxLength: 30 }), fc.integer({ min: 0, max: 3000 }), (texts, input) => {
        const m = mk(texts.map(p));
        const base = renderHtmlPage({ ...m, blocks: [] }, { inputLength: input });
        const out = renderHtmlPage(m, { inputLength: input });
        const bound = 2 * input + bannerText(ts, original).length + 400;
        expect(out.length - base.length).toBeLessThanOrEqual(bound);
        const baseMd = renderMarkdown({ ...m, blocks: [] }, { inputLength: input });
        const md = renderMarkdown(m, { inputLength: input });
        expect(md.length - baseMd.length).toBeLessThanOrEqual(bound);
        expect(out).toContain(bannerText(ts, original).replace(/&/g, "&amp;"));
      }),
      { numRuns: 120 },
    );
  });
  it("stops at a whole block and says the copy was shortened", () => {
    const blocks = Array.from({ length: 50 }, (_, i) => p(`<<<<${i}`.repeat(6)));
    const out = renderHtmlPage(mk(blocks), { inputLength: 100 });
    expect(out).toContain(SHORTENED_NOTE);
    expect(out).toContain("</p>\n<p class=\"note\">");
    expect(renderMarkdown(mk(blocks), { inputLength: 100 })).toContain("This copy was shortened\\.");
    expect(renderHtmlPage(mk([p("short")]), { inputLength: 100 })).not.toContain(SHORTENED_NOTE);
  });
});

describe("mirrorFilename and mirrorPath (R4.9)", () => {
  it("has the shape of a safe name, and is never empty (property)", () => {
    fc.assert(
      fc.property(fc.string(), fc.constantFrom("md", "html"), (title, ext) => {
        const n = mirrorFilename({ title }, ext);
        expect(n).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.(md|html)$/);
        expect(n.length - ext.length - 1).toBeLessThanOrEqual(60);
        expect(mirrorFilename({ title }, ext)).toBe(n);
      }),
      { numRuns: 300 },
    );
    expect(mirrorFilename({ title: "" }, "md")).toBe("resurrected-copy.md");
    expect(mirrorFilename({ title: "!!! ???" }, "html")).toBe("resurrected-copy.html");
    expect(mirrorFilename({ title: "Hello, World! — Ünïcode" }, "md")).toBe("hello-world-unicode.md");
  });
  it("builds /mirror/<timestamp>/<encoded url>", () => {
    expect(mirrorPath(ts, "https://example.com/a?b=1")).toBe(`/mirror/${ts}/https%3A%2F%2Fexample.com%2Fa%3Fb%3D1`);
  });
});

describe("determinism and no throw (R4.8)", () => {
  it("renders the same twice and survives odd models (property)", () => {
    const inline = fc.oneof(
      fc.string().map((v) => ({ t: "text" as const, v })),
      fc.string().map((href) => ({ t: "link" as const, href, v: [{ t: "text" as const, v: "x" }] })),
      fc.string().map((src) => ({ t: "img" as const, src, alt: "a" })),
    );
    const block = fc.oneof(
      fc.array(inline, { maxLength: 4 }).map((v) => ({ t: "p" as const, v })),
      fc.string().map((v) => ({ t: "code" as const, v })),
      fc.array(fc.array(fc.string(), { maxLength: 3 }), { maxLength: 3 }).map((rows) => ({ t: "table" as const, rows, header: true })),
    );
    fc.assert(
      fc.property(fc.array(block, { maxLength: 6 }), fc.string(), fc.string(), (blocks, title, o) => {
        const m = mk(blocks as Block[], { title, original: o });
        expect(renderHtmlPage(m)).toBe(renderHtmlPage(m));
        expect(renderMarkdown(m)).toBe(renderMarkdown(m));
      }),
      { numRuns: 150 },
    );
  });
});

describe("renderNoticePage (R6.11)", () => {
  it("is a small noindex page with the message escaped and the snapshot link only when valid", () => {
    const o = renderNoticePage({ title: "No copy", message: "<script>x</script>", snapshotUrl });
    expect(o).toContain("&lt;script&gt;");
    expect(o).not.toContain("<script");
    expect(o).toContain(`href="${snapshotUrl}"`);
    expect(o).toContain("noindex, nofollow");
    const none = renderNoticePage({ title: "No copy", message: "m", snapshotUrl: "javascript:alert(1)" });
    expect(none).not.toContain("javascript:");
    expect(none).not.toContain("<a ");
  });
});

describe("old-web layout pages (task 6)", () => {
  const x = extractReadable(fixture("layout-table.html"), { original, snapshotTimestamp: ts });
  const m = mk(x.blocks, { title: x.title, shortened: x.shortened });
  const input = fixture("layout-table.html");
  it("writes the essay as paragraphs, not a table, in HTML and Markdown", () => {
    const html = renderHtmlPage(m, { inputLength: input.length });
    expect(html).not.toContain("<table");
    expect(html).toContain("Paragraph 15 of the old essay");
    expect((html.match(/<p>/g) ?? []).length).toBeGreaterThanOrEqual(15);
    expect(html).not.toContain(SHORTENED_NOTE);
    const md = renderMarkdown(m, { inputLength: input.length });
    expect(md).toContain("Paragraph 15 of the old essay");
    expect(md).not.toMatch(/^\|/m);
  });
  it("says the copy is shortened when the extractor cut", () => {
    const cut = mk(x.blocks, { shortened: true });
    expect(renderHtmlPage(cut, { inputLength: input.length })).toContain(SHORTENED_NOTE);
    expect(renderMarkdown(cut, { inputLength: input.length })).toContain(SHORTENED_NOTE.replace(".", "\\."));
  });
});
