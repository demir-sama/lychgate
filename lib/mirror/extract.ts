import { Tokenizer } from "htmlparser2";
import type { Block, Extracted, Inline, Signals } from "./model";
import { LIMITS, safeHref, safeImageSrc } from "./sanitize";

/**
 * Readable-content extraction (R3). One htmlparser2 pass builds a light tree that keeps only a few
 * attribute names, then the tree is read into the closed model of `model.ts`. No tag name or attribute
 * value from the page reaches the model except through `safeHref` and `safeImageSrc`.
 */

/** Elements dropped together with their content (R2.7). `head` is handled with the title capture. */
const DROP = new Set(
  (
    "script style noscript template iframe frame frameset object embed applet form input button select option textarea label dialog " +
    "svg math canvas audio video source track map area head link meta base nav footer aside title"
  ).split(" "),
);

/** Whole name tokens (class, id or role split on space, `-`, `_`) that mark page furniture (R3.3). */
export const DROP_NAME_TOKENS: readonly string[] = [
  "nav", "navbar", "navigation", "menu", "sidebar", "side", "footer", "header-nav", "breadcrumb", "breadcrumbs",
  "cookie", "cookies", "consent", "banner", "advert", "advertisement", "ads", "ad", "promo", "sponsor", "sponsored",
  "share", "sharing", "social", "subscribe", "newsletter", "comment", "comments", "related", "widget", "toolbar", "skip",
];
const DROP_TOKENS = new Set(DROP_NAME_TOKENS);

const KEEP_ATTRS = new Set(["class", "id", "role", "lang", "href", "src", "alt"]);
const NEVER_DROP_BY_NAME = new Set(["html", "body"]);

const BLOCK_CONTAINERS = new Set(
  "div section article main header figure figcaption address details summary dl dt dd center fieldset body html hgroup li thead tbody tfoot tr td th caption".split(" "),
);
const INLINE = new Set(
  "a em i strong b code span br img small u sub sup abbr cite mark time kbd samp var q s del ins font tt big strike wbr bdi bdo data dfn acronym nobr".split(" "),
);
const HEADINGS: Record<string, 1 | 2 | 3 | 4> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 4, h6: 4 };

const SCRIPT_REDIRECT = /\b(?:window\.|document\.|top\.|self\.)?location(?:\.href)?\s*=(?!=)|location\.(?:replace|assign)\(/;
const LANG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,8}$/;

export type Node = { name: string; attrs: Record<string, string>; children: Array<Node | string> };

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

type Parsed = { root: Node; title: string; lang: string; signals: Signals };

const VOID = new Set(
  "area base basefont br col command embed frame hr img input isindex keygen link meta param source track wbr".split(" "),
);
const P = new Set(["p"]);
const HEADINGS_P = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]);
const DDT = new Set(["dd", "dt"]);
const SECTIONS = new Set(["thead", "tbody"]);
/** What an opening tag closes when it is the innermost open element (the HTML optional end tags). */
const IMPLIES = new Map<string, Set<string>>([
  ["tr", new Set(["tr", "th", "td"])],
  ["th", new Set(["th"])],
  ["td", new Set(["thead", "th", "td"])],
  ["a", new Set(["a"])],
  ["li", new Set(["li"])],
  ["dd", DDT],
  ["dt", DDT],
  ["tbody", SECTIONS],
  ["tfoot", SECTIONS],
  ["option", new Set(["option"])],
  ...["h1", "h2", "h3", "h4", "h5", "h6"].map((h): [string, Set<string>] => [h, HEADINGS_P]),
  ...(
    "p address article aside blockquote details div dl fieldset figcaption figure footer form header hr main nav ol pre section table ul".split(
      " ",
    )
  ).map((h): [string, Set<string>] => [h, P]),
]);

/** Elements inside a dropped region are pushed only up to this depth, so close-tag lookups stay cheap. */
const HARD_STACK = 512;

type Entry = { name: string; node: Node | null; drop: boolean };

const fromCp = (cp: number): string => {
  try {
    return String.fromCodePoint(cp);
  } catch {
    return "\uFFFD";
  }
};

