# extension (Lychgate Graveyard Lens): requirements (EARS)

Status: written in Kiro CLI on 29 Nov 2026, before any code. Tasks are in `tasks.md`, design and decisions in `design.md`. The source brief is `docs/kiro-briefs/extension-brief.md`.

## Why this spec exists

Dead links are found today only after a person pastes a site, a repo or a list into Lychgate. The Lens brings the same classifier to any page already open in Chrome: one click marks the dead links on that page and shows how each one died, with its Wayback snapshot.

It adds two things: a new server route, `POST /api/check`, and a Chrome Manifest V3 extension in `extension/`, packaged as a committed zip. The zip is not published to the Chrome Web Store.

## Scope and constraints

- Seven classes stay seven: living, tombstone, ghost, drifted, zombie, restless, sealed. The Lens shows four of them as marks (tombstone, ghost, zombie, drifted) and all seven in counts.
- No change to the SSRF guard (`lib/fetch/guard.ts`, `lib/fetch/http.ts`), the classifier (`lib/classify/`), `lib/fix/redact.ts`, or the limiter settings of the existing routes. `/api/scan`, `/api/fix`, `/api/replacement` and `/api/report` keep their same-origin rules.
- No new dependency, in the app or in the extension. The zip is written by code in this repository.
- Only link addresses leave the browser. No analytics, no remote code, no `eval`.
- No test depends on the live network or on a running Chrome. The browser check is a script a person runs (R11).
- Public text credits Demir / demir-sama only.

## Definitions

- **Lens**: the extension, "Lychgate Graveyard Lens".
- **Lychgate origin**: `https://lychgate-taupe.vercel.app`, held in one constant, `LYCHGATE_ORIGIN`, in `extension/lib/config.js`.
- **Extension origin**: an `Origin` header that matches `^chrome-extension://[a-p]{32}$` (the shape of a Chrome extension id).
- **Eligible link**: an `<a href>` on the page that passes every rule of R4.
- **Dead mark class**: tombstone, ghost, zombie or drifted.
- **Result**: `{ url, cls, reason, snapshot? }` as R1.5 defines.

## R1 `POST /api/check`

- R1.1 The system shall provide `app/api/check/route.ts` with `runtime = "nodejs"`, `dynamic = "force-dynamic"` and `maxDuration = 60`, exporting `POST` and `OPTIONS` and no other method.
- R1.2 The route shall handle a request in this order: origin gate (R2), limiter (R1.4), body size cap (R1.3), JSON parse, schema (R1.3), check (R3). A request refused at one step shall not run a later step, and shall not read the body at the origin gate or the limiter.
- R1.3 The route shall refuse a body larger than 262,144 bytes (by `Content-Length` and by bytes read) with 413, answer malformed JSON with 400 "Send JSON.", and validate the body with a strict schema `{ urls }`: an array of 1 to 100 strings, each at most 2,048 characters and parseable as an `http` or `https` URL with a host. An extra key, an empty array, 101 entries or a bad entry shall answer 400 with a message that names the index and never echoes the value.
- R1.4 The route shall use its own limiter bucket `check` of 3 requests per 10 minutes per IP through `createLimiter` (`lib/util/ratelimit-store.ts`), keyed by IP only. A refusal shall answer 429 with `retry-after` (seconds, at least 1) and "Too many checks. Try again in Ns.". The other buckets shall not change.
- R1.5 On success the route shall answer 200 with one JSON object `{ results: Result[] }`, not a stream. There shall be one result per distinct canonical URL (`canonicalUrl` from `lib/util/url.ts`), in the order of first appearance, with `url` exactly as the first spelling was submitted. `cls` shall be one of the seven classes. `reason` shall be the first reason of the scan result, at most 300 characters (longer text cut and ended with "…"). `snapshot` shall be `{ url, timestamp }` only when the scan attached a snapshot whose URL starts with `https://web.archive.org/web/` followed by 4 to 14 digits; otherwise it shall be absent.
- R1.6 Every answer shall carry `cache-control: no-store` and `x-content-type-options: nosniff`.
- R1.7 An unexpected error shall answer 500 with the static message "Couldn't check those links. Try again.". No message from a thrown error shall reach the response.
- R1.8 The route shall not write a submitted URL anywhere (no database, no file, no `console`). Its only write is the limiter's.
- R1.9 The route shall join the client's abort signal with its own 50 second budget. A link not finished when the budget ends shall be a `restless` result with the reason "Did not finish in time.". The response shall still be 200.
- R1.10 The Lychgate site itself shall not call this route: no file under `app/` (other than the route) or `components/` shall contain the string `/api/check`.
- R1.11 The route and `lib/check/` shall not import `@neondatabase/serverless` (the limiter does), `lib/report/` or `lib/fix/`.

