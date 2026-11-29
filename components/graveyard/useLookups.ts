"use client";

import { useCallback, useRef, useState } from "react";
import type { Lookup } from "@/lib/patch/choice";

const FALLBACK = "Couldn't look for a replacement. Try again.";

/** A lookup that is running or finished is never sent twice; only an error (or no lookup yet) can be sent. */
export function canSend(state: Lookup["state"] | undefined): boolean {
  return state !== "loading" && state !== "done";
}

/** What the `/api/replacement` answer means. Never throws, whatever the body is. */
export function fromAnswer(ok: boolean, status: number, body: unknown): Lookup {
  const j = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!ok) return { state: "error", message: typeof j.error === "string" ? j.error || FALLBACK : `HTTP ${status}` };
  return { state: "done", replacement: (j.replacement as never) ?? null, timedOut: !!j.timedOut };
}

export function fromFailure(err: unknown): Lookup {
  return { state: "error", message: (err instanceof Error && err.message) || FALLBACK };
}

/**
 * On-demand replacement lookups (resurrection-engine R5.1, R5.2): one POST per press, answers kept per URL.
 * Nothing is sent until `lookup` is called. The caller decides which links and how many at once.
 */
export function useLookups() {
  const [lookups, setLookups] = useState<Record<string, Lookup>>({});
  const seen = useRef(new Map<string, Lookup["state"]>());

  const put = useCallback((url: string, l: Lookup) => {
    seen.current.set(url, l.state);
    setLookups((all) => ({ ...all, [url]: l }));
  }, []);

  const reset = useCallback(() => {
    seen.current.clear();
    setLookups({});
  }, []);

  const lookup = useCallback(
    async (url: string) => {
      if (!canSend(seen.current.get(url))) return;
      put(url, { state: "loading" });
      try {
        const res = await fetch("/api/replacement", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
        const body: unknown = await res.json().catch(() => ({}));
        put(url, fromAnswer(res.ok, res.status, body));
      } catch (err) {
        put(url, fromFailure(err));
      }
    },
    [put],
  );

  return { lookups, lookup, lookupMany: lookup, reset };
}