/**
 * Builds the light tree from htmlparser2's tokenizer. The tokenizer is used on its own because the
 * library's `Parser` keeps its element stack with `unshift`, which is quadratic on deeply nested input.
 */
function parse(html: string): Parsed {
  const root: Node = { name: "#root", attrs: {}, children: [] };
  const stack: Entry[] = [];
  const flat = new Map<string, number>(); // opens beyond the depth or node cap: not pushed
  const signals: Signals = { passwordField: false, metaRefresh: false, scriptRedirect: false };
  let dropsOpen = 0;
  let nodes = 0;
  let title = "";
  let titleDone = false;
  let inTitle = false;
  let lang = "";
  let script = "";

  let tagName = "";
  let attrs = new Map<string, string>();
  let attrName = "";
  let attrValue = "";

  const popEntry = () => {
    const e = stack.pop();
    if (!e) return;
    if (e.drop) dropsOpen--;
    if (e.name === "script") {
      if (SCRIPT_REDIRECT.test(script)) signals.scriptRedirect = true;
      script = "";
    }
  };

  const hasNameToken = (a: Map<string, string>): boolean => {
    const label = `${a.get("class") ?? ""} ${a.get("id") ?? ""} ${a.get("role") ?? ""}`.toLowerCase();
    if (label.trim() === "") return false;
    for (const tok of label.split(/[\s_-]+/)) if (DROP_TOKENS.has(tok)) return true;
    return false;
  };

  const openTag = () => {
    const name = tagName;
    const a = attrs;
    tagName = "";
    attrs = new Map();
    if (name === "") return;

    if (name === "html" && lang === "") lang = a.get("lang") ?? "";
    if (name === "title" && !titleDone) inTitle = true;
    if (name === "input" && (a.get("type") ?? "").trim().toLowerCase() === "password") signals.passwordField = true;
    if (name === "meta" && (a.get("http-equiv") ?? "").trim().toLowerCase() === "refresh" && /url\s*=/i.test(a.get("content") ?? "")) signals.metaRefresh = true;

    const implied = IMPLIES.get(name);
    if (implied) while (stack.length > 0 && implied.has(stack[stack.length - 1]!.name)) popEntry();
    if (name === "body") {
      // an unclosed <head> must not swallow the body
      const h = stack.findIndex((e) => e.name === "head");
      if (h >= 0) while (stack.length > h) popEntry();
    }

    const isVoid = VOID.has(name);
    const drop = DROP.has(name) || (!NEVER_DROP_BY_NAME.has(name) && hasNameToken(a));
    if (isVoid) {
      if (drop || dropsOpen > 0 || nodes >= LIMITS.nodes) return;
      const node: Node = { name, attrs: keep(a), children: [] };
      nodes++;
      stack.length > 0 ? stack[stack.length - 1]!.node!.children.push(node) : root.children.push(node);
      return;
    }
    if (drop) {
      if (dropsOpen > 0 && stack.length >= HARD_STACK) return void flat.set(name, (flat.get(name) ?? 0) + 1);
      stack.push({ name, node: null, drop: true });
      dropsOpen++;
      return;
    }
    if (dropsOpen > 0) {
      if (stack.length >= HARD_STACK) return void flat.set(name, (flat.get(name) ?? 0) + 1);
      stack.push({ name, node: null, drop: false });
      return;
    }
    if (stack.length >= LIMITS.depth || nodes >= LIMITS.nodes) {
      flat.set(name, (flat.get(name) ?? 0) + 1);
      return;
    }
    const node: Node = { name, attrs: keep(a), children: [] };
    nodes++;
    (stack.length > 0 ? stack[stack.length - 1]!.node! : root).children.push(node);
    stack.push({ name, node, drop: false });
  };

  const closeTag = (name: string) => {
    if (name === "title" && inTitle) {
      inTitle = false;
      titleDone = true;
    }
    if (VOID.has(name)) return;
    const f = flat.get(name) ?? 0;
    if (f > 0) {
      flat.set(name, f - 1);
      return;
    }
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i]!.name === name) {
        while (stack.length > i) popEntry();
        return;
      }
    }
  };

  const text = (data: string) => {
    if (data === "") return;
    if (inTitle) {
      if (title.length < 4096) title += data;
      return;
    }
    const top = stack[stack.length - 1];
    if (top && top.name === "script" && top.drop) {
      if (script.length < LIMITS.scriptText) script += data;
      return;
    }
    if (dropsOpen > 0) return;
    const parent = top ? top.node! : root;
    const last = parent.children[parent.children.length - 1];
    if (typeof last === "string") parent.children[parent.children.length - 1] = last + data;
    else parent.children.push(data);
  };

  const tokenizer = new Tokenizer(
    { xmlMode: false, decodeEntities: true },
    {
      onattribdata: (s, e) => void (attrValue += html.slice(s, e)),
      onattribentity: (cp) => void (attrValue += fromCp(cp)),
      onattribend: () => {
        if (!attrs.has(attrName)) attrs.set(attrName, attrValue);
        attrValue = "";
      },
      onattribname: (s, e) => void (attrName = html.slice(s, e).toLowerCase()),
      oncdata: () => {},
      oncomment: () => {},
      ondeclaration: () => {},
      onprocessinginstruction: () => {},
      onend: () => {},
      onopentagname: (s, e) => {
        tagName = html.slice(s, e).toLowerCase();
        attrs = new Map();
        attrValue = "";
      },
      onopentagend: () => openTag(),
      onselfclosingtag: () => openTag(), // in HTML a trailing slash does not close the element
      onclosetag: (s, e) => closeTag(html.slice(s, e).toLowerCase()),
      ontext: (s, e) => text(html.slice(s, e)),
      ontextentity: (cp) => text(fromCp(cp)),
      isInForeignContext: () => false,
    },
  );
  tokenizer.write(html);
  tokenizer.end();
  while (stack.length > 0) popEntry();
  return { root, title: collapse(title).slice(0, LIMITS.title), lang, signals };
}

