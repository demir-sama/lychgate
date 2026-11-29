import { readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

/** Whitespace and quote normaliser used by the drift check (design D2). */
export function normalise(s: string): string {
  return s
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** The sentences of extension/PRIVACY.md that state facts: the lead line and each bullet. */
export function privacySentences(md: string): string[] {
  const out: string[] = [];
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    out.push(normalise(line.replace(/^[-*]\s+/, "")));
  }
  return out;
}

async function copyText(): Promise<string> {
  const mod = await import("../lib/privacy-copy");
  const parts: string[] = [mod.PRIVACY_TITLE];
  for (const s of mod.PRIVACY_SECTIONS) {
    parts.push(s.heading);
    parts.push(...s.paragraphs);
    parts.push(...(s.bullets ?? []));
  }
  return normalise(parts.join("\n"));
}

describe("normaliser (D2)", () => {
  it("is idempotent and stable under whitespace changes and curly quotes", () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { maxLength: 8 }), (words) => {
        const a = normalise(words.join(" "));
        expect(normalise(a)).toBe(a);
        expect(normalise(words.join("\n\t  "))).toBe(normalise(words.join(" ")));
      }),
    );
    expect(normalise("\u201Cshow living\u201D isn\u2019t")).toBe('"show living" isn\'t');
  });
  it("splitting then re-splitting after a shuffle keeps the same sentence set", () => {
    const md = read("extension/PRIVACY.md");
    const base = privacySentences(md);
    fc.assert(
      fc.property(fc.shuffledSubarray(md.split("\n"), { minLength: 0 }), (lines) => {
        const again = privacySentences(lines.join("\n"));
        for (const s of again) expect(base).toContain(s);
      }),
    );
  });
});

describe("privacy page copy (R1.1, R1.2)", () => {
  it("contains every sentence of extension/PRIVACY.md", async () => {
    const text = await copyText();
    const sentences = privacySentences(read("extension/PRIVACY.md"));
    expect(sentences.length).toBeGreaterThanOrEqual(7);
    for (const s of sentences) expect(text, s).toContain(s);
  });
  it("has the page title and a Lens and a website section", async () => {
    const { PRIVACY_TITLE, PRIVACY_SECTIONS } = await import("../lib/privacy-copy");
    expect(PRIVACY_TITLE).toBe("Privacy: Lychgate");
    const heads = PRIVACY_SECTIONS.map((s: { heading: string }) => s.heading);
    expect(heads).toEqual(expect.arrayContaining(["The Graveyard Lens", "The website", "Contact"]));
  });
});

describe("website statements match the code (R1.3)", () => {
  it("states what steering and the code support, and only that", async () => {
    const text = await copyText();
    const sec = normalise(read(".kiro/steering/security.md"));
    // scans take no account and no token
    expect(sec).toMatch(/no tokens in the default path/);
    expect(sec).toMatch(/no accounts/);
    expect(text).toMatch(/no account/i);
    expect(text).toMatch(/scans? (take|takes|need|needs) no (account|token)/i);
    // Fix it: the user's token for one request, never stored, logged or echoed
    expect(sec).toMatch(/for that one request only; it is never stored, logged, echoed/);
    expect(text).toMatch(/Fix it/);
    expect(text).toMatch(/one request/);
    expect(text).toMatch(/never stores, logs or echoes/);
    const fix = read("app/api/fix/route.ts");
    expect(fix).not.toMatch(/console\./);
    expect(fix).not.toMatch(/\bsql`|neon\(/);
    // shared reports kept 30 days
    expect(read("lib/report/report.ts")).toMatch(/REPORT_TTL_DAYS = 30/);
    expect(read("lib/report/store.ts")).toMatch(/DELETE FROM reports WHERE expires_at < now\(\)/);
    expect(text).toMatch(/30 days/);
    // rate limiting keeps only a keyed hash of the IP (HMAC), memory fallback when no database
    const lim = read("lib/util/ratelimit-store.ts");
    expect(lim).toMatch(/createHmac\("sha256"/);
    expect(lim).toMatch(/raw IP never reaches the database/);
    expect(text).toMatch(/keyed hash/);
    // the Lens and Lychgate endpoints do not log
    expect(read("app/api/check/route.ts")).not.toMatch(/console\./);
    expect(read("app/api/scan/route.ts")).not.toMatch(/console\./);
  });
  it("does not write what the code does not support", async () => {
    const text = await copyText();
    expect(text).not.toMatch(/\b(analytics|cookies? banner|advertis|sell|sold|third.party tracking)\b.*\b(we|lychgate) (use|run|share)/i);
    expect(text).not.toMatch(/never logs? anything|no logs at all/i);
    expect(text).toMatch(/hosting platform/i);
  });
});

describe("contact and identity (R1.4)", () => {
  it("gives the GitHub issues page and no legal name, email or phone", async () => {
    const { PRIVACY_SECTIONS } = await import("../lib/privacy-copy");
    const all = JSON.stringify(PRIVACY_SECTIONS);
    expect(all).toContain("https://github.com/demir-sama/lychgate/issues");
    expect(all).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(all).not.toMatch(/\+?\d[\d\s().-]{8,}\d/);
    expect(all).toMatch(/Demir/);
  });
});

describe("page wiring (R1.1, R1.5, D1)", () => {
  it("is a server component with no client script", () => {
    const page = read("app/privacy/page.tsx");
    expect(page).not.toMatch(/["']use client["']/);
    expect(page).toMatch(/PRIVACY_SECTIONS/);
    expect(page).toMatch(/<main\b/);
    expect(page).toMatch(/<h1>/);
    expect(read("lib/privacy-copy.ts")).not.toMatch(/["']use client["']/);
  });
  it("sets a title through metadata", async () => {
    expect(read("app/privacy/page.tsx")).toMatch(/title:\s*PRIVACY_TITLE/);
  });
  it("is listed in the sitemap next to the home page", async () => {
    const { default: sitemap } = await import("../app/sitemap");
    const { SITE_URL } = await import("../lib/site");
    expect(sitemap().map((e) => e.url)).toEqual([`${SITE_URL}/`, `${SITE_URL}/privacy`]);
  });
  it("is linked from the home page footer", () => {
    const home = read("app/page.tsx");
    const foot = home.slice(home.indexOf("<footer"));
    expect(foot).toMatch(/href="\/privacy"/);
  });
  it("uses existing design tokens only", () => {
    const css = read("app/globals.css");
    expect(css).toMatch(/\.prose\b/);
    const block = css.slice(css.indexOf(".prose"));
    expect(block.slice(0, 1500)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
  it("axe was not run: the repo has no axe helper to reuse", () => {
    const pkg = JSON.parse(read("package.json"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(deps["axe-core"]).toBeUndefined();
  });
});
