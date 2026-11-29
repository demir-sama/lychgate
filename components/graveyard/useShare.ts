"use client";

import { useState } from "react";
import { toShared } from "@/lib/report/report";
import type { LinkResult } from "@/lib/scan/types";
import { download } from "./exportText";

export type ShareState = { state: "idle" | "saving" | "done" | "error"; id?: string; error?: string };

/** Save the finished scan as a public report and copy its README badge. */
export function useShare() {
  const [share, setShare] = useState<ShareState>({ state: "idle" });
  const [badgeCopied, setBadgeCopied] = useState(false);

  async function save(source: string, results: LinkResult[]) {
    setShare({ state: "saving" });
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source, results: results.slice(0, 300).map(toShared) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setShare({ state: "done", id: j.id });
    } catch (err) {
      setShare({ state: "error", error: (err as Error).message });
    }
  }

  async function copyBadge() {
    if (!share.id) return;
    const origin = window.location.origin;
    const md = `[![Lychgate link health](${origin}/api/badge/${share.id})](${origin}/r/${share.id})`;
    try {
      await navigator.clipboard.writeText(md);
      setBadgeCopied(true);
      setTimeout(() => setBadgeCopied(false), 2000);
    } catch {
      download("lychgate-badge.md", md + "\n");
    }
  }

  return { share, badgeCopied, save, copyBadge, reset: () => setShare({ state: "idle" }) };
}
