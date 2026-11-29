import { readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { pickSiteUrl } from "../lib/site";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

type Manifest = { name: string; description: string; permissions: string[]; host_permissions: string[] };

const HEADINGS = [
  "Name",
  "Summary",
  "Category",
  "Language",
  "Detailed description",
  "Single purpose statement",
  "Permission justifications",
  "Remote code answer",
  "Data usage disclosure",
  "Privacy policy URL",
  "Support URL",
  "Screenshot captions",
  "Promo tile notes",
];

/** Split on `## Title` lines (D4). Titles are matched exactly. */
export function sections(md: string): Map<string, string> {
  const out = new Map<string, string>();
  let title: string | null = null;
  let buf: string[] = [];
  for (const line of md.split(/\r?\n/)) {
    const m = /^## (.+?)\s*$/.exec(line);
    if (m) {
      if (title !== null) out.set(title, buf.join("\n").trim());
      title = m[1];
      buf = [];
    } else if (title !== null) buf.push(line);
  }
  if (title !== null) out.set(title, buf.join("\n").trim());
  return out;
}

/** Lines of the form "- `entry`: text" give entry -> text. */
export function justifications(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of body.split(/\r?\n/)) {
    const m = /^- `([^`]+)`:\s*(.+)$/.exec(line.trim());
    if (m) out.set(m[1], m[2]);
  }
  return out;
}

/** Every problem the listing has against a manifest. Empty means it passes. */
export function listingProblems(md: string, manifest: Manifest): string[] {
  const problems: string[] = [];
  const s = sections(md);
  for (const h of HEADINGS) if (!s.has(h)) problems.push(`missing heading: ${h}`);
  if (problems.length) return problems;
  if (s.get("Name") !== manifest.name) problems.push("name differs from manifest");
  if (manifest.name.length > 75) problems.push("name over 75");
  if (s.get("Summary") !== manifest.description) problems.push("summary differs from manifest");
  if (manifest.description.length > 132) problems.push("summary over 132");
  const detail = s.get("Detailed description")!;
  if (detail.length < 400 || detail.length > 4000) problems.push(`description length ${detail.length}`);
  const j = justifications(s.get("Permission justifications")!);
  for (const p of [...manifest.permissions, ...manifest.host_permissions]) {
    if (!j.get(p)) problems.push(`no justification for ${p}`);
  }
  return problems;
}

const manifest = JSON.parse(read("extension/manifest.json")) as Manifest;
const listing = read("extension/store-listing.md");
const sec = sections(listing);

describe("store listing (R2.1)", () => {
  it("passes against the real manifest", () => {
    expect(listingProblems(listing, manifest)).toEqual([]);
  });
  it("has every fixed heading, found by exact title, in order", () => {
    const titles = [...sec.keys()];
    expect(titles.filter((t) => HEADINGS.includes(t))).toEqual(HEADINGS);
  });
  it("name and summary equal the manifest and respect the limits", () => {
    expect(sec.get("Name")).toBe(manifest.name);
    expect(sec.get("Summary")).toBe(manifest.description);
    expect(manifest.name.length).toBeLessThanOrEqual(75);
    expect(manifest.description.length).toBeLessThanOrEqual(132);
  });
  it("detailed description is 400 to 4000 characters of plain text", () => {
    const d = sec.get("Detailed description")!;
    expect(d.length).toBeGreaterThanOrEqual(400);
    expect(d.length).toBeLessThanOrEqual(4000);
    expect(d).not.toMatch(/[<>#*`]/);
  });
  it("answers the remote code question with no", () => {
    expect(sec.get("Remote code answer")).toMatch(/^No, no remote code/);
  });
  it("says Edge uses the same zip as Chrome", () => {
    expect(listing).toMatch(/Edge[^\n]*same zip/i);
  });
  it("declares website content as hyperlinks only, with three true certifications", () => {
    const d = sec.get("Data usage disclosure")!;
    expect(d).toMatch(/website content/i);
    expect(d).toMatch(/hyperlinks only/i);
    expect((d.match(/^- Certified:/gm) ?? []).length).toBe(3);
  });
  it("gives five screenshot captions", () => {
    const lines = sec.get("Screenshot captions")!.split("\n").filter((l) => /^\d+\.\s+\S/.test(l.trim()));
    expect(lines).toHaveLength(5);
    for (const l of lines) expect(l.replace(/^\d+\.\s+/, "").length).toBeLessThanOrEqual(200);
  });
});

describe("permission justifications (R2.2)", () => {
  it("has one non-empty row per permission and host permission", () => {
    const j = justifications(sec.get("Permission justifications")!);
    for (const p of [...manifest.permissions, ...manifest.host_permissions]) {
      expect(j.get(p), p).toBeTruthy();
    }
  });
  it("fails when a permission is added to a manifest copy without a row", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-zA-Z]{3,12}$/), (extra) => {
        fc.pre(!manifest.permissions.includes(extra));
        const copy = { ...manifest, permissions: [...manifest.permissions, extra] };
        expect(listingProblems(listing, copy)).toContain(`no justification for ${extra}`);
      }),
    );
  });
  it("fails when a host permission is added to a manifest copy without a row", () => {
    const copy = { ...manifest, host_permissions: [...manifest.host_permissions, "https://example.org/*"] };
    expect(listingProblems(listing, copy)).toContain("no justification for https://example.org/*");
  });
  it("fails when the name or the summary drifts from the manifest", () => {
    expect(listingProblems(listing, { ...manifest, name: manifest.name + "!" })).toContain("name differs from manifest");
    expect(listingProblems(listing, { ...manifest, description: manifest.description + "!" })).toContain(
      "summary differs from manifest",
    );
  });
  it("fails when a heading is missing", () => {
    expect(listingProblems(listing.replace("## Support URL", "## Help"), manifest)).toContain(
      "missing heading: Support URL",
    );
  });
});

describe("credit, legal name and claims (R2.3)", () => {
  it("credits Demir and demir-sama, and has no email or phone number", () => {
    expect(listing).toMatch(/Demir/);
    expect(listing).toMatch(/demir-sama/);
    expect(listing).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(listing).not.toMatch(/\+?\d[\d\s().-]{8,}\d/);
  });
  it("promises nothing about stars, installs, speed or coverage", () => {
    const flat = listing.replace(/https?:\/\/\S+/g, "");
    expect(flat).not.toMatch(/\b(stars?|installs?|downloads?|fastest|instant(ly)?|blazing|best|#1|100%|all dead links|every dead link)\b/i);
    expect(flat).not.toMatch(/\d\s?%/);
  });
});

describe("URLs (R2.1)", () => {
  it("privacy URL is the /privacy page on the default site address", () => {
    const expected = `${pickSiteUrl(undefined)}/privacy`;
    expect(sec.get("Privacy policy URL")).toBe(expected);
  });
  it("support URL is the GitHub issues page", () => {
    expect(sec.get("Support URL")).toBe("https://github.com/demir-sama/lychgate/issues");
  });
  it("the privacy page exists in the app", () => {
    expect(read("app/privacy/page.tsx")).toContain("PRIVACY");
  });
});
