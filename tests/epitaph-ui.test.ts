import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GraveCard } from "@/components/graveyard/GraveCard";
import { LastWords } from "@/components/graveyard/LastWords";
import { ORDER, SPIRITS } from "@/components/graveyard/spirits";
import type { LinkResult } from "@/lib/scan/types";

const SENTENCE = "Dear Vine Community, we have placed Vine in an archived state.";

const result = (over: Partial<LinkResult> = {}): LinkResult => ({
  url: "https://example.com/",
  cls: "ghost",
  confidence: 0.85,
  reasons: ['Returns 200, but the page is an epitaph: "…"'],
  status: 200,
  redirects: [],
  occurrences: [{ doc: "README.md", line: 1 }],
  ms: 10,
  epitaph: SENTENCE,
  ...over,
});

const card = (r: LinkResult) =>
  renderToStaticMarkup(createElement(GraveCard, { r, canPatch: false, chosen: false, onChoose: () => {}, open: true, onToggle: () => {} }));

describe("its last words (epitaph R7.1, R7.2, R8.1)", () => {
  it("renders the sentence as text under the label", () => {
    const out = renderToStaticMarkup(createElement(LastWords, { r: result() }));
    expect(out).toContain("Its last words");
    expect(out).toContain(SENTENCE);
    expect(out).toContain("<blockquote");
  });

  it("escapes markup in the sentence", () => {
    const evil = `<script>alert(1)</script> "x" <img src=x onerror=alert(1)>`;
    const out = renderToStaticMarkup(createElement(LastWords, { r: result({ epitaph: evil }) }));
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;script&gt;");
  });

  it("shows only for a ghost that has an epitaph", () => {
    const text = (r: LinkResult) => renderToStaticMarkup(createElement(LastWords, { r }));
    expect(text(result({ epitaph: undefined }))).toBe("");
    expect(text(result({ epitaph: "" }))).toBe("");
    for (const cls of ORDER.filter((c) => c !== "ghost")) expect(text(result({ cls }))).toBe("");
  });

  it("appears on the grave card evidence, and not on a card without one", () => {
    expect(card(result())).toContain("Its last words");
    expect(card(result())).toContain(SENTENCE);
    expect(card(result({ epitaph: undefined }))).not.toContain("Its last words");
  });

  it("keeps exactly seven classes", () => {
    expect(ORDER).toHaveLength(7);
    expect(Object.keys(SPIRITS)).toHaveLength(7);
  });

  it("is used by the séance and the report page through GraveCard/Seance", () => {
    const seance = readFileSync(path.join(process.cwd(), "components/graveyard/Seance.tsx"), "utf8");
    expect(seance).toMatch(/<LastWords\b/);
    const grave = readFileSync(path.join(process.cwd(), "components/graveyard/GraveCard.tsx"), "utf8");
    expect(grave).toMatch(/<LastWords\b/);
    // ReportView renders GraveCard and Seance, so it shows the same quotation.
    const view = readFileSync(path.join(process.cwd(), "components/ReportView.tsx"), "utf8");
    expect(view).toMatch(/<GraveCard\b/);
    expect(view).toMatch(/<Seance\b/);
  });

  it("adds no new colour literal to the CSS it changed", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const blocks = [...css.matchAll(/(^|\n)([^{}\n]*\.last-words[^{}]*)\{([^}]*)\}/g)];
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) expect(b[3], b[2]).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});
