import type { LinkResult } from "../scan/types";
import { preferredChoice, type Choice, type Found, type Lookup } from "./choice";

/**
 * Pure rules for the "Look for living replacements" button (epitaph R5.9, R5.10). No I/O: the page
 * makes the requests, these decide whom to ask and what to do with the answers.
 */

export const MAX_LOOKUPS = 20;
export const LOOKUP_CONCURRENCY = 2;

const ASKABLE = new Set<string>(["tombstone", "ghost", "zombie", "drifted"]);

/** Links chosen for resurrection with no running or finished lookup, at most `limit`, in result order. */
export function lookupTargets(results: LinkResult[], choices: Record<string, Choice | undefined>, lookups: Record<string, Lookup | undefined>, limit = MAX_LOOKUPS): string[] {
  const urls: string[] = [];
  for (const r of results) {
    if (urls.length >= limit) break;
    if (!ASKABLE.has(r.cls)) continue;
    if ((choices[r.url] ?? "keep") === "keep") continue;
    const state = lookups[r.url]?.state;
    if (state === "done" || state === "loading") continue;
    urls.push(r.url);
  }
  return urls;
}

/** Run `fn` over `items`, at most `n` at once. A call that throws does not stop the others. */
export async function runPool<T>(items: readonly T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const lane = async () => {
    for (let i = cursor++; i < items.length; i = cursor++) {
      try {
        await fn(items[i]);
      } catch {
        // one failed lookup must not end the rest
      }
    }
  };
  const lanes = Math.max(1, Math.min(n, items.length));
  await Promise.all(Array.from({ length: lanes }, lane));
}

/**
 * Move untouched choices to `preferredChoice` once their lookup has finished. A link the person
 * touched keeps their choice (epitaph R5.10). Returns the same object when nothing changes.
 */
export function seedChoices(results: LinkResult[], choices: Record<string, Choice>, touched: ReadonlySet<string>, lookups: Record<string, Lookup | undefined>): Record<string, Choice> {
  let out: Record<string, Choice> | null = null;
  for (const r of results) {
    const lookup = lookups[r.url];
    if (touched.has(r.url) || lookup?.state !== "done") continue;
    const found: Found | null = lookup.replacement;
    const want = preferredChoice(r, found);
    if ((choices[r.url] ?? "keep") === want) continue;
    out ??= { ...choices };
    out[r.url] = want;
  }
  return out ?? choices;
}

/** The button shows after a scan has finished, never during one, and only when there is someone to ask. */
export function lookupButtonVisible(s: { running: boolean; finished: boolean; targets: number }): boolean {
  return !s.running && s.finished && s.targets > 0;
}
