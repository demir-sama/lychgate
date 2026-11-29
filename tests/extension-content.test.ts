import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIN_TARGET_PX } from "../extension/lib/badge.js";

// DOM behaviour is covered by the browser smoke script (task 7), not here. These are static checks over the file text.
const src = readFileSync(join(__dirname, "..", "extension", "content.js"), "utf8");
const code = src
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .map((l) => l.replace(/^\s*\/\/.*$/, ""))
  .join("\n");

describe("content.js static checks (R6.2 to R6.10)", () => {
  it("is a classic script: no import or export (R6.2)", () => {
    expect(code).not.toMatch(/^\s*import\s/m);
    expect(code).not.toMatch(/^\s*export\s/m);
    expect(code).not.toMatch(/\bimport\s*\(/);
  });

  it("defines __lychgateLens with collect, mark and clear (R6.2)", () => {
    expect(code).toMatch(/__lychgateLens/);
    for (const fn of ["collect", "mark", "clear"]) expect(code).toMatch(new RegExp(`\\b${fn}\\b`));
  });

  it("uses none of the forbidden APIs (R6.6)", () => {
    for (const bad of [/\.innerHTML/, /\.outerHTML/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new\s+Function/, /importScripts/]) {
      expect(code).not.toMatch(bad);
    }
  });

  it("never writes to a page anchor's href (R6.4)", () => {
    expect(code).not.toMatch(/anchor\.href\s*=/);
    expect(code).not.toMatch(/anchor\.setAttribute/);
    expect(code).not.toMatch(/anchor\.removeAttribute/);
    const sets = code.match(/setAttribute\(\s*["']href["']/g) ?? [];
    // Only the snapshot link inside the shadow root may set an href.
    expect(sets.length).toBeLessThanOrEqual(1);
    const hrefAssign = code.match(/\b\w+\.href\s*=[^=]/g) ?? [];
    for (const a of hrefAssign) expect(a).toMatch(/^(link|snap|open)\w*\.href/);
  });

  it("inserts the badge after the anchor and does not append into it (R6.4)", () => {
    expect(code).toMatch(/anchor\.after\(/);
    expect(code).not.toMatch(/anchor\.appendChild/);
    expect(code).not.toMatch(/anchor\.append\(/);
    expect(code).not.toMatch(/anchor\.prepend/);
  });

  it("uses a closed shadow root and a constructed stylesheet (R6.5)", () => {
    expect(code).toMatch(/attachShadow\(\s*\{\s*mode:\s*"closed"\s*\}\s*\)/);
    expect(code).toMatch(/adoptedStyleSheets/);
    expect(code).not.toMatch(/createElement\(\s*["']style["']/);
  });

  it("renders text with textContent and a native button with a tooltip role (R6.6, R6.7)", () => {
    expect(code).toMatch(/textContent/);
    expect(code).toMatch(/createElement\(\s*["']button["']/);
    expect(code).toMatch(/type\s*=\s*["']button["']|setAttribute\(\s*["']type["']\s*,\s*["']button["']/);
    expect(code).toMatch(/role["']?\s*[,=]\s*["']tooltip["']/);
    expect(code).toMatch(/aria-label/);
    expect(code).toMatch(/aria-expanded/);
  });

  it("pairs every target=_blank with noopener noreferrer (R6.7)", () => {
    const blanks = code.match(/["']_blank["']/g) ?? [];
    const rels = code.match(/noopener noreferrer/g) ?? [];
    expect(blanks.length).toBeGreaterThan(0);
    expect(rels.length).toBeGreaterThanOrEqual(blanks.length);
  });

  it("handles Escape, blur and focus (R6.7)", () => {
    expect(code).toMatch(/Escape/);
    expect(code).toMatch(/blur|focusout/);
    expect(code).toMatch(/focus/);
  });

  it("caps marks at 100 and anchors at 5,000 (R6.3, R6.10)", () => {
    expect(code).toMatch(/\b100\b/);
    expect(code).toMatch(/\b5000\b|5_000/);
  });

  it("keeps a 24 px target, a forced-colors rule and no animation (R6.8)", () => {
    expect(MIN_TARGET_PX).toBe(24);
    expect(code).toMatch(/min-width:\s*24px/);
    expect(code).toMatch(/min-height:\s*24px/);
    expect(code).toMatch(/forced-colors:\s*active/);
    expect(code).not.toMatch(/@keyframes|animation\s*:|transition\s*:/);
  });

  it("removes only its own badges (R6.9)", () => {
    expect(code).toMatch(/data-lychgate-lens/);
  });
});
