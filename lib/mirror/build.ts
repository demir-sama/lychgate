/** Combines R1 to R5: fetch the snapshot, read it into the model, judge it, write both formats. Never throws (R5.7). */
import { assessMirror, type AssessReason } from "./assess";
import { extractReadable } from "./extract";
import { fetchSnapshotPage, type FetchReason, type MirrorDeps, type SnapshotPage } from "./fetch";
import type { Mirror } from "./model";
import { renderHtmlPage, renderMarkdown } from "./render";

export type MirrorReason = FetchReason | AssessReason;
export type BuildOk = { ok: true; mirror: Mirror; html: string; markdown: string };
export type BuildFail = { ok: false; reason: MirrorReason; message: string; snapshotUrl?: string };

/** The pure half: a fetched snapshot page in, a mirror (or the reason there is none) out. */
export function mirrorFromPage(page: SnapshotPage): BuildOk | BuildFail {
  try {
    const x = extractReadable(page.html, { original: page.original, snapshotTimestamp: page.snapshotTimestamp });
    const mirror: Mirror = {
      title: x.title,
      lang: x.lang,
      blocks: x.blocks,
      words: x.words,
      truncated: page.truncated,
      ...(x.shortened ? { shortened: true } : {}),
      snapshotTimestamp: page.snapshotTimestamp,
      ...(page.requestedTimestamp && page.requestedTimestamp !== page.snapshotTimestamp ? { requestedTimestamp: page.requestedTimestamp } : {}),
      original: page.original,
      snapshotUrl: page.snapshotUrl,
    };
    const a = assessMirror(mirror, x.signals);
    if (!a.ok) return { ok: false, reason: a.reason, message: a.message, snapshotUrl: page.snapshotUrl };
    const opts = { inputLength: page.html.length };
    return { ok: true, mirror, html: renderHtmlPage(mirror, opts), markdown: renderMarkdown(mirror, opts) };
  } catch {
    return { ok: false, reason: "empty", message: "The archived page could not be read.", snapshotUrl: page.snapshotUrl };
  }
}

export async function buildMirror(url: string, timestamp: string, deps: MirrorDeps = {}): Promise<BuildOk | BuildFail> {
  try {
    const page = await fetchSnapshotPage(url, timestamp, deps);
    if (!page.ok) return page;
    return mirrorFromPage(page);
  } catch {
    return { ok: false, reason: "unavailable", message: "The Internet Archive could not give this snapshot right now." };
  }
}
