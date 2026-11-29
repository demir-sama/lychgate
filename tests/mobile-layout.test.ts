import { readFileSync } from "node:fs";
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

// Enforces .kiro/steering/responsive.md. The browser check (scripts/qa/mobile-390.mjs) is the real proof.

type Rule = { selector: string; body: string };

/** Small rule splitter: flattens @media/@supports, skips @keyframes and other at-rules with their own blocks. */
export function parseRules(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  const walk = (src: string) => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf("{", i);
      if (open < 0) break;
      const head = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        j++;
      }
      const inner = src.slice(open + 1, j - 1);
      if (head.startsWith("@")) {
        if (/^@(media|supports|layer)/.test(head)) walk(inner);
      } else if (head) rules.push({ selector: head, body: inner });
      i = j;
    }
  };
  walk(text);
  return rules;
}

const selectors = (r: Rule) => r.selector.split(",").map((s) => s.trim()).filter(Boolean);
const decl = (body: string, prop: string): string[] =>
  [...body.matchAll(new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`, "g"))].map((m) => m[1].trim());
const has = (body: string, prop: string, re: RegExp) => decl(body, prop).some((v) => re.test(v));

export const isWide = (body: string): boolean => {
  const widths = [...decl(body, "width"), ...decl(body, "min-width")];
  const wide = widths.some((w) => {
    const m = /^(-?\d+(?:\.\d+)?)(%|vw)$/.exec(w);
    return !!m && parseFloat(m[1]) > 100;
  });
  const negative = ["left", "right"].some((p) => decl(body, p).some((v) => /^-\d/.test(v)));
  return wide || negative;
};

export const isClipped = (body: string): boolean =>
  has(body, "overflow", /(^|\s)(hidden|clip)(\s|$)/) ||
  has(body, "overflow-x", /^(hidden|clip)$/) ||
  has(body, "contain", /\bpaint\b/);

/** Fixed or absolute layers that own a wider descendant and do not clip it. */
export function unclippedFixedLayers(rules: Rule[]): string[] {
  const out: string[] = [];
  for (const r of rules) {
    if (!has(r.body, "position", /^fixed$/)) continue;
    for (const sel of selectors(r)) {
      const wideChild = rules.some((c) =>
        selectors(c).some((cs) => cs.startsWith(sel) && /^[\s>]/.test(cs.slice(sel.length)) && isWide(c.body)),
      );
      if (wideChild && !rules.filter((x) => selectors(x).includes(sel)).some((x) => isClipped(x.body))) out.push(sel);
    }
  }
  return out;
}

const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
const rules = parseRules(css);
const ruleFor = (sel: string) => rules.filter((r) => selectors(r).includes(sel));

describe("small-screen layout rules (responsive.md)", () => {
  it("clips the fog field to the viewport and keeps it inert (R1.2)", () => {
    const body = ruleFor(".fogfield").map((r) => r.body).join(";");
    expect(has(body, "position", /^fixed$/)).toBe(true);
    expect(has(body, "overflow", /^(hidden|clip)$/)).toBe(true);
    expect(has(body, "contain", /\bpaint\b/)).toBe(true);
    expect(has(body, "pointer-events", /^none$/)).toBe(true);
  });

  it("bounds the dialog widths by the viewport (R1.4)", () => {
    for (const sel of [".seance", ".fixpanel"]) {
      const body = ruleFor(sel).map((r) => r.body).join(";");
      const widths = [...decl(body, "width"), ...decl(body, "max-width")];
      expect(widths.some((w) => /100vw/.test(w)), sel).toBe(true);
    }
    expect(has(ruleFor(".seance").map((r) => r.body).join(";"), "max-width", /100vw/)).toBe(true);
  });

  it("keeps the fog formula and colour tokens (R1.9)", () => {
    const body = ruleFor(".fogfield").map((r) => r.body).join(";");
    expect(has(body, "opacity", /calc\(0\.15 \+ var\(--fog\) \* 0\.85\)/)).toBe(true);
  });

  it("has no overflow-x: hidden on html or body (D1)", () => {
    for (const r of rules) {
      if (selectors(r).some((s) => /^(html|body)$/.test(s))) {
        expect(has(r.body, "overflow-x", /^(hidden|clip)$/), r.selector).toBe(false);
        expect(has(r.body, "overflow", /^(hidden|clip)(\s+(hidden|clip))?$/), r.selector).toBe(false);
      }
    }
  });

  it("no fixed layer owns a wider descendant without clipping (R1.6)", () => {
    expect(unclippedFixedLayers(rules)).toEqual([]);
  });
});

describe("the layer checker itself", () => {
  const wide = fc.oneof(
    fc.integer({ min: 101, max: 400 }).map((n) => `width: ${n}%`),
    fc.integer({ min: 101, max: 400 }).map((n) => `width: ${n}vw`),
    fc.integer({ min: 1, max: 60 }).map((n) => `left: -${n}%`),
  );
  const clip = fc.constantFrom("overflow: hidden", "overflow: clip", "contain: paint");
  const cls = fc.stringMatching(/^[a-z]{3,8}$/).map((s) => `.${s}`);

  it("flags a fixed parent with a wider child", () => {
    fc.assert(
      fc.property(cls, wide, (sel, w) => {
        const list = parseRules(`${sel}{position:fixed;inset:0}\n${sel} span{position:absolute;${w}}`);
        expect(unclippedFixedLayers(list)).toEqual([sel]);
      }),
    );
  });

  it("passes a clipped parent", () => {
    fc.assert(
      fc.property(cls, wide, clip, (sel, w, c) => {
        const list = parseRules(`${sel}{position:fixed;inset:0;${c}}\n${sel} span{position:absolute;${w}}`);
        expect(unclippedFixedLayers(list)).toEqual([]);
      }),
    );
  });

  it("passes a fixed parent with only narrow children", () => {
    fc.assert(
      fc.property(cls, fc.integer({ min: 1, max: 100 }), (sel, n) => {
        const list = parseRules(`${sel}{position:fixed}\n${sel} span{width:${n}%}`);
        expect(unclippedFixedLayers(list)).toEqual([]);
      }),
    );
  });

  it("skips keyframes and descends into media queries", () => {
    const list = parseRules(`@keyframes a{from{left:-9%}to{left:0}}\n@media (max-width:400px){.x{position:fixed}.x i{width:200%}}`);
    expect(list.map((r) => r.selector)).toEqual([".x", ".x i"]);
    expect(unclippedFixedLayers(list)).toEqual([".x"]);
  });
});