## R2 Cross-origin rules (CORS)

- R2.1 The system shall export a pure `extensionOrigin(req: Request): string | null` from `lib/check/cors.ts` that returns the `Origin` header when it is an extension origin and `null` for everything else (a page origin, `"null"`, the empty string, a missing header, `chrome-extension://` with a wrong id shape, an id with a path or a trailing slash).
- R2.2 WHEN an `OPTIONS` request has an extension origin, the route shall answer 204 with `access-control-allow-origin` equal to that exact origin, `access-control-allow-methods: POST, OPTIONS`, `access-control-allow-headers: content-type`, `access-control-max-age: 600` and `vary: Origin`.
- R2.3 WHEN a `POST` request has an extension origin, every answer (200, 400, 413, 429, 500) shall carry `access-control-allow-origin` equal to that origin and `vary: Origin`.
- R2.4 IF an `OPTIONS` or `POST` request has any other `Origin`, or none, THEN the route shall answer 403 with "Only the Lychgate Lens may call this route.", with `vary: Origin` and no `access-control-*` header, before it touches the limiter or reads the body.
- R2.5 The route shall never send `access-control-allow-credentials`, and shall never answer `access-control-allow-origin: *`.
- R2.6 The route shall not call `isSameOrigin` or `isBrowserCrossOrigin`. `lib/util/sameorigin.ts` and every existing route shall be unchanged by this spec.
- R2.7 The origin gate is a browser-side courtesy and not authentication: any script can set an `Origin` header. The limiter (R1.4), the schema (R1.3) and the SSRF guard (R3.2) carry the protection, and `design.md` shall say so.

## R3 The check engine (`lib/check/check.ts`)

- R3.1 The system shall export `checkUrls(urls: string[], opts?: { deps?, signal?, budgetMs? }): Promise<CheckResult[]>` that removes duplicates by `canonicalUrl`, builds one `Target` per distinct URL (no cite date, `citeSource: "none"`, no occurrences) and classifies each with `analyzeTarget` and one shared `ScanContext`. It shall never throw.
- R3.2 Every network call shall go through the existing guarded path (`probeLink` and the archive and domain helpers that `analyzeTarget` already uses). A target that resolves to a private, loopback, link-local or metadata address shall be `sealed`, and no request shall be sent to it. `lib/check/` shall import nothing from `undici`, `node:http`, `node:https` or `node:net`, and shall not call `fetch`.
- R3.3 For the same fake transport and resolver, `checkUrls` shall give each URL the same `cls` that `analyzeTarget` gives it (the engine adds no rule of its own).
- R3.4 An error thrown for one link shall make that link `restless` with the reason "Internal error." and shall not affect the others.
- R3.5 The pure `toCheckResult(url, linkResult)` shall implement the mapping of R1.5 (first reason, cap, snapshot rule), and shall be tested without the network.
- R3.6 The engine shall check at most 100 distinct URLs. A longer input shall be cut to the first 100 distinct URLs.

## R4 Link collection and filtering (`extension/lib/urls.js`)

