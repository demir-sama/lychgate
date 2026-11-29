import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { validateSiteInput } from "@/lib/scan/validate";

describe("validateSiteInput (R5.4)", () => {
  it("never throws (property)", () => {
    fc.assert(fc.property(fc.string(), fc.string({ unit: "binary" }), (a, b) => {
      validateSiteInput(a);
      validateSiteInput(b);
    }));
  });
  it("an accepted result is http or https with a host (property)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const r = validateSiteInput(s);
        if (r.ok) {
          const u = new URL(r.url);
          expect(["http:", "https:"]).toContain(u.protocol);
          expect(u.hostname.length).toBeGreaterThan(0);
        } else {
          expect(r.message.length).toBeGreaterThan(0);
        }
      }),
    );
  });
  it("refuses any scheme other than http or https (property)", () => {
    const scheme = fc.stringMatching(/^[a-z][a-z0-9+.-]{0,8}$/).filter((s) => s !== "http" && s !== "https");
    fc.assert(fc.property(scheme, fc.stringMatching(/^[a-z0-9./]{0,20}$/), (sc, rest) => {
      expect(validateSiteInput(`${sc}://${rest}`).ok).toBe(false);
    }));
  });
  it("accepts full URLs and bare hosts", () => {
    expect(validateSiteInput("https://example.com/a")).toEqual({ ok: true, url: "https://example.com/a" });
    expect(validateSiteInput("  http://example.com/ ")).toMatchObject({ ok: true });
    expect(validateSiteInput("example.com")).toEqual({ ok: true, url: "https://example.com/" });
  });
  it("does not judge private addresses (server guard does)", () => {
    expect(validateSiteInput("http://127.0.0.1/").ok).toBe(true);
  });
  it("gives the designed messages", () => {
    expect(validateSiteInput("")).toEqual({ ok: false, message: "Enter a website address, like https://example.com/page." });
    expect(validateSiteInput("   ")).toEqual({ ok: false, message: "Enter a website address, like https://example.com/page." });
    expect(validateSiteInput("exa mple.com")).toEqual({ ok: false, message: "Remove the spaces from the address." });
    expect(validateSiteInput("ftp://example.com/")).toEqual({ ok: false, message: "Use an http or https address." });
    expect(validateSiteInput("htp:/x")).toEqual({ ok: false, message: "Use an http or https address." });
    expect(validateSiteInput("https://")).toEqual({ ok: false, message: "That address has no website name in it." });
  });
});
