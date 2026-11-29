import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GraveCard } from "@/components/graveyard/GraveCard";
import { MirrorPanel } from "@/components/graveyard/MirrorPanel";
import { Seance } from "@/components/graveyard/Seance";
import { createMirrorController } from "@/components/graveyard/useMirror";
import { canResurrectCopy, describeMirrorFailure, downloadPlan, mirrorKey, mirrorRequestOf, type MirrorOk } from "@/lib/mirror/client";
import { mirrorFilename } from "@/lib/mirror/render";
import { FixInputSchema } from "@/lib/fix/plan";
import type { LinkClass } from "@/lib/classify/classify";
import type { LinkResult } from "@/lib/scan/types";

const ROOT = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

const ALL: LinkClass[] = ["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"];
const SNAP = { timestamp: "20120601123000", url: "https://web.archive.org/web/20120601123000/https://old.example/a", beforeCite: true };
const result = (over: Partial<LinkResult> = {}): LinkResult => ({
  url: "https://old.example/a",
  cls: "tombstone",
  confidence: 0.9,
  reasons: ["Answers 404"],
  status: 404,
  redirects: [],
  occurrences: [{ doc: "README.md", line: 1 }],
  ms: 5,
  snapshot: SNAP,
  ...over,
});

const OK: MirrorOk = {
  ok: true,
  title: "The Old Post",
  words: 321,
  truncated: false,
  snapshotUrl: SNAP.url,
  snapshotDate: "2012-06-01",
  original: "https://old.example/a",
  path: "/mirror/20120601123000/https%3A%2F%2Fold.example%2Fa",
  html: "<!doctype html><p>hi</p>",
  markdown: "# The Old Post\n",
};

describe("canResurrectCopy (R8.1)", () => {
  it("card: tombstone, ghost, zombie only", () => {
    for (const c of ALL) expect(canResurrectCopy(c, "card"), c).toBe(["tombstone", "ghost", "zombie"].includes(c));
  });
  it("séance: tombstone, ghost, zombie and drifted", () => {
    for (const c of ALL) expect(canResurrectCopy(c, "seance"), c).toBe(["tombstone", "ghost", "zombie", "drifted"].includes(c));
  });
});

describe("mirrorRequestOf (R8.2)", () => {
  it("takes the url and the snapshot timestamp", () => {
    expect(mirrorRequestOf(result())).toEqual({ url: "https://old.example/a", timestamp: "20120601123000" });
  });
  it("is null without a snapshot or with a malformed timestamp", () => {
    expect(mirrorRequestOf(result({ snapshot: undefined }))).toBeNull();
    expect(mirrorRequestOf(result({ snapshot: { ...SNAP, timestamp: "2012" } }))).toBeNull();
  });
  it("never throws and only returns the exact body shape (property)", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (url, ts) => {
        const q = mirrorRequestOf(result({ url, snapshot: { ...SNAP, timestamp: ts } }));
        if (q) {
          expect(Object.keys(q).sort()).toEqual(["timestamp", "url"]);
          expect(q.timestamp).toMatch(/^\d{14}$/);
        }
      }),
    );
  });
});