- R4.1 The system shall export `filterLinks(hrefs: string[], pageUrl: string): { urls: string[]; total: number; skipped: Record<string, number> }` and `canonicalKey(url: string): string | null`, as plain ES modules with no import of `lib/` code.
- R4.2 `filterLinks` shall keep only `http:` and `https:` links. It shall skip `mailto:`, `tel:`, `javascript:`, `data:`, `blob:`, `file:`, `ftp:`, `chrome:`, `chrome-extension:` and every other scheme, and strings that do not parse.
- R4.3 `filterLinks` shall skip a link whose canonical form without the fragment equals the page's (same-page anchors, `#top`, and a link to the page itself, however the fragment, a trailing dot, an uppercase host or a default port is written).
- R4.4 `filterLinks` shall skip links that point at an obviously private target: `localhost` and any `*.localhost`; any name ending in `.local`, `.internal`, `.lan`, `.home.arpa`, `.corp` or `.intranet`; a host with no dot (a single label); any IP literal (IPv4 in any notation the URL parser normalises, and any IPv6); a URL with credentials; a port other than 80, 443, 8080 or 8443; a URL longer than 2,048 characters.
- R4.5 `filterLinks` shall return the eligible links unique by `canonicalKey`, in order of first appearance, at most `MAX_URLS` (100) of them. `total` shall be the number of eligible unique links before the cut, so the popup can say how many were not checked.
- R4.6 `filterLinks` shall never throw, for any array of arbitrary strings and any `pageUrl` string, including an unparsable one (then no link is treated as a self-link).
- R4.7 For any valid `http(s)` URL, `canonicalKey(u)` shall equal `canonicalUrl(u)` from `lib/util/url.ts` with the fragment removed, and shall be idempotent.
- R4.8 The system shall export `buildRequestBody(urls: string[]): string` that returns the JSON text of exactly `{"urls":[...]}`, at most 100 entries, with no other key. For any page URL and any hrefs, the entries of the text built from `filterLinks(hrefs, pageUrl).urls` shall not include the page URL (compared by `canonicalKey`), and the page URL and its fragment shall not appear anywhere in the body outside an entry that is a different link.

## R5 Cache, orchestration and the service worker

- R5.1 Nothing shall be sent before the person clicks the toolbar button or presses the shortcut. The service worker shall make no network request at install, at start-up or on any tab or navigation event, and shall register no listener for tab or navigation events.
- R5.2 The system shall export `planRequest(urls, cache, now)` from `extension/lib/cache.js`, returning `{ hits, misses }`: a URL is a hit when the cache holds an entry for its `canonicalKey` that is less than `CACHE_TTL_MS` (10 minutes) old, and a miss otherwise. `hits.length + misses.length` shall equal `urls.length`, and `misses` shall keep the order of `urls`.
- R5.3 The system shall export `mergeCache(cache, results, now, max = 1000)`, returning a new cache that holds the results stamped with `now`, drops entries older than the TTL, and drops the oldest entries first when there are more than `max`. An entry shall hold only `{ result, at }`.
- R5.4 The service worker shall keep the cache in `chrome.storage.session` and nowhere else.
- R5.5 WHEN every eligible URL is a cache hit, the system shall make no request. Otherwise it shall send one request with only the misses.
- R5.6 The request shall be `POST` to `LYCHGATE_ORIGIN + "/api/check"` with the single header `content-type: application/json`, `credentials: "omit"`, `referrerPolicy: "no-referrer"`, `cache: "no-store"`, a 60 second `AbortSignal.timeout`, and the body of `buildRequestBody`.
- R5.7 The worker's logic shall live in `extension/lib/scan.js` as `runLens({ chrome, fetch, now, tabId, showLiving })`, taking its `chrome` and `fetch` as arguments, so a test can run it with fakes. `background.js` shall only register `chrome.runtime.onMessage` and call it.
- R5.8 The worker shall accept a message only from the extension's own pages: `sender.id === chrome.runtime.id` and no `sender.tab`. Any other message shall get no answer and cause no work.
- R5.9 The system shall export `describeError(status, retryAfterS)` from `extension/lib/errors.js` mapping 403, 413, 429 (with the seconds), 5xx, a timeout and a network failure to one plain sentence each. No sentence shall contain a URL, a response body or an error object's text.
- R5.10 The worker shall store the latest state of a tab in `chrome.storage.session` under `lens:<tabId>` as `{ status, counts, dead, total, checked, sent, error? }`. `dead` shall hold at most 100 entries of `{ url, cls, reason, snapshotHref }`. No page URL, title or text shall be stored.
- R5.11 WHEN the page has no eligible link, the worker shall make no request and the state shall say so.
- R5.12 `activeTab` shall be the only reason the worker can read a page. The worker shall never call `chrome.tabs.query` with a URL filter and shall not request the `tabs` permission.

## R6 Marks in the page (`content.js`, `extension/lib/badge.js`)

