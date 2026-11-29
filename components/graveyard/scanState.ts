import type { Doc, LinkResult, ScanEvent, ScanSummary } from "@/lib/scan/types";

/** The scan lifecycle as a pure reducer (core-rebuild R13.2, R13.3). No React import: fast-check drives it. */
export type Phase = "idle" | "running" | "done" | "failed" | "aborted";

export type ScanState = {
  phase: Phase;
  status: string;
  error: string;
  warnings: string[];
  source: string;
  /** Link count from the `meta` event. `known` is false until that event arrives. */
  total: number;
  known: boolean;
  results: LinkResult[];
  docs: Doc[];
  summary: ScanSummary | null;
};

export type ScanAction =
  | { type: "start" }
  | { type: "status"; message: string }
  | { type: "meta"; source: string; total: number; docs: Doc[]; warnings: string[] }
  | { type: "result"; result: LinkResult }
  | { type: "results"; results: LinkResult[] }
  | { type: "done"; summary: ScanSummary; ms: number }
  | { type: "error"; message: string }
  | { type: "abort" }
  /** The stream closed without a `done` event. */
  | { type: "end" };

export const initialScan: ScanState = { phase: "idle", status: "", error: "", warnings: [], source: "", total: 0, known: false, results: [], docs: [], summary: null };

const text = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

function addResults(s: ScanState, more: unknown): ScanState {
  if (!Array.isArray(more) || !more.length) return s;
  const room = s.known ? Math.max(0, s.total - s.results.length) : more.length;
  const take = more.slice(0, room) as LinkResult[];
  return take.length ? { ...s, results: [...s.results, ...take] } : s;
}

export function scanReducer(s: ScanState, a: ScanAction): ScanState {
  if (!a || typeof a !== "object") return s;
  if (a.type === "start") return { ...initialScan, phase: "running", status: "Opening the gate…" };
  if (s.phase !== "running") return s;
  switch (a.type) {
    case "status":
      return { ...s, status: text(a.message) };
    case "meta": {
      const total = count(a.total);
      const kept = s.results.slice(0, total);
      return {
        ...s,
        source: text(a.source),
        total,
        known: true,
        results: kept,
        docs: Array.isArray(a.docs) ? a.docs : [],
        warnings: Array.isArray(a.warnings) ? a.warnings.filter((w) => typeof w === "string") : [],
        status: total ? `Walking ${total} graves…` : "No links found.",
      };
    }
    case "result":
      return addResults(s, [a.result]);
    case "results":
      return addResults(s, a.results);
    case "done": {
      const ms = typeof a.ms === "number" && Number.isFinite(a.ms) ? a.ms : 0;
      const total = a.summary && typeof a.summary.total === "number" ? a.summary.total : s.results.length;
      return { ...s, phase: "done", summary: a.summary ?? null, status: `The gate is closed. ${total} links checked in ${(ms / 1000).toFixed(1)}s.` };
    }
    case "error":
      return { ...s, phase: "failed", error: text(a.message, "The scan failed.") };
    case "abort":
      return { ...s, phase: "aborted", status: "Scan stopped." };
    case "end":
      return { ...s, phase: "aborted" };
    default:
      return s;
  }
}

/** Map one streamed event to an action. `result` events are batched by the hook, so they are not mapped here. */
export function actionOf(ev: ScanEvent): ScanAction | null {
  if (!ev || typeof ev !== "object") return null;
  switch (ev.type) {
    case "status":
      return { type: "status", message: ev.message };
    case "meta":
      return { type: "meta", source: ev.source, total: ev.total, docs: ev.docs, warnings: ev.warnings };
    case "result":
      return { type: "result", result: ev.result };
    case "done":
      return { type: "done", summary: ev.summary, ms: ev.ms };
    case "error":
      return { type: "error", message: ev.message };
    default:
      return null;
  }
}

/** Split an NDJSON buffer into complete lines and the unfinished rest. */
export function splitLines(buf: string): { lines: string[]; rest: string } {
  const parts = buf.split("\n");
  const rest = parts.pop() ?? "";
  return { lines: parts.map((l) => l.trim()).filter(Boolean), rest };
}

export function parseEvent(line: string): ScanEvent | null {
  try {
    const v = JSON.parse(line) as unknown;
    return v && typeof v === "object" && typeof (v as { type?: unknown }).type === "string" ? (v as ScanEvent) : null;
  } catch {
    return null;
  }
}

export const isRunning = (s: ScanState) => s.phase === "running";