function keep(a: Map<string, string>): Record<string, string> {
  const kept: Record<string, string> = Object.create(null);
  for (const k of KEEP_ATTRS) {
    const v = a.get(k);
    if (v !== undefined) kept[k] = v;
  }
  return kept;
}

/** Pure text of a subtree, whitespace as found. */
function rawText(n: Node | string, out: string[] = []): string {
  if (typeof n === "string") out.push(n);
  else for (const c of n.children) rawText(c, out);
  return out.join("");
}

function textLength(n: Node): number {
  return collapse(rawText(n)).length;
}

function findFirst(n: Node, test: (x: Node) => boolean): Node | null {
  if (n.name !== "#root" && test(n)) return n;
  for (const c of n.children) {
    if (typeof c !== "string") {
      const f = findFirst(c, test);
      if (f) return f;
    }
  }
  return null;
}

/** Article, else main or role=main, else body, else the whole document; body if the root is too thin (R3.2). */
export function pickRoot(tree: Node): Node {
  const body = findFirst(tree, (x) => x.name === "body");
  const chosen =
    findFirst(tree, (x) => x.name === "article") ??
    findFirst(tree, (x) => x.name === "main" || (x.attrs.role ?? "").trim().toLowerCase() === "main") ??
    body ??
    tree;
  if (chosen !== body && body && textLength(chosen) < LIMITS.rootMinText && textLength(body) > textLength(chosen)) return body;
  return chosen;
}

type Ctx = { original: string; ts: string; blocks: number; images: number; cut: boolean };
const full = (ctx: Ctx) => ctx.blocks >= LIMITS.blocks;

