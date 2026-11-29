import type { ReactNode, RefObject } from "react";
import type { LinkClass } from "@/lib/classify/classify";
import type { LinkResult } from "@/lib/scan/types";
import { ORDER, SPIRITS } from "./spirits";

export type GraveFilter = "all" | LinkClass;

/** Worst class first, then higher confidence, then arrival order (Array.sort is stable). Never mutates its input. */
export function sortGraves(results: readonly LinkResult[], filter: GraveFilter): LinkResult[] {
  return results.filter((r) => filter === "all" || r.cls === filter).sort((a, b) => ORDER.indexOf(a.cls) - ORDER.indexOf(b.cls) || b.confidence - a.confidence);
}

/**
 * The j/k rule as a pure function. `cur` is the focused index (-1 for none). Returns the next index,
 * or null when the key is not j or k or the list is empty. The result is always inside 0..count-1.
 */
export function walkKey(cur: number, count: number, key: string): number | null {
  if ((key !== "j" && key !== "k") || !(count > 0)) return null;
  const at = Math.min(count - 1, Math.max(-1, Number.isFinite(cur) ? Math.trunc(cur) : -1));
  return key === "j" ? Math.min(count - 1, at + 1) : Math.max(0, at === -1 ? 0 : at - 1);
}

type Props = {
  results: readonly LinkResult[];
  filter: GraveFilter;
  listRef: RefObject<HTMLOListElement | null>;
  /** Renders one grave; it must return an `li.grave`, because the walking keys look for those. */
  card: (r: LinkResult) => ReactNode;
};

export function GraveList({ results, filter, listRef, card }: Props) {
  const sorted = sortGraves(results, filter);
  return (
    <>
      <ol className="graves" ref={listRef} aria-label="Checked links, worst first">
        {sorted.map(card)}
      </ol>
      {sorted.length === 0 && results.length > 0 && <p className="empty">No {filter === "all" ? "" : SPIRITS[filter].plural.toLowerCase()} here.</p>}
    </>
  );
}
