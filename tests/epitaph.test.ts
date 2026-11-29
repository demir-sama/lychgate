import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { EPITAPH_MAX_SENTENCE, EPITAPH_MAX_TEXT, EPITAPH_PHRASES, detectEpitaph } from "@/lib/classify/signals";

const SAMPLES: Record<string, string> = {
  "archived-state": "The team has placed this community in an archived state.",
  "shut-down": "Our forum has shut down.",
  discontinued: "This product has been discontinued.",
  "out-of-service": "This line is no longer in service.",
  sunset: "After ten years we've sunset the app.",
  "service-ended": "The service has ended.",
  closed: "This shop is permanently closed.",
};

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

describe("detectEpitaph", () => {
  it("has exactly the seven phrases", () => {
    expect(EPITAPH_PHRASES.map((p) => p.id).sort()).toEqual(Object.keys(SAMPLES).sort());
    expect(EPITAPH_MAX_TEXT).toBe(1200);
    expect(EPITAPH_MAX_SENTENCE).toBe(300);
  });

  for (const [id, sentence] of Object.entries(SAMPLES)) {
    it(`fires on ${id} and returns its sentence`, () => {
      expect(detectEpitaph("", `Hello there. ${sentence} Thanks for everything.`)).toBe(sentence);
      expect(detectEpitaph("", sentence.toUpperCase())).toBe(sentence.toUpperCase());
    });
  }

  it("returns the farewell sentence of a short farewell page", () => {
    const text =
      "Dear Vine Community… placed Vine in an archived state. You can download your data. Thank you for the six second loops.";
    expect(detectEpitaph("Vine", text)).toBe("Dear Vine Community… placed Vine in an archived state.");
  });

  it("returns null for ordinary text and the empty string", () => {
    expect(detectEpitaph("", "")).toBeNull();
    expect(detectEpitaph("Home", "Welcome to our shop. We sell tea.")).toBeNull();
  });

  it("is null at or over the length cap, wherever the phrase sits", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...Object.values(SAMPLES)),
        fc.nat(5000),
        fc.string({ minLength: 0, maxLength: 40 }),
        (phrase, pos, filler) => {
          let doc = (filler + " lorem ipsum.").repeat(1 + Math.ceil(EPITAPH_MAX_TEXT / (filler.length + 13)));
          doc = doc.slice(0, Math.max(EPITAPH_MAX_TEXT, doc.length));
          const at = pos % (doc.length + 1);
          const full = doc.slice(0, at) + " " + phrase + " " + doc.slice(at);
          expect(full.length).toBeGreaterThanOrEqual(EPITAPH_MAX_TEXT);
          expect(detectEpitaph("", full)).toBeNull();
          expect(detectEpitaph(phrase, full)).toBeNull();
        },
      ),
    );
  });

  it("is null for a 3,000 character article about a shutdown", () => {
    const article = "The company said the service has shut down after a long decline. ".repeat(50).slice(0, 3000);
    expect(article.length).toBe(3000);
    expect(detectEpitaph("Why it shut down", article)).toBeNull();
  });

  it("never throws, and returns null or a collapsed substring of at most 300 chars (+ the cut)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.string({ maxLength: 1500 }), (title, text) => {
        const r = detectEpitaph(title, text);
        if (r === null) return;
        expect(r.length).toBeLessThanOrEqual(EPITAPH_MAX_SENTENCE + 1);
        const body = r.endsWith("…") && r.length === EPITAPH_MAX_SENTENCE + 1 ? r.slice(0, -1) : r;
        expect(collapse(title).includes(body) || collapse(text).includes(body)).toBe(true);
      }),
    );
  });

  it("collapses whitespace and cuts long sentences with an ellipsis", () => {
    const long = "word ".repeat(100) + "has been discontinued";
    const r = detectEpitaph("", `  ${long}.  `)!;
    expect(r.length).toBe(EPITAPH_MAX_SENTENCE + 1);
    expect(r.endsWith("…")).toBe(true);
    expect(detectEpitaph("", "The  service\n\nhas   ended.")).toBe("The service has ended.");
  });

  it("prefers text over title, title as fallback, first sentence wins", () => {
    expect(detectEpitaph("Service has ended", "We have sunset the app. The service has ended.")).toBe(
      "We have sunset the app.",
    );
    expect(detectEpitaph("Shop permanently closed", "See you around.")).toBe("Shop permanently closed");
    expect(detectEpitaph("Shop permanently closed", "Our forum has shut down.")).toBe("Our forum has shut down.");
    expect(detectEpitaph("", "This has been discontinued. That has shut down.")).toBe("This has been discontinued.");
  });

  it("is idempotent over its sentence", () => {
    fc.assert(
      fc.property(fc.constantFrom(...Object.values(SAMPLES)), fc.string({ maxLength: 100 }), (phrase, pre) => {
        const s = detectEpitaph("", `${pre.replace(/[.!?]/g, "")} ${phrase}`);
        if (s && s.length <= EPITAPH_MAX_SENTENCE) expect(detectEpitaph("", s)).toBe(s);
      }),
    );
  });

  it("is fast on hostile input", () => {
    const t = Date.now();
    detectEpitaph("a".repeat(100_000), "has ".repeat(299));
    detectEpitaph("", " ".repeat(1199));
    expect(Date.now() - t).toBeLessThan(500);
  });

  it("names no host in signals.ts", () => {
    const src = readFileSync("lib/classify/signals.ts", "utf8").toLowerCase();
    expect(src).not.toContain("vine");
    expect(src).not.toContain("plus.google");
  });
});
