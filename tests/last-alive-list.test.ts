import { beforeEach, describe, expect, it } from "vitest";
import { __clearArchiveCaches, findSnapshot, listCaptures } from "@/lib/archive/wayback";
import { mockResolver, mockTransport } from "./helpers";

const CDX = "https://web.archive.org/cdx/search/cdx*";
const HEADER = ["timestamp", "statuscode", "original"];
const rows = (...ts: string[]) => [HEADER, ...ts.map((t) => [t, "200", "https://a.example/"])];

beforeEach(() => __clearArchiveCaches());

describe("listCaptures", () => {
  it("sends one monthly CDX query to web.archive.org only", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const t = mockTransport({ [CDX]: Response.json(rows("20160101000000")) }, calls);
    await listCaptures("https://a.example/", { transport: t, resolver: mockResolver() });
    expect(calls).toHaveLength(1);
    const u = new URL(calls[0].url);
    expect(u.host).toBe("web.archive.org");
    expect(u.pathname).toBe("/cdx/search/cdx");
    expect(u.searchParams.get("collapse")).toBe("timestamp:6");
    expect(u.searchParams.get("limit")).toBe("-240");
    expect(u.searchParams.get("filter")).toBe("statuscode:200");
    expect(u.searchParams.get("output")).toBe("json");
    expect(u.searchParams.get("url")).toBe("https://a.example/");
  });

  it("parses rows in the order given", async () => {
    const t = mockTransport({ [CDX]: Response.json(rows("20170101000000", "20160101000000", "20180101000000")) });
    const got = await listCaptures("https://a.example/", { transport: t, resolver: mockResolver() });
    expect(got.map((s) => s.timestamp)).toEqual(["20170101000000", "20160101000000", "20180101000000"]);
    expect(got[0].url).toContain("web.archive.org/web/20170101000000");
  });

  it("serves a second call from the cache", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const t = mockTransport({ [CDX]: Response.json(rows("20160101000000")) }, calls);
    const deps = { transport: t, resolver: mockResolver() };
    await listCaptures("https://a.example/", deps);
    await listCaptures("https://a.example/", deps);
    expect(calls).toHaveLength(1);
  });

  it("does not share a cache key with findSnapshot", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const t = mockTransport({ [CDX]: Response.json(rows("20160101000000")) }, calls);
    const deps = { transport: t, resolver: mockResolver() };
    await listCaptures("https://a.example/", deps);
    await findSnapshot("https://a.example/", null, deps);
    await findSnapshot("https://a.example/", new Date("2016-06-01T00:00:00Z"), deps);
    expect(calls).toHaveLength(3);
  });

  it("rejects on an HTTP error and never calls the availability API", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const t = mockTransport({ [CDX]: 500, "https://archive.org/wayback/available*": Response.json({}) }, calls);
    await expect(listCaptures("https://a.example/", { transport: t, resolver: mockResolver() })).rejects.toThrow("CDX HTTP 500");
    expect(calls.some((c) => c.url.includes("archive.org/wayback/available"))).toBe(false);
  });

  it("gives [] for an empty body", async () => {
    const t = mockTransport({ [CDX]: new Response("") });
    expect(await listCaptures("https://a.example/", { transport: t, resolver: mockResolver() })).toEqual([]);
  });
});

describe("findSnapshot request is unchanged", () => {
  it("still asks for limit=-3 and no collapse", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const t = mockTransport({ [CDX]: Response.json(rows("20160101000000")) }, calls);
    await findSnapshot("https://a.example/", null, { transport: t, resolver: mockResolver() });
    const u = new URL(calls[0].url);
    expect(u.searchParams.get("limit")).toBe("-3");
    expect(u.searchParams.has("collapse")).toBe(false);
  });
});
