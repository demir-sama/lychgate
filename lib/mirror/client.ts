/** Pure rules for the "Resurrect a readable copy" interface (R8). No network, no DOM. */
import type { LinkClass } from "@/lib/classify/classify";
import type { LinkResult } from "@/lib/scan/types";
import { mirrorFilename } from "./render";

export type MirrorRequest = { url: string; timestamp: string };

/** The success body of POST /api/mirror (R6.4). */
export type MirrorOk = {
  ok: true;
  title: string;
  words: number;
  truncated: boolean;
  snapshotUrl: string;
  snapshotDate: string;
  /** "nearest" when the archive served another capture than the one asked for; then `requestedDate` and `servedNote` are set. */
  served?: "exact" | "nearest";
  requestedDate?: string;
  servedNote?: string | null;
  original: string;
  path: string;
  html: string;
  markdown: string;
};

export type MirrorFailure = { message: string; snapshotUrl?: string; retry: boolean };

export type MirrorState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "done"; result: MirrorOk }
  | { state: "error"; failure: MirrorFailure };

export const NETWORK_FAILURE = "Couldn't reach Lychgate. Try again.";
const ARCHIVE_PREFIX = "https://web.archive.org/";
const RETRYABLE = new Set(["timeout", "archive-busy", "unavailable"]);

const CARD = new Set<LinkClass>(["tombstone", "ghost", "zombie"]);
const SEANCE = new Set<LinkClass>(["tombstone", "ghost", "zombie", "drifted"]);

/** R8.1 (design D7): the card offers it for dead classes, the séance also for drifted. */
export function canResurrectCopy(cls: LinkClass, where: "card" | "seance"): boolean {
  return (where === "card" ? CARD : SEANCE).has(cls);
}

/** R8.2: `{ url, timestamp }` from the grave's snapshot, or null when there is nothing to send. */
export function mirrorRequestOf(r: Pick<LinkResult, "url" | "snapshot">): MirrorRequest | null {
  const ts = r.snapshot?.timestamp;
  if (typeof ts !== "string" || !/^\d{14}$/.test(ts)) return null;
  if (typeof r.url !== "string" || r.url.length === 0 || r.url.length > 2048 || !/^https?:\/\//i.test(r.url)) return null;
  return { url: r.url, timestamp: ts };
}

export const mirrorKey = (q: MirrorRequest) => `${q.timestamp}\n${q.url}`;

/** R8.4: the plain message and a snapshot link for any answer, or null for a network failure. Never throws. */
export function describeMirrorFailure(res: unknown, fallbackSnapshotUrl?: string): MirrorFailure {
  const o = res !== null && typeof res === "object" ? (res as Record<string, unknown>) : null;
  const own = o && typeof o.snapshotUrl === "string" && o.snapshotUrl.startsWith(ARCHIVE_PREFIX) && o.snapshotUrl.length <= 2200 ? o.snapshotUrl : fallbackSnapshotUrl;
  if (!o) return { message: NETWORK_FAILURE, snapshotUrl: fallbackSnapshotUrl, retry: true };
  if (typeof o.message === "string" && o.message !== "") {
    return { message: o.message, snapshotUrl: own, retry: typeof o.reason === "string" && RETRYABLE.has(o.reason) };
  }
  if (typeof o.error === "string" && o.error !== "") return { message: o.error, snapshotUrl: own, retry: true };
  return { message: NETWORK_FAILURE, snapshotUrl: own, retry: true };
}

export type Download = { filename: string; type: string; text: string };

/** R8.3: the two files, named by `mirrorFilename`. */
export function downloadPlan(res: Pick<MirrorOk, "title" | "markdown" | "html">): [Download, Download] {
  return [
    { filename: mirrorFilename({ title: res.title }, "md"), type: "text/markdown;charset=utf-8", text: res.markdown },
    { filename: mirrorFilename({ title: res.title }, "html"), type: "text/html;charset=utf-8", text: res.html },
  ];
}

/** Only a path the mirror route serves is ever linked. */
export const isMirrorPath = (p: unknown): p is string => typeof p === "string" && /^\/mirror\/\d{14}\/[^\s]+$/.test(p);
