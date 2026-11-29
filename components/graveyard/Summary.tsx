"use client";

import type { LinkClass } from "@/lib/classify/classify";
import { HealthGauge } from "./HealthGauge";
import { SpiritIcon } from "./icons";
import { ORDER, SPIRITS } from "./spirits";

export const BESTIARY: LinkClass[] = ["living", "tombstone", "ghost", "drifted", "zombie"];

/** The yard header: health gauge, source, "N of M checked" and the progress bar. */
export function Summary({ health, settled, source, checked, total, dead }: { health: number; settled: boolean; source: string; checked: number; total: number; dead: number }) {
  const progress = total ? Math.round((checked / total) * 100) : 0;
  return (
    <div className="yard-head">
      <HealthGauge health={health} settled={settled} />
      <div className="yard-title">
        <h2 id="yard-h">{source}</h2>
        <p>
          {checked} of {total} checked
          {dead > 0 ? ` · ${dead} dead or unsafe` : ""}
          {settled ? "" : "…"}
        </p>
        <div className="progress" aria-hidden="true">
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>
    </div>
  );
}

export function FilterChips({ counts, filter, total, onFilter }: { counts: Record<LinkClass, number>; filter: LinkClass | "all"; total: number; onFilter: (f: LinkClass | "all") => void }) {
  return (
    <div className="chips" role="group" aria-label="Filter graves">
      <button type="button" className="chip" aria-pressed={filter === "all"} onClick={() => onFilter("all")}>
        All <span className="n">{total}</span>
      </button>
      {ORDER.filter((k) => counts[k] > 0 || BESTIARY.includes(k)).map((k) => (
        <button key={k} type="button" className={`chip c-${k}`} aria-pressed={filter === k} onClick={() => onFilter(k)} title={SPIRITS[k].blurb} disabled={counts[k] === 0}>
          <SpiritIcon cls={k} size={16} /> {SPIRITS[k].plural} <span className="n">{counts[k]}</span>
        </button>
      ))}
    </div>
  );
}

export function Bestiary() {
  return (
    <section className="bestiary" aria-labelledby="bestiary-h">
      <h2 id="bestiary-h">Five ways a link dies</h2>
      <ul>
        {BESTIARY.map((k, i) => (
          <li key={k} className={`beast c-${k}`} style={{ ["--i" as string]: i }}>
            <SpiritIcon cls={k} size={34} />
            <h3>{SPIRITS[k].label}</h3>
            <p>{SPIRITS[k].blurb}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
