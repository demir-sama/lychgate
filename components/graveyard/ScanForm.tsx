"use client";

import type { Ref } from "react";
import type { Mode, Preset } from "@/lib/presets";
import { Presets } from "./Presets";

export const MODES: Array<[Mode, string]> = [
  ["github", "GitHub repo"],
  ["site", "Website"],
  ["markdown", "Markdown"],
];

export type FormValues = { mode: Mode; repo: string; site: string; sitemap: boolean; md: string; citeDate: string };

export type ScanFormProps = {
  v: FormValues;
  siteError: string;
  running: boolean;
  inputRef: Ref<HTMLInputElement & HTMLTextAreaElement>;
  onChange: (patch: Partial<FormValues>) => void;
  onSubmit: (e: React.FormEvent) => void;
  onStop: () => void;
  onPreset: (p: Preset) => void;
};

/** The tab that follows an arrow key, wrapping at both ends. Null for any other key. */
export function nextMode(current: Mode, key: string): Mode | null {
  const i = MODES.findIndex(([m]) => m === current);
  if (i < 0 || (key !== "ArrowRight" && key !== "ArrowLeft")) return null;
  return MODES[(i + (key === "ArrowRight" ? 1 : MODES.length - 1)) % MODES.length][0];
}

export function ScanForm({ v, siteError, running, inputRef, onChange, onSubmit, onStop, onPreset }: ScanFormProps) {
  const { mode } = v;
  function onTabKey(e: React.KeyboardEvent) {
    const next = nextMode(mode, e.key);
    if (!next) return;
    e.preventDefault();
    onChange({ mode: next });
    document.getElementById(`tab-${next}`)?.focus();
  }
  return (
    <form onSubmit={onSubmit} className="gate" aria-label="Scan links">
      <div role="tablist" aria-label="What to scan" className="tabs">
        {MODES.map(([m, label]) => (
          <button key={m} type="button" role="tab" id={`tab-${m}`} aria-selected={mode === m} aria-controls="gate-panel" tabIndex={mode === m ? 0 : -1} className="tab" onClick={() => onChange({ mode: m })} onKeyDown={onTabKey}>
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="gate-panel" aria-labelledby={`tab-${mode}`} className="panel">
        {mode === "github" && (
          <>
            <label htmlFor="repo">Public repository</label>
            <div className="field">
              <span className="field-pre" aria-hidden="true">github.com/</span>
              <input ref={inputRef} id="repo" value={v.repo} onChange={(e) => onChange({ repo: e.target.value })} placeholder="owner/repo" required autoComplete="off" spellCheck={false} aria-describedby="repo-hint" />
            </div>
            <p className="hint" id="repo-hint">
              Up to 20 Markdown files, README first. Git history dates each link, so we can find the snapshot from the day it was added.
            </p>
          </>
        )}
        {mode === "site" && (
          <>
            <label htmlFor="site">Page or sitemap URL</label>
            <input ref={inputRef} id="site" type="text" inputMode="url" value={v.site} onChange={(e) => onChange({ site: e.target.value })} placeholder="https://example.com/blog/post" autoComplete="url" spellCheck={false} aria-invalid={siteError ? "true" : undefined} aria-describedby={siteError ? "site-error" : undefined} />
            {siteError && (
              <p id="site-error" className="error" role="alert">
                {siteError}
              </p>
            )}
            <label className="check">
              <input type="checkbox" checked={v.sitemap} onChange={(e) => onChange({ sitemap: e.target.checked })} /> Also read /sitemap.xml (up to 12 pages)
            </label>
          </>
        )}
        {mode === "markdown" && (
          <>
            <label htmlFor="md">Markdown, or one URL per line</label>
            <textarea ref={inputRef} id="md" value={v.md} onChange={(e) => onChange({ md: e.target.value })} rows={7} required spellCheck={false} />
          </>
        )}
        {mode !== "github" && (
          <div className="inline">
            <label htmlFor="cite">Links cited on</label>
            <input id="cite" type="date" value={v.citeDate} onChange={(e) => onChange({ citeDate: e.target.value })} aria-describedby="cite-hint" />
            <span className="hint" id="cite-hint">
              Optional. Turns on drift and takeover checks against that date.
            </span>
          </div>
        )}
      </div>

      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={running}>
          <span className="btn-lantern" aria-hidden="true" />
          {running ? "Raising the dead…" : "Open the gate"}
        </button>
        {running && (
          <button type="button" className="btn btn-quiet" onClick={onStop}>
            Stop
          </button>
        )}
        <Presets onPick={onPreset} />
      </div>
      <p className="kbd-hint">
        <kbd>/</kbd> focus · <kbd>j</kbd>
        <kbd>k</kbd> walk the graves · <kbd>Enter</kbd> evidence · <kbd>s</kbd> séance · <kbd>Esc</kbd> close
      </p>
    </form>
  );
}
