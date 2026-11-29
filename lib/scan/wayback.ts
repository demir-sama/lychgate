import { NEEDS_RESURRECTION } from "../classify/classify";
import type { Found, Lookup } from "../patch/choice";
import type { LinkResult } from "./types";

/** Most automatic lookups for the count (epitaph R6.3, A5). */
export const MAX_WAYBACK_LOOKUPS = 20;

/** Sentence shapes under the lost-web scan. No number is written here; all come from the scan (R6.4, R6.7). */
export const WAYBACK_TEMPLATE = "{withWayBack} of {broken} broken links have a way back";
export const WAYBACK_DETAIL_TEMPLATE = " ({dead} dead or unsafe, {drifted} drifted)";

export type WayBackCount = { broken: number; dead: number; drifted: number; withWayBack: number };

/**
 * Broken links and how many have a way back: a snapshot or a verified living replacement (R6.7).
 * `dead` is tombstone + ghost + zombie, the set the scan summary calls "dead or unsafe"; `drifted` is counted apart. Pure.
 */
export function wayBackCount(results: readonly LinkResult[], found: Record<string, Found | null | undefined>): WayBackCount {
  let dead = 0;
  let drifted = 0;
  let withWayBack = 0;
  for (const r of results) {
    if (!NEEDS_RESURRECTION.has(r.cls)) continue;
    if (r.cls === "drifted") drifted++;
    else dead++;
    if (r.snapshot || found[r.url]) withWayBack++;
  }
  return { broken: dead + drifted, dead, drifted, withWayBack };
}

const hasAnswer = (state: string | undefined) => state === "done" || state === "loading" || state === "error";

/** Dead links with no snapshot and no answer yet, at most `limit` (20). Links with a snapshot count either way, so they are not asked (R6.3). */
export function wayBackTargets(results: readonly LinkResult[], lookups: Record<string, Lookup | undefined>, limit = MAX_WAYBACK_LOOKUPS): string[] {
  const asked: string[] = [];
  for (const r of results) {
    if (asked.length >= limit) break;
    if (!NEEDS_RESURRECTION.has(r.cls) || r.snapshot || asked.includes(r.url)) continue;
    if (hasAnswer(lookups[r.url]?.state)) continue;
    asked.push(r.url);
  }
  return asked;
}

/** The line to show, or null when nothing is broken (R6.4, R6.7). */
export function wayBackLine(c: WayBackCount): string | null {
  if (c.broken <= 0) return null;
  const head = WAYBACK_TEMPLATE.replace("{withWayBack}", String(c.withWayBack)).replace("{broken}", String(c.broken));
  const detail = c.drifted > 0 ? WAYBACK_DETAIL_TEMPLATE.replace("{dead}", String(c.dead)).replace("{drifted}", String(c.drifted)) : "";
  return `${head}${detail}.`;
}
