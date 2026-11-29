import { createTwoFilesPatch } from "diff";
import { extractMarkdownLinks, type LinkOccurrence } from "../extract/markdown";

/** Make an address safe to write into the syntax of the occurrence it replaces. */
export function escapeForKind(url: string, occ: Pick<LinkOccurrence, "kind" | "raw">): string {
  let out = url.replace(/\s/g, (c) => encodeURIComponent(c));
  const { kind } = occ;
  if (kind === "inline" || kind === "image" || kind === "definition") {
    // A bare destination needs balanced parentheses; if they are not, encode all of them.
    let depth = 0;
    let dipped = false;
    for (const ch of out) {
      if (ch === "(") depth++;
      else if (ch === ")" && --depth < 0) dipped = true;
    }
    if (dipped || depth !== 0) out = out.replaceAll("(", "%28").replaceAll(")", "%29");
  }
  if (kind === "autolink") out = out.replaceAll("<", "%3C").replaceAll(">", "%3E");
  if (kind === "html") out = out.replaceAll('"', "%22").replaceAll("'", "%27");
  return out;
}

export type PatchResult = { content: string; changed: Array<{ line: number; from: string; to: string }> };

/**
 * Replace every link whose canonical address is a key of `replacements`. Only those source spans
 * change; every other character of `src` is kept.
 */
export function patchMarkdown(src: string, replacements: Map<string, string>): PatchResult {
  if (replacements.size === 0) return { content: src, changed: [] };
  const hits = extractMarkdownLinks(src).filter((o) => replacements.has(o.canonical));
  const changed: PatchResult["changed"] = [];
  let content = "";
  let at = 0;
  for (const o of hits) {
    const to = escapeForKind(replacements.get(o.canonical) as string, o);
    content += src.slice(at, o.start) + to;
    at = o.end;
    changed.push({ line: o.line, from: o.raw, to });
  }
  return { content: content + src.slice(at), changed };
}

/** Unified diff of one file with three lines of context; empty when nothing changed. */
export function unifiedDiff(path: string, before: string, after: string): string {
  return before === after ? "" : createTwoFilesPatch(`a/${path}`, `b/${path}`, before, after, "", "", { context: 3 });
}
