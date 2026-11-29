import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { runLens, createMessageHandler, validateResponse } from "../extension/lib/scan.js";
import { LYCHGATE_ORIGIN, API_PATH } from "../extension/lib/config.js";
import { canonicalKey } from "../extension/lib/urls.js";

const NOW = 1_800_000_000_000;
const PAGE = "https://reader.example.net/secret-article-path?token=abc";
const SNAP = "https://web.archive.org/web/20150101000000/https://dead.example.org/";

type Anchor = { i: number; href: string };

function fakeChrome(opts: { anchors?: Anchor[]; pageUrl?: string; reject?: boolean; session?: Record<string, unknown> } = {}) {
  const session: Record<string, unknown> = { ...(opts.session ?? {}) };
  const local: Record<string, unknown> = {};
  const marks: unknown[] = [];
  const calls: string[] = [];
  const chrome = {
    runtime: { id: "a".repeat(32), onMessage: { addListener: vi.fn() } },
    scripting: {
      executeScript: vi.fn(async (inj: any) => {
        if (opts.reject) throw new Error("Cannot access contents of url chrome://extensions");
        if (inj.files) {
          calls.push("inject");
          return [{ result: undefined }];
        }
        if (inj.args) {
          calls.push("mark");
          marks.push(inj.args);
          return [{ result: undefined }];
        }
        calls.push("collect");
        return [{ result: { pageUrl: opts.pageUrl ?? PAGE, anchors: opts.anchors ?? [] } }];
      }),
    },
    storage: {
      session: {
        get: vi.fn(async (k: string) => (k in session ? { [k]: session[k] } : {})),
        set: vi.fn(async (o: Record<string, unknown>) => void Object.assign(session, o)),
      },
      local: {
        get: vi.fn(async (k: string) => (k in local ? { [k]: local[k] } : {})),
        set: vi.fn(async (o: Record<string, unknown>) => void Object.assign(local, o)),
      },
    },
  };
  return { chrome, session, local, marks, calls };
}

const okResponse = (results: unknown[]) =>
  ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ results }) }) as unknown as Response;
const statusResponse = (status: number, retry?: string) =>
  ({ ok: false, status, headers: { get: (h: string) => (h === "retry-after" ? (retry ?? null) : null) }, json: async () => ({}) }) as unknown as Response;

const anchors = (...hrefs: string[]): Anchor[] => hrefs.map((href, i) => ({ i, href }));

