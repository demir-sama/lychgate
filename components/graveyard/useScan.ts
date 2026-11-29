"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { LinkResult, ScanSummary } from "@/lib/scan/types";
import { actionOf, initialScan, parseEvent, scanReducer, splitLines } from "./scanState";

type Hooks = {
  /** One batch of results, once per animation frame (a fast burst does not re-render 300 times). */
  onBatch?: (batch: LinkResult[]) => void;
  onDone?: (summary: ScanSummary) => void;
};

/**
 * Reads the NDJSON stream of POST /api/scan into the reducer (R13.2). A new scan and an unmount abort the
 * previous request (R13.4). The body is passed in; nothing is kept after an abort except the reducer state.
 */
export function useScan(hooks: Hooks = {}) {
  const [state, dispatch] = useReducer(scanReducer, initialScan);
  const acRef = useRef<AbortController | null>(null);
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;

  useEffect(() => () => acRef.current?.abort(), []);

  const stop = useCallback(() => acRef.current?.abort(), []);

  const start = useCallback(async (body: unknown) => {
    acRef.current?.abort();
    const ac = new AbortController();
    acRef.current = ac;
    const live = () => acRef.current === ac && !ac.signal.aborted;
    dispatch({ type: "start" });
    let batch: LinkResult[] = [];
    let raf = 0;
    const flush = () => {
      raf = 0;
      const b = batch;
      batch = [];
      if (!b.length || !live()) return;
      dispatch({ type: "results", results: b });
      hooksRef.current.onBatch?.(b);
    };
    try {
      const res = await fetch("/api/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ac.signal });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(j.error ?? `HTTP ${res.status}`);
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const { lines, rest } = splitLines(buf + value);
        buf = rest;
        for (const line of lines) {
          const ev = parseEvent(line);
          if (!ev || !live()) continue;
          if (ev.type === "result") {
            batch.push(ev.result);
            if (!raf) raf = requestAnimationFrame(flush);
            continue;
          }
          if (raf) cancelAnimationFrame(raf);
          flush();
          const a = actionOf(ev);
          if (a) dispatch(a);
          if (ev.type === "done") {
            finished = true;
            hooksRef.current.onDone?.(ev.summary);
          }
        }
      }
      if (raf) cancelAnimationFrame(raf);
      flush();
      if (!finished && live()) dispatch({ type: "end" });
    } catch (err) {
      if (raf) cancelAnimationFrame(raf);
      if (acRef.current !== ac) return;
      if ((err as Error).name === "AbortError") dispatch({ type: "abort" });
      else dispatch({ type: "error", message: (err as Error).message });
    }
  }, []);

  return { state, start, stop };
}
