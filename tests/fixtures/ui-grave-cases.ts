// Inputs for tests/pin-ui-grave.test.ts (core-rebuild task 9). Only inputs live here; the expected outlines are
// literals in the pin test, recorded from the OLD components on 29 Nov 2026.
import type { LinkClass } from "@/lib/classify/classify";
import type { LinkResult } from "@/lib/scan/types";

export const CLASSES: LinkClass[] = ["zombie", "tombstone", "ghost", "drifted", "restless", "sealed", "living"];

export const mk = (url: string, cls: LinkClass, extra: Partial<LinkResult> = {}): LinkResult => ({
  url,
  cls,
  confidence: 0.9,
  reasons: [`${cls} reason`],
  status: cls === "living" ? 200 : 404,
  redirects: [],
  occurrences: [{ doc: "README.md", line: 3 }],
  ms: 42,
  ...extra,
});

const SNAP = { timestamp: "20120601000000", url: "https://web.archive.org/web/20120601000000/https://a.test/x", beforeCite: true };

export type CardCase = { name: string; r: LinkResult; canPatch: boolean; chosen: boolean; open: boolean; seance: boolean; mirror?: "idle" | "loading" };

export const CARD_CASES: CardCase[] = [
  ...CLASSES.map((c) => ({ name: `plain ${c}`, r: mk(`https://a.test/${c}`, c), canPatch: false, chosen: false, open: false, seance: false })),
  { name: "tombstone with snapshot, can patch, chosen, seance", r: mk("https://a.test/t", "tombstone", { snapshot: SNAP, citeDate: "2012-06-01", citeSource: "git" }), canPatch: true, chosen: true, open: false, seance: true },
  { name: "tombstone with snapshot, preview link", r: mk("https://a.test/t2", "tombstone", { snapshot: { ...SNAP, beforeCite: false }, citeSource: "user", citeDate: "2013-01-01" }), canPatch: false, chosen: false, open: false, seance: false },
  { name: "epitaph ghost, open", r: mk("https://vine.co/", "ghost", { status: 200, epitaph: "We have now placed Vine in an archived state.", snapshot: SNAP }), canPatch: true, chosen: false, open: true, seance: true },
  { name: "ghost with epitaph, closed", r: mk("https://b.test/", "ghost", { status: 200, epitaph: "This site has closed." }), canPatch: false, chosen: false, open: false, seance: false },
  { name: "drifted with drift and title, open", r: mk("https://c.test/", "drifted", { status: 200, drift: 0.31, title: "A moved page", snapshot: SNAP }), canPatch: true, chosen: false, open: true, seance: true },
  { name: "zombie with rdap, redirects, many places", r: mk("https://d.test/", "zombie", { status: 200, rdapRegistered: "2020-02-02T00:00:00Z", finalUrl: "https://parked.test/", redirects: [{ from: "https://d.test/", to: "https://parked.test/", status: 301 }, { from: "https://parked.test/", to: "https://parked.test/x", status: 302 }], occurrences: [1, 2, 3, 4, 5].map((n) => ({ doc: "docs/a.md", line: n })) }), canPatch: true, chosen: false, open: true, seance: false },
  { name: "ghost with snapshot, mirror idle", r: mk("https://e.test/", "ghost", { status: 200, snapshot: SNAP }), canPatch: false, chosen: false, open: false, seance: true, mirror: "idle" },
  { name: "tombstone with snapshot, mirror loading", r: mk("https://f.test/", "tombstone", { snapshot: SNAP }), canPatch: false, chosen: false, open: false, seance: true, mirror: "loading" },
  { name: "occurrence without a line, zero confidence", r: mk("https://g.test/", "restless", { confidence: 0, status: undefined, occurrences: [{ doc: "list.txt", line: 0 }] }), canPatch: false, chosen: false, open: false, seance: false },
];

export const HEALTHS = [0, 1, 39, 50, 59, 60, 84, 85, 99, 100];

export const PLOT_CASES: Array<{ name: string; results: LinkResult[]; total: number }> = [
  { name: "empty, nothing expected", results: [], total: 0 },
  { name: "empty, 5 expected", results: [], total: 5 },
  { name: "one living", results: [mk("https://p.test/1", "living")], total: 1 },
  { name: "all seven classes", results: CLASSES.map((c) => mk(`https://p.test/${c}`, c)), total: 7 },
  { name: "two of 100 (pending capped at 60)", results: [mk("https://p.test/a", "ghost"), mk("https://p.test/b", "zombie")], total: 100 },
  { name: "300 results", results: Array.from({ length: 300 }, (_, i) => mk(`https://p.test/n${i}`, CLASSES[i % 7])), total: 300 },
];
