import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { badgeModel, PALETTE, MIN_TARGET_PX, snapshotHrefOf } from "../extension/lib/badge.js";
import { chipModel, deadList, mirrorHref, truncate } from "../extension/lib/popup-model.js";
import { LYCHGATE_ORIGIN, MIRROR_AVAILABLE, PRIVACY_SENTENCE } from "../extension/lib/config.js";
import { mirrorPath } from "../lib/mirror/render";
import { parseMirrorPath } from "../lib/mirror/path";

const SNAP = "https://web.archive.org/web/20120601000000/https://vine.co/";
const r = (cls: string, extra: Record<string, unknown> = {}) => ({ url: "https://x.example.org/", cls, reason: "It is gone.", ...extra });

function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("badgeModel (R6.1)", () => {
  it("has the fixed table for the four mark classes", () => {
    const table: Record<string, [string, string]> = {
      tombstone: ["Tombstone", "✝"],
      ghost: ["Ghost", "◌"],
      zombie: ["Zombie", "☣"],
      drifted: ["Drifted", "≈"],
    };
    for (const [cls, [label, glyph]] of Object.entries(table)) {
      const m = badgeModel(r(cls), { showLiving: false });
      expect(m).toMatchObject({ cls, label, glyph, snapshotHref: null });
      expect(m!.aria).toBe(`${label}: It is gone.`);
      expect(m!.tip).toBe("It is gone.");
    }
  });

  it("is null for restless and sealed, and for living unless showLiving", () => {
    expect(badgeModel(r("restless"), { showLiving: true })).toBeNull();
    expect(badgeModel(r("sealed"), { showLiving: true })).toBeNull();
    expect(badgeModel(r("living"), { showLiving: false })).toBeNull();
    expect(badgeModel(r("living"), { showLiving: true })).toMatchObject({ cls: "living", label: "Living" });
    expect(badgeModel(r("nonsense"), { showLiving: true })).toBeNull();
  });

  it("never throws on a damaged result", () => {
    for (const bad of [null, undefined, 5, "x", {}, { cls: "ghost" }, { cls: "ghost", reason: 7 }]) {
      expect(() => badgeModel(bad as never, { showLiving: false })).not.toThrow();
    }
    expect(badgeModel({ cls: "ghost", reason: 7 } as never, { showLiving: false })!.tip).toBe("");
  });

  it("sets snapshotHref only for a Wayback replay address", () => {
    const m = badgeModel(r("ghost", { snapshot: { url: SNAP, timestamp: "20120601000000" } }), { showLiving: false });
    expect(m!.snapshotHref).toBe(SNAP);
  });

  it("cuts the tip to 300 characters", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 900 }), (reason) => {
        const m = badgeModel(r("tombstone", { reason }), { showLiving: false });
        expect(m!.tip.length).toBeLessThanOrEqual(300);
        if (reason.length <= 300) expect(m!.tip).toBe(reason);
        else expect(m!.tip.endsWith("…")).toBe(true);
      }),
    );
  });
});

describe("snapshotHrefOf (R6.1, R7.8)", () => {
  it("accepts the Wayback pattern", () => {
    expect(snapshotHrefOf({ url: SNAP })).toBe(SNAP);
    expect(snapshotHrefOf({ url: "https://web.archive.org/web/2012id_/http://a.example.org/x" })).toBe(
      "https://web.archive.org/web/2012id_/http://a.example.org/x",
    );
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,x",
    "https://evil.example.org/web/20120601000000/https://vine.co/",
    "http://web.archive.org/web/20120601000000/https://vine.co/",
    "https://web.archive.org@evil.example.org/web/20120601000000/https://vine.co/",
    "https://web.archive.org/web/abc/https://vine.co/",
    "https://web.archive.org/web/20120601000000/javascript:alert(1)",
    "https://web.archive.org/web/20120601000000/https://vine.co/ \n",
    "",
  ])("refuses %s", (url) => {
    expect(snapshotHrefOf({ url })).toBeNull();
  });

  it("refuses anything that is not an object with a string url", () => {
    for (const bad of [null, undefined, 5, "x", {}, { url: 5 }]) expect(snapshotHrefOf(bad as never)).toBeNull();
  });

  it("only ever returns a web.archive.org https address", () => {
    fc.assert(
      fc.property(fc.string(), (url) => {
        const href = snapshotHrefOf({ url });
        if (href !== null) {
          const u = new URL(href);
          expect(u.protocol).toBe("https:");
          expect(u.hostname).toBe("web.archive.org");
        }
      }),
    );
  });
});

