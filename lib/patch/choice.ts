import type { Basis } from "../fix/plan";
import type { LinkResult } from "../scan/types";
import type { Replacement, ReplacementReason } from "./replacement";

/** What the patch does with one link. */
export type Choice = "snapshot" | "replacement" | "keep";
export type Found = Pick<Replacement, "url" | "reason" | "confidence">;

const RESURRECTABLE = new Set(["tombstone", "ghost", "zombie", "drifted"]);
const DEFAULT_RESURRECT = new Set(["tombstone", "ghost", "zombie"]);

/** Snapshot for dead links that have one; keep for the rest. Never the replacement (R5.5). */
export function defaultChoice(r: Pick<LinkResult, "cls" | "snapshot">): Choice {
  return r.snapshot && DEFAULT_RESURRECT.has(r.cls) ? "snapshot" : "keep";
}

/**
 * Order per link (epitaph R5.1): a verified living replacement, the snapshot (the scan already
 * picked the one from before the cite date when it exists), else keep. Only tombstone, ghost
 * and zombie links are chosen automatically (R5.3). Supersedes `defaultChoice` once lookups exist (R5.5).
 */
export function preferredChoice(r: Pick<LinkResult, "url" | "cls" | "snapshot">, found: Found | null | undefined): Choice {
  if (!DEFAULT_RESURRECT.has(r.cls)) return "keep";
  if (found && found.url !== r.url) return "replacement";
  return r.snapshot ? "snapshot" : "keep";
}

/** Why the patch points where it does, for the PR table (epitaph R5.6). */
export function basisOf(r: Pick<LinkResult, "citeDate" | "snapshot">, choice: Choice, found: Found | null | undefined): Basis | undefined {
  if (choice === "replacement") {
    if (!found) return undefined;
    return found.reason === "github-rename" ? "replacement-github-rename" : found.reason === "redirect" ? "replacement-redirect" : "replacement-sitemap";
  }
  if (choice === "snapshot" && r.snapshot && r.citeDate) return r.snapshot.beforeCite ? "snapshot-before-cite" : "snapshot-after-cite";
  return undefined;
}

/** Basis per link for the `/api/fix` payload: only links the patch points somewhere new (R5.6, R5.8). */
export function basisMap(results: LinkResult[], choices: Record<string, Choice | undefined>, found: Record<string, Found | null | undefined>): Map<string, Basis> {
  const m = new Map<string, Basis>();
  for (const r of results) {
    if (!targetFor(r, choices[r.url], found[r.url])) continue;
    const b = basisOf(r, choices[r.url] ?? "keep", found[r.url]);
    if (b) m.set(r.url, b);
  }
  return m;
}

/** The URL a choice points at, or null when it has no target (R5.8). */
export function targetFor(r: Pick<LinkResult, "url" | "cls" | "snapshot">, choice: Choice | undefined, found: Found | null | undefined): string | null {
  if (!RESURRECTABLE.has(r.cls)) return null;
  const to = choice === "snapshot" ? r.snapshot?.url : choice === "replacement" ? found?.url : undefined;
  return to && to !== r.url ? to : null;
}

/** Map for `patchMarkdown`: link URL to the URL the patch writes in its place. */
export function replacementMap(results: LinkResult[], choices: Record<string, Choice | undefined>, found: Record<string, Found | null | undefined>): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of results) {
    const to = targetFor(r, choices[r.url], found[r.url]);
    if (to) m.set(r.url, to);
  }
  return m;
}

/** Links the patch points at a snapshot, and links it points at a living replacement (for the PR text). */
export function choiceSummary(results: LinkResult[], choices: Record<string, Choice | undefined>, found: Record<string, Found | null | undefined>) {
  const snapshot: LinkResult[] = [];
  const replacement: Array<{ r: LinkResult; found: Found }> = [];
  for (const r of results) {
    if (!targetFor(r, choices[r.url], found[r.url])) continue;
    if (choices[r.url] === "snapshot") snapshot.push(r);
    else replacement.push({ r, found: found[r.url]! });
  }
  return { snapshot, replacement };
}

export function reasonText(reason: ReplacementReason): string {
  return reason === "github-rename" ? "GitHub rename" : reason === "redirect" ? "redirect on the same site" : "same-site sitemap";
}

/** Where one on-demand replacement lookup stands (R5.1 to R5.3). */
export type Lookup = { state: "idle" } | { state: "loading" } | { state: "done"; replacement: Found | null; timedOut: boolean } | { state: "error"; message: string };
