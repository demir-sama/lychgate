# extension: design

## Where the change sits

```
Chrome page (any http/https)                 Lychgate server (this repo)
──────────────────────────────               ───────────────────────────────────────────
toolbar click / Alt+Shift+L
  └─ popup.html opens (activeTab granted)
       popup.js ─ {type:"scan", tabId} ─▶ background.js (service worker)
                                            lib/scan.js runLens()
                                              executeScript(content.js) ─▶ collect()
                                              ◀─ { pageUrl, anchors }            [R6.3]
                                              filterLinks(hrefs, pageUrl)        [R4]
                                              planRequest(urls, session cache)   [R5.2]
                                              misses ≥ 1 ─ POST /api/check ─────▶ app/api/check/route.ts
                                                {"urls":[…≤100]}      [R4.8]       origin gate (lib/check/cors.ts)   [R2]
                                                no cookies, no referrer            limiter "check" 3/10 min/IP       [R1.4]
                                                                                   size cap, JSON, zod schema        [R1.3]
                                              ◀─ { results:[{url,cls,reason,snapshot?}] }
                                                                                   lib/check/check.ts checkUrls()    [R3]
                                                                                     canonicalUrl dedupe
                                                                                     analyzeTarget + ScanContext (SSRF guard)
                                              mergeCache(…)                      [R5.3]
                                              badgeModel(result) per link        [R6.1]
                                              executeScript ─▶ mark(marks)       [R6.4]
                                              storage.session lens:<tabId>       [R5.10]
       popup.js renders chips, dead list, snapshot links  ◀─ state               [R7]
```

The site's own pages never call `/api/check` (R1.10). `/api/scan` is unchanged.

## Decisions

The brief left these open. Each is decided here so no task has to ask.

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What does a click do, given the popup? | The click (or `_execute_action` shortcut) opens the popup, and opening it starts the scan. There is no `action.onClicked`. | A popup and `onClicked` are exclusive. Both the button and the shortcut grant `activeTab`. The popup is where counts and the list are needed anyway. |
| D2 | Who orchestrates, the popup or the worker? | The worker (`runLens`). The popup sends one message and renders stored state. | A popup closes when focus moves. A worker finishes the request and the marking either way. |
| D3 | How can the content script be tested, and how does it share logic? | `content.js` is a classic script with no import. It does DOM work only. Everything with logic (filtering, cache, badge model, errors) lives in ES modules under `extension/lib/` used by the worker and popup. The worker passes the content script ready-made models. | `executeScript({files})` loads classic scripts, so the content script cannot import. This keeps pure logic testable in vitest. |
| D4 | How does the content script match a result to an anchor? | By index in `querySelectorAll("a[href]")` plus a check that the anchor's `href` property is unchanged. | No URL canonicalisation is needed in the page, and a changed page skips a mark instead of marking the wrong link. |
| D5 | DOM tests without jsdom? | No new dependency, so no DOM library. The content script and popup are covered by static tests (R6.6, R8.5), by pure models, and by the browser smoke script (R11). | Stated openly: the DOM behaviour has no unit test. The smoke script is the test for it, and a person runs it. |
| D6 | No `Origin` header on `POST /api/check`? | Refuse with 403 (R2.4). The brief says the route answers only for `chrome-extension://` origins. | A browser always sends `Origin` on a cross-origin `POST`, and a worker `fetch` from an extension does. Scripts without one are refused. This is a courtesy, not a lock (R2.7). |
| D7 | Pin one extension id? | No. Accept any id shaped `[a-p]{32}`. | The id of an unpacked extension depends on its folder (or a `key` we do not ship). Pinning would break loading from the zip. The limiter and SSRF guard carry the protection. |
| D8 | `/mirror/` does not exist (the `resurrection` spec is written, not built). | `MIRROR_AVAILABLE = false` in `config.js`. `mirrorHref` is built and tested to the path in `resurrection` R6.8, and the popup hides the button until a person flips the constant after that route ships. | The brief says "when it exists". A hidden, tested path is one line to turn on and cannot send anyone to a 404. |
| D9 | Restless and sealed marks? | Not marked in the page. They count in the popup chips. | The brief names four mark classes. A bot-blocked link is not known dead, and the Lens must not cry wolf in someone else's page. |
| D10 | More than 100 eligible links? | Check the first 100 (document order), say "Checked the first 100 of N links on this page." One request per run. | The bucket allows 3 requests per 10 minutes. Several batches would burn it. `total` in R4.5 carries N. |
| D11 | All IP literals skipped, not only private ones. | Skip every IPv4 or IPv6 literal. | A pure, tiny extension needs no range table, and a link to a bare public IP is rare. The server still refuses private ones (R3.2). |
| D12 | The page's own address, why filter it? | A link to the page itself would send the page address (R4.3, R4.8). | The privacy promise is "never the page address". |
| D13 | Zip writer. | Store method, own CRC-32 table, fixed DOS timestamp, sorted names. | No compression keeps the writer under 80 lines and the output reproducible. The extension is a few tens of KB. |
| D14 | Reads of the page URL in the worker. | `collect()` returns `location.href`. The worker uses it for R4.3 only and never stores it (R5.10). | `tabs` is not requested, and the page URL is already visible to the injected script. |
| D15 | Where does the popup get the tab in the smoke script? | Optional `tabId` query parameter (R7.1). The smoke script opens `popup.html?tabId=<n>` in a tab and adds the fixture origin to `host_permissions` in a temporary copy (R11.5). | A script cannot press the toolbar button. The parameter carries no privilege beyond what `activeTab`/host permission already give, and only a positive integer is accepted. |
| D16 | Tasks | The brief's five tasks became seven: its task 3 (all extension files) is split into worker and manifest (task 3) and content script and popup (task 4); documents and static checks are task 6. | One task per Kiro run must stay small enough to finish test-first. |
| D17 | Language of `extension/` | Plain JavaScript ES modules with JSDoc and a sibling `.d.ts` per module, not TypeScript. | No bundler, so what is in the repo is what Chrome runs. `allowJs` stays `false`. |
| D18 | Limit of 100 URLs per request, 3 requests per window | As the brief says. | At most 300 links per 10 minutes per IP through this route, against 6 scans of up to 300 links on `/api/scan`. The new route is tighter per request and carries no stream. |
| D19 | Binary files in a text-only repository transport (task 8). | The icons live as base64 text in `extension/icons-src.json` (a JSON file, not a module), written by `scripts/make-extension-icons.mjs`. `scripts/extension-build.mjs` writes `extension/icons/icon-<n>.png` from it when missing or different, and `tests/setup/extension-assets.ts` (Vitest `globalSetup`) does the same and builds the zip before the suite, so `pnpm test` works in a fresh checkout. The PNGs and `extension/dist/` are git-ignored and untracked; CI builds the zip and uploads it as the artifact `lychgate-lens`. This supersedes the "committed" wording of R8.6 and R9.5 and the committed-zip check of R9.4: the test now compares the zip the build writes with a fresh build. | The repository is published through an API that cannot carry binary files. Found while shipping, not by a test. |

