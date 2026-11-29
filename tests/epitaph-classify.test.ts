import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { classify, type Evidence } from "@/lib/classify/classify";
import { classify as oldClassify } from "./fixtures/classify-oracle";
import { SPIRITS } from "@/components/graveyard/spirits";

const SENTENCE = "Dear Vine Community, we placed Vine in an archived state.";
const ok = (extra: Partial<Evidence> = {}): Evidence => ({ status: 200, epitaph: SENTENCE, ...extra });

describe("classify: epitaph", () => {
  it("a 2xx with an epitaph is a ghost at 0.85 and the first reason quotes it", () => {
    const v = classify(ok());
    expect(v.cls).toBe("ghost");
    expect(v.confidence).toBe(0.85);
    expect(v.reasons[0]).toBe(`Returns 200, but the page is an epitaph: "${SENTENCE}"`);
  });
  it("cuts a long quote at 160 characters with an ellipsis", () => {
    const long = "x".repeat(300);
    const q = classify(ok({ epitaph: long })).reasons[0];
    expect(q).toBe(`Returns 200, but the page is an epitaph: "${"x".repeat(160)}…"`);
    const exact = "y".repeat(160);
    expect(classify(ok({ epitaph: exact })).reasons[0]).toBe(`Returns 200, but the page is an epitaph: "${exact}"`);
  });
  it("a drift match at or above 0.8 beats the epitaph", () => {
    expect(classify(ok({ drift: { similarity: 0.8, snapshotTimestamp: "20120601000000" } })).cls).toBe("living");
    expect(classify(ok({ drift: { similarity: 0.79, snapshotTimestamp: "20120601000000" } })).cls).toBe("ghost");
  });
  it("an archive URL stays living", () => {
    expect(classify(ok({ archived: true })).cls).toBe("living");
  });
  it("an identical soft probe on a thin page is not restless when there is an epitaph", () => {
    const softProbe = { status: 200, similarity: 1, lengthRatio: 1, titleMatch: true, liveTextLength: 50 };
    expect(classify({ status: 200, softProbe }).cls).toBe("restless");
    expect(classify(ok({ softProbe })).cls).toBe("ghost");
  });
  it("combines with other ghost signals to at most 0.95, epitaph reason first", () => {
    const v = classify(ok({ notFoundText: true, redirectedToRoot: true }));
    expect(v.cls).toBe("ghost");
    expect(v.confidence).toBe(0.95);
    expect(v.reasons[0]).toContain("epitaph");
    expect(v.reasons).toHaveLength(3);
    const two = classify(ok({ notFoundText: true }));
    expect(two.confidence).toBe(0.93);
    expect(two.reasons[0]).toContain("epitaph");
  });
  it("the ghost blurb gains the eulogy clause", () => {
    expect(SPIRITS.ghost.blurb).toMatch(/eulogy/);
  });
});

describe("classify: R2.6 regressions", () => {
  it("keeps the old verdicts", () => {
    expect(classify({ status: 200, title: "Example Domain" }).cls).toBe("living");
    expect(classify({ status: 200, movedOffsite: { host: "blog.example.org" }, finalUrl: "https://blog.example.org/post" }).cls).toBe("drifted");
    expect(classify({ status: 200, parked: { signature: "buy-this-domain" } }).cls).toBe("zombie");
    expect(classify({ status: 404 }).cls).toBe("tombstone");
    expect(classify({ error: { kind: "ssrf", message: "blocked" } }).cls).toBe("sealed");
    expect(classify({ status: 200, archived: true }).cls).toBe("living");
  });
});

const evidence = fc.record(
  {
    archived: fc.boolean(),
    status: fc.constantFrom(0, 200, 204, 301, 403, 404, 410, 429, 500),
    error: fc.option(
      fc.record({ kind: fc.constantFrom("ssrf", "dns", "timeout", "tls") as fc.Arbitrary<any>, code: fc.constantFrom("ENOTFOUND", "EAI_AGAIN"), message: fc.constant("m") }),
      { nil: undefined },
    ),
    title: fc.string({ maxLength: 40 }),
    notFoundText: fc.boolean(),
    redirectedToRoot: fc.boolean(),
    redirectCount: fc.integer({ min: 0, max: 5 }),
    finalUrl: fc.constant("https://elsewhere.example/x"),
    movedOffsite: fc.option(fc.record({ host: fc.constant("elsewhere.example") }), { nil: undefined }),
    softProbe: fc.option(
      fc.record({
        status: fc.constantFrom(200, 404),
        similarity: fc.double({ min: 0, max: 1, noNaN: true }),
        lengthRatio: fc.double({ min: 0, max: 1, noNaN: true }),
        titleMatch: fc.boolean(),
        liveTextLength: fc.integer({ min: 0, max: 2000 }),
      }),
      { nil: undefined },
    ),
    parked: fc.option(fc.record({ signature: fc.constant("sig") }), { nil: undefined }),
    rdap: fc.option(fc.record({ status: fc.constantFrom("found", "not_found", "unknown") as fc.Arbitrary<any>, registered: fc.constant("2021-01-01T00:00:00Z") }), { nil: undefined }),
    citeDate: fc.constant("2016-01-01T00:00:00Z"),
    drift: fc.option(fc.record({ similarity: fc.double({ min: 0, max: 1, noNaN: true }), snapshotTimestamp: fc.constant("20160101000000") }), { nil: undefined }),
  },
  { requiredKeys: [] },
);

describe("classify: no epitaph means the old verdict", () => {
  it("equals the pre-epitaph function on generated evidence", () => {
    fc.assert(
      fc.property(evidence, (ev) => {
        expect(classify(ev as Evidence)).toEqual(oldClassify(ev as Evidence));
      }),
      { numRuns: 500 },
    );
  });
});
