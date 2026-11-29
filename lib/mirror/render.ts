/**
 * Writes the readable copy as HTML and Markdown from the closed model (R4). Nothing from the page is copied
 * except through the escapers and `safeHref` / `safeImageSrc`; every URL is checked again here.
 */
import type { Block, Inline, Mirror } from "./model";
import { ARCHIVE_HOST, escapeAttr, escapeHtml, escapeMd, safeHref, safeImageSrc } from "./sanitize";

export const LINK_REL = "noopener noreferrer nofollow ugc";
export const SNAPSHOT_LINK_TEXT = "View the snapshot at the Internet Archive";
export const SHORTENED_NOTE = "This copy was shortened.";
export const TRUNCATED_NOTE = "The archived page was longer than 1 MB, so this copy stops where the limit was reached.";
export const UNTITLED = "Untitled page";

/** Palette of `.kiro/steering/haunted-design.md`. The page style is built from it and a test checks the contrast. */
export const PALETTE = {
  night: { background: "#090b14", text: "#ece7dc", accent: "#f5b94a" },
  daylight: { background: "#f7f3ea", text: "#1b1c22", accent: "#7a4a00" },
} as const;

const NOTE_RESERVE = 250;
const MAX_DEPTH = 8;

const TS14 = /^\d{14}$/;
const SNAPSHOT_FALLBACK_NAME = "resurrected-copy";

export function snapshotDate(ts: string): string {
  return TS14.test(ts) ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` : "an unknown date";
}

/** The single source of the attribution text (R4.1). */
export function bannerText(snapshotTimestamp: string, original: string): string {
  return `Resurrected from the Internet Archive snapshot of ${snapshotDate(snapshotTimestamp)}. Original address: ${original}. This is a readable copy, not the original site.`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `29 Sep 2000` from a 14-digit timestamp (UTC), or null. */
export function longDate(ts: string): string | null {
  if (typeof ts !== "string" || !TS14.test(ts)) return null;
  const month = MONTHS[Number(ts.slice(4, 6)) - 1];
  return month === undefined ? null : `${Number(ts.slice(6, 8))} ${month} ${ts.slice(0, 4)}`;
}

/** Plain words for a capture that is not the one asked for; null when they are the same (or unreadable). */
export function servedNote(requested: string | undefined, served: string): string | null {
  if (requested === undefined || requested === served) return null;
  const a = longDate(requested);
  const b = longDate(served);
  if (a === null || b === null) return null;
  return `You asked for the capture of ${a}. The archive served the nearest one it holds, from ${b}.`;
}

/** Rebuilt from validated parts, never taken from the model as given. Null when the parts are not valid. */
function snapshotLink(m: Pick<Mirror, "snapshotTimestamp" | "original">): string | null {
  try {
    if (!TS14.test(m.snapshotTimestamp)) return null;
    const u = new URL(m.original);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username !== "" || u.password !== "") return null;
    return `https://${ARCHIVE_HOST}/web/${m.snapshotTimestamp}/${u.href}`;
  } catch {
    return null;
  }
}

export function mirrorPath(timestamp: string, url: string): string {
  return `/mirror/${timestamp}/${encodeURIComponent(url)}`;
}

/** R4.9: lowercase letters, digits and hyphens, at most 60 characters before the extension, never empty. */
export function mirrorFilename(mirror: Pick<Mirror, "title">, ext: string): string {
  let slug = "";
  try {
    slug = String(mirror.title ?? "")
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60)
      .replace(/^-+|-+$/g, "");
  } catch {
    slug = "";
  }
  const e = String(ext).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "txt";
  return `${slug === "" ? SNAPSHOT_FALLBACK_NAME : slug}.${e}`;
}

export type RenderOptions = { inputLength?: number };

function budgetOf(m: Mirror, opts: RenderOptions): number {
  const input = Number.isFinite(opts.inputLength) && (opts.inputLength as number) >= 0 ? (opts.inputLength as number) : 1_048_576;
  return 2 * input + bannerText(m.snapshotTimestamp, m.original).length + 400;
}

function plain(list: Inline[], depth = 0): string {
  if (depth > 16) return "";
  let s = "";
  for (const n of list) {
    if (n.t === "text") s += n.v;
    else if (n.t === "br") s += " ";
    else if (n.t === "img") s += n.alt;
    else s += plain(n.v, depth + 1);
  }
  return s;
}

