import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { PRIVACY_SENTENCE, LYCHGATE_ORIGIN } from "../extension/lib/config.js";

const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

describe("extension/PRIVACY.md (R10.1, R10.3)", () => {
  it("exists and holds the privacy sentence word for word", () => {
    expect(existsSync("extension/PRIVACY.md")).toBe(true);
    expect(flat(read("extension/PRIVACY.md"))).toContain(PRIVACY_SENTENCE);
  });
  it("makes each statement of R10.1", () => {
    const t = flat(read("extension/PRIVACY.md")).toLowerCase();
    for (const s of [
      "after you click",
      "does not send the page address, title, text, cookies or your identity",
      "server fetches the linked pages itself",
      "see lychgate's server and not your browser",
      "does not store the addresses",
      "keyed hash",
      "hmac",
      "10 minutes in session storage",
      "one \"show living\" preference in local storage",
      "no analytics",
      "no remote code",
      "no account",
      "platform's own logs are outside lychgate's code and may exist",
    ]) {
      expect(t, s).toContain(s);
    }
  });
});

describe("each data claim has its code check (R10.2)", () => {
  const scan = read("extension/lib/scan.js");
  const urls = read("extension/lib/urls.js");
  it("request body is the urls key only", () => {
    expect(urls).toMatch(/JSON\.stringify\(\{ urls/);
    expect(scan).toContain("buildRequestBody(plan.misses)");
  });
  it("fetch options: no cookies, no referrer, no cache, one header", () => {
    expect(scan).toContain('credentials: "omit"');
    expect(scan).toContain('referrerPolicy: "no-referrer"');
    expect(scan).toContain('cache: "no-store"');
    expect(scan).toContain('headers: { "content-type": "application/json" }');
  });
  it("storage: session for answers, one local key", () => {
    const all = ["extension/lib/scan.js", "extension/popup.js", "extension/background.js", "extension/content.js"].map(read).join("\n");
    expect(all).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    const localKeys = [...all.matchAll(/storage\.local\.(?:get|set)\(([^)]*)/g)].map((m) => m[1]);
    expect(localKeys.length).toBeGreaterThan(0);
    expect(all).toContain('"lens:showLiving"');
    expect(scan).toContain('"lens:cache"');
  });
  it("permissions are the three the README lists", () => {
    const m = JSON.parse(read("extension/manifest.json"));
    expect(m.permissions).toEqual(["activeTab", "scripting", "storage"]);
    expect(m.host_permissions).toEqual([LYCHGATE_ORIGIN + "/*"]);
  });
});

describe("extension/README.md (R10.4)", () => {
  it("says how to build, load, the shortcut, the permissions and that it is not on the Web Store", () => {
    expect(existsSync("extension/README.md")).toBe(true);
    const t = read("extension/README.md");
    expect(t).toContain("pnpm extension:build");
    expect(t.toLowerCase()).toContain("load unpacked");
    expect(t).toContain("Alt+Shift+L");
    for (const p of ["activeTab", "scripting", "storage"]) expect(t).toContain(p);
    expect(t).toContain("not published to the Chrome Web Store");
  });
});

describe("no remote code or stray addresses in the package (R8.5)", () => {
  const files = [
    "extension/manifest.json",
    "extension/background.js",
    "extension/content.js",
    "extension/popup.html",
    "extension/popup.js",
    "extension/popup.css",
    ...readdirSync("extension/lib").filter((n) => n.endsWith(".js")).map((n) => `extension/lib/${n}`),
  ];
  const ALLOW = new Set<string>([LYCHGATE_ORIGIN]);
  it("uses no eval-like API, string timer, URL import or http: address", () => {
    for (const f of files) {
      const t = read(f);
      expect(t, f).not.toMatch(/\beval\s*\(|new Function|importScripts|\bimport\s*\(\s*["'`]?https?:/);
      expect(t, f).not.toMatch(/set(Timeout|Interval)\s*\(\s*["'`]/);
      expect(t, f).not.toMatch(/<script[^>]+src=["']?https?:/i);
      expect(t, f).not.toMatch(/["'(\s]http:\/\//);
    }
  });
  it("every https:// address is the Lychgate origin, the Wayback pattern or listed", () => {
    for (const f of files) {
      for (const m of read(f).matchAll(/https:\/\/[^\s"'`)\\*]+/g)) {
        const a = m[0].replace(/\/$/, "");
        const ok = ALLOW.has(a) || a === "https://web.archive.org" || a.startsWith("https://web.archive.org/web/");
        expect(ok, `${f}: ${m[0]}`).toBe(true);
      }
    }
  });
});

describe("scripts/qa/extension-smoke.mjs (R11.1 to R11.5)", () => {
  const P = "scripts/qa/extension-smoke.mjs";
  const src = () => read(P);
  it("exists, is not run by the suite, and imports only playwright-core and node built-ins", () => {
    expect(existsSync(P)).toBe(true);
    const specs = [...src().matchAll(/(?:^|\n)\s*import\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g)].map((m) => m[1]!);
    expect(specs).toContain("playwright-core");
    for (const s of specs) expect(s === "playwright-core" || s.startsWith("node:"), s).toBe(true);
    expect(src()).not.toMatch(/\bimport\s*\(/);
    expect(src()).not.toMatch(/\brequire\s*\(/);
  });
  it("has a mock mode, a --live mode, a screenshots folder argument and exit 1 on failure", () => {
    const t = src();
    expect(t).toContain("--live");
    expect(t).toMatch(/screenshot/);
    expect(t).toMatch(/process\.exit\(1\)|process\.exitCode\s*=\s*1/);
    expect(t).toContain("--load-extension");
    expect(t).toContain("--disable-extensions-except");
  });
  it("copies the extension and changes only host_permissions (R11.5)", () => {
    const t = src();
    expect(t).toContain("host_permissions");
    expect(t).toMatch(/cpSync|copyFileSync|mkdtempSync/);
    const writes = [...t.matchAll(/manifest\.[a-zA-Z_]+\s*=/g)].map((m) => m[0].replace(/\s*=$/, ""));
    expect(writes).toEqual(["manifest.host_permissions"]);
  });
  it("contains each assertion of R11.2", () => {
    const t = src();
    for (const [name, re] of [
      ["fixture page of four links", /vine\.co\/[\s\S]*127\.0\.0\.1:9\/private/],
      ["body is exactly the key urls", /Object\.keys\([^)]*\)[^;]*\["urls"\]|keys\.join\(\)\s*===\s*"urls"/],
      ["three addresses", /urls\.length\s*===\s*3/],
      ["no private address in the body", /127\.0\.0\.1:9/],
      ["no page address in the body", /pageUrl|fixtureOrigin/],
      ["Tombstone badge", /Tombstone/],
      ["Ghost badge", /Ghost/],
      ["no badge on living or private", /no badge/i],
      ["Tab focus", /keyboard\.press\(\s*"Tab"/],
      ["accessible name equals aria", /aria/i],
      ["tooltip opens on focus", /expanded/],
      ["Escape closes", /keyboard\.press\(\s*"Escape"/],
      ["href unchanged", /href[\s\S]*unchanged|unchanged[\s\S]*href/i],
    ] as const) {
      expect(t, name).toMatch(re);
    }
  });
  it("is an owner run: the package.json has no script that runs it", () => {
    expect(read("package.json")).not.toContain("extension-smoke");
  });
});

describe("README and docs/TESTING.md entries (R12.4)", () => {
  it("README lists the Lens and says the zip is not on the Chrome Web Store", () => {
    const t = flat(read("README.md"));
    expect(t).toContain("Graveyard Lens");
    expect(t).toContain("not on the Chrome Web Store");
    const status = t.split("## What works today")[1]!.split(/ ## /)[0]!;
    expect(status).toContain("Graveyard Lens");
  });
  it("docs/TESTING.md has the extension steps", () => {
    const t = read("docs/TESTING.md");
    expect(t).toMatch(/^## 12\. The Graveyard Lens\s*$/m);
    const sec = t.split(/^## 12\. The Graveyard Lens\s*$/m)[1]!.split(/^## /m)[0]!;
    for (const s of ["pnpm extension:build", "Load unpacked", "extension-smoke.mjs", "--live", "Alt+Shift+L", "https://vine.co/", "Ghost"]) expect(sec, s).toContain(s);
  });
});

describe("KIRO_USAGE.md, Milestone 6: extension (R12.2, R12.8)", () => {
  const usage = read("KIRO_USAGE.md");
  const sec = usage.split(/^## Milestone 6: extension.*$/m)[1]!.split(/^## /m)[0]!;
  it("has the three statements", () => {
    expect(sec).toMatch(/^### What Kiro wrote\s*$/m);
    expect(sec).toMatch(/^### Reviewed and changed outside Kiro\s*$/m);
    expect(sec).toMatch(/^### Still not built in Kiro\s*$/m);
    expect(sec).toContain("None recorded yet");
    expect(sec).toMatch(/milestones 1 and 2/i);
    expect(sec).toMatch(/demo video/i);
    expect(sec).toMatch(/deploy/i);
  });
  it("says the smoke script is an owner run and DOM behaviour has no unit test", () => {
    expect(sec).toMatch(/smoke script is an owner run/i);
    expect(sec).toMatch(/no unit test/i);
  });
  it("has a line for each of the seven tasks", () => {
    for (let n = 1; n <= 7; n++) expect(sec, `task ${n}`).toMatch(new RegExp("`extension` task " + n + " "));
    expect(sec).toContain("scripts/kiro/run-task.sh extension 7");
  });
  it("names every extension transcript that exists", () => {
    const logs = readdirSync("docs/kiro-runs").filter((n) => /-extension-/.test(n));
    expect(logs.length).toBeGreaterThanOrEqual(8);
    for (const l of logs) expect(sec, l).toContain(`docs/kiro-runs/${l}`);
  });
});

describe("every task of the extension spec is ticked (R12.8)", () => {
  it("has no open box", () => {
    const t = read(".kiro/specs/extension/tasks.md");
    expect(t).not.toMatch(/^- \[ \]/m);
    expect((t.match(/^- \[x\]/gm) ?? []).length).toBe(8);
  });
});
