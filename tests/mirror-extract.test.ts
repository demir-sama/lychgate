import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DROP_NAME_TOKENS, extractReadable, pickRoot } from "@/lib/mirror/extract";
import { LIMITS } from "@/lib/mirror/sanitize";
import { MIRROR_ORIGINAL as original, MIRROR_TS as snapshotTimestamp, blocksText, collect, fixture, inlineText, modelProblems } from "./mirror-helpers";

const run = (html: string) => extractReadable(html, { original, snapshotTimestamp });

describe("root choice (R3.2)", () => {
  it("prefers the article and drops navigation, footer, cookie banner, sidebar and forms", () => {
    const r = run(fixture("article.html"));
    const text = blocksText(r.blocks);
    expect(text).toContain("The garden was full of roses");
    for (const gone of ["Navigation words", "Footer words", "Sidebar words", "cookies", "Subscribe"]) expect(text).not.toContain(gone);
    expect(modelProblems(r.blocks)).toEqual([]);
  });
  it("uses main when there is no article", () => {
    const text = blocksText(run(fixture("main-only.html")).blocks);
    expect(text).toContain("the main element is the content root");
    expect(text).not.toContain("Outside main words");
    expect(text).not.toContain("Menu words");
  });
  it("uses the body when there is neither", () => {
    const r = run(fixture("body-only.html"));
    expect(blocksText(r.blocks)).toContain("The body is the root");
    expect(r.blocks[0]).toMatchObject({ t: "h", level: 2 });
  });
  it("uses a role=main element", () => {
    const r = run(`<body><div>Outside words.</div><div role="main"><p>${"Inside the role main. ".repeat(20)}</p></div></body>`);
    expect(blocksText(r.blocks)).toContain("Inside the role main");
    expect(blocksText(r.blocks)).not.toContain("Outside words");
  });
  it("falls back to the body when the chosen root is under 200 characters and the body has more", () => {
    const r = run(`<body><article><p>Tiny.</p></article><p>${"A much longer paragraph in the body. ".repeat(12)}</p></body>`);
    const text = blocksText(r.blocks);
    expect(text).toContain("A much longer paragraph");
    expect(text).toContain("Tiny.");
  });
  it("keeps a short article when the body is not longer", () => {
    const r = run(`<body><article><p>Short but alone.</p></article></body>`);
    expect(blocksText(r.blocks)).toBe("Short but alone.");
  });
  it("pickRoot returns the first article in document order", () => {
    const r = run(`<body><article><p>${"first ".repeat(50)}</p></article><article><p>${"second ".repeat(50)}</p></article></body>`);
    expect(blocksText(r.blocks)).toContain("first");
    expect(blocksText(r.blocks)).not.toContain("second");
    expect(typeof pickRoot).toBe("function");
  });
});

describe("drops (R2.7, R3.3)", () => {
  const long = "Readable words that go on for a while so that the page is long enough. ".repeat(5);
  it.each([
    "script",
    "style",
    "noscript",
    "template",
    "iframe",
    "object",
    "form",
    "button",
    "select",
    "textarea",
    "label",
    "dialog",
    "svg",
    "math",
    "canvas",
    "audio",
    "video",
    "nav",
    "footer",
    "aside",
  ])("drops <%s> with its content", (tag) => {
    const text = blocksText(run(`<body><main><p>${long}</p><${tag}>GONE words</${tag}></main></body>`).blocks);
    expect(text).not.toContain("GONE");
    expect(text).toContain("Readable words");
  });

  it("drops by whole class, id or role token", () => {
    for (const attr of ['class="cookie-banner"', 'class="Nav bar"', 'id="sidebar"', 'class="share_buttons"', 'role="navigation"', 'class="comments"', 'class="ad"', 'class="newsletter-box"']) {
      const text = blocksText(run(`<body><main><p>${long}</p><div ${attr}>GONE words</div></main></body>`).blocks);
      expect(text, attr).not.toContain("GONE");
    }
  });

  it("keeps names that only contain a token (headline, shadow, address, broadcast)", () => {
    for (const cls of ["headline", "shadow", "address", "broadcast", "ladder", "download"]) {
      const text = blocksText(run(`<body><main><div class="${cls}">KEPT words</div><p>${long}</p></main></body>`).blocks);
      expect(text, cls).toContain("KEPT");
    }
    expect(DROP_NAME_TOKENS).toContain("sidebar");
    expect(DROP_NAME_TOKENS).not.toContain("headline");
  });

  it("never drops the body for a class like has-sidebar", () => {
    const text = blocksText(run(`<body class="has-sidebar"><p>${long}</p></body>`).blocks);
    expect(text).toContain("Readable words");
  });

  it("removes comments, doctype and CDATA", () => {
    const text = blocksText(run(`<!doctype html><body><main><!-- SECRET --><p>${long}</p><![CDATA[ SECRET ]]></main></body>`).blocks);
    expect(text).not.toContain("SECRET");
  });

  it("unwraps an unknown element and keeps its text", () => {
    const text = blocksText(run(`<body><main><p>Before <blink>kept words</blink> after. ${long}</p></main></body>`).blocks);
    expect(text).toContain("Before kept words after.");
  });
});