/** Collapses whitespace across inline boundaries, drops empty nodes, trims the edges. */
function normalize(list: Inline[]): Inline[] {
  const state = { space: true };
  const walk = (items: Inline[]): Inline[] => {
    const out: Inline[] = [];
    for (const n of items) {
      if (n.t === "text") {
        let v = n.v.replace(/\s+/g, " ");
        if (state.space && v.startsWith(" ")) v = v.slice(1);
        if (v === "") continue;
        state.space = v.endsWith(" ");
        const prev = out[out.length - 1];
        if (prev && prev.t === "text") prev.v += v;
        else out.push({ t: "text", v });
      } else if (n.t === "br") {
        state.space = true;
        out.push(n);
      } else if (n.t === "img") {
        state.space = false;
        out.push(n);
      } else {
        const v = walk(n.v);
        if (v.length > 0) out.push({ ...n, v } as Inline);
      }
    }
    return out;
  };
  const out = walk(list);
  // trim trailing space of the rightmost text leaf, and any trailing br
  const trimEnd = (items: Inline[]): void => {
    while (items.length > 0) {
      const last = items[items.length - 1]!;
      if (last.t === "br") {
        items.pop();
      } else if (last.t === "text") {
        last.v = last.v.replace(/ $/, "");
        if (last.v === "") items.pop();
        else return;
      } else if (last.t === "img") {
        return;
      } else {
        trimEnd(last.v);
        if (last.v.length === 0) items.pop();
        else return;
      }
    }
  };
  trimEnd(out);
  return out;
}

function inlinesOf(node: Node, ctx: Ctx, inLink = false): Inline[] {
  const out: Inline[] = [];
  const push = (n: Node | string) => {
    if (typeof n === "string") {
      out.push({ t: "text", v: n });
      return;
    }
    const kids = () => n.children.forEach(push);
    switch (n.name) {
      case "br":
        out.push({ t: "br" });
        return;
      case "img": {
        if (ctx.images >= LIMITS.images) return;
        const src = safeImageSrc(n.attrs.src ?? "", ctx.original, ctx.ts);
        if (!src) return;
        ctx.images++;
        out.push({ t: "img", src, alt: collapse(n.attrs.alt ?? "").slice(0, LIMITS.alt) });
        return;
      }
      case "strong":
      case "b":
      case "em":
      case "i": {
        const kind = n.name === "strong" || n.name === "b" ? "strong" : "em";
        out.push({ t: kind, v: inlinesOf(n, ctx, inLink) });
        return;
      }
      case "code":
      case "kbd":
      case "samp":
      case "tt":
      case "var":
        out.push({ t: "code", v: [{ t: "text", v: rawText(n) }] });
        return;
      case "a": {
        const href = inLink ? null : safeHref(n.attrs.href ?? "", ctx.original);
        if (href) {
          const v = normalize(inlinesOf(n, ctx, true));
          if (v.length > 0) out.push({ t: "link", href, v });
        } else kids();
        return;
      }
      default:
        kids();
        // a block flattened into inline text keeps a word break
        if (!INLINE.has(n.name)) out.push({ t: "text", v: " " });
    }
  };
  for (const c of node.children) push(c);
  return out;
}

function preText(node: Node): string {
  const parts: string[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === "string") parts.push(n);
    else if (n.name === "br") parts.push("\n");
    else n.children.forEach(walk);
  };
  node.children.forEach(walk);
  let t = parts.join("").replace(/\r\n?/g, "\n");
  if (t.startsWith("\n")) t = t.slice(1);
  return t.replace(/\s+$/, "").slice(0, LIMITS.code);
}

function tableOf(node: Node, ctx: Ctx): Extract<Block, { t: "table" }> | null {
  const rows: string[][] = [];
  let header = false;
  const collect = (n: Node) => {
    for (const c of n.children) {
      if (typeof c === "string") continue;
      if (rows.length >= LIMITS.rows) {
        if (c.name === "tr") ctx.cut = true;
        continue;
      }
      if (c.name === "tr") {
        const all = c.children.filter((x): x is Node => typeof x !== "string" && (x.name === "td" || x.name === "th"));
        const cells = all.slice(0, LIMITS.cells);
        if (all.length > cells.length) ctx.cut = true;
        if (cells.length === 0) continue;
        const texts = cells.map((x) => {
          const t = collapse(rawText(x));
          if (t.length > LIMITS.cell) ctx.cut = true;
          return t.slice(0, LIMITS.cell);
        });
        if (texts.every((t) => t === "")) continue;
        if (rows.length === 0 && cells.some((x) => x.name === "th")) header = true;
        rows.push(texts);
      } else if (c.name === "thead" || c.name === "tbody" || c.name === "tfoot") collect(c);
    }
  };
  collect(node);
  return rows.length > 0 ? { t: "table", rows, header } : null;
}

