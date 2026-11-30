import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { snapshotNote } from "@/lib/scan/note";
import { fmtTs } from "@/lib/classify/classify";
import type { LinkResult } from "@/lib/scan/types";

type R = Pick<LinkResult, "cls" | "citeDate" | "snapshot" | "onlyEpitaphs">;
const snap = (timestamp: string, beforeCite: boolean) => ({ timestamp, url: `https://web.archive.org/web/${timestamp}/https://a.example/`, beforeCite });
const DEAD = ["tombstone", "ghost", "zombie"] as const;
const AFTER = (d: string) => `No snapshot from before this link was cited. Last version that was still alive: ${d}.`;
const NONE = "Every archived copy of this page is a farewell notice, so there is no way back to offer.";

describe("snapshotNote (last-alive-snapshot R6.1 to R6.5)", () => {
  it("dead class, cite date, after-cite snapshot: the exact R6.2 sentence from the timestamp", () => {
    for (const cls of DEAD) {
      expect(snapshotNote({ cls, citeDate: "2012-06-01", snapshot: snap("20161201123456", false) }, fmtTs)).toBe(AFTER("2016-12-01"));
    }
  });

  it("onlyEpitaphs: the exact R6.4 sentence", () => {
    for (const cls of DEAD) expect(snapshotNote({ cls, citeDate: "2012-06-01", onlyEpitaphs: true }, fmtTs)).toBe(NONE);
    expect(snapshotNote({ cls: "ghost", onlyEpitaphs: true }, fmtTs)).toBe(NONE);
  });

  it("beforeCite true, drifted, no cite date and other classes give null", () => {
    expect(snapshotNote({ cls: "tombstone", citeDate: "2012-06-01", snapshot: snap("20120520000000", true) }, fmtTs)).toBeNull();
    expect(snapshotNote({ cls: "drifted", citeDate: "2012-06-01", snapshot: snap("20161201000000", false) }, fmtTs)).toBeNull();
    expect(snapshotNote({ cls: "ghost", snapshot: snap("20161201000000", false) }, fmtTs)).toBeNull();
    expect(snapshotNote({ cls: "tombstone" }, fmtTs)).toBeNull();
    for (const cls of ["living", "restless", "sealed", "drifted"] as const) {
      expect(snapshotNote({ cls, citeDate: "2012-06-01", snapshot: snap("20161201000000", false), onlyEpitaphs: true }, fmtTs)).toBeNull();
    }
  });

  it("property: ends with a full stop, holds the formatted date and none of a generated page text", () => {
    const ts = fc.tuple(fc.integer({ min: 1996, max: 2026 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 })).map(
      ([y, m, d]) => `${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}000000`,
    );
    fc.assert(
      fc.property(fc.constantFrom(...DEAD), ts, fc.boolean(), fc.string({ minLength: 3, maxLength: 40 }), (cls, t, only, pageText) => {
        const r: R = only ? { cls, citeDate: "2012-06-01", onlyEpitaphs: true } : { cls, citeDate: "2012-06-01", snapshot: snap(t, false) };
        // page text lives only in untrusted fields the note must never read
        const withText = { ...r, title: pageText, epitaph: pageText } as R;
        const out = snapshotNote(withText, fmtTs);
        expect(out).not.toBeNull();
        expect(out!.endsWith(".")).toBe(true);
        expect(out).toBe(snapshotNote(r, fmtTs));
        if (!only) expect(out).toContain(fmtTs(t));
        expect(out!.includes("\n")).toBe(false);
      }),
    );
  });
});

// ---- task 5: the cards and the séance (R5.3, R6.6, R6.7, R7.1, R7.2) ----
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GraveCard } from "@/components/graveyard/GraveCard";
import { Seance } from "@/components/graveyard/Seance";
import { ORDER } from "@/components/graveyard/spirits";

const SRC = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
const base = (over: Partial<LinkResult>): LinkResult => ({
  url: "https://a.example/x",
  cls: "ghost",
  confidence: 0.85,
  reasons: ["gone"],
  status: 200,
  redirects: [],
  occurrences: [{ doc: "README.md", line: 1 }],
  ms: 5,
  ...over,
});
const card = (r: LinkResult, onSeance?: () => void) =>
  renderToStaticMarkup(createElement(GraveCard, { r, canPatch: true, chosen: false, onChoose: () => {}, open: false, onToggle: () => {}, onSeance }));
const seance = (r: LinkResult) =>
  renderToStaticMarkup(
    createElement(Seance, { r, docs: [], canPatch: false, choice: "keep", lookup: { state: "idle" }, onLookup: () => {}, onChoice: () => {}, onClose: () => {} }),
  );
const decode = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&#x27;/g, "'");

describe("cards and séance use snapshotNote (last-alive-snapshot task 5)", () => {
  it("card: R6.2 sentence and the date for an after-cite snapshot of a ghost", () => {
    const out = decode(card(base({ citeDate: "2012-06-01", snapshot: snap("20161201123456", false) })));
    expect(out).toContain(AFTER("2016-12-01"));
    expect(out).not.toContain("Latest surviving copy");
    expect(out).toContain("Preview");
  });

  it("card: R6.4 sentence and no preview link for onlyEpitaphs", () => {
    const out = decode(card(base({ citeDate: "2012-06-01", onlyEpitaphs: true })));
    expect(out).toContain(NONE);
    expect(out).not.toContain("Preview");
    expect(out).not.toContain("web.archive.org");
  });

  it("card: keeps today's labels for beforeCite, drifted and no cite date", () => {
    expect(card(base({ cls: "tombstone", citeDate: "2012-06-01", snapshot: snap("20120520000000", true) }))).toContain("Closest copy before it was cited");
    const d = card(base({ cls: "drifted", citeDate: "2012-06-01", snapshot: snap("20161201000000", false) }));
    expect(d).toContain("Latest surviving copy");
    expect(d).not.toContain("No snapshot from before");
    expect(card(base({ snapshot: snap("20161201000000", false) }))).toContain("Latest surviving copy");
  });

  it("séance: sentence in the Then pane for an after-cite snapshot", () => {
    const out = decode(seance(base({ citeDate: "2012-06-01", snapshot: snap("20161201123456", false) })));
    expect(out).toContain(AFTER("2016-12-01"));
    expect(seance(base({ cls: "tombstone", citeDate: "2012-06-01", snapshot: snap("20120520000000", true) }))).toContain("closest copy before it was cited");
    expect(seance(base({ cls: "drifted", citeDate: "2012-06-01", snapshot: snap("20161201000000", false) }))).toContain("latest surviving copy");
  });

  it("séance: empty pane says R6.4 for onlyEpitaphs and the old text for an uncaptured page", () => {
    const out = decode(seance(base({ citeDate: "2012-06-01", onlyEpitaphs: true })));
    expect(out).toContain(NONE);
    expect(out).not.toContain("never captured");
    expect(seance(base({ citeDate: "2012-06-01" }))).toContain("The Wayback Machine never captured this page");
  });

  it("the two sentences live only in lib/scan/note.ts; no CSS change; seven classes", () => {
    for (const f of ["components/graveyard/GraveCard.tsx", "components/graveyard/Seance.tsx"]) {
      const t = SRC(f);
      expect(t).not.toContain("No snapshot from before");
      expect(t).not.toContain("farewell notice");
      expect(t).toContain("snapshotNote");
    }
    expect(ORDER).toHaveLength(7);
  });
});
