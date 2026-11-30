// Part A of empty-shell-snapshot task 1: written before the judgement exists. Expected to fail until part B.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  chooseLastAlive,
  judgeCapture,
  LAST_ALIVE_MAX_FETCHES,
  SHELL_MAX_BYTES,
  SHELL_MAX_TEXT,
} from "../lib/archive/last-alive";
import type { Snapshot } from "../lib/archive/wayback";
import { parseHtml } from "../lib/classify/html";
import { detectEpitaph, EPITAPH_MAX_SENTENCE, EPITAPH_MAX_TEXT, EPITAPH_PHRASES } from "../lib/classify/signals";

const FAREWELL = readFileSync(new URL("./fixtures/vine.html", import.meta.url), "utf8");

// ---- generated bodies -------------------------------------------------------------------------

/** About 4.9 KB: a title, an empty mount point, a spinner, bulk inside <script>. No text, no links. */
function loaderShell(n = 4883): string {
  const head = '<!DOCTYPE html><html><head><title>Vine</title></head><body><div id="app" class="loading"></div><script>';
  const tail = "</script></body></html>";
  return head + "x".repeat(Math.max(0, n - head.length - tail.length)) + tail;
}
/** More than SHELL_MAX_BYTES, zero readable text: the bulk is inside <script>. */
function scriptApp(n = SHELL_MAX_BYTES + 5000): string {
  return loaderShell(n);
}
/** 325 characters, a title, a meta refresh with a target, no text and no links. */
function ie6Stub(): string {
  const head =
    '<html><head><title>File has moved</title><meta http-equiv="refresh" content="0;URL=/windows/ie/ie6/default.mspx"></head><body><style>';
  const tail = "</style></body></html>";
  return head + "x".repeat(325 - head.length - tail.length) + tail;
}
/** A page whose readable text is exactly n characters, no link, no refresh. */
function pageWithText(n: number): string {
  return `<html><body><p>${"q".repeat(n)}</p></body></html>`;
}
/** A body of exactly n characters with no text, no link and no refresh. */
function bodyOfLength(n: number): string {
  const head = "<html><body><script>";
  const tail = "</script></body></html>";
  return head + "x".repeat(n - head.length - tail.length) + tail;
}
/** Roughly 1,350 characters of text and links, like a small link-list page. */
function linkPage(): string {
  return `<html><head><title>Lakes</title></head><body><p>${"word ".repeat(270).trim()}</p><a href="/a">a</a><a href="/b">b</a></body></html>`;
}
function ordinary(seed = 0): string {
  const para = `<p>Notes number ${seed} about gardens, bicycles and slow cooking, written for people who like detail.</p>`;
  return `<html><head><title>Ordinary page ${seed}</title></head><body>${para.repeat(40)}</body></html>`;
}
const TINY_FAREWELL =
  "<html><head><title>Vine</title></head><body><p>We have now placed Vine in an archived state.</p></body></html>";

describe("fixtures are what they claim (a wrong fixture must fail loudly)", () => {
  it("loader shell", () => {
    const b = loaderShell();
    const i = parseHtml(b);
    expect(b.length).toBe(4883);
    expect([i.title, i.text, i.links.length, i.metaRefresh]).toEqual(["Vine", "", 0, undefined]);
  });
  it("script app", () => {
    const b = scriptApp();
    const i = parseHtml(b);
    expect(b.length).toBeGreaterThan(SHELL_MAX_BYTES);
    expect([i.text, i.links.length, i.metaRefresh]).toEqual(["", 0, undefined]);
  });
  it("ie6 stub", () => {
    const b = ie6Stub();
    const i = parseHtml(b);
    expect(b.length).toBe(325);
    expect(i.text).toBe("");
    expect(i.links).toHaveLength(0);
    expect(i.metaRefresh).toBe("/windows/ie/ie6/default.mspx");
  });
  it("text, length and link pages", () => {
    for (const n of [199, 200]) {
      const i = parseHtml(pageWithText(n));
      expect([i.text.length, i.links.length, i.metaRefresh]).toEqual([n, 0, undefined]);
    }
    for (const n of [SHELL_MAX_BYTES - 1, SHELL_MAX_BYTES]) {
      const b = bodyOfLength(n);
      const i = parseHtml(b);
      expect(b.length).toBe(n);
      expect([i.text, i.links.length, i.metaRefresh]).toEqual(["", 0, undefined]);
    }
    const l = parseHtml(linkPage());
    expect(l.text.length).toBeGreaterThan(1200);
    expect(l.links.length).toBeGreaterThan(0);
    expect(detectEpitaph(l.title, l.text)).toBeNull();
  });
  it("tiny farewell is an epitaph by detectEpitaph", () => {
    const i = parseHtml(TINY_FAREWELL);
    expect(detectEpitaph(i.title, i.text)).not.toBeNull();
  });
  it("exports the limits", () => {
    expect(SHELL_MAX_TEXT).toBe(200);
    expect(SHELL_MAX_BYTES).toBe(32768);
  });
});