/** The rows of a table, looking through thead, tbody and tfoot. Nested tables stay inside their cell. */
function rowsOf(table: Node): Node[] {
  const rows: Node[] = [];
  for (const c of table.children) {
    if (typeof c === "string") continue;
    if (c.name === "tr") rows.push(c);
    else if (c.name === "thead" || c.name === "tbody" || c.name === "tfoot") rows.push(...rowsOf(c));
  }
  return rows;
}

const cellsOf = (row: Node): Node[] => row.children.filter((x): x is Node => typeof x !== "string" && (x.name === "td" || x.name === "th"));

/**
 * An old-web layout table: no header cells, at most one non-empty cell per row, and a cell with more
 * text than a data cell may hold. It is read as page content, not drawn as a table.
 */
export function isLayoutTable(table: Node): boolean {
  let long = false;
  for (const row of rowsOf(table)) {
    let filled = 0;
    for (const cell of cellsOf(row)) {
      if (cell.name === "th") return false;
      const n = textLength(cell);
      if (n > 0) filled++;
      if (n > LIMITS.cell) long = true;
    }
    if (filled > 1) return false;
  }
  return long;
}

function listOf(node: Node, ctx: Ctx, level: number): Block | null {
  const items: Array<{ v: Inline[]; children: Block[] }> = [];
  for (const c of node.children) {
    if (full(ctx)) break;
    if (typeof c === "string") continue;
    if (c.name === "ul" || c.name === "ol") {
      // a list directly inside a list belongs to the previous item
      const nested = level < LIMITS.listLevels ? listOf(c, ctx, level + 1) : null;
      const last = items[items.length - 1];
      if (nested && last) last.children.push(nested);
      else if (nested) items.push({ v: [], children: [nested] });
      continue;
    }
    if (c.name !== "li") continue;
    const kids: Block[] = [];
    walkBlocks(c, kids, ctx, 0, level);
    const first = kids[0];
    if (first && first.t === "p") items.push({ v: first.v, children: kids.slice(1) });
    else if (kids.length > 0) items.push({ v: [], children: kids });
  }
  if (items.length === 0) return null;
  ctx.blocks++;
  return { t: "list", ordered: node.name === "ol", items };
}

/** Old pages end a paragraph with two line breaks in a row: split there, and drop empty parts. */
function splitAtDoubleBreak(list: Inline[]): Inline[][] {
  const parts: Inline[][] = [];
  let cur: Inline[] = [];
  const end = () => {
    while (cur.length > 0 && cur[cur.length - 1]!.t === "br") cur.pop();
    while (cur.length > 0 && cur[0]!.t === "br") cur.shift();
    if (cur.length > 0) parts.push(cur);
    cur = [];
  };
  for (let i = 0; i < list.length; i++) {
    const n = list[i]!;
    if (n.t === "br" && list[i + 1]?.t === "br") {
      while (list[i + 1]?.t === "br") i++;
      end();
    } else cur.push(n);
  }
  end();
  return parts;
}

