import type { Doc, LinkResult } from "../scan/types";
import { patchMarkdown } from "./patch";

const MAX_PREVIEW_LINES = 4;

/** Wayback's `if_` flavour serves the capture without its toolbar, which suits a framed preview. */
export function framedSnapshotUrl(snapshotUrl: string): string {
  return snapshotUrl.replace(/\/web\/(\d{4,14})(?:[a-z]{2}_)?\//, "/web/$1if_/");
}

/** The source lines that cite `r.url`, before and after resurrection (at most four). */
export function patchPreview(docs: Doc[], r: Pick<LinkResult, "url" | "occurrences">, replacement: string): Array<{ where: string; before: string; after: string }> {
  const rows: Array<{ where: string; before: string; after: string }> = [];
  const map = new Map([[r.url, replacement]]);
  for (const o of r.occurrences.slice(0, MAX_PREVIEW_LINES)) {
    const doc = docs.find((d) => d.path === o.doc);
    if (!doc || !o.line) continue;
    const before = doc.content.split("\n")[o.line - 1] ?? "";
    const after = patchMarkdown(before, map).content;
    if (after !== before) rows.push({ where: `${o.doc}:${o.line}`, before, after });
  }
  return rows;
}
