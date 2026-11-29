import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { canonicalUrl } from "../util/url";

export type LinkKind = "inline" | "image" | "definition" | "autolink" | "literal" | "html";

export type LinkOccurrence = {
  /** URL as the parser resolved it (escapes decoded, www. literals given a scheme) */
  url: string;
  /** canonical form used for de-duplication */
  canonical: string;
  /** exact source text that holds the URL; replacing [start,end) patches it */
  raw: string;
  start: number;
  end: number;
  line: number;
  kind: LinkKind;
};

type MdNode = {
  type: string;
  url?: string;
  value?: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

type Span = [number, number];

const BOM = 0xfeff;

/** `href="https://…"` or `src='https://…'` inside a raw HTML node. */
const HTML_LINK_ATTR = /\b(?:href|src)\s*=\s*(["'])(https?:\/\/[^"'\s<>]+)\1/gi;

const isBlank = (c: string) => c === " " || c === "\t" || c === "\n";

/**
 * Locate the raw destination text of a link that starts at `from` and must end before `limit`.
 * `<…>` destinations return the text inside the brackets. Bare destinations stop at whitespace
 * or at the first unbalanced `)`, and a backslash escapes the next character.
 */
function destinationSpan(src: string, from: number, limit: number): Span | null {
  let i = from;
  while (i < limit && isBlank(src[i])) i++;
  if (i >= limit) return null;

  if (src[i] === "<") {
    const close = src.indexOf(">", i + 1);
    return close === -1 || close > limit ? null : [i + 1, close];
  }

  let depth = 0;
  let j = i;
  while (j < limit) {
    const c = src[j];
    if (c === "\\") {
      j += 2;
      continue;
    }
    if (/\s/.test(c)) break;
    if (c === "(") depth++;
    if (c === ")") {
      if (depth === 0) break;
      depth--;
    }
    j++;
  }
  return j > i ? [i, j] : null;
}

/** Offsets at which each line begins; line N (1-based) starts at `starts[N - 1]`. */
function lineStartsOf(src: string): number[] {
  const starts = [0];
  let at = src.indexOf("\n");
  while (at !== -1) {
    starts.push(at + 1);
    at = src.indexOf("\n", at + 1);
  }
  return starts;
}

function lineOf(offset: number, starts: number[]): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** Destination after the `](` that follows `searchFrom`, inside the node's own span. */
function bracketDestination(src: string, searchFrom: number, nodeEnd: number, opener: string): Span | null {
  const at = src.indexOf(opener, searchFrom);
  if (at === -1 || at >= nodeEnd) return null;
  return destinationSpan(src, at + opener.length, nodeEnd);
}

type Found = { url: string; span: Span; kind: LinkKind };

/** Every candidate link a single mdast node holds, with spans in `src` terms. */
function linksOfNode(node: MdNode, src: string, start: number, end: number): Found[] {
  if (node.type === "link" && node.url) {
    if (src[start] === "<" && src[end - 1] === ">") return [{ url: node.url, span: [start + 1, end - 1], kind: "autolink" }];
    if (src[start] !== "[") return [{ url: node.url, span: [start, end], kind: "literal" }];
    const kids = node.children ?? [];
    const labelEnd = kids.length > 0 ? (kids[kids.length - 1].position?.end.offset ?? start + 1) : start + 1;
    const span = bracketDestination(src, labelEnd, end, "](");
    return span ? [{ url: node.url, span, kind: "inline" }] : [];
  }
  if (node.type === "image" && node.url) {
    const span = bracketDestination(src, start + 2, end, "](");
    return span ? [{ url: node.url, span, kind: "image" }] : [];
  }
  if (node.type === "definition" && node.url) {
    const span = bracketDestination(src, start, end, "]:");
    return span ? [{ url: node.url, span, kind: "definition" }] : [];
  }
  if (node.type === "html" && node.value) {
    const found: Found[] = [];
    for (const m of node.value.matchAll(HTML_LINK_ATTR)) {
      const [whole, quote, url] = m;
      const at = start + (m.index ?? 0) + whole.indexOf(url, whole.indexOf(quote));
      if (src.startsWith(url, at)) found.push({ url: url.replace(/&amp;/g, "&"), span: [at, at + url.length], kind: "html" });
    }
    return found;
  }
  return [];
}

/** Links of a document that has no leading byte-order mark. */
function linksWithoutBom(src: string): LinkOccurrence[] {
  const tree = fromMarkdown(src, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }) as unknown as MdNode;
  const starts = lineStartsOf(src);
  const out: LinkOccurrence[] = [];

  const stack: MdNode[] = [tree];
  const order: MdNode[] = [];
  // Depth-first, document order, without recursion (deeply nested lists stay safe).
  while (stack.length > 0) {
    const node = stack.pop()!;
    order.push(node);
    const kids = node.children ?? [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }

  for (const node of order) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) continue;
    for (const { url, span, kind } of linksOfNode(node, src, start, end)) {
      const [s, e] = span;
      const canonical = canonicalUrl(url);
      if (!canonical || s < 0 || e <= s) continue;
      out.push({ url, canonical, raw: src.slice(s, e), start: s, end: e, line: lineOf(s, starts), kind });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Extract every absolute http(s) link in a Markdown document with exact source spans.
 * No cap and no dedupe here: the scan sources do both.
 */
export function extractMarkdownLinks(src: string): LinkOccurrence[] {
  if (src.charCodeAt(0) !== BOM) return linksWithoutBom(src);
  // The parser drops a leading byte-order mark and counts offsets without it, so shift back into `src`.
  return linksWithoutBom(src.slice(1)).map((o) => ({ ...o, start: o.start + 1, end: o.end + 1, raw: src.slice(o.start + 1, o.end + 1) }));
}

/** Pasted input that is not Markdown at all (one URL per line, CSV...) still works via GFM literals. */
export function extractFromText(src: string): LinkOccurrence[] {
  return extractMarkdownLinks(src);
}