describe("content kept (R3.5, R3.6)", () => {
  const r = run(fixture("article.html"));
  it("keeps headings, h5 and h6 become level 4", () => {
    const levels = r.blocks.filter((b) => b.t === "h").map((b) => (b.t === "h" ? [b.level, inlineText(b.v)] : []));
    expect(levels).toContainEqual([2, "Plants"]);
    expect(levels).toContainEqual([4, "A deep heading"]);
    expect(run(`<body><h6>six</h6><p>${"x ".repeat(120)}</p></body>`).blocks[0]).toMatchObject({ t: "h", level: 4 });
  });
  it("keeps inline emphasis and code, links and images", () => {
    expect(collect(r.blocks, "strong")).toHaveLength(1);
    expect(collect(r.blocks, "em")).toHaveLength(1);
    expect(collect(r.blocks, "code")).toHaveLength(1);
    const hrefs = collect(r.blocks, "link").map((l) => l.href);
    expect(hrefs).toContain("https://example.com/plants/roses?x=1#top");
    expect(hrefs.some((h) => /javascript|secret|user:pw|#top$/.test(h) && !h.includes("/plants/roses"))).toBe(false);
    const srcs = collect(r.blocks, "img").map((i) => i.src);
    expect(srcs).toContain(`https://web.archive.org/web/${snapshotTimestamp}im_/https://example.com/img/garden.jpg`);
    expect(srcs).toContain(`https://web.archive.org/web/${snapshotTimestamp}im_/https://cdn.example.net/leaf.png`);
    expect(srcs.some((s) => s.includes("data:"))).toBe(false);
  });
  it("keeps the text of a dropped link (bad scheme, credentials, fragment only)", () => {
    const text = blocksText(r.blocks);
    expect(text).toContain("one bad link");
    expect(text).toContain("a link with a password");
    expect(text).toContain("See the top.");
  });
  it("keeps lists with nesting, in order", () => {
    const lists = r.blocks.filter((b) => b.t === "list");
    expect(lists).toHaveLength(2);
    const first = lists[0]!;
    if (first.t !== "list") throw new Error("list");
    expect(first.ordered).toBe(false);
    expect(inlineText(first.items[0]!.v)).toBe("Roses");
    expect(first.items[0]!.children[0]).toMatchObject({ t: "list", ordered: false });
    const second = lists[1]!;
    if (second.t !== "list") throw new Error("list");
    expect(second.ordered).toBe(true);
    expect(inlineText(second.items[0]!.v)).toBe("First step");
    expect(second.items[0]!.children).toHaveLength(1);
  });
  it("keeps block quotes", () => {
    const q = r.blocks.find((b) => b.t === "quote");
    expect(q && q.t === "quote" && blocksText(q.v)).toBe("A quoted sentence that is part of the page.");
  });
  it("keeps pre as code with its whitespace", () => {
    const c = r.blocks.find((b) => b.t === "code");
    expect(c && c.t === "code" && c.v).toBe('function grow() {\n\treturn "green";\n}');
  });
  it("renders tables as plain rows and cells of text", () => {
    const t = r.blocks.find((b) => b.t === "table");
    expect(t).toEqual({ t: "table", header: true, rows: [["Plant", "Height"], ["Rose", "1 m"], ["Tulip", "30 cm"]] });
  });
  it("collapses whitespace and makes no empty blocks", () => {
    const x = run(`<body><main><p>  a \n\n  b\t c  </p><p>   </p><div> </div><p>${"word ".repeat(60)}</p></main></body>`);
    expect(x.blocks).toHaveLength(2);
    expect(blocksText(x.blocks.slice(0, 1))).toBe("a b c");
  });
  it("keeps a line break as a br", () => {
    expect(collect(r.blocks, "br")).toHaveLength(1);
  });
});

describe("title, duplicate h1, lang (R3.4, R3.6)", () => {
  it("collapses the title element and drops a duplicate leading h1", () => {
    const r = run(fixture("article.html"));
    expect(r.title).toBe("The Lost Garden");
    expect(r.blocks[0]?.t).not.toBe("h");
    expect(blocksText(r.blocks)).not.toContain("The Lost Garden");
  });
  it("keeps an h1 that differs from the title", () => {
    const r = run(`<html><head><title>Site name</title></head><body><h1>Real heading</h1><p>${"x ".repeat(120)}</p></body></html>`);
    expect(r.title).toBe("Site name");
    expect(r.blocks[0]).toMatchObject({ t: "h", level: 1 });
  });
  it("falls back to the first h1 for the title", () => {
    const r = run(`<body><h1>Only heading</h1><p>${"x ".repeat(120)}</p></body>`);
    expect(r.title).toBe("Only heading");
  });
  it("cuts the title at 200 characters", () => {
    expect(run(`<title>${"t".repeat(500)}</title><body>x</body>`).title).toHaveLength(LIMITS.title);
  });
  it("takes lang from html when valid, else en", () => {
    expect(run(fixture("article.html")).lang).toBe("en-GB");
    expect(run(`<html lang="fr"><body>x</body></html>`).lang).toBe("fr");
    expect(run(`<html lang="zh-Hans-CN"><body>x</body></html>`).lang).toBe("zh-Hans-CN");
    for (const bad of ["", "e", "english", 'en" onload="x', "en_GB", "x".repeat(60)]) {
      expect(run(`<html lang="${bad.replace(/"/g, "&quot;")}"><body>x</body></html>`).lang, bad).toBe("en");
    }
    expect(run("<body>x</body>").lang).toBe("en");
  });
});

describe("words and signals (R3.1, R3.7)", () => {
  it("counts whitespace-separated words of the kept text", () => {
    expect(run(`<body><main><h2>two words</h2><p>three more words</p><pre>a b</pre></main></body>`).words).toBe(7);
  });
  it("reports the password field, the meta refresh and the script redirect", () => {
    expect(run(fixture("login.html")).signals).toEqual({ passwordField: true, metaRefresh: false, scriptRedirect: false });
    expect(run(fixture("meta-refresh.html")).signals).toEqual({ passwordField: false, metaRefresh: true, scriptRedirect: true });
    expect(run(fixture("article.html")).signals).toEqual({ passwordField: false, metaRefresh: false, scriptRedirect: false });
  });
  it("sees a script redirect in forms of the assignment, not in a comparison", () => {
    const sig = (js: string) => run(`<body><script>${js}</script><p>x</p></body>`).signals.scriptRedirect;
    expect(sig('window.location.href = "/x"')).toBe(true);
    expect(sig('top.location = "/x"')).toBe(true);
    expect(sig('location.replace("/x")')).toBe(true);
    expect(sig("if (location == 'a') {}")).toBe(false);
    expect(sig("var a = 1")).toBe(false);
  });
  it("sees the signals even in dropped parts", () => {
    expect(run(`<body><form><input type="PASSWORD"></form><p>x</p></body>`).signals.passwordField).toBe(true);
  });
  it("keeps the farewell page of about 300 characters", () => {
    const r = run(fixture("farewell.html"));
    const text = blocksText(r.blocks);
    expect(text).toContain("archived state");
    expect(text.length).toBeGreaterThan(200);
    expect(text.length).toBeLessThan(400);
  });
});

describe("bounds (R2.9, R2.10, R3.8)", () => {
  it("finishes quickly on 100,000 nested divs", () => {
    const html = `<body>${"<div>".repeat(100_000)}deep words${"</div>".repeat(100_000)}</body>`;
    const t = Date.now();
    const r = run(html);
    expect(Date.now() - t).toBeLessThan(3000);
    expect(blocksText(r.blocks)).toContain("deep words");
    expect(modelProblems(r.blocks)).toEqual([]);
  });
  it("flattens element depth above 32 but keeps the text", () => {
    const html = `<body>${"<blockquote>".repeat(50)}<p>inside</p>${"</blockquote>".repeat(50)}</body>`;
    const r = run(html);
    expect(blocksText(r.blocks)).toContain("inside");
    let depth = 0;
    let cur = r.blocks;
    while (cur[0] && cur[0].t === "quote") {
      depth++;
      cur = cur[0].v;
    }
    expect(depth).toBeLessThanOrEqual(4);
  });
  it("never nests lists deeper than 4 levels and keeps every item's text", () => {
    const html = `<body>${"<ul><li>x".repeat(10)}<b>leaf</b>${"</li></ul>".repeat(10)}</body>`;
    const r = run(html);
    let depth = 0;
    let cur: typeof r.blocks = r.blocks;
    while (cur[0] && cur[0].t === "list") {
      depth++;
      cur = cur[0].items[0]!.children;
    }
    expect(depth).toBeLessThanOrEqual(4);
    expect(blocksText(r.blocks)).toContain("leaf");
  });
  it("builds at most 5,000 blocks and 50 images", () => {
    const r = run(`<body>${"<p>word</p>".repeat(6000)}</body>`);
    expect(r.blocks.length).toBe(LIMITS.blocks);
    const imgs = run(`<body><p>${'<img src="/a.png">'.repeat(80)}</p></body>`);
    expect(collect(imgs.blocks, "img")).toHaveLength(LIMITS.images);
  });
  it("handles a 1 MiB input of tag soup quickly", () => {
    const html = "<div<p>>&<<a href=".repeat(60_000);
    const t = Date.now();
    run(html);
    expect(Date.now() - t).toBeLessThan(5000);
  });
  it("never throws and is deterministic for arbitrary input", () => {
    const frag = fc.oneof(
      fc.string({ maxLength: 40 }),
      fc.constantFrom("<div>", "</div>", "<p>", "<a href=", '"', "<", ">", "&", "<script>", "</script>", "<table>", "<tr>", "<td>", "<li>", "<ul>", "<pre>", "<img src=x>", "\ud800", "<!--", "-->", "<![CDATA[", "<svg>", "<title>", "</title>"),
    );
    fc.assert(
      fc.property(fc.array(frag, { maxLength: 60 }), (parts) => {
        const html = parts.join("");
        const a = run(html);
        expect(JSON.stringify(a)).toBe(JSON.stringify(run(html)));
        expect(modelProblems(a.blocks)).toEqual([]);
      }),
      { numRuns: 300 },
    );
    expect(() => run("")).not.toThrow();
    expect(() => extractReadable(undefined as unknown as string, { original, snapshotTimestamp })).not.toThrow();
  });
  it("returns an empty model for an empty page", () => {
    expect(run("")).toMatchObject({ title: "", lang: "en", blocks: [], words: 0 });
  });
});

describe("old-web layout tables (task 6)", () => {
  const r = run(fixture("layout-table.html"));
  const paras = r.blocks.filter((b) => b.t === "p");
  it("flattens a layout table instead of rendering it as a table", () => {
    expect(r.blocks.some((b) => b.t === "table")).toBe(false);
  });
  it("keeps the whole essay, uncut, split into paragraphs at <br><br>", () => {
    const text = blocksText(r.blocks);
    expect(text).toContain("Paragraph 1 of the old essay");
    expect(text).toContain("Paragraph 15 of the old essay");
    expect(paras.length).toBeGreaterThanOrEqual(15);
    for (const p of paras) expect(blocksText([p]).length).toBeLessThan(1000);
    expect(text.length).toBeGreaterThan(4500);
    expect(r.shortened).toBeFalsy();
  });
  it("drops the empty cells", () => {
    for (const b of r.blocks) expect(blocksText([b]).trim()).not.toBe("");
  });
  it("splits at every block boundary of the cell", () => {
    const x = run(`<table><tr><td>${"Alpha words go here. ".repeat(40)}<br><br>${"Beta words follow. ".repeat(20)}<div>Gamma block.</div><p>Delta para.</p></td></tr></table>`);
    expect(x.blocks.map((b) => b.t)).toEqual(["p", "p", "p", "p"]);
  });
  it("still renders data tables: header cells, or two non-empty cells per row", () => {
    const th = run(`<body><table><tr><th>A</th></tr><tr><td>${"long ".repeat(200)}</td></tr></table></body>`);
    expect(th.blocks.some((b) => b.t === "table")).toBe(true);
    const two = run(`<body><table><tr><td>k1</td><td>${"v ".repeat(300)}</td></tr><tr><td>k2</td><td>v2</td></tr></table></body>`);
    expect(two.blocks.some((b) => b.t === "table")).toBe(true);
    const short = run(`<body><table><tr><td>only one</td></tr></table></body>`);
    expect(short.blocks.some((b) => b.t === "table")).toBe(true);
  });
  it("says so when the block cap cuts", () => {
    const x = run(`<body>${"<p>word</p>".repeat(LIMITS.blocks + 10)}</body>`);
    expect(x.shortened).toBe(true);
  });
  it("never throws on nested layout tables", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 40 }), (n) => {
        const html = "<table><tr><td>".repeat(n) + "text ".repeat(200) + "</td></tr></table>".repeat(n);
        expect(() => run(html)).not.toThrow();
      }),
      { numRuns: 20 },
    );
  });
});
