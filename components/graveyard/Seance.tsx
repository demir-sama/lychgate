"use client";

import { useEffect, useRef, useState } from "react";
import type { Doc, LinkResult } from "@/lib/scan/types";
import { reasonText, targetFor, type Choice, type Found, type Lookup } from "@/lib/patch/choice";
import { snapshotNote } from "@/lib/scan/note";
import { framedSnapshotUrl, patchPreview } from "@/lib/patch/preview";
import { canResurrectCopy, type MirrorState } from "@/lib/mirror/client";
import { SpiritIcon } from "./icons";
import { LastWords } from "./LastWords";
import { MirrorPanel } from "./MirrorPanel";
import { RESURRECTABLE, SPIRITS, fmtDate, fmtTs } from "./spirits";

type Props = {
  r: LinkResult | null;
  docs: Doc[];
  canPatch: boolean;
  choice: Choice;
  lookup: Lookup;
  onLookup: (url: string) => void;
  onChoice: (url: string, c: Choice) => void;
  onClose: () => void;
  mirror?: { state: MirrorState; scanning: boolean; onPress: () => void };
};

type Snap = NonNullable<LinkResult["snapshot"]>;

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** The archived copy, framed with no scripts, forms, popups or top navigation. Only allow-same-origin is granted. */
function ThenPane({ r, snap }: { r: LinkResult; snap: Snap | undefined }) {
  const [loaded, setLoaded] = useState(false);
  const note = snapshotNote(r, fmtTs);
  return (
    <section className="pane pane-then" aria-label={snap ? `Archived copy from ${fmtTs(snap.timestamp)}` : "No archived copy"}>
      <p className="pane-tag">
        <span className="dot" aria-hidden="true" /> Then{snap ? ` · ${fmtTs(snap.timestamp)}` : ""}
        {snap && <em>{note ?? (snap.beforeCite ? "closest copy before it was cited" : "latest surviving copy")}</em>}
      </p>
      {snap ? (
        <div className={`frame${loaded ? " is-loaded" : ""}`}>
          <iframe
            src={framedSnapshotUrl(snap.url)}
            title={`Wayback Machine copy of ${r.url} from ${fmtTs(snap.timestamp)}`}
            sandbox="allow-same-origin"
            referrerPolicy="no-referrer"
            loading="lazy"
            onLoad={() => setLoaded(true)}
          />
          <div className="frame-wait" aria-hidden="true">
            <span className="candle" />
            <span>Summoning the {fmtTs(snap.timestamp).slice(0, 4)} copy…</span>
          </div>
        </div>
      ) : (
        <div className="frame frame-empty">
          {r.onlyEpitaphs === true && note ? (
            <p>{note} Keep it, or look for a living replacement below.</p>
          ) : (
            <p>The Wayback Machine never captured this page, so there is nothing to bring back. Keep it, or look for a living replacement below.</p>
          )}
        </div>
      )}
    </section>
  );
}

function Fact({ term, children, mono }: { term: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd className={mono ? "mono" : undefined}>{children}</dd>
    </div>
  );
}

