import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isBrowserCrossOrigin, isSameOrigin } from "@/lib/util/sameorigin";

const URL_ = "https://lychgate.example/api/scan";
const mk = (headers: Record<string, string>) => new Request(URL_, { method: "POST", headers });

// Table of D11, written independently of the implementation.
type Origin = { kind: "absent" } | { kind: "same" } | { kind: "other" } | { kind: "null" } | { kind: "garbage" };
const originValue = (o: Origin): string | undefined =>
  o.kind === "absent" ? undefined : o.kind === "same" ? "https://lychgate.example" : o.kind === "other" ? "https://evil.example" : o.kind === "null" ? "null" : "not a url ::";
const expected = (o: Origin, site: string | undefined): boolean => {
  const originBad = o.kind === "other" || o.kind === "null" || o.kind === "garbage";
  const siteBad = site !== undefined && site !== "same-origin" && site !== "none";
  return originBad || siteBad;
};

describe("isBrowserCrossOrigin (R4.1, R4.2)", () => {
  const originArb: fc.Arbitrary<Origin> = fc.constantFrom<Origin>({ kind: "absent" }, { kind: "same" }, { kind: "other" }, { kind: "null" }, { kind: "garbage" });
  const siteArb = fc.constantFrom<string | undefined>(undefined, "same-origin", "same-site", "cross-site", "none", "weird");

  it("matches the table for every Origin and Sec-Fetch-Site combination", () => {
    fc.assert(
      fc.property(originArb, siteArb, (o, site) => {
        const h: Record<string, string> = {};
        const ov = originValue(o);
        if (ov !== undefined) h.origin = ov;
        if (site !== undefined) h["sec-fetch-site"] = site;
        expect(isBrowserCrossOrigin(mk(h))).toBe(expected(o, site));
      }),
    );
  });

  it("does not refuse a request with neither header", () => {
    expect(isBrowserCrossOrigin(mk({}))).toBe(false);
  });
  it("refuses Origin: null and garbage values", () => {
    expect(isBrowserCrossOrigin(mk({ origin: "null" }))).toBe(true);
    expect(isBrowserCrossOrigin(mk({ origin: "%%%" }))).toBe(true);
    expect(isBrowserCrossOrigin(mk({ origin: "" }))).toBe(true);
    expect(isBrowserCrossOrigin(mk({ "sec-fetch-site": "" }))).toBe(true);
  });
  it("never throws for arbitrary header text", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        let req: Request;
        try {
          req = mk({ origin: a, "sec-fetch-site": b });
        } catch {
          return; // not a valid header value for Request
        }
        expect(typeof isBrowserCrossOrigin(req)).toBe("boolean");
      }),
    );
  });
});

describe("isSameOrigin stays as it was (R4.4, D12)", () => {
  it("accepts a matching Origin", () => expect(isSameOrigin(mk({ origin: "https://lychgate.example" }))).toBe(true));
  it("accepts Sec-Fetch-Site: same-origin without Origin", () => expect(isSameOrigin(mk({ "sec-fetch-site": "same-origin" }))).toBe(true));
  it("refuses another Origin, null and garbage", () => {
    expect(isSameOrigin(mk({ origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(mk({ origin: "null" }))).toBe(false);
    expect(isSameOrigin(mk({ origin: "%%%" }))).toBe(false);
  });
  it("refuses a request with neither header", () => expect(isSameOrigin(mk({}))).toBe(false));
  it("refuses Sec-Fetch-Site: none and cross-site without Origin", () => {
    expect(isSameOrigin(mk({ "sec-fetch-site": "none" }))).toBe(false);
    expect(isSameOrigin(mk({ "sec-fetch-site": "cross-site" }))).toBe(false);
  });
});
