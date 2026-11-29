import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(path.join(process.cwd(), "components/Scanner.tsx"), "utf8");
const siteInput = src.slice(src.indexOf('id="site"'), src.indexOf('id="site"') + 700);

describe("Website tab messages (R5.5 to R5.7)", () => {
  it("imports and calls the validator before the request", () => {
    expect(src).toContain('from "@/lib/scan/validate"');
    const call = src.indexOf("validateSiteInput(site)");
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(src.indexOf('fetch("/api/scan"'));
  });
  it("does not send when invalid, and focuses the field", () => {
    const block = src.slice(src.indexOf("validateSiteInput(site)"), src.indexOf("validateSiteInput(site)") + 500);
    expect(block).toMatch(/setSiteError/);
    expect(block).toMatch(/inputRef\.current\?\.focus\(\)/);
    expect(block).toMatch(/return/);
  });
  it("field is text with inputMode url, aria-invalid and aria-describedby", () => {
    expect(siteInput).toContain('type="text"');
    expect(siteInput).toContain('inputMode="url"');
    expect(siteInput).toContain("aria-invalid");
    expect(siteInput).toContain('aria-describedby');
    expect(siteInput).not.toContain('type="url"');
    expect(siteInput).not.toMatch(/\brequired\b/);
  });
  it("message has role=alert and the described id", () => {
    expect(src).toMatch(/<p id="site-error"[^>]*role="alert"/);
    expect(src).toContain("site-error");
  });
  it("clears on change", () => {
    expect(siteInput).toMatch(/setSiteError\(""\)/);
  });
  it("the server error display has role=alert", () => {
    expect(src).toMatch(/\{error && \(\s*<p className="error" role="alert">/);
  });
});
