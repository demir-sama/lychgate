import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseTabId, mirrorButton } from "../extension/lib/popup-model.js";
import { LYCHGATE_ORIGIN, MIRROR_AVAILABLE, PRIVACY_SENTENCE } from "../extension/lib/config.js";

const dir = join(__dirname, "..", "extension");
const html = readFileSync(join(dir, "popup.html"), "utf8");
const js = readFileSync(join(dir, "popup.js"), "utf8");
const css = readFileSync(join(dir, "popup.css"), "utf8");
const jsCode = js.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("popup.html (R7.2, R7.8, R7.9)", () => {
  it("holds the privacy sentence exactly (R7.2)", () => {
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).toContain(PRIVACY_SENTENCE);
  });

  it("loads only popup.js and popup.css (R7.8)", () => {
    const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatch(/src="popup\.js"/);
    expect(scripts[0]).toMatch(/type="module"/);
    expect(html).not.toMatch(/<script[^>]*>[^<\s]/i);
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(/href="popup\.css"/);
    expect(html).not.toMatch(/https?:\/\//);
  });

  it("has no inline handler or style attribute (R7.8)", () => {
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
  });

  it("names every control (R7.9)", () => {
    const inputs = [...html.matchAll(/<input\b[^>]*>/gi)].map((m) => m[0]);
    expect(inputs.length).toBeGreaterThan(0);
    for (const tag of inputs) {
      const id = /id="([^"]+)"/.exec(tag)?.[1];
      expect(id, tag).toBeTruthy();
      expect(html).toMatch(new RegExp(`<label[^>]*for="${id}"`));
    }
    for (const b of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)) {
      expect(/aria-label="[^"]+"/.test(b[0]) || b[1].trim().length > 0).toBe(true);
    }
    expect(html).toMatch(/role="status"/);
    expect(html).toMatch(/<html lang="en"/);
  });

  it("has a checkbox for living links, off by default (R7.5)", () => {
    expect(html).toMatch(/type="checkbox"/);
    expect(html).toMatch(/Show living links/);
    expect(html).not.toMatch(/checked/);
  });
});

describe("popup.js and popup.css static checks (R7.8, R7.9)", () => {
  it("renders derived text with textContent only", () => {
    expect(jsCode).toMatch(/textContent/);
    for (const bad of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new\s+Function/]) {
      expect(jsCode).not.toMatch(bad);
    }
  });

  it("opens links with noopener noreferrer (R7.8)", () => {
    expect(jsCode).toMatch(/noopener noreferrer/);
  });

  it("asks the worker with a scan message and reads the tabId parameter (R7.1)", () => {
    expect(jsCode).toMatch(/type:\s*"scan"/);
    expect(jsCode).toMatch(/tabId/);
    expect(jsCode).toMatch(/parseTabId/);
  });

  it("imports only extension modules and no remote address (R7.8)", () => {
    for (const m of jsCode.matchAll(/from\s+"([^"]+)"/g)) expect(m[1]).toMatch(/^\.\/lib\/[a-z-]+\.js$/);
    expect(jsCode).not.toMatch(/https?:\/\//);
    expect(css).not.toMatch(/url\(|@import/);
  });

  it("keeps a focus ring and fits 360 px (R7.9)", () => {
    expect(css).toMatch(/:focus-visible/);
    expect(css).toMatch(/width:\s*360px|max-width:\s*360px/);
    expect(css).not.toMatch(/outline:\s*none/);
  });
});

describe("parseTabId (R7.1)", () => {
  it("accepts a positive integer and refuses the rest", () => {
    expect(parseTabId("?tabId=7")).toBe(7);
    expect(parseTabId("tabId=123")).toBe(123);
    for (const bad of ["?tabId=0", "?tabId=-1", "?tabId=1.5", "?tabId=abc", "?tabId=1;2", "?tabId=", "", "?x=1", "?tabId=1e3", "?tabId=%2B5", "?tabId=007x"]) {
      expect(parseTabId(bad), bad).toBeNull();
    }
  });

  it("never throws and returns a positive integer or null (fast-check)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const v = parseTabId(s);
        expect(v === null || (Number.isInteger(v) && v > 0)).toBe(true);
      }),
    );
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2_000_000_000 }), (n) => {
        expect(parseTabId(`?tabId=${n}`)).toBe(n);
      }),
    );
    fc.assert(
      fc.property(fc.integer({ min: -1000, max: 0 }), (n) => {
        expect(parseTabId(`?tabId=${n}`)).toBeNull();
      }),
    );
  });
});

describe("mirrorButton (R7.6)", () => {
  const snap = "https://web.archive.org/web/20120601000000/https://vine.co/";
  const item = { url: "https://vine.co/", cls: "ghost", reason: "x", snapshotHref: snap };

  it("is absent while MIRROR_AVAILABLE is false", () => {
    expect(MIRROR_AVAILABLE).toBe(false);
    expect(mirrorButton(item)).toBeNull();
    expect(mirrorButton(item, false)).toBeNull();
  });

  it("is present with the right address when turned on", () => {
    const m = mirrorButton(item, true);
    expect(m).toEqual({
      label: "Resurrect a readable copy",
      href: `${LYCHGATE_ORIGIN}/mirror/20120601000000/${encodeURIComponent("https://vine.co/")}`,
    });
  });

  it("is absent without a snapshot even when on", () => {
    expect(mirrorButton({ ...item, snapshotHref: null }, true)).toBeNull();
  });
});