## Owner steps (steering lines the spec cannot change)

1. `.kiro/steering/product.md`: "browser extension" is in the out-of-scope list. Replace it with a line that says the Lychgate Graveyard Lens (a Chrome extension, zip in the repo, not published) is in scope from 29 Nov 2026, and that the Lens sends nothing before a click.
2. `.kiro/steering/structure.md`: add `extension/` (the Lens) and `lib/check/` (the engine behind `/api/check`).
3. Task 2 stops with a clear message if step 1 is not done. Task 1 touches only the server and is allowed before the amendment, because it does not add an extension.

## Server

### `lib/check/cors.ts` (R2)

```ts
export const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
export function extensionOrigin(req: Request): string | null;          // R2.1
export function corsHeaders(origin: string): Record<string, string>;    // allow-origin, vary (R2.3)
export const PREFLIGHT_HEADERS: …                                       // methods, headers, max-age (R2.2)
export function refusal(): Response;                                    // 403, vary: Origin only (R2.4)
```

`Vary: Origin` is on every answer, including the refusal, so a shared cache can never serve one origin's CORS headers to another.

### `app/api/check/route.ts` (R1)

```ts
const limiter = createLimiter({ bucket: "check", limit: 3, windowMs: 10 * 60_000 });

export async function OPTIONS(req: Request) { /* extension origin → 204 with headers, else refusal() */ }
export async function POST(req: Request) {
  const origin = extensionOrigin(req);
  if (!origin) return refusal();
  const h = { ...corsHeaders(origin), "cache-control": "no-store", "x-content-type-options": "nosniff" };
  const rl = await limiter.check(clientIp(req));              // same clientIp() as the other routes
  if (!rl.ok) return Response.json({ error: … }, { status: 429, headers: { ...h, "retry-after": String(rl.retryAfterS) } });
  const raw = await readCapped(req, 262_144);                 // null → 413; Content-Length and bytes read, as /api/fix does
  …JSON.parse → CheckInputSchema.safeParse → checkUrls(urls, { budgetMs: 50_000, signal: req.signal })
  return Response.json({ results }, { headers: h });
}
```

