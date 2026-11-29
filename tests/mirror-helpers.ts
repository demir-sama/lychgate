import { readFileSync } from "node:fs";
import path from "node:path";
import type { Block, Inline } from "@/lib/mirror/model";

export const MIRROR_ORIGINAL = "https://example.com/dir/page.html";
export const MIRROR_TS = "20120601123456";

export const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, "fixtures/mirror", name), "utf8");

const INLINE_KEYS: Record<string, string[]> = {
  text: ["t", "v"],
  strong: ["t", "v"],
  em: ["t", "v"],
  code: ["t", "v"],
  link: ["t", "href", "v"],
  img: ["t", "src", "alt"],
  br: ["t"],
};
const BLOCK_KEYS: Record<string, string[]> = {
  h: ["t", "level", "v"],
  p: ["t", "v"],
  list: ["t", "ordered", "items"],
  quote: ["t", "v"],
  code: ["t", "v"],
  table: ["t", "rows", "header"],
};

function same(keys: string[], o: object) {
  const have = Object.keys(o).sort().join(",");
  return have === [...keys].sort().join(",");
}

/** Walks a model and returns a list of problems: unknown node kinds or keys, and unsafe URLs. */
export function modelProblems(blocks: Block[]): string[] {
  const bad: string[] = [];
  const inline = (list: Inline[]) => {
    if (!Array.isArray(list)) return bad.push("inline list is not an array");
    for (const n of list) {
      const keys = INLINE_KEYS[n.t];
      if (!keys || !same(keys, n)) {
        bad.push(`inline ${JSON.stringify(n).slice(0, 80)}`);
        continue;
      }
      if (n.t === "link") {
        try {
          const u = new URL(n.href);
          if (!/^https?:$/.test(u.protocol) || u.username || u.password) bad.push(`href ${n.href}`);
        } catch {
          bad.push(`href ${n.href}`);
        }
        inline(n.v);
      } else if (n.t === "img") {
        if (!/^https:\/\/web\.archive\.org\/web\/\d{14}im_\/https?:\/\//.test(n.src)) bad.push(`src ${n.src}`);
        if (typeof n.alt !== "string") bad.push("alt");
      } else if (n.t === "strong" || n.t === "em" || n.t === "code") {
        inline(n.v);
        if (n.t === "code" && n.v.some((c) => c.t !== "text")) bad.push("code with markup");
      } else if (n.t === "text" && typeof n.v !== "string") bad.push("text value");
    }
  };
  const walk = (list: Block[]) => {
    for (const b of list) {
      const keys = BLOCK_KEYS[b.t];
      if (!keys || !same(keys, b)) {
        bad.push(`block ${JSON.stringify(b).slice(0, 80)}`);
        continue;
      }
      if (b.t === "h" || b.t === "p") inline(b.v);
      else if (b.t === "list")
        for (const it of b.items) {
          if (!same(["v", "children"], it)) bad.push("item keys");
          inline(it.v);
          walk(it.children);
        }
      else if (b.t === "quote") walk(b.v);
      else if (b.t === "code" && typeof b.v !== "string") bad.push("code value");
      else if (b.t === "table" && !b.rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === "string"))) bad.push("table cells");
    }
  };
  walk(blocks);
  return bad;
}

export function inlineText(list: Inline[]): string {
  return list
    .map((n) => (n.t === "text" ? n.v : n.t === "br" ? "\n" : n.t === "img" ? "" : inlineText(n.v)))
    .join("");
}

/** Plain text of every block, joined by newlines. */
export function blocksText(blocks: Block[]): string {
  const out: string[] = [];
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.t === "h" || b.t === "p") out.push(inlineText(b.v));
      else if (b.t === "code") out.push(b.v);
      else if (b.t === "quote") walk(b.v);
      else if (b.t === "table") for (const r of b.rows) out.push(r.join(" "));
      else
        for (const it of b.items) {
          out.push(inlineText(it.v));
          walk(it.children);
        }
    }
  };
  walk(blocks);
  return out.join("\n");
}

export function collect<T extends Inline["t"]>(blocks: Block[], kind: T): Array<Extract<Inline, { t: T }>> {
  const found: Array<Extract<Inline, { t: T }>> = [];
  const inl = (list: Inline[]) => {
    for (const n of list) {
      if (n.t === kind) found.push(n as Extract<Inline, { t: T }>);
      if (n.t === "link" || n.t === "strong" || n.t === "em" || n.t === "code") inl(n.v);
    }
  };
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.t === "h" || b.t === "p") inl(b.v);
      else if (b.t === "quote") walk(b.v);
      else if (b.t === "list")
        for (const it of b.items) {
          inl(it.v);
          walk(it.children);
        }
    }
  };
  walk(blocks);
  return found;
}