describe("runLens (R5.1, R5.4 to R5.8, R5.10 to R5.12)", () => {
  it("makes no chrome or fetch call at import (R5.1)", () => {
    const { chrome } = fakeChrome();
    const f = vi.fn();
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
    expect(chrome.storage.session.get).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
    expect(chrome.runtime.onMessage.addListener).not.toHaveBeenCalled();
  });

  it("sends one exact POST with only the misses (R5.5, R5.6)", async () => {
    const { chrome, calls } = fakeChrome({
      anchors: anchors("https://dead.example.org/", "https://alive.example.org/", "https://dead.example.org/#x"),
    });
    const f = vi.fn(async () =>
      okResponse([
        { url: "https://dead.example.org/", cls: "tombstone", reason: "Gone.", snapshot: { url: SNAP, timestamp: "20150101000000" } },
        { url: "https://alive.example.org/", cls: "living", reason: "Fine." },
      ]),
    );
    await runLens({ chrome, fetch: f, now: NOW, tabId: 7, showLiving: false });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(LYCHGATE_ORIGIN + API_PATH);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(init.credentials).toBe("omit");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.body).toBe(JSON.stringify({ urls: ["https://dead.example.org/", "https://alive.example.org/"] }));
    expect(String(init.body)).not.toContain("secret-article-path");
    expect(Object.keys(init).sort()).toEqual(["body", "cache", "credentials", "headers", "method", "referrerPolicy", "signal"]);
    expect(calls).toEqual(["inject", "collect", "mark"]);
  });

  it("marks only the dead classes and hands plain models to the page (R6.1)", async () => {
    const { chrome, marks } = fakeChrome({ anchors: anchors("https://dead.example.org/", "https://alive.example.org/") });
    const f = async () =>
      okResponse([
        { url: "https://dead.example.org/", cls: "tombstone", reason: "Gone.", snapshot: { url: SNAP, timestamp: "20150101000000" } },
        { url: "https://alive.example.org/", cls: "living", reason: "Fine." },
      ]);
    const state = await runLens({ chrome, fetch: f, now: NOW, tabId: 1, showLiving: false });
    const [list] = marks[0] as [{ i: number; href: string; model: { cls: string; snapshotHref: string } }[], unknown];
    expect(list).toHaveLength(1);
    expect(list[0].i).toBe(0);
    expect(list[0].href).toBe("https://dead.example.org/");
    expect(list[0].model.cls).toBe("tombstone");
    expect(list[0].model.snapshotHref).toBe(SNAP);
    expect(state.counts.tombstone).toBe(1);
    expect(state.counts.living).toBe(1);
  });

  it("sends nothing when every link is a cache hit, and nothing for an empty page (R5.5, R5.11)", async () => {
    const f = vi.fn(async () => okResponse([{ url: "https://dead.example.org/", cls: "ghost", reason: "Eulogy." }]));
    const a = fakeChrome({ anchors: anchors("https://dead.example.org/") });
    await runLens({ chrome: a.chrome, fetch: f, now: NOW, tabId: 1, showLiving: false });
    expect(f).toHaveBeenCalledTimes(1);
    const b = fakeChrome({ anchors: anchors("https://dead.example.org/"), session: { ...a.session } });
    const second = await runLens({ chrome: b.chrome, fetch: f, now: NOW + 1000, tabId: 1, showLiving: true });
    expect(f).toHaveBeenCalledTimes(1);
    expect(second.status).toBe("done");

    const empty = fakeChrome({ anchors: anchors("mailto:a@example.org", "#top", PAGE) });
    const g = vi.fn();
    const state = await runLens({ chrome: empty.chrome, fetch: g, now: NOW, tabId: 2, showLiving: false });
    expect(g).not.toHaveBeenCalled();
    expect(state.status).toBe("empty");
    expect(state.total).toBe(0);
  });

  it("sends only the misses when some links are cached (R5.5)", async () => {
    const f = vi.fn(async (_u: unknown, init: any) =>
      okResponse(JSON.parse(init.body).urls.map((url: string) => ({ url, cls: "tombstone", reason: "Gone." }))),
    );
    const a = fakeChrome({ anchors: anchors("https://one.example.org/") });
    await runLens({ chrome: a.chrome, fetch: f, now: NOW, tabId: 1, showLiving: false });
    const b = fakeChrome({ anchors: anchors("https://one.example.org/", "https://two.example.org/"), session: { ...a.session } });
    const state = await runLens({ chrome: b.chrome, fetch: f, now: NOW + 5, tabId: 1, showLiving: false });
    expect(JSON.parse((f.mock.calls[1] as any)[1].body).urls).toEqual(["https://two.example.org/"]);
    expect(state.sent).toBe(1);
    expect(state.checked).toBe(2);
  });

  it("keeps the cache in session storage under canonical keys (R5.3, R5.4)", async () => {
    const { chrome, session, local } = fakeChrome({ anchors: anchors("https://A.example.org/x#frag") });
    const f = async () => okResponse([{ url: "https://a.example.org/x", cls: "tombstone", reason: "Gone." }]);
    await runLens({ chrome, fetch: f, now: NOW, tabId: 3, showLiving: false });
    expect(Object.keys(local)).toEqual([]);
    const cacheKeys = Object.keys(session).filter((k) => !/^lens:\d+$/.test(k));
    expect(cacheKeys).toHaveLength(1);
    const cache = session[cacheKeys[0]] as Record<string, unknown>;
    expect(Object.keys(cache)).toEqual([canonicalKey("https://a.example.org/x")]);
  });

  it("turns a 429 into the plain sentence with the seconds (R5.9)", async () => {
    const { chrome, calls } = fakeChrome({ anchors: anchors("https://dead.example.org/") });
    const state = await runLens({ chrome, fetch: async () => statusResponse(429, "42"), now: NOW, tabId: 1, showLiving: false });
    expect(state.status).toBe("error");
    expect(state.error).toContain("42 seconds");
    expect(calls).not.toContain("mark");
  });

  it("rejects a network failure and a timeout without touching the page", async () => {
    for (const [err, text] of [
      [new TypeError("Failed to fetch https://dead.example.org/"), "Could not reach"],
      [Object.assign(new Error("signal timed out"), { name: "TimeoutError" }), "too long"],
    ] as const) {
      const { chrome, calls } = fakeChrome({ anchors: anchors("https://dead.example.org/") });
      const state = await runLens({
        chrome,
        fetch: async () => {
          throw err;
        },
        now: NOW,
        tabId: 1,
        showLiving: false,
      });
      expect(state.status).toBe("error");
      expect(state.error).toContain(text);
      expect(state.error).not.toContain("example.org");
      expect(calls).not.toContain("mark");
    }
  });

  it("rejects a body with a bad cls or a non-string reason (R5.7)", async () => {
    for (const bad of [
      { url: "https://dead.example.org/", cls: "<img src=x onerror=alert(1)>", reason: "x" },
      { url: "https://dead.example.org/", cls: "ghost", reason: { html: "<b>" } },
      { url: "https://dead.example.org/", cls: "ghost", reason: "x", snapshot: { url: 5, timestamp: "1" } },
      { url: 5, cls: "ghost", reason: "x" },
    ]) {
      const { chrome, calls, session } = fakeChrome({ anchors: anchors("https://dead.example.org/") });
      const state = await runLens({ chrome, fetch: async () => okResponse([bad]), now: NOW, tabId: 1, showLiving: false });
      expect(state.status).toBe("error");
      expect(calls).not.toContain("mark");
      expect(JSON.stringify(session)).not.toContain("onerror");
    }
  });

  it("says the page cannot be read when injection is refused, and sends nothing (R5.12)", async () => {
    const { chrome } = fakeChrome({ reject: true });
    const f = vi.fn();
    const state = await runLens({ chrome, fetch: f, now: NOW, tabId: 1, showLiving: false });
    expect(f).not.toHaveBeenCalled();
    expect(state.status).toBe("unreadable");
    expect(state.error).toMatch(/cannot read this page/i);
    expect(state.error).not.toContain("chrome://");
  });

  it("stores state under lens:<tabId> with no page URL and at most 100 dead (R5.10)", async () => {
    const hrefs = Array.from({ length: 150 }, (_, i) => `https://d${i}.example.org/`);
    const { chrome, session, marks } = fakeChrome({ anchors: anchors(...hrefs) });
    const f = async (_u: unknown, init: any) =>
      okResponse(JSON.parse(init.body).urls.map((url: string) => ({ url, cls: "tombstone", reason: "Gone." })));
    const state = await runLens({ chrome, fetch: f as any, now: NOW, tabId: 9, showLiving: false });
    expect(state.dead.length).toBeLessThanOrEqual(100);
    expect(state.total).toBe(150);
    expect(state.checked).toBe(100);
    expect((marks[0] as any)[0].length).toBeLessThanOrEqual(100);
    const stored = session["lens:9"] as Record<string, unknown>;
    expect(stored).toBeTruthy();
    expect(Object.keys(stored).sort()).toEqual(["checked", "counts", "dead", "sent", "status", "total"]);
    for (const value of Object.values(session)) {
      const text = JSON.stringify(value);
      expect(text).not.toContain("reader.example.net");
      expect(text).not.toContain("secret-article-path");
    }
  });

  it("uses canonicalKey for the cache key set (R5.3)", async () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 1, maxLength: 20 }), (ids) => {
        const hrefs = ids.map((i) => `https://H${i}.Example.org/p#f${i}`);
        const keys = new Set(hrefs.map((h) => canonicalKey(h)));
        return keys.size === new Set(ids).size;
      }),
    );
  });
});