function walkBlocks(node: Node, out: Block[], ctx: Ctx, quoteLevel: number, listLevel: number): void {
  let run: Node = { name: "#run", attrs: {}, children: [] };
  const flush = () => {
    if (run.children.length === 0) return;
    const v = normalize(inlinesOf(run, ctx));
    run = { name: "#run", attrs: {}, children: [] };
    for (const part of splitAtDoubleBreak(v)) {
      if (full(ctx)) break;
      ctx.blocks++;
      out.push({ t: "p", v: part });
    }
  };
  for (const c of node.children) {
    if (full(ctx)) break;
    if (typeof c === "string") {
      run.children.push(c);
      continue;
    }
    const name = c.name;
    if (HEADINGS[name]) {
      flush();
      const v = normalize(inlinesOf(c, ctx));
      if (v.length > 0) {
        ctx.blocks++;
        out.push({ t: "h", level: HEADINGS[name]!, v });
      }
    } else if (name === "p") {
      flush();
      const v = normalize(inlinesOf(c, ctx));
      if (v.length > 0) {
        ctx.blocks++;
        out.push({ t: "p", v });
      }
    } else if (name === "ul" || name === "ol") {
      if (listLevel >= LIMITS.listLevels) {
        // deeper than four levels: read the list as text inside the parent item
        run.children.push(c);
        continue;
      }
      flush();
      const l = listOf(c, ctx, listLevel + 1);
      if (l) out.push(l);
    } else if (name === "blockquote") {
      flush();
      if (quoteLevel >= LIMITS.listLevels) walkBlocks(c, out, ctx, quoteLevel, listLevel);
      else {
        const inner: Block[] = [];
        walkBlocks(c, inner, ctx, quoteLevel + 1, listLevel);
        if (inner.length > 0) {
          ctx.blocks++;
          out.push({ t: "quote", v: inner });
        }
      }
    } else if (name === "pre") {
      flush();
      const v = preText(c);
      if (v.trim() !== "") {
        ctx.blocks++;
        out.push({ t: "code", v });
      }
    } else if (name === "table") {
      flush();
      if (isLayoutTable(c)) {
        for (const row of rowsOf(c)) for (const cell of cellsOf(row)) if (!full(ctx)) walkBlocks(cell, out, ctx, quoteLevel, listLevel);
        continue;
      }
      const t = tableOf(c, ctx);
      if (t) {
        ctx.blocks++;
        out.push(t);
      }
    } else if (name === "hr") {
      flush();
    } else if (INLINE.has(name)) {
      run.children.push(c);
    } else {
      // a container or an unknown element: unwrap it and read its children as blocks
      flush();
      walkBlocks(c, out, ctx, quoteLevel, listLevel);
    }
  }
  flush();
}

function plain(list: Inline[]): string {
  return list.map((n) => (n.t === "text" ? n.v : n.t === "br" ? " " : n.t === "img" ? "" : plain(n.v))).join("");
}

function countWords(blocks: Block[]): number {
  let words = 0;
  const count = (s: string) => {
    const t = s.trim();
    if (t !== "") words += t.split(/\s+/).length;
  };
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.t === "h" || b.t === "p") count(plain(b.v));
      else if (b.t === "code") count(b.v);
      else if (b.t === "quote") walk(b.v);
      else if (b.t === "table") for (const r of b.rows) for (const c of r) count(c);
      else
        for (const it of b.items) {
          count(plain(it.v));
          walk(it.children);
        }
    }
  };
  walk(blocks);
  return words;
}

const EMPTY: Extracted = {
  title: "",
  lang: "en",
  blocks: [],
  words: 0,
  signals: { passwordField: false, metaRefresh: false, scriptRedirect: false },
};

/** Reads a snapshot into the closed model. Never throws; deterministic (R3.8, R2.10). */
export function extractReadable(html: string, opts: { original: string; snapshotTimestamp: string }): Extracted {
  try {
    if (typeof html !== "string") return { ...EMPTY, signals: { ...EMPTY.signals } };
    const w = (html as string & { toWellFormed?: () => string }).toWellFormed;
    const parsed = parse(typeof w === "function" ? w.call(html) : html);
    const ctx: Ctx = { original: opts.original, ts: opts.snapshotTimestamp, blocks: 0, images: 0, cut: false };
    const blocks: Block[] = [];
    walkBlocks(pickRoot(parsed.root), blocks, ctx, 0, 0);

    let title = parsed.title;
    if (title === "") {
      const h1 = findFirst(parsed.root, (x) => x.name === "h1");
      if (h1) title = collapse(rawText(h1)).slice(0, LIMITS.title);
    }
    const first = blocks[0];
    if (title !== "" && first && first.t === "h" && first.level === 1 && collapse(plain(first.v)) === title) blocks.shift();

    return {
      title,
      lang: parsed.lang.length <= 35 && LANG.test(parsed.lang) ? parsed.lang : "en",
      blocks,
      words: countWords(blocks),
      signals: parsed.signals,
      ...(ctx.cut || ctx.blocks >= LIMITS.blocks ? { shortened: true } : {}),
    };
  } catch {
    return { ...EMPTY, signals: { ...EMPTY.signals } };
  }
}
