import type { LinkResult } from "../scan/types";
import { preferredChoice, type Choice, type Found, type Lookup } from "./choice";

/**
 * Pure rules for the "Look for living replacements" button (epitaph R5.9, R5.10). No I/O.
 * The page owns the network call; these decide which links to ask about and what to do with the answers.
 */

export const MAX_LOOKUPS = 20;
export const LOOKUP_CONCURRENCY = 2;

const ASKABLE = new Set(["tombstone", "ghost", "zombie", "drifted"]);

/** Links chosen for resurrection that have no finished or running lookup, at most `limit`. */
export function lookupTargets(results: LinkResult[], choices: Record<string, Choice | undefined>, lookups: Record<string, Lookup | undefined>, limit = MAX_LOOKUPS): string[] {
  const out: string[] = [];
  for (const r of results) {
    if (out.length >= limit) break;
    if (!ASKABLE.has(r.cls) || (choices[r.url] ?? "keep") === "keep") continue;
    const st = lookups[r.url]?.state;
    if (st === "done" || st === "loading") continue;
    out.push(r.url);
  }
  return out;
}

/** Run `fn` over `items`, at most `n` at once. A failing call does not stop the others. */
export async function runPool<T>(items: readonly T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await fn(item);
      } catch {
        /* one failed lookup must not end the others */
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
}

/**
 * Seed untouched choices from `preferredChoice` once a lookup has finished. A link the person has
 * touched keeps their choice (R5.10). Returns the same object when nothing changes.
 */
export function seedChoices(results: LinkResult[], choices: Record<string, Choice>, touched: ReadonlySet<string>, lookups: Record<string, Lookup | undefined>): Record<string, Choice> {
  let next: Record<string, Choice> | null = null;
  for (const r of results) {
    const l = lookups[r.url];
    if (touched.has(r.url) || !l || l.state !== "done") continue;
    const found: Found | null = l.replacement;
    const want = preferredChoice(r, found);
    if ((choices[r.url] ?? "keep") === want) continue;
    next ??= { ...choices };
    next[r.url] = want;
  }
  return next ?? choices;
}

/** The button shows only after a scan has finished, never during one, and only when there is something to ask. */
export function lookupButtonVisible(s: { running: boolean; finished: boolean; targets: number }): boolean {
  return !s.running && s.finished && s.targets > 0;
}