/** Adds blocks one at a time and stops at the last whole block that fits (R4.6). */
function fill(blocks: Block[], budget: number, sep: string, one: (b: Block) => string): { parts: string[]; shortened: boolean } {
  const parts: string[] = [];
  let used = 0;
  const room = budget - NOTE_RESERVE;
  for (const b of blocks) {
    let s = "";
    try {
      s = one(b);
    } catch {
      s = "";
    }
    if (s === "") continue;
    if (used + s.length + sep.length > room) return { parts, shortened: true };
    parts.push(s);
    used += s.length + sep.length;
  }
  return { parts, shortened: false };
}

// ---------------------------------------------------------------- HTML

function htmlInline(list: Inline[], ts: string, depth: number): string {
  if (depth > 16) return escapeHtml(plain(list));
  let s = "";
  for (const n of list) {
    switch (n.t) {
      case "text":
        s += escapeHtml(n.v);
        break;
      case "br":
        s += "<br>";
        break;
      case "strong":
      case "em":
        s += `<${n.t}>${htmlInline(n.v, ts, depth + 1)}</${n.t}>`;
        break;
      case "code":
        s += `<code>${escapeHtml(plain(n.v))}</code>`;
        break;
      case "link": {
        const href = safeHref(n.href, n.href);
        const inner = htmlInline(n.v, ts, depth + 1);
        s += href === null ? inner : `<a href="${escapeAttr(href)}" rel="${LINK_REL}">${inner}</a>`;
        break;
      }
      case "img": {
        const src = safeImageSrc(n.src, n.src, ts);
        if (src !== null) {
          s += `<img src="${escapeAttr(src)}" alt="${escapeAttr(String(n.alt).slice(0, 300))}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
        }
        break;
      }
    }
  }
  return s;
}

function htmlBlock(b: Block, ts: string, depth: number): string {
  if (depth > MAX_DEPTH) return "";
  switch (b.t) {
    case "h": {
      const tag = `h${Math.min(4, Math.max(2, b.level + 1))}`;
      return `<${tag}>${htmlInline(b.v, ts, 0)}</${tag}>`;
    }
    case "p":
      return `<p>${htmlInline(b.v, ts, 0)}</p>`;
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      const items = b.items
        .map((it) => `<li>${htmlInline(it.v, ts, 0)}${it.children.map((c) => htmlBlock(c, ts, depth + 1)).join("")}</li>`)
        .join("");
      return `<${tag}>${items}</${tag}>`;
    }
    case "quote":
      return `<blockquote>${b.v.map((c) => htmlBlock(c, ts, depth + 1)).join("")}</blockquote>`;
    case "code":
      return `<pre><code>${escapeHtml(b.v)}</code></pre>`;
    case "table": {
      const cell = (tag: string) => (c: string) => `<${tag}>${escapeHtml(c)}</${tag}>`;
      const row = (r: string[], tag: string) => `<tr>${r.map(cell(tag)).join("")}</tr>`;
      const head = b.header && b.rows.length > 0 ? `<thead>${row(b.rows[0] as string[], "th")}</thead>` : "";
      const rest = b.header ? b.rows.slice(1) : b.rows;
      return `<div class="scroll"><table>${head}<tbody>${rest.map((r) => row(r, "td")).join("")}</tbody></table></div>`;
    }
  }
}

function pageStyle(): string {
  const n = PALETTE.night;
  const d = PALETTE.daylight;
  return [
    `:root{color-scheme:dark light;--bg:${n.background};--fg:${n.text};--accent:${n.accent}}`,
    `@media (prefers-color-scheme:light){:root{--bg:${d.background};--fg:${d.text};--accent:${d.accent}}}`,
    "html{background:var(--bg);color:var(--fg)}",
    "body{margin:0;font:1.0625rem/1.65 Georgia,'Times New Roman',serif;overflow-wrap:anywhere}",
    "header,main{box-sizing:border-box;width:min(70ch,100% - 2rem);margin:0 auto}",
    "header{margin-top:1rem;padding:.75rem 1rem;border:1px solid var(--accent);border-left-width:.35rem}",
    "header p{margin:.25rem 0}",
    "main{padding-bottom:3rem}",
    "a{color:var(--accent);text-decoration:underline}",
    "h1,h2,h3,h4{line-height:1.25}",
    "img{max-width:100%;height:auto}",
    "pre{overflow-x:auto;padding:.75rem;border:1px solid var(--accent);white-space:pre}",
    "code{font-family:ui-monospace,Menlo,Consolas,monospace}",
    "blockquote{margin:1rem 0;padding-left:1rem;border-left:.25rem solid var(--accent)}",
    ".scroll{overflow-x:auto;max-width:100%}",
    "table{border-collapse:collapse;max-width:100%}",
    "th,td{border:1px solid var(--accent);padding:.25rem .5rem;text-align:left}",
    ".note{font-style:italic}",
  ].join("\n");
}

function shell(opts: { lang: string; title: string; headerHtml: string; bodyHtml: string }): string {
  return (
    `<!doctype html>\n<html lang="${escapeAttr(opts.lang)}"><head><meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<meta name="robots" content="noindex, nofollow">\n<meta name="referrer" content="no-referrer">\n` +
    `<title>${escapeHtml(opts.title)}</title>\n<style>\n${pageStyle()}\n</style></head>\n` +
    `<body>${opts.headerHtml}\n${opts.bodyHtml}</body></html>\n`
  );
}

const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const safeLang = (l: string) => (typeof l === "string" && l.length <= 35 && LANG.test(l) ? l : "en");

function snapshotAnchor(link: string | null): string {
  return link === null ? "" : `<p><a href="${escapeAttr(link)}" rel="${LINK_REL}">${SNAPSHOT_LINK_TEXT}</a></p>`;
}

/** A complete standalone page (R4.2 to R4.4). Never throws. */
export function renderHtmlPage(mirror: Mirror, opts: RenderOptions = {}): string {
  try {
    const ts = mirror.snapshotTimestamp;
    const title = String(mirror.title ?? "").trim() || UNTITLED;
    const banner = bannerText(ts, mirror.original);
    const sn = servedNote(mirror.requestedTimestamp, ts);
    const header =
      `<header role="note" aria-label="Attribution"><p class="banner">${escapeHtml(banner)}</p>` +
      `${sn === null ? "" : `<p class="note">${escapeHtml(sn)}</p>`}${snapshotAnchor(snapshotLink(mirror))}</header>`;
    const { parts, shortened } = fill(mirror.blocks, budgetOf(mirror, opts), "\n", (b) => htmlBlock(b, ts, 0));
    const notes: string[] = [];
    if (shortened || mirror.shortened) notes.push(`<p class="note">${SHORTENED_NOTE}</p>`);
    if (mirror.truncated) notes.push(`<p class="note">${TRUNCATED_NOTE}</p>`);
    const body = `<main><article><h1>${escapeHtml(title)}</h1>\n${parts.join("\n")}${parts.length ? "\n" : ""}${notes.join("\n")}</article></main>\n`;
    return shell({ lang: safeLang(mirror.lang), title: `${title} (readable copy)`, headerHtml: header, bodyHtml: body });
  } catch {
    return renderNoticePage({ title: "Readable copy", message: "This copy could not be written." });
  }
}

/** The small standalone page for a failure (R6.11): same shell and posture, plain message, snapshot link when valid. */
export function renderNoticePage(n: { title: string; message: string; snapshotUrl?: string }): string {
  try {
    let link: string | null = null;
    if (typeof n.snapshotUrl === "string" && /^https:\/\/web\.archive\.org\/web\/\d{14}\/https?:\/\/\S+$/.test(n.snapshotUrl) && n.snapshotUrl.length <= 2200) {
      link = n.snapshotUrl;
    }
    const title = String(n.title).slice(0, 200);
    return shell({
      lang: "en",
      title: `${title} (readable copy)`,
      headerHtml: `<header role="note" aria-label="Attribution"><p class="banner">This is a readable copy, not the original site.</p></header>`,
      bodyHtml: `<main><article><h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(String(n.message).slice(0, 1000))}</p>\n${snapshotAnchor(link)}</article></main>\n`,
    });
  } catch {
    return "<!doctype html><title>Readable copy</title><p>This copy could not be written.</p>\n";
  }
}

// ---------------------------------------------------------------- Markdown

const md = (s: string) => escapeMd(s).replace(/=/g, "\\=");
const pct = (s: string) => s.replace(/[<>\s()\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

function mdInline(list: Inline[], ts: string, depth: number): string {
  if (depth > 16) return md(plain(list));
  let s = "";
  for (const n of list) {
    switch (n.t) {
      case "text":
        s += md(n.v);
        break;
      case "br":
        s += "  \n";
        break;
      case "strong":
      case "em": {
        const inner = mdInline(n.v, ts, depth + 1);
        const t = inner.trim();
        if (t === "") {
          s += inner;
          break;
        }
        const mark = n.t === "strong" ? "**" : "_";
        s += `${inner.slice(0, inner.length - inner.trimStart().length)}${mark}${t}${mark}${inner.slice(inner.trimEnd().length)}`;
        break;
      }
      case "code": {
        const t = plain(n.v).replace(/\s+/g, " ");
        if (t.trim() === "") break;
        const longest = Math.max(0, ...(t.match(/`+/g) ?? []).map((r) => r.length));
        const fence = "`".repeat(longest + 1);
        const pad = t.startsWith("`") || t.endsWith("`") || (t.startsWith(" ") && t.endsWith(" ")) ? " " : "";
        s += `${fence}${pad}${t}${pad}${fence}`;
        break;
      }
      case "link": {
        const href = safeHref(n.href, n.href);
        const inner = mdInline(n.v, ts, depth + 1).replace(/\n/g, " ");
        if (href === null) s += inner;
        else s += `[${inner.trim() === "" ? md(href) : inner}](<${pct(href)}>)`;
        break;
      }
      case "img": {
        const src = safeImageSrc(n.src, n.src, ts);
        if (src !== null) s += `![${md(String(n.alt).slice(0, 300))}](<${pct(src)}>)`;
        break;
      }
    }
  }
  return s;
}