describe("describeMirrorFailure (R8.4)", () => {
  it("passes the plain message and the snapshot link through", () => {
    const f = describeMirrorFailure({ ok: false, reason: "empty", message: "Nothing readable was left.", snapshotUrl: SNAP.url }, SNAP.url);
    expect(f).toEqual({ message: "Nothing readable was left.", snapshotUrl: SNAP.url, retry: false });
  });
  it("falls back to the grave's snapshot link and allows a retry for server trouble", () => {
    const f = describeMirrorFailure({ ok: false, reason: "timeout", message: "Too slow." }, SNAP.url);
    expect(f.snapshotUrl).toBe(SNAP.url);
    expect(f.retry).toBe(true);
  });
  it("reads { error } answers (403, 413, 429)", () => {
    expect(describeMirrorFailure({ error: "Too many copies. Try again in 9s." }, SNAP.url).message).toBe("Too many copies. Try again in 9s.");
  });
  it("says it exactly for a network failure", () => {
    expect(describeMirrorFailure(null, SNAP.url)).toEqual({ message: "Couldn't reach Lychgate. Try again.", snapshotUrl: SNAP.url, retry: true });
  });
  it("never throws and only returns an archive link or the given one (property)", () => {
    fc.assert(
      fc.property(fc.anything(), (x) => {
        const f = describeMirrorFailure(x, SNAP.url);
        expect(typeof f.message).toBe("string");
        expect(f.message.length).toBeGreaterThan(0);
        expect(f.snapshotUrl === SNAP.url || /^https:\/\/web\.archive\.org\//.test(f.snapshotUrl ?? "")).toBe(true);
      }),
    );
  });
});

describe("downloadPlan (R8.3)", () => {
  it("names and types the two files with mirrorFilename", () => {
    const [md, html] = downloadPlan(OK);
    expect(md).toEqual({ filename: mirrorFilename({ title: OK.title }, "md"), type: "text/markdown;charset=utf-8", text: OK.markdown });
    expect(html).toEqual({ filename: mirrorFilename({ title: OK.title }, "html"), type: "text/html;charset=utf-8", text: OK.html });
    expect(md.filename).toBe("the-old-post.md");
  });
  it("filenames stay safe for any title (property)", () => {
    fc.assert(
      fc.property(fc.string(), (title) => {
        for (const d of downloadPlan({ ...OK, title })) expect(d.filename).toMatch(/^[a-z0-9-]{1,60}\.(md|html)$/);
      }),
    );
  });
});

describe("the controller sends one request per press (R8.2)", () => {
  const okFetch = () => vi.fn(async () => new Response(JSON.stringify(OK), { status: 200 }));
  const press = (c: ReturnType<typeof createMirrorController>, r = result()) => c.request(r);

  it("sends nothing until a press", () => {
    const f = okFetch();
    createMirrorController({ fetch: f, onChange: () => {}, isScanning: () => false });
    expect(f).not.toHaveBeenCalled();
  });

  it("posts the exact body once, and a finished key is not sent again", async () => {
    const f = okFetch();
    const c = createMirrorController({ fetch: f, onChange: () => {}, isScanning: () => false });
    await press(c);
    await press(c);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/mirror");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ url: "https://old.example/a", timestamp: "20120601123000" });
    expect(c.get(mirrorKey({ url: "https://old.example/a", timestamp: "20120601123000" })).state).toBe("done");
  });

  it("does not send a running key twice", async () => {
    let release!: (r: Response) => void;
    const f = vi.fn(() => new Promise<Response>((res) => (release = res)));
    const c = createMirrorController({ fetch: f, onChange: () => {}, isScanning: () => false });
    const a = press(c);
    const b = press(c);
    expect(f).toHaveBeenCalledTimes(1);
    release(new Response(JSON.stringify(OK), { status: 200 }));
    await Promise.all([a, b]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("sends nothing during a scan", async () => {
    const f = okFetch();
    const c = createMirrorController({ fetch: f, onChange: () => {}, isScanning: () => true });
    await press(c);
    expect(f).not.toHaveBeenCalled();
  });

  it("sends nothing for a grave without a snapshot", async () => {
    const f = okFetch();
    const c = createMirrorController({ fetch: f, onChange: () => {}, isScanning: () => false });
    await press(c, result({ snapshot: undefined }));
    expect(f).not.toHaveBeenCalled();
  });

  it("only an error retries; a failure answer and a network failure are errors", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, reason: "empty", message: "Nothing readable was left." }), { status: 422 }))
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce(new Response(JSON.stringify(OK), { status: 200 }));
    const c = createMirrorController({ fetch: f, onChange: () => {}, isScanning: () => false });
    const k = mirrorKey({ url: "https://old.example/a", timestamp: "20120601123000" });
    await press(c);
    expect(c.get(k)).toMatchObject({ state: "error", failure: { message: "Nothing readable was left." } });
    await press(c);
    expect(c.get(k)).toMatchObject({ state: "error", failure: { message: "Couldn't reach Lychgate. Try again." } });
    await press(c);
    expect(c.get(k).state).toBe("done");
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("reset forgets everything", async () => {
    const f = okFetch();
    const c = createMirrorController({ fetch: f, onChange: () => {}, isScanning: () => false });
    await press(c);
    c.reset();
    await press(c);
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("the panel markup (R8.1, R8.3, R8.4, R8.5)", () => {
  const panel = (state: Parameters<typeof MirrorPanel>[0]["state"], over: Partial<Parameters<typeof MirrorPanel>[0]> = {}) =>
    renderToStaticMarkup(createElement(MirrorPanel, { state, snapshotUrl: SNAP.url, scanning: false, onPress: () => {}, ...over }));

  it("idle: a button with the exact label and no status text", () => {
    const out = panel({ state: "idle" });
    expect(out).toContain("Resurrect a readable copy");
    expect(out).not.toContain("Rebuilding");
  });
  it("loading: busy, disabled, role=status line", () => {
    const out = panel({ state: "loading" });
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("disabled");
    expect(out).toContain('role="status"');
    expect(out).toContain("Rebuilding a readable copy…");
  });
  it("disabled while a scan runs", () => {
    expect(panel({ state: "idle" }, { scanning: true })).toContain("disabled");
  });
  it("done: title, date, words, the link and both downloads", () => {
    const out = panel({ state: "done", result: OK });
    expect(out).toContain("The Old Post");
    expect(out).toContain("2012-06-01");
    expect(out).toContain("321 words");
    expect(out).toMatch(/<a [^>]*href="\/mirror\/20120601123000\/https%3A%2F%2Fold\.example%2Fa"[^>]*>Open the readable copy<\/a>/);
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toContain("Download as Markdown");
    expect(out).toContain("Download as HTML");
  });
  it("done: never puts the snapshot HTML in the page", () => {
    const evil = { ...OK, title: "<script>alert(1)</script>", html: "<script>alert(2)</script>" };
    const out = panel({ state: "done", result: evil });
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("alert(2)");
  });
  it("done: only a /mirror/ path is linked", () => {
    const out = panel({ state: "done", result: { ...OK, path: "javascript:alert(1)" } });
    expect(out).not.toContain("javascript:");
  });
  it("error: role=alert with the message, the snapshot link and a retry only when allowed", () => {
    const e = panel({ state: "error", failure: { message: "Couldn't reach Lychgate. Try again.", snapshotUrl: SNAP.url, retry: true } });
    expect(e).toContain('role="alert"');
    expect(e).toContain("Couldn&#x27;t reach Lychgate. Try again.");
    expect(e).toContain(`href="${SNAP.url}"`);
    expect(e).toContain("Resurrect a readable copy");
    const n = panel({ state: "error", failure: { message: "Nothing readable was left.", snapshotUrl: SNAP.url, retry: false } });
    expect(n).toContain('role="alert"');
    expect(n).not.toContain("Resurrect a readable copy");
  });
});

describe("where the panel appears (R8.1, R8.7)", () => {
  const card = (r: LinkResult, extra: object = {}) =>
    renderToStaticMarkup(createElement(GraveCard, { r, canPatch: false, chosen: false, onChoose: () => {}, open: false, onToggle: () => {}, mirror: { state: { state: "idle" }, scanning: false, onPress: () => {} }, ...extra }));
  it("the card shows the button for tombstone, ghost and zombie with a snapshot, no other", () => {
    for (const c of ALL) expect(card(result({ cls: c })).includes("Resurrect a readable copy"), c).toBe(["tombstone", "ghost", "zombie"].includes(c));
    expect(card(result({ snapshot: undefined })).includes("Resurrect a readable copy")).toBe(false);
  });
  it("the card without the mirror prop renders as before", () => {
    const out = renderToStaticMarkup(createElement(GraveCard, { r: result(), canPatch: false, chosen: false, onChoose: () => {}, open: false, onToggle: () => {} }));
    expect(out).not.toContain("Resurrect a readable copy");
  });
  const seance = (r: LinkResult) =>
    renderToStaticMarkup(
      createElement(Seance, {
        r,
        docs: [],
        canPatch: false,
        choice: "keep",
        lookup: { state: "idle" },
        onLookup: () => {},
        onChoice: () => {},
        onClose: () => {},
        mirror: { state: { state: "idle" }, scanning: false, onPress: () => {} },
      }),
    );
  it("the séance shows it for tombstone, ghost, zombie and drifted with a snapshot", () => {
    for (const c of ALL) expect(seance(result({ cls: c })).includes("Resurrect a readable copy"), c).toBe(["tombstone", "ghost", "zombie", "drifted"].includes(c));
    expect(seance(result({ snapshot: undefined })).includes("Resurrect a readable copy")).toBe(false);
  });
});

describe("static checks (R8.5, R8.6, R8.7)", () => {
  const files = ["lib/mirror/client.ts", "components/graveyard/useMirror.ts", "components/graveyard/MirrorPanel.tsx"];
  it("no mirror interface file injects HTML or frames it", () => {
    for (const f of files) {
      const t = read(f);
      expect(t, f).not.toMatch(/dangerouslySetInnerHTML|srcDoc|innerHTML|insertAdjacentHTML|document\.write|<iframe/);
    }
  });
  it("the Seance and GraveCard do not inject mirror HTML either", () => {
    for (const f of ["components/graveyard/Seance.tsx", "components/graveyard/GraveCard.tsx"]) expect(read(f)).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
  it("the object URL is revoked and nothing is stored or logged", () => {
    const t = read("components/graveyard/MirrorPanel.tsx");
    expect(t).toContain("URL.createObjectURL");
    expect(t).toContain("URL.revokeObjectURL");
    for (const f of files) expect(read(f), f).not.toMatch(/localStorage|sessionStorage|document\.cookie|console\./);
  });
  it("the changed CSS adds no colour literal", () => {
    const css = read("app/globals.css");
    const m = css.match(/\/\* mirror panel \*\/([\s\S]*?)\/\* end mirror panel \*\//);
    expect(m, "mirror panel CSS block").not.toBeNull();
    expect(m![1]).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/);
  });
  it("Choice is still three values", () => {
    const t = read("lib/patch/choice.ts");
    expect(t).toMatch(/export type Choice = "snapshot" \| "replacement" \| "keep";/);
  });
  it("FixInputSchema refuses basis \"mirror\" and an extra key", () => {
    const base = { repo: "owner/repo", token: "ghp_" + "a".repeat(36), paths: ["README.md"] };
    const rep = { from: "https://a.example/x", to: "https://web.archive.org/web/20200101000000/https://a.example/x" };
    expect(FixInputSchema.safeParse({ ...base, replacements: [{ ...rep, basis: "mirror" }] }).success).toBe(false);
    expect(FixInputSchema.safeParse({ ...base, replacements: [rep], mirror: true }).success).toBe(false);
    expect(FixInputSchema.safeParse({ ...base, replacements: [{ ...rep, extra: 1 }] }).success).toBe(false);
  });
  it("the interface files are the only ones added under components/graveyard for the mirror", () => {
    const names = readdirSync(path.join(ROOT, "components/graveyard")).filter((n) => /mirror/i.test(n));
    expect(names.sort()).toEqual(["MirrorPanel.tsx", "useMirror.ts"]);
  });
});

afterEach(() => vi.restoreAllMocks());
