// Markup outline for the UI pin tests (core-rebuild R13.5, R13.6): the nested tags and attributes of a static
// render, with text content dropped. The CSS and scripts/qa/mobile-390.mjs depend on these and not on the text.
const VOID = new Set(["input", "img", "br", "hr", "meta", "link"]);

export function outlineOf(html: string): string[] {
  const out: string[] = [];
  let depth = 0;
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const [, close, tag, rawAttrs, selfClose] = m;
    if (close) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    const attrs = [...rawAttrs.matchAll(/\s+([^\s=>/]+)(?:="([^"]*)")?/g)].map((a) => (a[2] === undefined ? a[1] : `${a[1]}=${a[2]}`)).sort();
    out.push(`${"  ".repeat(depth)}${tag}${attrs.length ? ` [${attrs.join(" | ")}]` : ""}`);
    if (!selfClose && !VOID.has(tag)) depth++;
  }
  return out;
}

/** Multiset of class tokens: "name xN", sorted. */
export function classMultiset(html: string): string[] {
  const counts = new Map<string, number>();
  for (const m of html.matchAll(/\sclass="([^"]*)"/g)) for (const t of m[1].split(/\s+/).filter(Boolean)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, n]) => `${k} x${n}`);
}

/** The first element with the given opening-tag prefix, through its matching close tag. */
export function sliceElement(html: string, open: string): string {
  const start = html.indexOf(open);
  if (start < 0) return "";
  const tag = /^<([a-z0-9]+)/.exec(open)![1];
  const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*?(/?)>`, "g");
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[2]) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start);
}
