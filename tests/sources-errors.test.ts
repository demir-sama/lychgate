import { describe, expect, it } from "vitest";
import { collectSite } from "@/lib/scan/sources";
import { html, mockResolver, mockTransport } from "./helpers";

const REFUSAL = "Lychgate won't fetch private or internal addresses, so it never opened that page.";

describe("collectSite errors (R5.1 to R5.3)", () => {
  it("gives the exact refusal for a loopback address", async () => {
    await expect(collectSite("http://127.0.0.1/", {}, { transport: mockTransport({}), resolver: mockResolver() })).rejects.toThrow(REFUSAL);
    await expect(collectSite("http://127.0.0.1/", {}, { transport: mockTransport({}), resolver: mockResolver() })).rejects.toMatchObject({ message: REFUSAL });
  });
  it("names HTTP 404", async () => {
    const t = mockTransport({ "https://gone.example/": 404 });
    const e = await collectSite("https://gone.example/", {}, { transport: t, resolver: mockResolver() }).then(() => new Error("resolved"), (x) => x as Error);
    expect(e.message).toMatch(/^Lychgate couldn't read that page/);
    expect(e.message).toContain("HTTP 404");
    expect(e.message).not.toMatch(/No links/);
  });
  it("names a DNS failure", async () => {
    const e = await collectSite("https://nodns.example/", {}, { transport: mockTransport({}), resolver: mockResolver({ "nodns.example": null }) }).then(() => new Error("resolved"), (x) => x as Error);
    expect(e.message).toMatch(/^Lychgate couldn't read that page/);
    expect(e.message).not.toMatch(/No links/);
  });
  it("names a timeout", async () => {
    const transport = (async () => {
      throw Object.assign(new Error("slow"), { name: "TimeoutError" });
    }) as never;
    const e = await collectSite("https://slow.example/", {}, { transport, resolver: mockResolver() }).then(() => new Error("resolved"), (x) => x as Error);
    expect(e.message).toMatch(/^Lychgate couldn't read that page/);
    expect(e.message).toContain("timed out");
  });
  it("keeps 'No links found' for a readable page without links", async () => {
    const t = mockTransport({ "https://empty.example/": html("<p>no links</p>") });
    await expect(collectSite("https://empty.example/", {}, { transport: t, resolver: mockResolver() })).rejects.toThrow("No links found on that page.");
  });
  it("returns links and a warning when one sitemap page fails", async () => {
    const t = mockTransport({
      "https://s.example/sitemap.xml": new Response("<urlset><url><loc>https://s.example/good</loc></url><url><loc>https://s.example/bad</loc></url></urlset>"),
      "https://s.example/": html(`<a href="https://ext.example/z">z</a>`),
      "https://s.example/good": html(`<a href="https://ext.example/y">y</a>`),
      "https://s.example/bad": 404,
    });
    const c = await collectSite("https://s.example/", { sitemap: true }, { transport: t, resolver: mockResolver() });
    expect(c.targets.length).toBeGreaterThan(0);
    expect(c.warnings.some((w) => w.includes("https://s.example/bad"))).toBe(true);
  });
});
