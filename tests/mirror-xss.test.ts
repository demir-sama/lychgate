import fc from "fast-check";
import { parseDocument } from "htmlparser2";
import { fromMarkdown } from "mdast-util-from-markdown";
import { describe, expect, it } from "vitest";
import { buildMirror, mirrorFromPage } from "@/lib/mirror/build";
import { extractReadable } from "@/lib/mirror/extract";
import { bannerText } from "@/lib/mirror/render";
import { html as htmlResponse, mockResolver, mockTransport } from "./helpers";
import { MIRROR_ORIGINAL as original, MIRROR_TS as snapshotTimestamp, blocksText, collect, modelProblems } from "./mirror-helpers";

/** The payload table of design.md (R7.3). Index + 1 is the number in the table. */
export const PAYLOADS: string[] = [
  "<script>alert(1)</script>",
  "<SCRIPT SRC=//evil.test/x.js></SCRIPT>",
  "<scr<script>ipt>alert(1)</scr</script>ipt>",
  "<img src=x onerror=alert(1)>",
  '<img src="x" onerror="alert(1)" alt="a">',
  "<svg onload=alert(1)>",
  "<svg><script>alert(1)</script></svg>",
  "<body onload=alert(1)>",
  '<div onmouseover="alert(1)">hover</div>',
  '<a href="javascript:alert(1)">x</a>',
  '<a href="JaVaScRiPt:alert(1)">x</a>',
  '<a href="&#106;avascript:alert(1)">x</a>',
  '<a href="java&#9;script:alert(1)">x</a>',
  '<a href=" \u0001javascript:alert(1)">x</a>',
  '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  "<a href=\"x\" onclick=alert(1)>x</a>",
  '<a href="http://evil.test/" target=_blank>x</a>',
  '<a href="//evil.test/p">x</a>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
  '<object data="javascript:alert(1)"></object>',
  '<embed src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">',
  '<form action="javascript:alert(1)"><input type=submit></form>',
  '<form><button formaction="javascript:alert(1)">x</button></form>',
  '<base href="//evil.test/"><a href="rel">x</a>',
  '<link rel=stylesheet href="//evil.test/x.css">',
  "<style>@import 'javascript:alert(1)';</style>",
  '<p style="background:url(javascript:alert(1))">x</p>',
  '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">',
  '<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+">',
  "<img src=//evil.test/x.png alt=x>",
  '<img srcset="//evil.test/x.png 1x" src="y" alt="a">',
  "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>",
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
  "<template><script>alert(1)</script></template>",
  "<textarea></textarea><img src=x onerror=alert(1)>",
  "<![CDATA[<script>alert(1)</script>]]><!--><script>alert(1)</script>-->",
  "<img alt='\"><script>alert(1)</script>' src=x>",
  '[x](javascript:alert(1)) <a href="http://a.test/)[y](javascript:alert(1)">z</a>',
];

const FILLER = "An ordinary readable sentence that gives the page enough text to be a real article. ".repeat(4);
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** The three positions of R7.3: text, attribute (alt, href, title) and the title element. */
const positions: Record<string, (p: string) => string> = {
  text: (p) => `<html><head><title>Page</title></head><body><main><p>${FILLER}</p>${p}<p>${FILLER}</p></main></body></html>`,
  "attribute alt": (p) => `<html><body><main><p>${FILLER}</p><img src="/a.png" alt="${attr(p)}"><p>${FILLER}</p></main></body></html>`,
  "attribute href": (p) => `<html><body><main><p>${FILLER} <a href="${attr(p)}">link text</a></p></main></body></html>`,
  "attribute title": (p) => `<html><body><main><p title="${attr(p)}">${FILLER}</p></main></body></html>`,
  "title element": (p) => `<html><head><title>${p}</title></head><body><main><p>${FILLER}</p></main></body></html>`,
};

const run = (html: string) => extractReadable(html, { original, snapshotTimestamp });

