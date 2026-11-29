import type { Basis } from "../fix/plan";
import type { LinkResult } from "../scan/types";
import type { Replacement, ReplacementReason } from "./replacement";

/** What the patch does with one link. */
export type Choice = "snapshot" | "replacement" | "keep";
export type Found = Pick<Replacement, "url" | "reason" | "confidence">;

type Choices = Record<string, Choice | undefined>;
type Founds = Record<string, Found | null | undefined>;

/** Classes the person can resurrect, and the subset chosen without being asked (epitaph R5.3). */
const CAN_RESURRECT = new Set<string>(["tombstone", "ghost", "zombie", "drifted"]);
const AUTO = new Set<string>(["tombstone", "ghost", "zombie"]);

/** Snapshot for dead links that have one, keep for the rest. Never the replacement (resurrection-engine R5.5). */
export function defaultChoice(r: Pick<LinkResult, "cls" | "snapshot">): Choice {
  return AUTO.has(r.cls) && r.snapshot ? "snapshot" : "keep";
}

/**
 * Order per link once lookups exist (epitaph R5.1): a living replacement that differs from the
 * link, then the snapshot, else keep. Only tombstone, ghost and zombie are chosen automatically.
 */
export function preferredChoice(r: Pick<LinkResult, "url" | "cls" | "snapshot">, found: Found | null | undefined): Choice {
  if (!AUTO.has(r.cls)) return "keep";
  if (found && found.url !== r.url) return "replacement";
  return r.snapshot ? "snapshot" : "keep";
}

/** Why the patch points where it does, for the pull request table (epitaph R5.6). */
export function basisOf(r: Pick<LinkResult, "citeDate" | "snapshot">, choice: Choice, found: Found | null | undefined): Basis | undefined {
  if (choice === "replacement") {
    if (!found) return undefined;
    if (found.reason === "github-rename") return "replacement-github-rename";
    return found.reason === "redirect" ? "replacement-redirect" : "replacement-sitemap";
  }
  if (choice === "snapshot" && r.snapshot && r.citeDate) return r.snapshot.beforeCite ? "snapshot-before-cite" : "snapshot-after-cite";
  return undefined;
}

/** The address a choice points at, or null when it points nowhere new (epitaph R5.8). */
export function targetFor(r: Pick<LinkResult, "url" | "cls" | "snapshot">, choice: Choice | undefined, found: Found | null | undefined): string | null {
  if (!CAN_RESURRECT.has(r.cls)) return null;
  let to: string | undefined;
  if (choice === "snapshot") to = r.snapshot?.url;
  else if (choice === "replacement") to = found?.url;
  return to && to !== r.url ? to : null;
}

/** Map for `patchMarkdown`: link address to the address written in its place. */
export function replacementMap(results: LinkResult[], choices: Choices, found: Founds): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of results) {
    const to = targetFor(r, choices[r.url], found[r.url]);
    if (to) map.set(r.url, to);
  }
  return map;
}

/** Basis per link for the `/api/fix` payload: only links the patch moves. */
export function basisMap(results: LinkResult[], choices: Choices, found: Founds): Map<string, Basis> {
  const map = new Map<string, Basis>();
  for (const r of results) {
    if (!targetFor(r, choices[r.url], found[r.url])) continue;
    const basis = basisOf(r, choices[r.url] ?? "keep", found[r.url]);
    if (basis) map.set(r.url, basis);
  }
  return map;
}

/** Links pointed at a snapshot and links pointed at a living replacement, for the pull request text. */
export function choiceSummary(results: LinkResult[], choices: Choices, found: Founds) {
  const snapshot: LinkResult[] = [];
  const replacement: Array<{ r: LinkResult; found: Found }> = [];
  for (const r of results) {
    if (!targetFor(r, choices[r.url], found[r.url])) continue;
    if (choices[r.url] === "snapshot") snapshot.push(r);
    else replacement.push({ r, found: found[r.url] as Found });
  }
  return { snapshot, replacement };
}

const REASON_TEXT: Record<ReplacementReason, string> = {
  "github-rename": "GitHub rename",
  redirect: "redirect on the same site",
  sitemap: "same-site sitemap",
};

export function reasonText(reason: ReplacementReason): string {
  return REASON_TEXT[reason] ?? REASON_TEXT.sitemap;
}

/** Where one on-demand replacement lookup stands (epitaph R5.1 to R5.3). */
export type Lookup = { state: "idle" } | { state: "loading" } | { state: "done"; replacement: Found | null; timedOut: boolean } | { state: "error"; message: string };