- R6.1 The system shall export `badgeModel(result, { showLiving })` from `extension/lib/badge.js`. It shall return `null` for living (unless `showLiving`, then a quiet "Living" badge), restless and sealed, and for tombstone, ghost, zombie and drifted an object `{ cls, label, glyph, aria, tip, snapshotHref }` where `label` is the class name from a fixed table, `aria` is `label + ": " + tip`, `tip` is the result's reason cut to 300 characters, and `snapshotHref` is set only when the snapshot URL matches `^https://web\.archive\.org/web/\d{4,14}[a-z_]*/https?://` and is otherwise `null`.
- R6.2 `content.js` shall be a classic script with no import. When injected it shall define one global on the isolated world, `__lychgateLens`, with `collect()`, `mark(marks, opts)` and `clear()`. It shall be injected only by `chrome.scripting.executeScript` after the click (`activeTab`), never declared in the manifest.
- R6.3 `collect()` shall return `{ pageUrl, anchors }` where `anchors` is `[{ i, href }]` for the page's `a[href]` elements in document order (at most 5,000), `i` being the index in `document.querySelectorAll("a[href]")`. The page URL goes to the service worker only and shall never be put in a request (R4.8).
- R6.4 `mark(marks)` shall, for each `{ i, href, model }`, find the anchor at index `i`, check that its `href` property still equals `href`, and skip it when it does not. It shall insert one badge host element directly after the anchor (`anchor.after(host)`). It shall not set, remove or change any attribute, child or property of the anchor, in particular not its `href`. A second call shall first remove the badges of the first (idempotent).
- R6.5 The badge shall live in a closed shadow root, with its style in a constructed stylesheet (`adoptedStyleSheets`), so that page CSS cannot change it and a page script cannot read it.
- R6.6 The badge shall render all text with `textContent`. No file of the extension shall use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`.
- R6.7 The badge shall be a native `<button type="button">` with the class label and glyph visible as text (a class is never shown by colour alone), `aria-label` equal to the model's `aria`, `aria-expanded` reflecting the tooltip, and a tooltip element with `role="tooltip"` that opens on hover, focus and Enter or Space, and closes on Escape, blur and pointer leave. The tooltip shall show the cause of death and, when `snapshotHref` is set, an "Open snapshot" link with `target="_blank"` and `rel="noopener noreferrer"`.
- R6.8 The badge's palette shall be the constants in `badge.js`. The text shall have a contrast ratio of at least 4.5:1 against its own background, the focus ring and border at least 3:1 against both `#ffffff` and `#000000` (a light ring inside a dark ring), and the badge shall be at least 24 by 24 CSS pixels. It shall keep its border under `forced-colors: active` and use no animation.
- R6.9 `clear()` shall remove every badge the Lens added and nothing else.
- R6.10 The Lens shall never mark more than 100 links per run.

## R7 The popup

- R7.1 WHEN the popup opens, it shall send `{ type: "scan", tabId }` to the worker, where `tabId` is the positive integer in the `tabId` query parameter when present and otherwise the id of the active tab of the current window. The popup shall render from the state the worker stores, so closing it does not cancel the work.
- R7.2 The popup shall show, before any result and after it, this sentence exactly (the constant `PRIVACY_SENTENCE` in `config.js`): "Only the link addresses on this page are sent to Lychgate. Not the page address, title, text or cookies."
- R7.3 The popup shall show a chip for each of the seven classes with its text name and count, built by the pure `chipModel(counts)` in `extension/lib/popup-model.js`, in the order living, tombstone, ghost, drifted, zombie, restless, sealed. The counts shall add up to the number of links checked.
- R7.4 The popup shall list the dead mark class links worst first (zombie, tombstone, ghost, drifted, then by URL), each with its class, its address as text (cut to 80 characters in the display only), its reason and, when `snapshotHref` is set, an "Open snapshot" link.
- R7.5 A "Show living links" checkbox shall be off by default, stored in `chrome.storage.local` under one key, and shall re-mark the page from the cache without a request.
- R7.6 The popup shall show "Resurrect a readable copy" for a link with a snapshot only when `MIRROR_AVAILABLE` in `config.js` is `true`, and shall build its address with `mirrorHref(origin, timestamp, url)` as `<origin>/mirror/<timestamp>/<encodeURIComponent(url)>`. This spec ships `MIRROR_AVAILABLE = false` because the `/mirror/` route does not exist yet (`design.md`, D8).
- R7.7 The popup shall have a state line (`role="status"`) for: checking, nothing to check ("No links to check on this page."), done, truncated ("Checked the first 100 of N links on this page."), and an error from `describeError`. A page the Lens cannot read (a `chrome://` page, the Web Store) shall say so in plain words and send nothing.
- R7.8 The popup shall render all page-derived and server-derived text with `textContent`, shall open every link with `rel="noopener noreferrer"` and only after the same `https://web.archive.org/web/` check as R6.1, and shall load only `popup.js` and `popup.css` from the extension (no inline script, no remote file).
- R7.9 The popup shall be keyboard-operable in a sensible order (checkbox, then the list), name every control, keep a visible focus ring, use text of at least 4.5:1 contrast in its own palette, and fit in 360 CSS pixels wide without horizontal scrolling.

