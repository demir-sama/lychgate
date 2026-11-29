"use client";

import type { Ref } from "react";
import type { FixPreview } from "@/lib/fix/panel";
import { lookupButtonVisible } from "@/lib/patch/lookups";
import type { Doc } from "@/lib/scan/types";
import { download } from "./exportText";
import type { ShareState } from "./useShare";

export type ExportsProps = {
  health: number;
  docs: Doc[];
  patched: Array<{ doc: Doc; content: string; changed: unknown[] }>;
  changedCount: number;
  running: boolean;
  finished: boolean;
  targets: number;
  looking: boolean;
  onLookup: () => void;
  scanTarget: { slug: string; defaultBranch: boolean } | null;
  fix: FixPreview;
  fixBtnRef: Ref<HTMLButtonElement>;
  onFix: () => void;
  onDiff: () => void;
  onCopyPr: () => void;
  copied: boolean;
  onReport: () => void;
  share: ShareState;
  onShare: () => void;
  badgeCopied: boolean;
  onCopyBadge: () => void;
};

/** "Leave with the fix": downloads, the pull request button, the shared report and its badge. */
export function Exports(p: ExportsProps) {
  const files = p.patched.filter((x) => x.changed.length > 0);
  const { share } = p;
  return (
    <div className="exports" role="region" aria-label="Leave with the fix">
      <div>
        <h3>Leave with the fix</h3>
        <p>
          {p.docs.length
            ? `${p.changedCount} link${p.changedCount === 1 ? "" : "s"} marked for resurrection across ${files.length} file${files.length === 1 ? "" : "s"}.`
            : "Website scans give a report; paste Markdown or scan a repo to get a patch."}
        </p>
      </div>
      <div className="export-btns">
        {files.slice(0, 4).map((x) => (
          <button key={x.doc.path} type="button" className="btn btn-quiet" onClick={() => download(x.doc.path.split("/").pop() ?? "patched.md", x.content)}>
            ↓ {x.doc.path}
          </button>
        ))}
        {p.docs.length > 0 && (
          <>
            <button type="button" className="btn btn-quiet" onClick={p.onDiff} disabled={!p.changedCount}>
              ↓ Unified diff
            </button>
            <button type="button" className="btn btn-quiet" onClick={p.onCopyPr} disabled={!p.changedCount}>
              {p.copied ? "Copied ✓" : "Copy PR description"}
            </button>
          </>
        )}
        {lookupButtonVisible({ running: p.running, finished: p.finished, targets: p.targets }) && (
          <button type="button" className="btn btn-quiet" onClick={p.onLookup} disabled={p.looking}>
            {p.looking ? "Looking…" : "Look for living replacements"}
          </button>
        )}
        {p.scanTarget?.defaultBranch && p.fix.files > 0 && (
          <button ref={p.fixBtnRef} type="button" className="btn btn-quiet btn-fix" aria-haspopup="dialog" onClick={p.onFix}>
            Open a pull request
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={p.onReport}>
          ↓ Report
        </button>
        <button type="button" className="btn btn-quiet btn-share" onClick={p.onShare} disabled={share.state === "saving" || share.state === "done"}>
          {share.state === "saving" ? "Carving the headstone…" : share.state === "done" ? "Shared ✓" : "Share report + badge"}
        </button>
      </div>
      {p.scanTarget && !p.scanTarget.defaultBranch && (
        <p className="hint fix-note">A pull request targets the default branch, so it is not offered for a scan of a branch or path. The downloads above still work.</p>
      )}
      {share.state === "error" && (
        <p className="error share-msg" role="alert">
          {share.error}
        </p>
      )}
      {share.state === "done" && share.id && (
        <div className="share-card" role="status">
          <img src={`/api/badge/${share.id}`} alt={`Link health badge: ${p.health}% alive`} height={20} />
          <a href={`/r/${share.id}`} className="mono" target="_blank" rel="noopener">
            /r/{share.id}
          </a>
          <span className="hint">Public for 30 days, then deleted.</span>
          <button type="button" className="btn btn-quiet" onClick={p.onCopyBadge}>
            {p.badgeCopied ? "Copied ✓" : "Copy README badge"}
          </button>
        </div>
      )}
    </div>
  );
}