const indent = (s: string, pad: string) =>
  s
    .split("\n")
    .map((l, i) => (i === 0 || l === "" ? l : pad + l))
    .join("\n");

function mdBlock(b: Block, ts: string, depth: number): string {
  if (depth > MAX_DEPTH) return "";
  switch (b.t) {
    case "h":
      return `${"#".repeat(Math.min(4, Math.max(2, b.level + 1)))} ${mdInline(b.v, ts, 0).replace(/\s*\n\s*/g, " ").trim()}`;
    case "p":
      return mdInline(b.v, ts, 0).trim();
    case "list":
      return b.items
        .map((it, i) => {
          const marker = b.ordered ? `${i + 1}. ` : "- ";
          const kids = it.children.map((c) => mdBlock(c, ts, depth + 1)).filter((x) => x !== "");
          const text = mdInline(it.v, ts, 0).trim();
          const body = [text, ...kids].filter((x) => x !== "").join("\n\n");
          return `${marker}${indent(body, " ".repeat(marker.length))}`.trimEnd();
        })
        .join("\n");
    case "quote": {
      const inner = b.v.map((c) => mdBlock(c, ts, depth + 1)).filter((x) => x !== "").join("\n\n");
      return inner
        .split("\n")
        .map((l) => (l === "" ? ">" : `> ${l}`))
        .join("\n");
    }
    case "code": {
      const longest = Math.max(0, ...(b.v.match(/`+/g) ?? []).map((r) => r.length));
      const fence = "`".repeat(Math.max(3, longest + 1));
      return `${fence}\n${b.v.replace(/\n+$/, "")}\n${fence}`;
    }
    case "table": {
      const cols = Math.max(1, ...b.rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => md(r[i] ?? "")).join(" | ")} |`;
      if (b.rows.length === 0) return "";
      const head = b.header ? b.rows[0] ?? [] : [];
      const rest = b.header ? b.rows.slice(1) : b.rows;
      return [line(head), `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`, ...rest.map(line)].join("\n");
    }
  }
}

/** Markdown whose first two lines are the banner and the snapshot link (R4.5, R7.4). Never throws. */
export function renderMarkdown(mirror: Mirror, opts: RenderOptions = {}): string {
  try {
    const ts = mirror.snapshotTimestamp;
    const title = String(mirror.title ?? "").trim() || UNTITLED;
    const link = snapshotLink(mirror);
    const sn = servedNote(mirror.requestedTimestamp, ts);
    const head = [`> ${md(bannerText(ts, mirror.original))}`, link === null ? ">" : `> [${SNAPSHOT_LINK_TEXT}](<${pct(link)}>)`, ...(sn === null ? [] : [`>`, `> ${md(sn)}`])].join("\n");
    const { parts, shortened } = fill(mirror.blocks, budgetOf(mirror, opts), "\n\n", (b) => mdBlock(b, ts, 0));
    const tail: string[] = [];
    if (shortened || mirror.shortened) tail.push(md(SHORTENED_NOTE));
    if (mirror.truncated) tail.push(md(TRUNCATED_NOTE));
    return [head, `# ${md(title.replace(/\s+/g, " "))}`, ...parts, ...tail].join("\n\n") + "\n";
  } catch {
    return `> ${md("This copy could not be written.")}\n`;
  }
}