`CheckInputSchema` is `z.strictObject({ urls: z.array(z.string().max(2048).refine(isHttpUrl)).min(1).max(100) })`. Error messages use `path` indices only. The `clientIp` helper is copied the way the other routes do it; extracting a shared helper is a refactor this spec does not ask for.

The 3 per 10 minutes bucket is consumed before the body is read, as in `/api/scan`, so a refused or malformed request still counts. That is deliberate: it keeps a loop of bad requests from costing the server more than a good one.

### `lib/check/check.ts` (R3)

```ts
export type CheckResult = { url: string; cls: LinkClass; reason: string; snapshot?: { url: string; timestamp: string } };

export function toCheckResult(submitted: string, r: LinkResult): CheckResult;      // pure (R3.5)
export async function checkUrls(urls: string[], opts: { deps?; signal?; budgetMs? } = {}): Promise<CheckResult[]> {
  // 1. dedupe by canonicalUrl, keep the first spelling, cut to 100
  // 2. ctx = new ScanContext(opts.deps ?? {}, AbortSignal.any([opts.signal, AbortSignal.timeout(budgetMs)]))
  // 3. Promise.all(targets.map(t => analyzeTarget(t, ctx).catch(→ restless "Internal error.")))
  // 4. map with toCheckResult, order of first appearance
}
```

It reuses `analyzeTarget` instead of `runScan` with a `markdown` input for two reasons. First, the Markdown extractor rewrites addresses (it trims punctuation and splits on whitespace), and the Lens must return the address it was given. Second, `runScan` collects, caps and summarises things this route does not need. `ScanContext` gives the same per-host limits (8 per host), Wayback semaphore (4) and probe budgets as a scan, so 100 links cost what 100 links cost in a scan. If the budget aborts, `analyzeTarget` already returns a restless result whose reason starts "Could not confirm: aborted"; `checkUrls` rewrites that reason to "Did not finish in time." when the signal is aborted (R1.9).

No cite date means no drift comparison and the snapshot is the best surviving one (`pickSnapshot` without a date), which is what a dead link needs.

## The extension

### Layout

```
extension/
  manifest.json
  background.js        registers runtime.onMessage, calls runLens
  content.js           classic script: __lychgateLens { collect, mark, clear }
  popup.html popup.js popup.css
  PRIVACY.md  README.md
  icons/icon-16.png icon-32.png icon-48.png icon-128.png
  lib/
    config.js          LYCHGATE_ORIGIN, API_PATH, MAX_URLS, CACHE_TTL_MS, VERSION, PRIVACY_SENTENCE, MIRROR_AVAILABLE
    urls.js            canonicalKey, filterLinks, buildRequestBody
    cache.js           planRequest, mergeCache
    badge.js           badgeModel, PALETTE, snapshotHrefOf (the contrast formula lives in the test)
    errors.js          describeError
    scan.js            runLens(deps)
    popup-model.js     chipModel, deadList, mirrorHref
    *.d.ts             one per module (D17)
  dist/lychgate-lens-0.1.0.zip   committed
scripts/extension-build.mjs  extension-zip.mjs  make-extension-icons.mjs
scripts/qa/extension-smoke.mjs
```

### Filtering (R4)

