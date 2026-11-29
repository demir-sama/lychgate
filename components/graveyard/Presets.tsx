"use client";

import { PRESETS, type Preset } from "@/lib/presets";

/** "Try a, b, c": the preset buttons from lib/presets.ts. */
export function Presets({ onPick }: { onPick: (p: Preset) => void }) {
  return (
    <span className="presets">
      Try{" "}
      {PRESETS.map((p, i) => (
        <span key={p.label}>
          <button type="button" className="linkish" onClick={() => onPick(p)}>
            {p.label}
          </button>
          {i < PRESETS.length - 1 ? ", " : ""}
        </span>
      ))}
    </span>
  );
}
