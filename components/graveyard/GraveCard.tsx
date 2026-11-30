"use client";

import type { LinkResult } from "@/lib/scan/types";
import { snapshotNote } from "@/lib/scan/note";
import { canResurrectCopy, type MirrorState } from "@/lib/mirror/client";
import { SpiritIcon } from "./icons";
import { LastWords } from "./LastWords";
import { MirrorPanel } from "./MirrorPanel";
import { RESURRECTABLE, SPIRITS, fmtDate, fmtTs } from "./spirits";

/** A stable element id for a URL: a 32-bit string hash in base 36. */
export function graveId(url: string) {
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (Math.imul(31, h) + url.charCodeAt(i)) | 0;
  return `grave-${(h >>> 0).toString(36)}`;
}

type Props = {
  r: LinkResult;
  canPatch: boolean;
  chosen: boolean;
  onChoose: (v: boolean) => void;
  open: boolean;
  onToggle: (v: boolean) => void;
  onSeance?: () => void;
  /** The readable-copy state for this grave; omitted where the feature is not wired (the report page). */
  mirror?: { state: MirrorState; scanning: boolean; onPress: () => void };
};

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function Meta({ r }: { r: LinkResult }) {
  const places = r.occurrences.slice(0, 3).map((o) => (o.line ? `${o.doc}:${o.line}` : o.doc));
  const percent = Math.round(r.confidence * 100);
  const source = r.citeSource === "git" ? " · from git history" : r.citeSource === "user" ? " · your date" : "";
  return (
    <div className="grave-meta">
      <span>
        cited {fmtDate(r.citeDate)}
        {source}
      </span>
      {places.length > 0 && (
        <span>
          {places.join(", ")}
          {r.occurrences.length > 3 ? ` +${r.occurrences.length - 3}` : ""}
        </span>
      )}
      <span className="conf" title="How sure we are">
        <span className="conf-bar" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </span>
        {percent}% sure
      </span>
    </div>
  );
}

function Evidence({ r, open, onToggle }: Pick<Props, "r" | "open" | "onToggle">) {
  return (
    <details open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>Evidence</summary>
      <ul className="evidence">
        {r.reasons.map((x) => (
          <li key={x}>{x}</li>
        ))}
        <li>
          HTTP {r.status ?? "none"}
          {r.redirects.length ? ` after ${plural(r.redirects.length, "redirect")} to ${r.finalUrl}` : ""}
          {r.title ? ` · title “${r.title.slice(0, 90)}”` : ""} · {r.ms} ms
        </li>
        {r.drift !== undefined && <li>{Math.round(r.drift * 100)}% text similarity to the snapshot from when it was cited.</li>}
        {r.rdapRegistered && <li>Domain registered {fmtDate(r.rdapRegistered)} (RDAP).</li>}
        {r.cls === "ghost" && r.epitaph && (
          <li className="evidence-quote">
            <LastWords r={r} />
          </li>
        )}
        {r.redirects.map((h, i) => (
          <li key={i} className="hop">
            {h.status} {h.from} → {h.to}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The note with its date in bold, as the old label had it; a note without that date is shown whole. */
function withDate(note: string, date: string | null) {
  const i = date ? note.lastIndexOf(date) : -1;
  if (!date || i < 0) return note;
  return (
    <>
      {note.slice(0, i)}
      <strong>{date}</strong>
      {note.slice(i + date.length)}
    </>
  );
}

function Snapshot({ r, canPatch, chosen, onChoose, onSeance }: Pick<Props, "r" | "canPatch" | "chosen" | "onChoose" | "onSeance">) {
  const snap = r.snapshot;
  const note = snapshotNote(r, fmtTs);
  if (!snap && !onSeance && !note) return null;
  return (
    <div className="snap">
      {note ? (
        <span className="snap-label">{withDate(note, snap ? fmtTs(snap.timestamp) : null)}</span>
      ) : (
        snap && (
          <span className="snap-label">
            {snap.beforeCite ? "Closest copy before it was cited" : "Latest surviving copy"}: <strong>{fmtTs(snap.timestamp)}</strong>
          </span>
        )
      )}
      {onSeance ? (
        <button type="button" className="btn btn-quiet btn-seance" onClick={onSeance}>
          <span className="candle-sm" aria-hidden="true" />
          Hold a séance
          <span className="sr-only">{snap ? ": compare the archived copy with today, or look for a living replacement" : ": look for a living replacement"}</span>
        </button>
      ) : (
        snap && (
          <a className="btn btn-quiet" href={snap.url} target="_blank" rel="noopener noreferrer">
            Preview<span className="sr-only"> snapshot (opens the Wayback Machine)</span> ↗
          </a>
        )
      )}
      {canPatch && snap && RESURRECTABLE.has(r.cls) && (
        <label className="switch">
          <input type="checkbox" checked={chosen} onChange={(e) => onChoose(e.target.checked)} />
          <span className="switch-track" aria-hidden="true" />
          Resurrect
        </label>
      )}
    </div>
  );
}

/** One grave: the class and its cause, the link, when and where it was cited, the evidence and the ways back. */
export function GraveCard({ r, canPatch, chosen, onChoose, open, onToggle, onSeance, mirror }: Props) {
  const id = graveId(r.url);
  return (
    <li className={`grave c-${r.cls}${chosen ? " is-raised" : ""}`} id={id} tabIndex={-1} aria-labelledby={`${id}-t`}>
      <div className="stone" aria-hidden="true">
        <SpiritIcon cls={r.cls} size={30} />
      </div>
      <div className="grave-body">
        <p className="grave-kind" id={`${id}-t`}>
          <span className="kind">{SPIRITS[r.cls].label}</span>
          <span className="sr-only">: </span>
          <span className="cause">{r.reasons[0]}</span>
        </p>
        <a className="url" href={r.url} target="_blank" rel="noopener noreferrer nofollow">
          {r.url}
        </a>
        <Meta r={r} />
        <Evidence r={r} open={open} onToggle={onToggle} />
        <Snapshot r={r} canPatch={canPatch} chosen={chosen} onChoose={onChoose} onSeance={onSeance} />
        {mirror && r.snapshot && canResurrectCopy(r.cls, "card") && <MirrorPanel state={mirror.state} snapshotUrl={r.snapshot.url} scanning={mirror.scanning} onPress={mirror.onPress} />}
      </div>
    </li>
  );
}