`filterLinks` runs, per href: parse with `new URL(href, pageUrl)` inside a try (relative hrefs arrive already resolved because `collect()` returns the `href` property, but the base keeps odd inputs safe), protocol gate, private-host gate (a small table of suffixes, the single-label test, the IP literal test: a host that matches `^\d+(\.\d+){0,3}$` after parsing, or that contains `:`), credentials, port, length, self-link (`canonicalKey` equals the page's), then uniqueness by `canonicalKey`. `skipped` counts each reason for the popup's footnote ("12 links skipped: 8 same page, 3 private, 1 other").

`canonicalKey` copies the rules of `canonicalUrl` (lowercase host by the parser, strip fragment, strip trailing dots on the host, drop a bare `?`) as plain JS. A property test in `tests/extension-urls.test.ts` imports both and checks agreement on generated URLs, so the copy cannot drift from the server.

### Cache and orchestration (R5)

`runLens` steps, with `chrome` and `fetch` injected:

1. `executeScript({ target: { tabId }, files: ["content.js"] })`, then `executeScript({ target: { tabId }, func: () => self.__lychgateLens.collect() })`. A rejection (a `chrome://` page, the Web Store, a PDF viewer) becomes the "Lens cannot read this page" state with no request.
2. `filterLinks`. If no eligible link: state `empty`, no request.
3. Read the cache from `storage.session`, `planRequest`. If there are misses, `POST` them. A non-200 or a throw becomes `describeError`. Answers are checked by a small hand-written validator (`cls` is one of the seven classes, `url` is a string, `reason` a string, `snapshot` shaped or absent) because a bad server answer must not reach the DOM.
4. `mergeCache`, write back, join hits and fresh results by `canonicalKey` in the order of the filtered list.
5. Build `marks` from `badgeModel` and call `mark` through `executeScript({ func: (marks, opts) => self.__lychgateLens.mark(marks, opts), args })`. The `args` are plain JSON.
6. Store the state (R5.10) and answer the popup.

The "show living" toggle calls steps 3 to 6 again; with a warm cache there is no request (R7.5).

### Badge (R6)

Model table (fixed):

| cls | label | glyph | marked |
| --- | --- | --- | --- |
| tombstone | Tombstone | ✝ | yes |
| ghost | Ghost | ◌ | yes |
| zombie | Zombie | ☣ | yes |
| drifted | Drifted | ≈ | yes |
| living | Living | ● | only with "show living" |
| restless, sealed | | | no |

Palette (constants, reused from the site's tokens where they exist): badge background `#090b14`, text `#ece7dc`, inner ring `#ece7dc`, outer ring `#090b14`, focus ring amber `#f5b94a` inside the double ring. The dark text pair is above 15:1. The double ring keeps a 3:1 edge on a white page (dark outer ring) and on a black page (light inner ring). `tests/extension-badge.test.ts` computes the contrast ratios from the constants with a small WCAG formula written in the test.

Shadow DOM shape:

```
<span data-lychgate-lens style="all:initial!important;display:inline!important">   ← host, light DOM, inserted after the link
  #shadow-root (closed)
    <button type="button" aria-label="…" aria-expanded="false">✝ Tombstone</button>
    <div role="tooltip" hidden>reason text <a href="https://web.archive.org/…" target="_blank" rel="noopener noreferrer">Open snapshot</a></div>
```

The host carries only the marker attribute. Everything else is inside the shadow. `adoptedStyleSheets` avoids inline `<style>`, which a strict page CSP can block. The tooltip is positioned with `position: absolute` below the badge and clamped to the viewport by a small width rule (`max-width: min(320px, 90vw)`). No animation, so `prefers-reduced-motion` needs nothing. Under `forced-colors: active` the border uses `CanvasText`.

### Popup (R7)

`popup-model.js` holds the pure parts: `chipModel(counts)` (seven chips in site order), `deadList(dead)` (worst first), `mirrorHref(origin, timestamp, url)`, `truncate(s, n)`. `popup.js` only wires DOM, message and storage, and renders with `textContent` and `createElement`.

The privacy sentence sits in `popup.html` as static text and is also exported as `PRIVACY_SENTENCE`; a test requires the two to be equal and equal to the sentence in `PRIVACY.md`.

### Packaging (R9)

`scripts/extension-zip.mjs` exports `buildZip(files: { name: string; data: Uint8Array }[]): Uint8Array`: local header (`PK\x03\x04`, version 20, flag 0x0800, method 0, DOS time and date fixed at 1980-01-01 00:00, CRC-32, sizes), data, then central directory and end record. `crc32` is a table-driven function in the same file; a test compares it with `zlib.crc32` when Node provides it, and with the known value of `"123456789"` (0xCBF43926) always. The test reads the zip back with a 40-line parser in the test file, so the format is checked independently of the writer.

`scripts/extension-build.mjs` collects the whitelist of R9.3, reads files in sorted order, and writes the zip. `pnpm extension:build` is `node scripts/extension-build.mjs`. `scripts/make-extension-icons.mjs` rasterises the mark at four sizes with a hand-written PNG encoder over `node:zlib`'s `deflateSync`; icons are committed, and the script is not part of the build.

### Browser smoke (R11)

`scripts/qa/extension-smoke.mjs` copies `extension/` to a temp folder, adds the fixture origin to `host_permissions`, starts a tiny `node:http` fixture server on `127.0.0.1:0`, launches Chrome with `--disable-extensions-except` and `--load-extension` through `playwright-core` (`chromium.launchPersistentContext`, `headless: false` or `--headless=new` as the existing `scripts/qa/mobile-390.mjs` finds Chrome), finds the extension id from the service worker URL, opens the fixture page, opens `chrome-extension://<id>/popup.html?tabId=<n>`, and checks. In mock mode `context.route` answers `POST` to the Lychgate origin's `/api/check` and records the body. In live mode it lets the request through.

## Test plan

| Area | File | What it proves |
| --- | --- | --- |
| CORS | `tests/check-cors.test.ts` | matrix: extension origin, page origin, `null`, none, malformed extension origin, for `OPTIONS` and `POST`; headers exact; no credentials header; `Vary: Origin` everywhere; fast-check over random origins: only the pattern passes |
| Route | `tests/check-route.test.ts` | schema limits (0, 1, 100, 101, 2,049 chars, non-URL, extra key), 413 by header and by bytes, malformed JSON, limiter 429 with `retry-after`, refusal before body read, no echo of values, `console` spy empty, one JSON response, 500 static, budget-restless, no `/api/check` in `app/` or `components/` |
| Engine | `tests/check-engine.test.ts` | fake transport and resolver: dedupe and order, first spelling kept, cut to 100, `169.254.169.254` is sealed with no transport call, `cls` equals `analyzeTarget`'s, one failing link does not affect others, `toCheckResult` cap and snapshot rule, no imports of network modules |
| URLs | `tests/extension-urls.test.ts` | each skip rule, same-page and self-link spellings, 100 cap with `total`, order, never throws, `canonicalKey` agrees with `canonicalUrl`, body has only `urls`, page URL absent |
| Cache | `tests/extension-cache.test.ts` | `planRequest` partition and order, TTL edge, `mergeCache` eviction and shape, `describeError` sentences hold no URL |
| Badge | `tests/extension-badge.test.ts` | model table, snapshot href gate (accepts the Wayback pattern, refuses `javascript:`, other hosts), tip cap, palette contrast, 24 px |
| Worker | `tests/extension-scan.test.ts` | `runLens` with fake `chrome` and `fetch`: no call before a message, request options exact (R5.6), only misses sent, no request on all hits or empty page, bad server answer rejected, error states, state holds no page URL, message from a tab or another extension ignored |
| Content and popup | `tests/extension-content.test.ts`, `tests/extension-popup.test.ts` | static: no forbidden API (R6.6, R8.5), no `import` in `content.js`, never assigns `href` to an anchor, closed shadow, `adoptedStyleSheets`; popup models, chip order, dead-list order, truncation, mirror hidden while `MIRROR_AVAILABLE` is false and the path shape when true, privacy sentence equal in three places |
| Manifest | `tests/extension-manifest.test.ts` | exact permissions and host permissions, forbidden keys, CSP, version, icons exist with the right PNG sizes |
| Zip | `tests/extension-zip.test.ts` | CRC known answers, round trip through the test's reader, exact file list, reproducible, committed zip equals fresh build, no secret, no remote script, `.gitignore` exception |
| Docs and smoke | `tests/extension-docs.test.ts` | `PRIVACY.md` statements, README entry, `TESTING.md` section, smoke script has each assertion, `KIRO_USAGE.md` section, scorecard counts, tasks ticked |

## Security notes

- The page, the server's `reason` and the snapshot address are untrusted. They reach the DOM only through `textContent` and only after the `https://web.archive.org/web/` check.
- The Lens holds no secret and calls one fixed origin. No `<all_urls>`, so a compromised page cannot ask the worker to fetch for it: the worker accepts messages only from its own pages (R5.8).
- A malicious page can read the badges' host elements (they are in the light DOM) but not their contents (closed shadow root). It can remove them. That is accepted.
- `/api/check` is a new unauthenticated endpoint that makes the server fetch up to 100 URLs per request. The SSRF guard is the same one `/api/scan` uses, the limiter is persistent (3 per 10 minutes per IP), and a request costs at most what a 100-link scan costs. The extension-origin gate is not a security boundary (R2.7).
- The Lychgate server fetches the linked pages. A page full of links to a third party's slow site makes Lychgate, not the user, the visitor. The per-host limit of 8 in `ScanContext` applies.
- `PRIVACY.md` makes claims only the code backs (R10.2).

## Assumptions

- A1. Chrome 120 or later (`storage.session`, `scripting`, module service workers, constructed stylesheets in shadow roots are all older than this).
- A2. The production origin stays `https://lychgate-taupe.vercel.app`. If it changes, one constant and the manifest change, and the manifest test fails until both agree.
- A3. A suggested shortcut of `Alt+Shift+L` may be taken by another extension. Chrome then leaves it unbound and the toolbar button still works.
- A4. The Playwright smoke script needs a local Chrome (extensions do not load in the headless shell). It is an owner run, like `scripts/qa/mobile-390.mjs`.
- A5. `axe-core` is not installed and may not be added here. Accessibility is covered by the static and palette tests and by the smoke script's role, name, focus and Escape assertions. A full axe pass is left to the owner.
