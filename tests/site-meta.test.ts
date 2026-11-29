// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => {
  const f = () => ({ variable: "v", className: "c" });
  return { Fraunces: f, IBM_Plex_Mono: f, IBM_Plex_Sans: f };
});

const root = path.resolve(__dirname, "..");
const DEFAULT = "https://lychgate-taupe.vercel.app";

async function siteWith(value: string | undefined) {
  vi.resetModules();
  if (value === undefined) vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined as unknown as string);
  else vi.stubEnv("NEXT_PUBLIC_SITE_URL", value);
  return (await import("../lib/site")).SITE_URL;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("SITE_URL (R2.1, R2.8)", () => {
  it("defaults to the project address", async () => {
    expect(await siteWith(undefined)).toBe(DEFAULT);
    expect(await siteWith("")).toBe(DEFAULT);
  });
  it("takes a valid override and drops the trailing slash", async () => {
    expect(await siteWith("https://example.org/")).toBe("https://example.org");
    expect(await siteWith("http://localhost:3000")).toBe("http://localhost:3000");
  });
  it("ignores garbage and non-http schemes", async () => {
    expect(await siteWith("not a url")).toBe(DEFAULT);
    expect(await siteWith("ftp://example.org")).toBe(DEFAULT);
    expect(await siteWith("javascript:alert(1)")).toBe(DEFAULT);
  });
  it("never throws, is always http(s) and never ends in a slash", async () => {
    const { pickSiteUrl } = await import("../lib/site");
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.webUrl(), fc.constant(undefined)), (v) => {
        const out = pickSiteUrl(v);
        expect(() => new URL(out)).not.toThrow();
        expect(/^https?:$/.test(new URL(out).protocol)).toBe(true);
        expect(out.endsWith("/")).toBe(false);
      }),
    );
  });
  it("reads no other environment variable", () => {
    const src = fs.readFileSync(path.join(root, "lib/site.ts"), "utf8");
    const names = [...src.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => m[1]);
    expect(new Set(names)).toEqual(new Set(["NEXT_PUBLIC_SITE_URL"]));
  });
  it("is the only product file that names the default address (D4)", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(tsx?|css|json)$/.test(e.name) && fs.readFileSync(p, "utf8").includes("lychgate-taupe")) hits.push(path.relative(root, p));
      }
    };
    for (const d of ["app", "components", "lib"]) walk(path.join(root, d));
    expect(hits).toEqual(["lib/site.ts"]);
  });
});

describe("layout metadata (R2.2)", () => {
  it("sets metadataBase, openGraph, twitter and the ico icon", async () => {
    const { metadata } = await import("../app/layout");
    const { SITE_URL } = await import("../lib/site");
    expect(String(metadata.metadataBase)).toBe(new URL(SITE_URL).toString());
    expect(metadata.openGraph).toMatchObject({ type: "website", siteName: "Lychgate", title: metadata.title, description: metadata.description, url: SITE_URL });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
    expect(JSON.stringify(metadata.icons)).toContain("/favicon.ico");
  });
});

describe("robots and sitemap (R2.5, R2.6)", () => {
  it("allows /, disallows /r/ and /api/, names the sitemap", async () => {
    const { default: robots } = await import("../app/robots");
    const { SITE_URL } = await import("../lib/site");
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.allow).toBe("/");
    expect(rule.disallow).toEqual(["/r/", "/api/", "/mirror/"]);
    expect(r.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
  });
  it("lists the home page and the privacy page", async () => {
    const { default: sitemap } = await import("../app/sitemap");
    const { SITE_URL } = await import("../lib/site");
    const s = sitemap();
    expect(s.map((e) => e.url)).toEqual([`${SITE_URL}/`, `${SITE_URL}/privacy`]);
  });
});