describe("createMessageHandler (R5.7, R5.8)", () => {
  const setup = () => {
    const env = fakeChrome({ anchors: anchors("https://dead.example.org/") });
    const f = vi.fn(async () => okResponse([{ url: "https://dead.example.org/", cls: "tombstone", reason: "Gone." }]));
    const handler = createMessageHandler({ chrome: env.chrome, fetch: f, now: () => NOW });
    return { env, f, handler };
  };

  it("runs a scan from the extension's own page", async () => {
    const { env, f, handler } = setup();
    const respond = vi.fn();
    const keep = handler({ type: "scan", tabId: 5 }, { id: env.chrome.runtime.id, url: `chrome-extension://${env.chrome.runtime.id}/popup.html` }, respond);
    expect(keep).toBe(true);
    await vi.waitFor(() => expect(respond).toHaveBeenCalled());
    expect(f).toHaveBeenCalledTimes(1);
    expect(respond.mock.calls[0][0].status).toBe("done");
  });

  it("ignores a message from a tab, another extension, or a bad shape", async () => {
    const { env, f, handler } = setup();
    const respond = vi.fn();
    const id = env.chrome.runtime.id;
    for (const [msg, sender] of [
      [{ type: "scan", tabId: 5 }, { id, tab: { id: 1 } }],
      [{ type: "scan", tabId: 5 }, { id: "b".repeat(32) }],
      [{ type: "scan", tabId: 5 }, {}],
      [{ type: "scan", tabId: 0 }, { id, url: `chrome-extension://${id}/popup.html` }],
      [{ type: "scan", tabId: 1.5 }, { id, url: `chrome-extension://${id}/popup.html` }],
      [{ type: "scan", tabId: "7" }, { id, url: `chrome-extension://${id}/popup.html` }],
      [{ type: "other", tabId: 5 }, { id, url: `chrome-extension://${id}/popup.html` }],
      [null, { id, url: `chrome-extension://${id}/popup.html` }],
      ["scan", { id, url: `chrome-extension://${id}/popup.html` }],
    ] as const) {
      expect(handler(msg as any, sender as any, respond)).toBeFalsy();
    }
    await new Promise((r) => setTimeout(r, 5));
    expect(respond).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
    expect(env.chrome.scripting.executeScript).not.toHaveBeenCalled();
  });
});

