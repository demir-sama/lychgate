import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// core-rebuild task 8: the form moved to ScanForm.tsx and the request to useScan.ts; the assertions are unchanged in intent.
const scanner = readFileSync(path.join(process.cwd(), "components/Scanner.tsx"), "utf8");
const formSrc = readFileSync(path.join(process.cwd(), "components/graveyard/ScanForm.tsx"), "utf8");
const src = scanner + "\n" + formSrc;
const siteInput = formSrc.slice(formSrc.indexOf('id="site"'), formSrc.indexOf('id="site"') + 700);

describe("Website tab messages (R5.5 to R5.7)", () => {
  it("imports and calls the validator before the request", () => {
    expect(src).toContain('from "@/lib/scan/validate"');
    const call = scanner.indexOf("validateSiteInput(v.site)");
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(scanner.indexOf("start(body)"));
  });
  it("does not send when invalid, and focuses the field", () => {
    const block = scanner.slice(scanner.indexOf("validateSiteInput(v.site)"), scanner.indexOf("validateSiteInput(v.site)") + 500);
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
    expect(siteInput).toMatch(/onChange\(\{ site:/);
    expect(scanner).toMatch(/"site" in p\) setSiteError\(""\)/);
  });
  it("the server error display has role=alert", () => {
    expect(scanner).toMatch(/\{error && \(\s*<p className="error" role="alert">/);
  });
});