describe("global headers skip /mirror/ (resurrection R6.12)", () => {
  it("matches /, /r/x and /api/scan with the unchanged CSP, and not /mirror/…", async () => {
    // @ts-expect-error Next ships this copy without type declarations
    const { pathToRegexp } = (await import("next/dist/compiled/path-to-regexp")) as { pathToRegexp: (s: string) => RegExp };
    const config = (await import("../next.config")).default;
    const rules = await config.headers!();
    expect(rules).toHaveLength(1);
    const re = pathToRegexp(rules[0].source);
    for (const p of ["/", "/r/x", "/api/scan", "/api/mirror", "/mirrors", "/favicon.ico"]) expect(re.test(p), p).toBe(true);
    for (const p of [`/mirror/20120601123456/https%3A%2F%2Fa.test%2F`, "/mirror/x"]) expect(re.test(p), p).toBe(false);
    const csp = rules[0].headers.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src https://web.archive.org; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
  });
});

describe("favicon (R2.4, task 10)", () => {
  it("has no binary app/favicon.ico file, only a route handler", () => {
    const p = path.join(root, "app/favicon.ico");
    expect(fs.existsSync(p)).toBe(false);
    expect(fs.existsSync(path.join(root, "app/favicon-ico/route.ts"))).toBe(true);
    const cfg = fs.readFileSync(path.join(root, "next.config.ts"), "utf8");
    expect(cfg).toMatch(/source: "\/favicon\.ico", destination: "\/favicon-ico"/);
  });

  it("GET /favicon.ico returns one 32x32 PNG-in-ICO equal to the generator output", async () => {
    const { GET } = await import("../app/favicon-ico/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/x-icon");
    expect(res.headers.get("cache-control")).toMatch(/max-age=\d{6,}/);
    const file = Buffer.from(await res.arrayBuffer());
    expect([...file.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
    expect(file.readUInt16LE(4)).toBe(1);
    expect(file[6]).toBe(32);
    expect(file[7]).toBe(32);
    const size = file.readUInt32LE(14);
    expect(file.readUInt32LE(18)).toBe(22);
    expect(file.length).toBe(22 + size);
    expect([...file.subarray(22, 30)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const mod = await import("../scripts/make-favicon.mjs");
    expect(Buffer.compare(mod.makeFavicon(), file)).toBe(0);
  });

  it("lib/favicon-data.ts holds the base64 the generator would write", async () => {
    const mod = await import("../scripts/make-favicon.mjs");
    const { FAVICON_BASE64 } = await import("../lib/favicon-data");
    expect(FAVICON_BASE64).toBe(mod.makeFavicon().toString("base64"));
    expect(fs.readFileSync(path.join(root, "lib/favicon-data.ts"), "utf8")).toContain(FAVICON_BASE64);
  });
});

describe("preview image (R2.3)", () => {
  const palette = new Set(["#090b14", "#171d33", "#ece7dc", "#f5b94a", "#f7f3ea", "#1b1c22", "#7a4a00"]);

  it("scene uses only palette colours, text from the brief, and no network", () => {
    const src = fs.readFileSync(path.join(root, "lib/site-image.tsx"), "utf8");
    const colours = new Set((src.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((c) => c.toLowerCase()));
    expect(colours.size).toBeGreaterThan(0);
    for (const c of colours) expect(palette.has(c)).toBe(true);
    expect(src).toContain("Every dead link, and how it died.");
    expect(src).not.toMatch(/fetch\(|https?:\/\//);
  });

  for (const name of ["opengraph-image", "twitter-image"]) {
    it(`${name} declares literal size, type and alt`, () => {
      const src = fs.readFileSync(path.join(root, `app/${name}.tsx`), "utf8");
      expect(src).toMatch(/export const size = \{ width: 1200, height: 630 \}/);
      expect(src).toMatch(/export const contentType = "image\/png"/);
      expect(src).toMatch(/export const alt = "/);
    });
    it(`${name} renders a 1200x630 PNG`, async () => {
      const mod = name === "opengraph-image" ? await import("../app/opengraph-image") : await import("../app/twitter-image");
      const res: Response = await mod.default();
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const body = Buffer.from(await res.arrayBuffer());
      expect([...body.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      expect(body.readUInt32BE(16)).toBe(1200);
      expect(body.readUInt32BE(20)).toBe(630);
    }, 30000);
  }
});