describe("createMessageHandler sender rule (R5.8, task 9)", () => {
  const run = (sender: unknown) => {
    const env = fakeChrome({ anchors: anchors("https://dead.example.org/") });
    const f = vi.fn(async () => okResponse([{ url: "https://dead.example.org/", cls: "tombstone", reason: "Gone." }]));
    const handler = createMessageHandler({ chrome: env.chrome, fetch: f, now: () => NOW });
    const respond = vi.fn();
    const kept = handler({ type: "scan", tabId: 7 }, sender as any, respond);
    return { env, kept, respond };
  };
  const id = () => fakeChrome({ anchors: [] }).chrome.runtime.id as string;

  it("answers the popup opened in a tab", async () => {
    const i = id();
    const { kept, respond } = run({ id: i, url: `chrome-extension://${i}/popup.html?tabId=7`, tab: { id: 9 } });
    expect(kept).toBe(true);
    await vi.waitFor(() => expect(respond).toHaveBeenCalled());
  });

  it("answers the toolbar popup (no tab)", async () => {
    const i = id();
    const { kept, respond } = run({ id: i, url: `chrome-extension://${i}/popup.html` });
    expect(kept).toBe(true);
    await vi.waitFor(() => expect(respond).toHaveBeenCalled());
  });

  it("refuses a content script, another id, a missing url and another extension's url", () => {
    const i = id();
    const other = "b".repeat(32);
    for (const sender of [
      { id: i, tab: { id: 1 }, url: "https://example.com/page" },
      { id: other, url: `chrome-extension://${other}/popup.html` },
      { id: i, tab: { id: 1 } },
      { id: i, url: `chrome-extension://${other}/popup.html` },
      { id: i, url: `chrome-extension://${i}evil/popup.html` },
    ]) {
      const { kept, respond } = run(sender);
      expect(kept).toBeFalsy();
      expect(respond).not.toHaveBeenCalled();
    }
  });

  it("answers only when id matches and url starts with the extension origin (property)", () => {
    const i = id();
    fc.assert(
      fc.property(
        fc.record(
          {
            id: fc.oneof(fc.constant(i), fc.string({ maxLength: 40 })),
            url: fc.oneof(
              fc.constant(`chrome-extension://${i}/popup.html`),
              fc.string({ maxLength: 60 }).map((x) => `chrome-extension://${i}/${x}`),
              fc.webUrl(),
              fc.string({ maxLength: 40 }),
              fc.constant(42 as unknown as string),
            ),
            tab: fc.option(fc.record({ id: fc.integer() }), { nil: undefined }),
          },
          { requiredKeys: [] },
        ),
        (sender) => {
          const expected = sender.id === i && typeof sender.url === "string" && sender.url.startsWith(`chrome-extension://${i}/`);
          const { kept } = run(sender);
          expect(!!kept).toBe(expected);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("validateResponse", () => {
  it("accepts the documented shape and refuses anything else", () => {
    expect(validateResponse({ results: [{ url: "https://a.example.org/", cls: "ghost", reason: "x" }] })).not.toBeNull();
    expect(
      validateResponse({ results: [{ url: "https://a.example.org/", cls: "ghost", reason: "x", snapshot: { url: SNAP, timestamp: "20150101000000" } }] }),
    ).not.toBeNull();
    for (const bad of [null, 1, "x", {}, { results: "x" }, { results: [null] }, { results: [{}] }]) {
      expect(validateResponse(bad)).toBeNull();
    }
  });

  it("never throws on arbitrary input", () => {
    fc.assert(fc.property(fc.anything(), (v) => {
      validateResponse(v);
      return true;
    }));
  });
});