// ---- Fixture F: judgeCapture --------------------------------------------------------------------

describe("Fixture F: judgeCapture (R1, R3.3)", () => {
  it.each([
    ["ie6 redirect stub", ie6Stub(), "alive"],
    ["page with links and 1,350 characters", linkPage(), "alive"],
    ["200 characters of text", pageWithText(SHELL_MAX_TEXT), "alive"],
    ["199 characters of text", pageWithText(SHELL_MAX_TEXT - 1), "shell"],
    ["exactly SHELL_MAX_BYTES characters", bodyOfLength(SHELL_MAX_BYTES), "alive"],
    ["SHELL_MAX_BYTES - 1 characters", bodyOfLength(SHELL_MAX_BYTES - 1), "shell"],
    ["a loader shell with one anchor", loaderShell().replace("</body>", '<a href="/x">x</a></body>'), "alive"],
    ["the loader shell", loaderShell(), "shell"],
    ["a script-rendered app", scriptApp(), "alive"],
    ["empty string", "", "shell"],
    ["an ordinary page", ordinary(), "alive"],
    ["a tiny farewell page is an epitaph before it is a shell", TINY_FAREWELL, "epitaph"],
    ["the real farewell fixture", FAREWELL, "epitaph"],
  ] as Array<[string, string, string]>)("%s", (_name, body, want) => {
    expect(judgeCapture(body)).toBe(want);
  });
  it.each([[null], [undefined], [42], [{}], [["<html>"]], [true]])("non-string %j is alive", (v) => {
    expect(judgeCapture(v)).toBe("alive");
  });
  it("a refresh without a target does not count as a redirect", () => {
    const b = '<html><head><meta http-equiv="refresh" content="30"></head><body></body></html>';
    expect(parseHtml(b).metaRefresh).toBeUndefined();
    expect(judgeCapture(b)).toBe("shell");
  });
});

// ---- chooser fixtures ---------------------------------------------------------------------------

type Kind = "alive" | "epitaph" | "shell" | "app" | "null" | "throw" | "reject";
const bodyFor = (k: Kind, seed = 0): string | null => {
  if (k === "alive") return ordinary(seed);
  if (k === "epitaph") return FAREWELL;
  if (k === "shell") return loaderShell();
  if (k === "app") return scriptApp();
  return null;
};
const snap = (timestamp: string, status = "200"): Snapshot => ({
  timestamp,
  status,
  original: "https://example.test/",
  url: `https://web.archive.org/web/${timestamp}/https://example.test/`,
});
const ts = (i: number) => `${2000 + Math.floor(i / 12)}${String(i % 12 + 1).padStart(2, "0")}15120000`;
const rowsOf = (n: number) => Array.from({ length: n }, (_, i) => snap(ts(i)));

function reader(kindOf: (t: string) => Kind) {
  const calls: string[] = [];
  return {
    calls,
    readBody: (s: Snapshot): Promise<string | null> => {
      calls.push(s.timestamp);
      const k = kindOf(s.timestamp);
      if (k === "throw") throw new Error("boom");
      if (k === "reject") return Promise.reject(new Error("no"));
      return Promise.resolve(bodyFor(k, Number(s.timestamp.slice(0, 6))));
    },
  };
}

describe("Fixture D (R3.1)", () => {
  it("the newest non-epitaph capture is a 4.9 KB loader and an older one is a script app: the older wins", async () => {
    const rows = [snap("20160101000000"), snap("20170201004154"), snap("20180430154224")];
    const r = reader((t) => (t === "20180430154224" ? "shell" : "app"));
    const out = await chooseLastAlive({ rows, citeDate: new Date("2012-06-01"), readBody: r.readBody });
    expect(out).toEqual({ snapshot: rows[1], beforeCite: false });
  });
  it("vine-shaped monthly list gives 20170201004154 within the read cap", async () => {
    const rows: Snapshot[] = [];
    for (let y = 2016; y <= 2019; y++) for (let m = 1; m <= 12; m++) rows.push(snap(`${y}${String(m).padStart(2, "0")}15120000`));
    rows.splice(rows.findIndex((x) => x.timestamp === "20170215120000"), 1, snap("20170201004154"));
    rows.sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
    // the first row of 2017-02 is the real one; 2017-03 onwards the loader
    const dedup = rows.filter((x) => x.timestamp !== "20170315120000");
    dedup.push(snap("20170301002945"));
    dedup.sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
    const r = reader((t) => (t <= "20170201004154" ? "app" : "shell"));
    const out = await chooseLastAlive({ rows: dedup, citeDate: new Date("2012-06-01"), readBody: r.readBody });
    expect(out).toEqual({ snapshot: snap("20170201004154"), beforeCite: false });
    expect(r.calls.length).toBeLessThanOrEqual(LAST_ALIVE_MAX_FETCHES);
    expect(new Set(r.calls).size).toBe(r.calls.length);
  });
});

