"use client";

import { downloadPlan, isMirrorPath, type MirrorState } from "@/lib/mirror/client";

type Props = {
  state: MirrorState;
  /** The grave's Wayback snapshot, shown with a failure. */
  snapshotUrl?: string;
  scanning: boolean;
  onPress: () => void;
};

/** Hand a text to the browser as a file. The object URL is revoked right after the click (R8.3). */
function save(filename: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** "Resurrect a readable copy": text only. The copy opens in its own /mirror/ document, never in this page (R8.5). */
export function MirrorPanel({ state, snapshotUrl, scanning, onPress }: Props) {
  const loading = state.state === "loading";
  const showButton = state.state === "idle" || loading || (state.state === "error" && state.failure.retry);
  return (
    <div className="mirror-panel">
      {showButton && (
        <button type="button" className="btn btn-quiet" onClick={onPress} disabled={loading || scanning} aria-busy={loading || undefined}>
          Resurrect a readable copy
        </button>
      )}
      {loading && (
        <p className="mirror-status" role="status">
          Rebuilding a readable copy…
        </p>
      )}
      {state.state === "done" && (
        <div className="mirror-done">
          <p className="mirror-title">
            <strong>{state.result.title}</strong>
            <span className="hint">
              {" "}
              · copy of {state.result.snapshotDate} · {state.result.words} words
              {state.result.truncated ? " · shortened" : ""}
            </span>
          </p>
          {state.result.served === "nearest" && typeof state.result.servedNote === "string" && state.result.servedNote !== "" && (
            <p className="hint mirror-served">{state.result.servedNote}</p>
          )}
          <div className="mirror-actions">
            {isMirrorPath(state.result.path) && (
              <a className="btn btn-quiet" href={state.result.path} target="_blank" rel="noopener noreferrer">
                Open the readable copy
              </a>
            )}
            {downloadPlan(state.result).map((d, i) => (
              <button key={d.filename} type="button" className="btn btn-quiet" onClick={() => save(d.filename, d.type, d.text)}>
                {i === 0 ? "Download as Markdown" : "Download as HTML"}
              </button>
            ))}
          </div>
        </div>
      )}
      {state.state === "error" && (
        <p className="mirror-error" role="alert">
          {state.failure.message}
          {state.failure.snapshotUrl && (
            <>
              {" "}
              <a href={state.failure.snapshotUrl} target="_blank" rel="noopener noreferrer">
                Open the snapshot at the Internet Archive
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
