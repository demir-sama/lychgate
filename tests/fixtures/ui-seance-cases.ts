// Inputs for tests/pin-ui-seance.test.ts (core-rebuild task 10). Only inputs live here; the expected outlines are
// literals in the pin test, recorded from the OLD components on 29 Nov 2026.
import type { StoredReport } from "@/lib/report/report";
import type { Choice, Lookup } from "@/lib/patch/choice";
import type { FixPreview } from "@/lib/fix/panel";
import type { Doc, LinkResult } from "@/lib/scan/types";
import { CLASSES, mk } from "./ui-grave-cases";

const SNAP = { timestamp: "20120601000000", url: "https://web.archive.org/web/20120601000000/https://a.test/x", beforeCite: true };
const FOUND = { url: "https://a.test/new", reason: "sitemap" as const, confidence: 0.8 };

export const DOCS: Doc[] = [{ path: "README.md", content: "# T\n\nSee [a](https://a.test/x) now.\n" }];

export type SeanceCase = { name: string; r: LinkResult | null; canPatch: boolean; choice: Choice; lookup: Lookup; mirror?: "idle" | "loading"; docs?: boolean };

const idle: Lookup = { state: "idle" };

export const SEANCE_CASES: SeanceCase[] = [
  { name: "closed", r: null, canPatch: false, choice: "keep", lookup: idle },
  ...CLASSES.map((c): SeanceCase => ({ name: `plain ${c}`, r: mk("https://a.test/x", c), canPatch: false, choice: "keep", lookup: idle })),
  { name: "tombstone with snapshot, patch, snapshot chosen", r: mk("https://a.test/x", "tombstone", { snapshot: SNAP, citeDate: "2012-06-01", citeSource: "git" }), canPatch: true, choice: "snapshot", lookup: idle, docs: true },
  { name: "tombstone, lookup loading", r: mk("https://a.test/x", "tombstone", { snapshot: SNAP }), canPatch: true, choice: "keep", lookup: { state: "loading" } },
  { name: "tombstone, lookup found, replacement chosen", r: mk("https://a.test/x", "tombstone", { snapshot: SNAP }), canPatch: true, choice: "replacement", lookup: { state: "done", replacement: FOUND, timedOut: false }, docs: true },
  { name: "ghost, nothing found, timed out", r: mk("https://a.test/x", "ghost", { status: 200 }), canPatch: true, choice: "keep", lookup: { state: "done", replacement: null, timedOut: true } },
  { name: "zombie, lookup error", r: mk("https://a.test/x", "zombie", { snapshot: SNAP }), canPatch: true, choice: "keep", lookup: { state: "error", message: "HTTP 429" } },
  { name: "epitaph ghost with mirror idle", r: mk("https://vine.co/", "ghost", { status: 200, epitaph: "We have now placed Vine in an archived state.", snapshot: SNAP }), canPatch: false, choice: "keep", lookup: idle, mirror: "idle" },
  { name: "drifted with drift, title, rdap, redirect", r: mk("https://a.test/x", "drifted", { status: 200, drift: 0.31, title: "A moved page", finalUrl: "https://b.test/y", rdapRegistered: "2020-01-02", snapshot: { ...SNAP, beforeCite: false } }), canPatch: false, choice: "keep", lookup: idle, mirror: "loading" },
];

export const PREVIEW0: FixPreview = { replacements: [], paths: [], files: 0, links: 0, omittedFiles: 0 } as FixPreview;
export const PREVIEWS: Array<{ name: string; open: boolean; repo: string; preview: FixPreview }> = [
  { name: "closed, nothing", open: false, repo: "o/r", preview: PREVIEW0 },
  { name: "open, one link in one file", open: true, repo: "o/r", preview: { ...PREVIEW0, files: 1, links: 1, paths: ["README.md"] } },
  { name: "open, many links and omitted files", open: true, repo: "owner/long-repo", preview: { ...PREVIEW0, files: 20, links: 41, omittedFiles: 3, paths: [] } },
  { name: "open, no change", open: true, repo: "o/r", preview: PREVIEW0 },
];

const res = (url: string, cls: LinkResult["cls"], x: Record<string, unknown> = {}) => {
  const { redirects: _r, ms: _m, ...rest } = mk(url, cls, x as Partial<LinkResult>);
  void _r;
  void _m;
  return rest;
};

export const REPORTS: Array<{ name: string; report: StoredReport }> = [
  {
    name: "no links",
    report: { id: "abc", source: "o/r", health: 100, summary: { total: 0, living: 0, tombstone: 0, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 } as never, results: [], createdAt: "2026-11-29T10:00:00Z", expiresAt: "2026-12-29T10:00:00Z" },
  },
  {
    name: "seven classes",
    report: {
      id: "abc2",
      source: "https://example.com/",
      health: 14,
      summary: { total: 7, living: 1, tombstone: 1, ghost: 1, drifted: 1, zombie: 1, restless: 1, sealed: 1 } as never,
      results: CLASSES.map((c) => res(`https://a.test/${c}`, c, c === "tombstone" ? { snapshot: SNAP } : {})) as never,
      createdAt: "2026-11-29T10:00:00Z",
      expiresAt: "2026-12-29T10:00:00Z",
    },
  },
  {
    name: "epitaph ghost only",
    report: {
      id: "abc3",
      source: "vine",
      health: 0,
      summary: { total: 1, living: 0, tombstone: 0, ghost: 1, drifted: 0, zombie: 0, restless: 0, sealed: 0 } as never,
      results: [res("https://vine.co/", "ghost", { status: 200, epitaph: "We have now placed Vine in an archived state.", snapshot: SNAP })] as never,
      createdAt: "2026-11-29T10:00:00Z",
      expiresAt: "2026-12-29T10:00:00Z",
    },
  },
  {
    name: "all living",
    report: {
      id: "abc4",
      source: "o/r",
      health: 100,
      summary: { total: 2, living: 2, tombstone: 0, ghost: 0, drifted: 0, zombie: 0, restless: 0, sealed: 0 } as never,
      results: [res("https://a.test/1", "living"), res("https://a.test/2", "living")] as never,
      createdAt: "2026-11-29T10:00:00Z",
      expiresAt: "2026-12-29T10:00:00Z",
    },
  },
];
