"use client";

import Link from "next/link";

export function Topbar({ sound, daylight, onSound, onDaylight }: { sound: boolean; daylight: boolean; onSound: () => void; onDaylight: () => void }) {
  return (
    <nav className="topbar" aria-label="Lychgate">
      <Link className="brand" href="/" aria-label="Lychgate home">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="26" height="26">
            <path d="M2 12 Q10 11 16 4 Q22 11 30 12 L28 14 Q22 13 16 7 Q10 13 4 14Z" fill="currentColor" />
            <rect x="7" y="13" width="3" height="16" fill="currentColor" />
            <rect x="22" y="13" width="3" height="16" fill="currentColor" />
            <rect x="14.5" y="16" width="3" height="5" rx="1" fill="var(--lantern)" />
          </svg>
        </span>
        Lychgate
      </Link>
      <span className="topbar-btns">
        <button type="button" className="btn btn-quiet sound-toggle" aria-pressed={sound} onClick={onSound} title="Original synthesized sound">
          <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M3 8h3l4-3v10l-4-3H3z" fill="currentColor" fillOpacity=".2" />
            {sound ? <path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10" /> : <path d="M13 8l4 4M17 8l-4 4" />}
          </svg>
          Sound {sound ? "on" : "off"}
        </button>
        <button type="button" className="btn btn-quiet theme-toggle" aria-pressed={daylight} onClick={onDaylight}>
          <span aria-hidden="true">{daylight ? "☾" : "☀"}</span> {daylight ? "Night" : "Daylight"} mode
        </button>
      </span>
    </nav>
  );
}
