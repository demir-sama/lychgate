"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { describeMirrorFailure, mirrorKey, mirrorRequestOf, type MirrorOk, type MirrorState } from "@/lib/mirror/client";
import type { LinkResult } from "@/lib/scan/types";

const IDLE: MirrorState = { state: "idle" };

type Deps = {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  onChange: () => void;
  isScanning: () => boolean;
};

/**
 * One request per press (R8.2): nothing on load or during a scan, a running or finished snapshot is not sent
 * again, only an error retries. Plain object so the rules can be tested without a DOM.
 */
export function createMirrorController(deps: Deps) {
  const states = new Map<string, MirrorState>();
  const set = (k: string, s: MirrorState) => {
    states.set(k, s);
    deps.onChange();
  };
  return {
    get: (k: string): MirrorState => states.get(k) ?? IDLE,
    reset() {
      states.clear();
      deps.onChange();
    },
    async request(r: Pick<LinkResult, "url" | "snapshot">): Promise<void> {
      const q = mirrorRequestOf(r);
      if (!q || deps.isScanning()) return;
      const k = mirrorKey(q);
      const cur = states.get(k)?.state;
      if (cur === "loading" || cur === "done") return;
      set(k, { state: "loading" });
      const snap = r.snapshot?.url;
      try {
        const res = await deps.fetch("/api/mirror", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q) });
        const j: unknown = await res.json().catch(() => ({}));
        if (res.ok && j && typeof j === "object" && (j as { ok?: unknown }).ok === true) set(k, { state: "done", result: j as MirrorOk });
        else set(k, { state: "error", failure: describeMirrorFailure(j, snap) });
      } catch {
        set(k, { state: "error", failure: describeMirrorFailure(null, snap) });
      }
    },
  };
}

export function useMirror(scanning: boolean) {
  const [, bump] = useState(0);
  const scanningRef = useRef(scanning);
  useEffect(() => {
    scanningRef.current = scanning;
  }, [scanning]);
  const ctl = useMemo(
    () => createMirrorController({ fetch: (i, init) => fetch(i, init), onChange: () => bump((n) => n + 1), isScanning: () => scanningRef.current }),
    [],
  );
  const stateOf = useCallback((r: Pick<LinkResult, "url" | "snapshot">): MirrorState => {
    const q = mirrorRequestOf(r);
    return q ? ctl.get(mirrorKey(q)) : { state: "idle" };
  }, [ctl]);
  return { stateOf, request: ctl.request, reset: ctl.reset, scanning };
}