## R8 Manifest, permissions, no remote code

- R8.1 `extension/manifest.json` shall be Manifest V3 with `name` "Lychgate Graveyard Lens", `version` "0.1.0", `minimum_chrome_version` "120", a `description` of at most 132 characters, `action` with `default_popup` "popup.html" and icons, `background` `{ service_worker: "background.js", type: "module" }`, `icons` for 16, 32, 48 and 128, and `commands._execute_action` with a suggested key.
- R8.2 `permissions` shall be exactly `["activeTab", "scripting", "storage"]` and `host_permissions` exactly `[LYCHGATE_ORIGIN + "/*"]`.
- R8.3 The manifest shall have no `content_scripts`, no `web_accessible_resources`, no `externally_connectable`, no `optional_permissions`, no `optional_host_permissions`, no `update_url`, and shall never contain `<all_urls>`, `tabs`, `webRequest`, `cookies`, `history`, `declarativeNetRequest` or `*://*/*`.
- R8.4 `content_security_policy.extension_pages` shall be `script-src 'self'; object-src 'self'`.
- R8.5 No file in the package shall use `eval`, `new Function`, `importScripts`, `setTimeout` or `setInterval` with a string, a dynamic `import()` of a URL, a `<script src>` with an address, or an `http:` URL. Every `https://` address in a script or HTML file shall be `LYCHGATE_ORIGIN`, the Wayback pattern of R6.1, or a link in a comment-free documentation string that a test lists by name.
- R8.6 The icons shall be PNG files of 16, 32, 48 and 128 pixels, drawn by `scripts/make-extension-icons.mjs` from the Lychgate mark (a gate arch with a lantern), using only Node built-ins, and committed.

## R9 Build and package

- R9.1 `pnpm extension:build` shall run `scripts/extension-build.mjs`, which shall write `extension/dist/lychgate-lens-<version>.zip`, `<version>` being the manifest's.
- R9.2 The zip shall be written by code in `scripts/extension-zip.mjs` with the store method (no compression), a CRC-32 per file computed in code, forward-slash names, the UTF-8 name flag, a fixed timestamp, files in sorted order, no directory entries, no extra fields and no data descriptors. The writer shall be a pure function of `[{ name, data }]` to bytes.
- R9.3 The zip shall hold exactly these files and no other: `manifest.json`, `background.js`, `content.js`, `popup.html`, `popup.js`, `popup.css`, `PRIVACY.md`, every `extension/lib/*.js`, and `icons/icon-16.png`, `icons/icon-32.png`, `icons/icon-48.png`, `icons/icon-128.png`. It shall hold no `.d.ts`, no `dist`, no dotfile, no test, no `README.md`.
- R9.4 The build shall be reproducible: two builds shall give identical bytes, and a test shall fail when the committed zip differs from a fresh build (as `tests/action.test.ts` does for the Action bundle).
- R9.5 The committed zip shall be tracked: `.gitignore` shall gain `!/extension/dist/` (the existing `dist/` rule stays for everything else).
- R9.6 No file in the zip shall match the secret patterns of `scripts/secret-scan.mjs` and `pnpm secret-scan` shall scan `extension/`.
- R9.7 `extension/` shall not be part of the Next build, `tsc` or the Action bundle. Its modules shall have sibling `.d.ts` files so that tests written in TypeScript typecheck with `allowJs` left `false`.

## R10 Privacy statement and documents