describe("palette (R6.8)", () => {
  it("has text at 4.5:1 on its own background", () => {
    expect(contrast(PALETTE.text, PALETTE.background)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the ring and border at 3:1 on both white and black (a light ring inside a dark ring)", () => {
    for (const page of ["#ffffff", "#000000"]) {
      expect(Math.max(contrast(PALETTE.ringOuter, page), contrast(PALETTE.ringInner, page))).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(PALETTE.ringInner, PALETTE.ringOuter)).toBeGreaterThanOrEqual(3);
    expect(contrast(PALETTE.focus, PALETTE.background)).toBeGreaterThanOrEqual(3);
  });

  it("is at least 24 by 24 pixels", () => {
    expect(MIN_TARGET_PX).toBeGreaterThanOrEqual(24);
  });
});

describe("popup model (R7.3, R7.4, R7.6)", () => {
  it("chipModel lists the seven classes in site order and adds up", () => {
    const order = ["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"];
    fc.assert(
      fc.property(
        fc.record(Object.fromEntries(order.map((c) => [c, fc.nat({ max: 500 })]))),
        (counts) => {
          const chips = chipModel(counts);
          expect(chips.map((c: { cls: string }) => c.cls)).toEqual(order);
          expect(chips.reduce((a: number, c: { count: number }) => a + c.count, 0)).toBe(Object.values(counts).reduce((a, b) => a + b, 0));
          for (const c of chips) expect(c.label.length).toBeGreaterThan(0);
        },
      ),
    );
    expect(chipModel({}).every((c: { count: number }) => c.count === 0)).toBe(true);
  });

  it("deadList is worst first: zombie, tombstone, ghost, drifted, then by address", () => {
    const e = (cls: string, url: string) => ({ url, cls, reason: "x", snapshotHref: null });
    const sorted = deadList([e("drifted", "https://a.example.org/"), e("ghost", "https://b.example.org/"), e("tombstone", "https://z.example.org/"), e("tombstone", "https://c.example.org/"), e("zombie", "https://q.example.org/")]);
    expect(sorted.map((d: { cls: string; url: string }) => `${d.cls} ${d.url}`)).toEqual([
      "zombie https://q.example.org/",
      "tombstone https://c.example.org/",
      "tombstone https://z.example.org/",
      "ghost https://b.example.org/",
      "drifted https://a.example.org/",
    ]);
  });

  it("deadList does not change its input and drops non-mark classes", () => {
    const input = [{ url: "https://a.example.org/", cls: "living", reason: "", snapshotHref: null }, { url: "https://b.example.org/", cls: "ghost", reason: "", snapshotHref: null }];
    const copy = JSON.stringify(input);
    expect(deadList(input)).toHaveLength(1);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it("truncate cuts to n characters with an ellipsis", () => {
    expect(truncate("short", 80)).toBe("short");
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.integer({ min: 1, max: 120 }), (s, n) => {
        const t = truncate(s, n);
        expect(t.length).toBeLessThanOrEqual(n);
        if (s.length <= n) expect(t).toBe(s);
        else expect(t.endsWith("…")).toBe(true);
      }),
    );
  });

  it("mirrorHref has the shape of resurrection R6.8, and the button stays off", () => {
    expect(MIRROR_AVAILABLE).toBe(false);
    const url = "https://vine.co/v/abc?x=1&y=2";
    const href = mirrorHref(LYCHGATE_ORIGIN, "20120601000000", url);
    expect(href).toBe(`${LYCHGATE_ORIGIN}/mirror/20120601000000/${encodeURIComponent(url)}`);
    expect(href).toBe(LYCHGATE_ORIGIN + mirrorPath("20120601000000", url));
    const u = new URL(href);
    expect(parseMirrorPath(u.pathname, u.search)).toEqual({ timestamp: "20120601000000", url });
  });
});

describe("config", () => {
  it("holds the privacy sentence word for word (R7.2)", () => {
    expect(PRIVACY_SENTENCE).toBe("Only the link addresses on this page are sent to Lychgate. Not the page address, title, text or cookies.");
    expect(LYCHGATE_ORIGIN).toBe("https://lychgate-taupe.vercel.app");
  });
});
