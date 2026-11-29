"use client";

import type { LinkResult } from "@/lib/scan/types";
import { SpiritIcon } from "./icons";
import { SPIRITS } from "./spirits";

const MAX_PENDING = 60;
const COLUMNS = 24;

type Props = { results: LinkResult[]; total: number; onPick: (url: string) => void };

/**
 * Every checked link becomes a marker, in the order it was checked. The plot is a picture of the list:
 * the list below it is the keyboard and screen-reader way in, so markers are not tab stops.
 */
export function Plot({ results, total, onPick }: Props) {
  const pending = Math.min(Math.max(0, total - results.length), MAX_PENDING);
  return (
    <div className="plot">
      <p className="sr-only">
        Graveyard plot: {results.length} of {total} links placed. The list below has every grave.
      </p>
      <div className="plot-grid">
        {results.map((r, i) => (
          <button
            key={r.url}
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className={`marker c-${r.cls}`}
            style={{ ["--i" as string]: i % COLUMNS }}
            title={`${SPIRITS[r.cls].label}: ${r.url}`}
            onClick={() => onPick(r.url)}
          >
            <SpiritIcon cls={r.cls} size={22} />
          </button>
        ))}
        {Array.from({ length: pending }, (_, i) => (
          <span key={`p${i}`} className="marker pending" aria-hidden="true" />
        ))}
      </div>
    </div>
  );
}
