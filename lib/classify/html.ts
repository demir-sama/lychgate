import { Tokenizer } from "htmlparser2";

/**
 * Single-pass HTML reading: title, visible-ish text, href targets and a meta refresh.
 *
 * Built on htmlparser2's Tokenizer with a small element stack of our own. The library's Parser keeps
 * its stack with `unshift`, which takes seconds on a 512 KB page of nested tags; here the stack is an
 * array that only grows and shrinks at its end, and "is this name open" is a counter lookup.
 */

const SKIP_TEXT = new Set(["script", "style", "noscript", "template", "svg", "head"]);

export type HtmlInfo = { title: string; text: string; links: string[]; metaRefresh?: string };

const VOID = new Set(
  "area base basefont br col command embed frame hr img input isindex keygen link meta param source track wbr".split(" "),
);
const FOREIGN = new Set(["svg", "math"]);

const FORM = new Set(["input", "option", "optgroup", "select", "button", "datalist", "textarea"]);
const P = new Set(["p"]);
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]);
const DDT = new Set(["dd", "dt"]);
const RTP = new Set(["rt", "rp"]);
const SECTIONS = new Set(["thead", "tbody"]);

/** Which open elements an opening tag closes when they are the innermost one (the HTML optional end tags). */
const IMPLIES = new Map<string, Set<string>>([
  ["tr", new Set(["tr", "th", "td"])],
  ["th", new Set(["th"])],
  ["td", new Set(["thead", "th", "td"])],
  ["body", new Set(["head", "link", "script"])],
  ["a", new Set(["a"])],
  ["li", new Set(["li"])],
  ["option", new Set(["option"])],
  ["optgroup", new Set(["optgroup", "option"])],
  ["dd", DDT],
  ["dt", DDT],
  ["rt", RTP],
  ["rp", RTP],
  ["tbody", SECTIONS],
  ["tfoot", SECTIONS],
]);
for (const n of ["h1", "h2", "h3", "h4", "h5", "h6"]) IMPLIES.set(n, HEADINGS);
for (const n of ["select", "input", "output", "button", "datalist", "textarea"]) IMPLIES.set(n, FORM);
for (const n of "p address article aside blockquote details div dl fieldset figcaption figure footer form header hr main nav ol pre section table ul".split(" ")) {
  IMPLIES.set(n, P);
}

const REFRESH_URL = /url\s*=\s*['"]?([^'"]+)/i;

const fromCp = (cp: number) => {
  try {
    return String.fromCodePoint(cp);
  } catch {
    return "\uFFFD";
  }
};

export function parseHtml(html: string, baseUrl?: string): HtmlInfo {
  let title = "";
  let inTitle = false;
  let skipDepth = 0;
  const text: string[] = [];
  const links: string[] = [];
  let metaRefresh: string | undefined;
  let base = baseUrl;

  const stack: string[] = [];
  const open = new Map<string, number>();
  let foreign = 0;

  let tagName = "";
  let attrs = new Map<string, string>();
  let attrName = "";
  let attrValue = "";
  let pending = false;

  const onClose = (name: string) => {
    if (name === "title") inTitle = false;
    if (SKIP_TEXT.has(name) && skipDepth > 0) skipDepth--;
  };

  const pop = () => {
    const name = stack.pop() as string;
    open.set(name, (open.get(name) ?? 1) - 1);
    if (FOREIGN.has(name) && foreign > 0) foreign--;
    onClose(name);
  };

  const onOpen = (name: string, a: Map<string, string>) => {
    if (name === "title") inTitle = true;
    if (SKIP_TEXT.has(name)) skipDepth++;
    const href = a.get("href");
    if (name === "base" && href && baseUrl) {
      try {
        base = new URL(href, baseUrl).href;
      } catch {
        /* ignore */
      }
    }
    if (name === "a" && href) {
      const h = href.trim();
      if (base) {
        try {
          links.push(new URL(h, base).href);
        } catch {
          /* ignore */
        }
      } else links.push(h);
    }
    const content = a.get("content");
    if (name === "meta" && (a.get("http-equiv") ?? "").toLowerCase() === "refresh" && content) {
      const m = REFRESH_URL.exec(content);
      if (m) metaRefresh = m[1].trim();
    }
  };

  const startTag = (name: string) => {
    tagName = name;
    attrs = new Map();
    attrValue = "";
    pending = true;
    const implied = IMPLIES.get(name);
    if (implied) while (stack.length > 0 && implied.has(stack[stack.length - 1])) pop();
    if (!VOID.has(name)) {
      stack.push(name);
      open.set(name, (open.get(name) ?? 0) + 1);
      if (FOREIGN.has(name)) foreign++;
    }
  };

  const endTag = () => {
    if (!pending) return;
    pending = false;
    onOpen(tagName, attrs);
    if (VOID.has(tagName)) onClose(tagName);
  };

  const closeCurrent = () => {
    // a self-closing tag inside svg or math closes itself
    endTag();
    if (stack.length > 0 && stack[stack.length - 1] === tagName) pop();
  };

  const closeTag = (name: string) => {
    if (VOID.has(name)) return;
    if ((open.get(name) ?? 0) > 0) {
      while (stack[stack.length - 1] !== name) pop();
      pop();
    }
  };

  const addText = (s: string) => {
    if (inTitle) title += s;
    else if (skipDepth === 0) text.push(s);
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
      onopentagname: (s, e) => startTag(html.slice(s, e).toLowerCase()),
      onopentagend: endTag,
      onselfclosingtag: () => (foreign > 0 ? closeCurrent() : endTag()),
      onclosetag: (s, e) => closeTag(html.slice(s, e).toLowerCase()),
      ontext: (s, e) => addText(html.slice(s, e)),
      ontextentity: (cp) => addText(fromCp(cp)),
      isInForeignContext: () => foreign > 0,
    },
  );
  tokenizer.write(html);
  tokenizer.end();

  return {
    title: title.replace(/\s+/g, " ").trim(),
    text: text.join(" ").replace(/\s+/g, " ").trim(),
    links,
    metaRefresh,
  };
}

const WORD = /[\p{L}\p{N}]{3,}/gu;
const MAX_TOKENS = 20_000;

/** Lower-cased words of three or more letters or digits, at most 20,000. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(WORD)) {
    out.push(m[0]);
    if (out.length >= MAX_TOKENS) break;
  }
  return out;
}

function frequencies(tokens: string[]): Map<string, number> {
  const f = new Map<string, number>();
  for (const t of tokens) f.set(t, (f.get(t) ?? 0) + 1);
  return f;
}

/** Cosine similarity of term-frequency vectors. 1 = same vocabulary distribution. */
export function cosineSimilarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.length === 0 && tb.length === 0) return 1;
  if (ta.length === 0 || tb.length === 0) return 0;
  const fa = frequencies(ta);
  const fb = frequencies(tb);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [t, n] of fa) {
    dot += n * (fb.get(t) ?? 0);
    na += n * n;
  }
  for (const n of fb.values()) nb += n * n;
  return Math.min(1, Math.max(0, dot / (Math.sqrt(na) * Math.sqrt(nb))));
}

/** Ratio of the shorter to the longer length (0..1). */
export function lengthRatio(a: number, b: number): number {
  if (a === 0 && b === 0) return 1;
  return Math.min(a, b) / Math.max(a, b);
}
