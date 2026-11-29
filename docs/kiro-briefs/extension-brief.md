# Brief: extension (Kiroween 2026, milestone 5)

Feature: "Lychgate Graveyard Lens", a Chrome Manifest V3 extension that marks dead links on any page using the Lychgate API. Packaged as a zip in the repo; not published to the Chrome Web Store.

## Behaviour
- The user clicks the toolbar button (or presses the shortcut) on a page; nothing is sent before that click. The extension collects the `http(s)` links on the page (unique, at most 100, skipping same-page anchors, `mailto:`, `javascript:` and obvious private hosts), asks Lychgate for their state, and marks each link in the page: a small spirit badge after the link (Tombstone, Ghost, Zombie, Drifted; living links stay unmarked unless the user turns "show living" on), a tooltip with the cause of death and a link to the Wayback snapshot. The popup shows counts (like the site's chips), the list of dead links, "Open snapshot" and "Resurrect a readable copy" (the site's mirror route, when it exists).
- Privacy: only the link URLs are sent, not the page URL, title, text or cookies. Say so in the popup and in a `PRIVACY.md`. No analytics, no remote code, no `eval`.
- Permissions: `activeTab`, `scripting`, `storage`; `host_permissions` only for the Lychgate origin. No `<all_urls>`, no `tabs`, no `webRequest`.

## API (server side, in this repo)
- New `POST /api/check`: body `{ urls: string[] }` (1 to 100), runs the existing classifier with HEAD/GET and the SSRF guard, returns `{ results: [{ url, cls, reason, snapshot? }] }` as one JSON response (no stream). Persistent limiter bucket (3 per 10 minutes per IP, 100 URLs each). CORS: answer the preflight and the request only for an `Origin` that starts with `chrome-extension://` (reflect that exact origin, no credentials, `Vary: Origin`); a page origin is refused with 403. The site itself calls `/api/scan`, not this route. Tests: CORS matrix (extension origin, page origin, none), schema limits, SSRF-sealed answers, limiter.

## Extension (new top-level folder `extension/`)
- `manifest.json` (MV3, version 0.1.0, icons 16/32/48/128 drawn from the Lychgate mark, minimum Chrome version), `background.js` (service worker; calls the API; caches answers for 10 minutes in `chrome.storage.session`), `content.js` (collect and mark; marks use a shadow-DOM badge so page CSS cannot break it; never changes the link's `href`), `popup.html` and `popup.js`, `options` not needed.
- Pure logic in `extension/lib/` (URL filtering, batching, badge model) with vitest tests in `tests/extension-*.test.ts` and fast-check properties (never sends a private host, never more than 100 URLs, never sends the page URL).
- Build: `pnpm extension:build` (a Node script, no bundler dependency) writes `extension/dist/lychgate-lens-0.1.0.zip` using only Node and the `zip` available through a pure-JS store-method writer (write the ZIP in code; no new dependency). The zip is committed. A test checks the zip's file list, the manifest permissions and that no file contains a secret or a remote script URL.
- Browser check `scripts/qa/extension-smoke.mjs`: loads the unpacked extension in Chrome with Playwright, opens a local fixture page with four links (a living one, a dead host, vine.co, and a private address), clicks the action, and asserts the badges. Recorded for the demo video.

## Tasks
1. `POST /api/check` with CORS, limiter and tests.
2. Extension pure logic and tests.
3. Extension files (manifest, worker, content script, popup) with shadow-DOM badges and accessibility (focusable badges, `aria-label`, contrast in light and dark pages).
4. Build script, zip, zip tests, `PRIVACY.md`, extension README.
5. Browser smoke script, docs (README, TESTING.md), `KIRO_USAGE.md`.