describe("Fixture E (R3.2)", () => {
  it("every row an epitaph or a shell, mixed, gives none: epitaphs", async () => {
    const rows = rowsOf(9);
    const r = reader((t) => (rows.findIndex((x) => x.timestamp === t) % 2 ? "shell" : "epitaph"));
    expect(await chooseLastAlive({ rows, readBody: r.readBody })).toEqual({ none: "epitaphs" });
  });
  it("every row a shell gives none: epitaphs", async () => {
    const rows = rowsOf(5);
    const r = reader(() => "shell");
    expect(await chooseLastAlive({ rows, readBody: r.readBody })).toEqual({ none: "epitaphs" });
  });
});

describe("Fixture G (R3.4)", () => {
  it("a before-cite shell and a before-cite real page: the real page, beforeCite true", async () => {
    const rows = [snap("20110101000000"), snap("20120101000000"), snap("20120520000000"), snap("20160101000000")];
    const r = reader((t) => (t === "20120520000000" ? "shell" : t === "20160101000000" ? "app" : "alive"));
    const out = await chooseLastAlive({ rows, citeDate: new Date("2012-06-01"), readBody: r.readBody });
    expect(out).toEqual({ snapshot: rows[1], beforeCite: true });
    expect(r.calls.every((t) => t <= "20120601000000")).toBe(true);
  });
  it("the only before-cite capture is a shell: none: epitaphs, no after-cite read", async () => {
    const rows = [snap("20120101000000"), snap("20160101000000"), snap("20170101000000")];
    const r = reader((t) => (t === "20120101000000" ? "shell" : "alive"));
    const out = await chooseLastAlive({ rows, citeDate: new Date("2012-06-01"), readBody: r.readBody });
    expect(out).toEqual({ none: "epitaphs" });
    expect(r.calls.every((t) => t <= "20120601000000")).toBe(true);
  });
});

describe("read cap with shells (R2.5)", () => {
  it("a spent cap gives empty and never a shell", async () => {
    const rows = rowsOf(50);
    const dead = (t: string) => rows.findIndex((x) => x.timestamp === t) >= 10;
    const r = reader((t) => (dead(t) ? "shell" : "alive"));
    const out = await chooseLastAlive({ rows, readBody: r.readBody, maxFetches: 2 });
    expect(r.calls.length).toBeLessThanOrEqual(2);
    expect(out).toEqual({ none: "empty" });
  });
});

// ---- properties ---------------------------------------------------------------------------------

