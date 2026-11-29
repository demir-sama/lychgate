import { NEEDS_RESURRECTION } from "../classify/classify";
import type { Found, Lookup } from "../patch/choice";
import type { LinkResult } from "./types";

/** Most automatic lookups for the count (epitaph R6.3, A5). */
export const MAX_WAYBACK_LOOKUPS = 20;

/** The sentence under the lost-web scan. No number is written here; both come from the scan (R6.4). */
export const WAYBACK_TEMPLATE = "{withWayBack} of {dead} dead links have a way back.";

/** How many dead links have a way back: a snapshot, or a verified living replacement (R6.1). Pure. */
export function wayBackCount(results: readonly LinkResult[], found: Record<string, Found | null | undefined>): { dead: number; withWayBack: number } {
  let dead = 0;
  let withWayBack = 0;
  for (const r of results) {
    if (!NEEDS_RESURRECTION.has(r.cls)) continue;
    dead++;
    if (r.snapshot || found[r.url]) withWayBack++;
  }
  return { dead, withWayBack };
}

/** Dead links with no snapshot and no answer yet, at most 20. Links with a snapshot count either way, so they are not asked (R6.3). */
export function wayBackTargets(results: readonly LinkResult[], lookups: Record<string, Lookup | undefined>, limit = MAX_WAYBACK_LOOKUPS): string[] {
  const out: string[] = [];
  for (const r of results) {
    if (out.length >= limit) break;
    if (!NEEDS_RESURRECTION.has(r.cls) || r.snapshot || out.includes(r.url)) continue;
    const st = lookups[r.url]?.state;
    if (st === "done" || st === "loading" || st === "error") continue;
    out.push(r.url);
  }
  return out;
}

/** The line to show, or null when nothing is dead (R6.4). */
export function wayBackLine(c: { dead: number; withWayBack: number }): string | null {
  if (c.dead <= 0) return null;
  return WAYBACK_TEMPLATE.replace("{withWayBack}", String(c.withWayBack)).replace("{dead}", String(c.dead));
}
