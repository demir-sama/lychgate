import type { LinkResult } from "./types";

/**
 * The one line that explains which archived copy a dead link carries (last-alive-snapshot R6).
 * Pure and React-free, so the cards, the séance, the shared report and the MCP text share it.
 * It reads only the class, a boolean and a 14-digit timestamp, never page text.
 * Returns null when today's wording ("Closest copy before it was cited", "Latest surviving copy") stays.
 */
export function snapshotNote(
  r: Pick<LinkResult, "cls" | "citeDate" | "snapshot" | "onlyEpitaphs">,
  fmt: (ts: string) => string,
): string | null {
  if (r.cls !== "tombstone" && r.cls !== "ghost" && r.cls !== "zombie") return null;
  if (r.onlyEpitaphs === true) return "Every archived copy of this page is a farewell notice, so there is no way back to offer.";
  if (r.citeDate && r.snapshot && r.snapshot.beforeCite === false) {
    return `No snapshot from before this link was cited. Last version that was still alive: ${fmt(r.snapshot.timestamp)}.`;
  }
  return null;
}