describe("properties (R4)", () => {
  it("contiguous dead suffix of epitaphs and shells equals the read-everything oracle", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 240 }),
        fc.nat(),
        fc.array(fc.constantFrom<Kind>("epitaph", "shell"), { minLength: 240, maxLength: 240 }),
        async (n, kRaw, kinds) => {
          const k = kRaw % (n + 1);
          const rows = rowsOf(n);
          const idx = (t: string) => rows.findIndex((x) => x.timestamp === t);
          const r = reader((t) => (idx(t) >= k ? kinds[idx(t)] : "alive"));
          const out = await chooseLastAlive({ rows, readBody: r.readBody });
          if (k === 0) expect(out).toEqual({ none: "epitaphs" });
          else expect(out).toEqual({ snapshot: rows[k - 1], beforeCite: false });
          expect(r.calls.length).toBeLessThanOrEqual(1 + Math.ceil(Math.log2(n)));
          expect(r.calls.length).toBeLessThanOrEqual(LAST_ALIVE_MAX_FETCHES);
          expect(new Set(r.calls).size).toBe(r.calls.length);
        },
      ),
      { numRuns: 100 },
    );
  });
  it("arbitrary kinds: the returned row was read and is not dead; never throws; order does not matter", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom<Kind>("alive", "epitaph", "shell", "null", "throw", "reject"), { maxLength: 60 }),
        fc.integer(),
        async (kinds, seed) => {
          const rows = rowsOf(kinds.length);
          const kindOf = (t: string) => kinds[rows.findIndex((x) => x.timestamp === t)];
          const r = reader(kindOf);
          const out = await chooseLastAlive({ rows, readBody: r.readBody });
          if ("snapshot" in out) {
            expect(r.calls).toContain(out.snapshot.timestamp);
            expect(["epitaph", "shell"]).not.toContain(kindOf(out.snapshot.timestamp));
          }
          const key = (s: Snapshot) => (Number(s.timestamp.slice(0, 8)) * 31 + seed) % 97;
          const shuffled = [...rows].sort((a, b) => key(a) - key(b));
          const r2 = reader(kindOf);
          expect(await chooseLastAlive({ rows: shuffled, readBody: r2.readBody })).toEqual(out);
        },
      ),
      { numRuns: 100 },
    );
  });
  const frag = fc.constantFrom(
    "<p>", "</p>", "<a href=\"/x\">", "</a>", "<script>", "</script>", "<style>", "</style>", "<title>", "</title>",
    '<meta http-equiv="refresh" content="0;URL=/z">', "hello world ", "<div>", "</div>", "<", ">", "&amp;", "x".repeat(300), "\u0000", "é漢字",
  );
  const htmlish = fc.array(frag, { maxLength: 40 }).map((a) => a.join(""));
  it("judgeCapture never throws and answers one of three words, for strings and generated HTML", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 400 }), fc.string({ unit: "binary", maxLength: 200 }), htmlish), (b) => {
        expect(["epitaph", "shell", "alive"]).toContain(judgeCapture(b));
      }),
      { numRuns: 300 },
    );
  });
  it("never 'shell' when text >= SHELL_MAX_TEXT, or a link, or a refresh, or length >= SHELL_MAX_BYTES", () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.string({ maxLength: 400 }), htmlish),
        fc.integer({ min: 0, max: SHELL_MAX_BYTES + 100 }),
        (b, pad) => {
          const body = b + `<script>${"x".repeat(pad)}</script>`;
          const info = parseHtml(body);
          if (info.text.length >= SHELL_MAX_TEXT || info.links.length > 0 || info.metaRefresh !== undefined || body.length >= SHELL_MAX_BYTES) {
            expect(judgeCapture(body)).not.toBe("shell");
          }
        },
      ),
      { numRuns: 200 },
    );
  });
  it("a small, silent, link-free, redirect-free page that is not an epitaph is a shell", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: SHELL_MAX_TEXT - 1 }), fc.integer({ min: 0, max: 20000 }), (t, pad) => {
        const body = `<html><body><p>${"q".repeat(t)}</p><script>${"x".repeat(pad)}</script></body></html>`;
        expect(judgeCapture(body)).toBe("shell");
      }),
      { numRuns: 100 },
    );
  });
});

// ---- static checks ------------------------------------------------------------------------------

describe("static checks (R6.2, R7.2, R7.3)", () => {
  const signals = readFileSync(new URL("../lib/classify/signals.ts", import.meta.url), "utf8");
  const src = readFileSync(new URL("../lib/archive/last-alive.ts", import.meta.url), "utf8");
  it("the epitaph thresholds and seven phrases are unchanged", () => {
    expect(EPITAPH_MAX_TEXT).toBe(1200);
    expect(EPITAPH_MAX_SENTENCE).toBe(300);
    expect(EPITAPH_PHRASES).toHaveLength(7);
  });
  it("signals.ts names neither shell constant", () => {
    expect(signals).not.toMatch(/SHELL_MAX_TEXT|SHELL_MAX_BYTES/);
  });
  it("last-alive.ts imports no fetch module and names no host", () => {
    const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    expect(imports.filter((i) => /fetch\//.test(i))).toEqual([]);
    expect(src).not.toMatch(/vine|https?:\/\/|\.co\b|\.com\b/i);
  });
  it("judgeCapture contains no regular-expression literal and no RegExp", () => {
    const start = src.indexOf("export function judgeCapture");
    expect(start).toBeGreaterThanOrEqual(0);
    const end = src.indexOf("\n}\n", start);
    const body = src
      .slice(start, end < 0 ? undefined : end)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|\s)\/\/.*$/gm, "");
    expect(body).not.toMatch(/new RegExp|RegExp\(/);
    expect(body).not.toMatch(/[=(,:;!&|?]\s*\/[^/*\n][^/\n]*\/[gimsuy]*/);
  });
});