describe("payload table, extraction half (R7.3, R7.6)", () => {
  it("has the 40 payloads of the design", () => {
    expect(PAYLOADS).toHaveLength(40);
    expect(new Set(PAYLOADS).size).toBe(40);
  });

  for (const [pos, wrap] of Object.entries(positions)) {
    describe(`in ${pos} position`, () => {
      it.each(PAYLOADS.map((p, i) => [i + 1, p] as const))("payload %i leaves a closed model with only safe URLs", (_n, p) => {
        const r = run(wrap(p));
        expect(modelProblems(r.blocks)).toEqual([]);
        // the readable sentence survives, and nothing forces it out
        if (pos !== "attribute href") expect(blocksText(r.blocks)).toContain("An ordinary readable sentence");
        for (const l of collect(r.blocks, "link")) {
          const u = new URL(l.href);
          expect(["http:", "https:"]).toContain(u.protocol);
        }
        for (const i of collect(r.blocks, "img")) expect(new URL(i.src).hostname).toBe("web.archive.org");
        expect(r.title.length).toBeLessThanOrEqual(200);
      });
    });
  }

  it("drops script, style and template bodies instead of keeping them as text", () => {
    for (const n of [1, 2, 7, 28, 36]) {
      const text = blocksText(run(positions.text!(PAYLOADS[n - 1]!)).blocks);
      expect(text, `payload ${n}`).not.toContain("alert(1)");
      expect(text, `payload ${n}`).not.toContain("@import");
    }
  });

  it("makes a protocol-relative link https and keeps no target or handler (18, 19)", () => {
    const hrefs = collect(run(positions.text!(PAYLOADS[18]!)).blocks, "link").map((l) => l.href);
    expect(hrefs).toEqual(["https://evil.test/p"]);
    const model = JSON.stringify(run(positions.text!(PAYLOADS[17]!)).blocks);
    expect(model).not.toMatch(/target|onclick/);
  });

  it("sends a foreign image through the archive im_ form (32)", () => {
    const srcs = collect(run(positions.text!(PAYLOADS[31]!)).blocks, "img").map((i) => i.src);
    expect(srcs).toEqual([`https://web.archive.org/web/${snapshotTimestamp}im_/https://evil.test/x.png`]);
  });

  it("ignores a hostile base element: relative links resolve against the original (26)", () => {
    const hrefs = collect(run(positions.text!(PAYLOADS[25]!)).blocks, "link").map((l) => l.href);
    expect(hrefs).toEqual(["https://example.com/dir/rel"]);
  });

  it("drops the javascript and data images and links (4, 10 to 16, 31)", () => {
    for (const n of [4, 10, 11, 12, 13, 14, 15, 16, 31]) {
      const r = run(positions.text!(PAYLOADS[n - 1]!));
      expect(collect(r.blocks, "link"), `payload ${n}`).toEqual([]);
      expect(collect(r.blocks, "img").filter((i) => /javascript|data:/i.test(i.src.replace(/^https:\/\/web\.archive\.org\/web\/\d+im_\//, ""))), `payload ${n}`).toEqual([]);
    }
  });
});

describe("hostile fragments in generated documents (R7.1, R7.3)", () => {
  const piece = fc.oneof(
    fc.constantFrom(...PAYLOADS),
    fc.string({ maxLength: 30 }),
    fc.constantFrom("<p>", "</p>", "<div>", "</div>", "<ul><li>", "</li></ul>", "<table><tr><td>", "</td></tr></table>", "<pre>", "</pre>", "<a href='", "'>", "\">", "<img alt=\"", "<title>", "</title>", "<h1>", "</h1>"),
  );
  it("always leaves a closed model, and is deterministic", () => {
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }), (parts) => {
        const html = `<html><body><main><p>${FILLER}</p>${parts.join("")}</main></body></html>`;
        const a = run(html);
        expect(modelProblems(a.blocks)).toEqual([]);
        expect(JSON.stringify(run(html))).toBe(JSON.stringify(a));
        for (const l of collect(a.blocks, "link")) {
          const u = new URL(l.href);
          expect(["http:", "https:"]).toContain(u.protocol);
          expect(u.username + u.password).toBe("");
        }
      }),
      { numRuns: 400 },
    );
  });
});

// ---------------------------------------------------------------- output half (R7.1, R7.2, R7.4)

const ALLOWED = new Set(
  "html head meta title style body header main article section footer h1 h2 h3 h4 p ul ol li blockquote pre code em strong br a img table thead tbody tr th td figure figcaption hr div span".split(" "),
);
const ATTRS: Record<string, string[]> = {
  html: ["lang"],
  meta: ["charset", "name", "content"],
  a: ["href", "rel"],
  img: ["src", "alt", "loading", "decoding", "referrerpolicy"],
};
const ANY = ["class", "role", "aria-label"];

type DomNode = { type: string; name?: string; attribs?: Record<string, string>; children?: DomNode[] };