/** What the link says today: status, dates, redirect, title, drift and the reasons. */
function NowPane({ r }: { r: LinkResult }) {
  const s = SPIRITS[r.cls];
  return (
    <section className="pane pane-now" aria-label="The link today">
      <p className="pane-tag">
        <span className="dot" aria-hidden="true" /> Now · {r.status ? `HTTP ${r.status}` : "no answer"}
      </p>
      <div className="epitaph">
        <SpiritIcon cls={r.cls} size={64} className="epitaph-spirit" />
        <p className="epitaph-cause">{s.label === "Living" ? "Still alive." : `Here lies a link, ${s.verb}.`}</p>
        <dl>
          <Fact term="Cited">
            {fmtDate(r.citeDate)}
            {r.citeSource === "git" ? " (git history)" : ""}
          </Fact>
          {r.finalUrl && r.finalUrl !== r.url && (
            <Fact term="Lands on" mono>
              {r.finalUrl}
            </Fact>
          )}
          {r.title && <Fact term="Title today">“{r.title.slice(0, 120)}”</Fact>}
          {r.drift !== undefined && <Fact term="Same words as then">{pct(r.drift)}</Fact>}
          {r.rdapRegistered && <Fact term="Domain registered">{fmtDate(r.rdapRegistered)}</Fact>}
          <Fact term="Sure">{pct(r.confidence)}</Fact>
        </dl>
        <LastWords r={r} />
        <ul className="epitaph-reasons">
          {r.reasons.slice(1, 4).map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function FoundList({ found }: { found: Found }) {
  return (
    <dl className="find-found">
      <Fact term="Found alive">
        <a className="mono" href={found.url} target="_blank" rel="noopener noreferrer nofollow">
          {found.url}
        </a>
      </Fact>
      <Fact term="How we found it">{reasonText(found.reason)}</Fact>
      <Fact term="Sure">{pct(found.confidence)}</Fact>
    </dl>
  );
}

type Option = { value: Choice; label: string; note: string; disabled: boolean };

function optionsFor(snap: Snap | undefined, found: Found | null): Option[] {
  return [
    { value: "snapshot", label: "Wayback snapshot", note: snap ? `the copy from ${fmtTs(snap.timestamp)}` : "no archived copy exists", disabled: !snap },
    { value: "replacement", label: "Living replacement", note: found ? found.url : "find one with the button above", disabled: !found },
    { value: "keep", label: "Keep as is", note: "the patch leaves this link alone", disabled: false },
  ];
}

/**
 * The séance: hold the dead link and its last good copy side by side before deciding.
 * Native <dialog> gives focus trapping and Esc for free.
 */
export function Seance({ r, docs, canPatch, choice, lookup, onLookup, onChoice, onClose, mirror }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [rising, setRising] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (r && !d.open) {
      setRising(false);
      d.showModal();
    } else if (!r && d.open) d.close();
  }, [r]);

  if (!r) return <dialog ref={ref} className="seance" aria-label="Séance" onClose={onClose} />;

  const close = () => ref.current?.close();
  const snap = r.snapshot;
  const found = lookup.state === "done" ? lookup.replacement : null;
  const target = targetFor(r, choice, found);
  const lines = target && docs.length ? patchPreview(docs, r, target) : [];
  const resurrectable = RESURRECTABLE.has(r.cls);
  const busy = lookup.state === "loading";

  function pick(c: Choice) {
    if (c === choice) return;
    onChoice(r!.url, c);
    if (c !== "keep" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setRising(true);
      setTimeout(() => setRising(false), 900);
    }
  }

  return (
    <dialog
      ref={ref}
      className={`seance c-${r.cls}${rising ? " is-rising" : ""}`}
      aria-labelledby="seance-h"
      aria-describedby="seance-d"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="seance-veil" aria-hidden="true">
        <span />
        <span />
      </div>
      <header className="seance-head">
        <span className="seance-stone" aria-hidden="true">
          <SpiritIcon cls={r.cls} size={30} />
        </span>
        <div>
          <p className="kind">{SPIRITS[r.cls].label} · séance</p>
          <h2 id="seance-h">{r.reasons[0]}</h2>
          <p className="url" id="seance-d">
            {r.url}
          </p>
        </div>
        <button type="button" className="btn btn-quiet seance-x" onClick={close} aria-label="Close the séance">
          ✕
        </button>
      </header>

      <div className="seance-panes">
        <ThenPane key={r.url} r={r} snap={snap} />
        <NowPane r={r} />
      </div>

      {resurrectable && (
        <section className="seance-find" aria-label="A living replacement">
          <p className="pane-tag">A living replacement</p>
          <div className="find-row">
            <button type="button" className="btn btn-quiet" onClick={() => onLookup(r.url)} disabled={busy || lookup.state === "done"} aria-describedby="find-result">
              {busy ? "Searching the living web…" : lookup.state === "done" ? "Searched" : "Look for a living replacement"}
            </button>
            <p className="hint find-hint">Asks the site, GitHub and its sitemap once. Nothing is searched until you press.</p>
          </div>
          <div id="find-result" className="find-result" role="status">
            {busy && <span>Listening for a heartbeat…</span>}
            {lookup.state === "error" && <span className="find-error">{lookup.message}</span>}
            {lookup.state === "done" && !found && <span>No living replacement found{lookup.timedOut ? ". The search ran out of time before it could say for sure" : ""}.</span>}
            {found && <FoundList found={found} />}
          </div>
          {canPatch && (
            <div className="choice" role="radiogroup" aria-labelledby="choice-h">
              <p className="pane-tag" id="choice-h">
                What the patch does with this link
              </p>
              {optionsFor(snap, found).map((o) => (
                <label key={o.value} className={`choice-opt${o.disabled ? " is-off" : ""}${choice === o.value ? " is-on" : ""}`}>
                  <input type="radio" name="seance-choice" value={o.value} checked={choice === o.value} disabled={o.disabled} onChange={() => pick(o.value)} />
                  <span className="choice-label">{o.label}</span>
                  <span className="choice-note">{o.note}</span>
                </label>
              ))}
            </div>
          )}
        </section>
      )}

      {mirror && snap && canResurrectCopy(r.cls, "seance") && (
        <section className="seance-mirror" aria-label="A readable copy">
          <p className="pane-tag">A readable copy</p>
          <MirrorPanel state={mirror.state} snapshotUrl={snap.url} scanning={mirror.scanning} onPress={mirror.onPress} />
          <p className="hint">Rebuilds the archived page as plain text, headings, lists and images. Nothing is stored.</p>
        </section>
      )}

      {lines.length > 0 && (
        <section className="seance-patch" aria-label="What the patch changes">
          <p className="pane-tag">The patch</p>
          {lines.map((l) => (
            <div key={l.where} className="diffline">
              <span className="where">{l.where}</span>
              <code className="del">− {l.before.trim()}</code>
              <code className="add">+ {l.after.trim()}</code>
            </div>
          ))}
        </section>
      )}

      {canPatch && resurrectable && choice === "keep" && <p className="seance-kept hint">Kept as is: the patch will not touch this link.</p>}

      <footer className="seance-foot">
        {snap && (
          <a className="btn btn-quiet" href={snap.url} target="_blank" rel="noopener noreferrer">
            Open in the Wayback Machine ↗
          </a>
        )}
        <span className="grow" />
        <button type="button" className="btn btn-primary" onClick={close} autoFocus>
          {canPatch && resurrectable ? "Done" : "Close"}
        </button>
      </footer>
      <div className="seance-rise" aria-hidden="true">
        <SpiritIcon cls="living" size={80} />
      </div>
    </dialog>
  );
}
