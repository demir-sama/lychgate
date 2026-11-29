import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ASSESS_MESSAGES, THRESHOLDS, assessMirror, mirrorText } from "@/lib/mirror/assess";
import { extractReadable } from "@/lib/mirror/extract";
import type { Block, Signals } from "@/lib/mirror/model";
import { MIRROR_ORIGINAL as original, MIRROR_TS as snapshotTimestamp, fixture } from "./mirror-helpers";

const none: Signals = { passwordField: false, metaRefresh: false, scriptRedirect: false };
const para = (n: number, text = "word"): Block[] => [{ t: "p", v: [{ t: "text", v: `${text} `.repeat(n).trim() }] }];
const textOf = (len: number): Block[] => [{ t: "p", v: [{ t: "text", v: "a".repeat(len) }] }];
const read = (name: string) => extractReadable(fixture(name), { original, snapshotTimestamp });

describe("assessMirror (R5)", () => {
  it("rejects a mirror with no block or under 200 characters as empty (R5.2)", () => {
    expect(assessMirror({ blocks: [] })).toMatchObject({ ok: false, reason: "empty" });
    expect(assessMirror({ blocks: textOf(THRESHOLDS.empty - 1) })).toMatchObject({ ok: false, reason: "empty" });
    expect(assessMirror({ blocks: textOf(THRESHOLDS.empty) })).toEqual({ ok: true });
  });

  it("calls a short page with a redirect signal a stub, up to 400 characters (R5.3)", () => {
    for (const s of [{ ...none, metaRefresh: true }, { ...none, scriptRedirect: true }]) {
      expect(assessMirror({ blocks: textOf(399) }, s)).toMatchObject({ ok: false, reason: "redirect-stub" });
      expect(assessMirror({ blocks: textOf(400) }, s)).toEqual({ ok: true });
    }
    expect(assessMirror({ blocks: textOf(399) }, none)).toEqual({ ok: true });
  });

  it("calls a page with a password field and under 1,500 characters a login wall (R5.4)", () => {
    const s = { ...none, passwordField: true };
    expect(assessMirror({ blocks: textOf(1499) }, s)).toMatchObject({ ok: false, reason: "login-wall" });
    expect(assessMirror({ blocks: textOf(1500) }, s)).toEqual({ ok: true });
  });

  it("recognises each login phrase under 600 characters, in any case (R5.4)", () => {
    for (const phrase of ["sign in to continue", "Log In To Continue", "log in to view", "LOGIN REQUIRED", "members only", "subscribe to continue reading"]) {
      const filler = "x".repeat(250);
      expect(assessMirror({ blocks: para(1, `${filler} ${phrase} ${filler}`) })).toMatchObject({ ok: false, reason: "login-wall" });
      const long = "y".repeat(600);
      expect(assessMirror({ blocks: para(1, `${long} ${phrase}`) })).toEqual({ ok: true });
    }
  });

  it("judges the fixtures (R5.2 to R5.4)", () => {
    const login = read("login.html");
    expect(assessMirror(login, login.signals)).toMatchObject({ ok: false, reason: "login-wall" });
    const stub = read("meta-refresh.html");
    expect(assessMirror(stub, stub.signals)).toMatchObject({ ok: false, reason: "redirect-stub" });
    for (const f of ["article.html", "main-only.html", "body-only.html"]) {
      const x = read(f);
      expect(assessMirror(x, x.signals), f).toEqual({ ok: true });
    }
  });

  it("keeps a short farewell page mirrorable (D8)", () => {
    const x = read("farewell.html");
    expect(mirrorText(x.blocks).length).toBeGreaterThanOrEqual(200);
    expect(mirrorText(x.blocks).length).toBeLessThan(400);
    expect(assessMirror(x, x.signals)).toEqual({ ok: true });
  });

  it("uses static messages that carry no page text (R5.5)", () => {
    const pageText = "ZZZ-unique-page-text-ZZZ";
    const r = assessMirror({ blocks: para(1, pageText) }, { ...none, passwordField: true });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toBe(ASSESS_MESSAGES[r.reason]);
      expect(r.message).not.toContain(pageText);
      expect(r.message.toLowerCase()).toContain("archive");
    }
  });

  it("never says ok for a mirror with no block or under 200 characters, and never throws (R5.6, property)", () => {
    const inline = fc.string({ maxLength: 400 }).map((v) => ({ t: "text" as const, v }));
    const block = fc.oneof(
      inline.map((i) => ({ t: "p" as const, v: [i] })),
      fc.string({ maxLength: 300 }).map((v) => ({ t: "code" as const, v })),
    );
    const sig = fc.record({ passwordField: fc.boolean(), metaRefresh: fc.boolean(), scriptRedirect: fc.boolean() });
    fc.assert(
      fc.property(fc.array(block, { maxLength: 6 }), sig, (blocks, s) => {
        const r = assessMirror({ blocks }, s);
        if (r.ok) {
          expect(blocks.length).toBeGreaterThan(0);
          expect(mirrorText(blocks).length).toBeGreaterThanOrEqual(THRESHOLDS.empty);
        }
      }),
      { numRuns: 300 },
    );
  });
});