/** Parses the page the way a reader's browser would for structure and lists everything R7.1 forbids. */
function outputProblems(out: string): string[] {
  const bad: string[] = [];
  if (/<(script|iframe|object|embed|form|svg|math|base|link|input|button|template|textarea)[\s>/]/i.test(out)) bad.push("forbidden tag text in the output");
  const walk = (n: DomNode) => {
    if (n.type === "directive" || n.type === "comment" || n.type === "cdata") {
      if (n.type !== "directive") bad.push(`node ${n.type}`);
    }
    if (n.type === "tag" || n.type === "style" || n.type === "script") {
      const name = n.name ?? "";
      if (!ALLOWED.has(name)) bad.push(`element ${name}`);
      for (const [k, v] of Object.entries(n.attribs ?? {})) {
        if (k.startsWith("on") || k === "style") bad.push(`attribute ${k}`);
        if (!(ATTRS[name] ?? []).includes(k) && !ANY.includes(k)) bad.push(`attribute ${k} on ${name}`);
        const compact = v.replace(/[\u0000-\u0020\u007f-\u009f]/g, "").toLowerCase();
        if (/^(javascript|data|vbscript):/.test(compact)) bad.push(`value ${v.slice(0, 40)}`);
      }
      if (name === "a") {
        const href = n.attribs?.href ?? "";
        if (!/^https?:\/\//i.test(href)) bad.push(`href ${href}`);
        if (n.attribs?.rel !== "noopener noreferrer nofollow ugc") bad.push(`rel ${n.attribs?.rel}`);
        if (n.attribs?.target !== undefined) bad.push("target");
      }
      if (name === "img") {
        let host = "";
        try {
          host = new URL(n.attribs?.src ?? "").hostname;
        } catch {
          host = "";
        }
        if (host !== "web.archive.org") bad.push(`img ${n.attribs?.src}`);
      }
    }
    for (const c of n.children ?? []) walk(c);
  };
  walk(parseDocument(out) as unknown as DomNode);
  return bad;
}

function markdownProblems(md: string): string[] {
  const bad: string[] = [];
  const lines = md.split("\n");
  if (!lines[0]?.startsWith("> ")) bad.push("first line is not the banner quote");
  if (!lines[1]?.startsWith("> [View the snapshot")) bad.push("second line is not the snapshot link");
  const walk = (n: { type: string; url?: string; children?: unknown[] }) => {
    if (n.type === "html") bad.push("html node");
    if ((n.type === "link" || n.type === "image") && !/^https?:\/\//i.test(n.url ?? "")) bad.push(`url ${n.url}`);
    for (const c of n.children ?? []) walk(c as never);
  };
  walk(fromMarkdown(md) as never);
  return bad;
}

const UPSTREAM = `https://web.archive.org/web/${snapshotTimestamp}id_/${original}`;
const build = (page: string) =>
  buildMirror(original, snapshotTimestamp, {
    resolver: mockResolver(),
    transport: mockTransport({ [UPSTREAM]: new Response(page, { status: 200, headers: { "content-type": "text/html" } }) }),
  });

describe("payload table, output half (R7.1, R7.2, R7.4)", () => {
  for (const [pos, wrap] of Object.entries(positions)) {
    describe(`in ${pos} position`, () => {
      it.each(PAYLOADS.map((p, i) => [i + 1, p] as const))("payload %i gives a safe page and safe Markdown", async (_n, p) => {
        const page = wrap(p);
        const r = await build(page);
        expect(r.ok, JSON.stringify(r.ok ? "" : r)).toBe(true);
        if (!r.ok) return;
        expect(outputProblems(r.html)).toEqual([]);
        expect(markdownProblems(r.markdown)).toEqual([]);
        expect(r.html).toContain(bannerText(snapshotTimestamp, original));
      });
    });
  }

  it("keeps hostile text visible as escaped text, not as markup (1, 10)", async () => {
    const r = await build(positions.text!("<p>literal javascript:alert(1) and &lt;script&gt;</p>"));
    expect(r.ok && r.html).toContain("literal javascript:alert(1) and &lt;script&gt;");
    expect(outputProblems(r.ok ? r.html : "")).toEqual([]);
  });
});

describe("hostile fragments in generated documents, output half (R7.1)", () => {
  const piece = fc.oneof(
    fc.constantFrom(...PAYLOADS),
    fc.string({ maxLength: 30 }),
    fc.constantFrom("<p>", "</p>", "<div>", "<ul><li>", "</li></ul>", "<table><tr><td>", "<pre>", "</pre>", "<a href='", "'>", '">', '<img alt="', "<title>", "</title>", "<h1>", "</h1>", "[", "](", ")", "`", "***"),
  );
  it("always writes a page and Markdown that pass the structural checks", () => {
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }), (parts) => {
        const page = `<html><body><main><p>${FILLER}</p>${parts.join("")}</main></body></html>`;
        const r = mirrorFromPage({ ok: true, html: page, snapshotTimestamp, original, snapshotUrl: `https://web.archive.org/web/${snapshotTimestamp}/${original}`, truncated: false });
        // a short page with a generated meta refresh is correctly refused as a stub (R5.3); only built pages are checked
        if (!r.ok) return;
        expect(outputProblems(r.html)).toEqual([]);
        expect(markdownProblems(r.markdown)).toEqual([]);
        expect(r.html).toContain(bannerText(snapshotTimestamp, original));
      }),
      { numRuns: 300 },
    );
  });
});