- R10.1 `extension/PRIVACY.md` shall say, in plain sentences: the Lens sends only the web addresses of the links on the page you click it on, after you click; it does not send the page address, title, text, cookies or your identity; the server fetches the linked pages itself, so the linked sites see Lychgate's server and not your browser; Lychgate does not store the addresses, and keeps only a keyed hash of the requester's IP for rate limiting (an HMAC, not the IP); the Lens keeps answers for 10 minutes in session storage and one "show living" preference in local storage; it has no analytics, no remote code and no account; hosting logs of the platform are outside Lychgate's code and may exist.
- R10.2 Every sentence of `PRIVACY.md` about data shall be backed by a test that reads the code or manifest: the request builder (R4.8), the `fetch` options (R5.6), the storage keys, and the permission list (R8.2).
- R10.3 `PRIVACY_SENTENCE` shall appear word for word in `popup.html`'s source (or be set from `config.js` by `popup.js`) and in `PRIVACY.md`.
- R10.4 `extension/README.md` shall explain how to build, how to load the zip's folder unpacked in Chrome, the shortcut, the permissions, and that the Lens is not published to the Chrome Web Store.

## R11 Browser check (not part of `pnpm test`)

- R11.1 `scripts/qa/extension-smoke.mjs` shall, with `playwright-core` and a local Chrome, load an unpacked copy of `extension/` in a temporary folder, open a local fixture page of four links (a living address, a dead host, `https://vine.co/`, and `http://127.0.0.1:9/private`), open the popup for that tab, and assert the badges.
- R11.2 In its default mock mode the script shall answer the API request from a fixture, assert that the request body is exactly `{"urls":[...]}` with three addresses (the private one absent and the fixture page's own address absent), and assert: a Tombstone badge after the dead link, a Ghost badge after the Vine link, no badge after the living link and none after the private link, each badge focusable by Tab, its accessible name equal to the model's `aria`, the tooltip opening on focus and closing on Escape, and every anchor's `href` unchanged.
- R11.3 With `--live` the script shall call the real Lychgate origin and assert only the Vine link's badge is Ghost and the dead host's is Tombstone or Restless, and shall print the result for the owner.
- R11.4 The script shall write screenshots to a folder given on the command line, shall exit 1 on any failed assertion, and shall not be run by the test suite. A static test shall check that it exists, uses `playwright-core` only, and contains each assertion named above.
- R11.5 The temporary copy used by the script shall differ from `extension/` only in `host_permissions` (it adds the fixture page's local origin, so a script can act without a real toolbar click). The zip shall not contain that change.

## R12 Process and honesty

- R12.1 Every task shall run in Kiro CLI through `scripts/kiro/run-task.sh extension <n>` with the `gravedigger` agent, and its transcript shall be committed in `docs/kiro-runs/`.
- R12.2 `KIRO_USAGE.md` shall gain one section, "Milestone 6: extension", stating what Kiro wrote, what a person changed after review, and what is still not built in Kiro. It shall not claim earlier milestones.
- R12.3 No existing test shall be weakened, skipped or deleted. No task shall edit `lib/fetch/`, `lib/classify/`, `lib/fix/redact.ts`, existing routes or the existing limiter settings.
- R12.4 The README "What works today" list shall gain one entry for the Lens, and shall say that the zip is not on the Chrome Web Store.
- R12.5 The Kiro scorecard counts in `README.md` and `KIRO_USAGE.md` (specs, transcripts, property-test files, steering files) shall be updated to match the disk, because `tests/ship-polish-docs.test.ts` checks them.
- R12.6 WHEN `lib/` code that the Action or MCP bundles is changed by a task, the task shall rebuild `action/dist/index.js` (`pnpm action:build`) and `packages/lychgate-mcp/dist` (`pnpm mcp:build`) as the epitaph spec's R9.3 says. Task 1 adds files under `lib/check/` that neither bundle imports, so it is expected not to need this.
- R12.7 `.kiro/steering/product.md` lists "browser extension" as out of scope, and `structure.md` has no `extension/` folder. The owner shall amend both lines before task 2 starts (`design.md`, "Owner steps"). A task that finds the line unamended shall stop and say so.
- R12.8 The milestone is done when `pnpm test`, `pnpm typecheck`, `pnpm secret-scan` and `pnpm extension:build` pass, the committed zip equals a fresh build, and the owner has run the smoke script once and recorded the result.

## Manual check, not a test

After the deploy that carries `/api/check`: run `node scripts/qa/extension-smoke.mjs --live ./out`, load the unpacked `extension/` in Chrome, open a page with a link to `https://vine.co/`, click the Lens, and expect a Ghost badge with its tooltip and a snapshot link. The owner records the result in `KIRO_USAGE.md`.
