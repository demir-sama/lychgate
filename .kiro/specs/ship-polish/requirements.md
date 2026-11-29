# ship-polish: requirements (EARS)

Status: written in Kiro CLI on 29 Nov 2026, before any code. Tasks are in `tasks.md`, design and recorded decisions in `design.md`. Source: `docs/kiro-briefs/ship-polish-brief.md`, which summarises an independent judge pass on the live site.

## Why this spec exists

The judge pass found nine gaps. Each one is a fact seen on the live site or in the repo, not a taste:

1. At 390 px, after a scan of 4 or more links, `document.documentElement.scrollWidth` is 477. The fixed `.fogfield` layer (`app/globals.css`, spans 160% wide, `left: -30%`) widens the layout viewport, so the séance dialog is centred in the wider layout and its close button is cut off by about 68 px.
2. There are no `og:` or `twitter:` tags, and `/favicon.ico`, `/robots.txt`, `/sitemap.xml` and `/opengraph-image` answer 404.
3. `lib/util/ratelimit.ts` keeps its counters in memory of one serverless instance, so the documented limits are not enforced: 17 scan POSTs from one IP never got a 429.
4. `/api/scan` accepts any `Origin`; `/api/fix` already refuses it.
5. A scan of `http://127.0.0.1/` says "No links found on that page." and a malformed URL gets no visible message.
6. The repository has no CI that runs the suite on a pull request.
7. `.kiro/specs/crew-gravekeeper/` has only `requirements.md`, and it still says "requirements only", although the app was built and verified.
8. A judge has no short path through the product.
9. The README and `KIRO_USAGE.md` do not give a quick, honest view of which Kiro features were used and which were not.

## Scope and constraints

- Seven classes stay seven. No new class, theme or palette. New visuals use the `haunted-design.md` tokens.
- No change to `lib/fetch/`, `lib/net/`, `lib/fix/redact.ts`, the 300-link cap, the 270 s scan budget or the SSRF guard.
- No new runtime dependency. One devDependency is allowed: `playwright-core`, for the browser check.
- No `.env` writes. No secret in the repository. The two environment variables this spec introduces (`RATE_LIMIT_SECRET`, `NEXT_PUBLIC_SITE_URL`) are read from the environment only.
- No person's name in product code or docs except Demir / demir-sama. No host name in product code, except the default site address in `lib/site.ts`, which is this project's own address.
- No test depends on the live network. Browser checks run only against a `BASE_URL` the person supplies.
- Plain English, no marketing words, no em dashes.

## Definitions

- **Decorative layer**: an element with `position: fixed` or `position: absolute` that carries no content, such as `.fogfield`, the scene art and glow overlays.
- **Small screen**: a viewport 390, 360 or 320 px wide.
- **Window**: a fixed time slice of `windowMs` aligned to the epoch (`floor(now / windowMs) * windowMs`).
- **Fail open**: when the shared store is unavailable, the in-memory limiter decides, and the request is not refused because of the store.
- **Browser cross-origin request**: a request with an `Origin` header that does not match the request URL's origin, or with `Sec-Fetch-Site` of `cross-site` or `same-site`.

## R1 Small-screen layout (task 1)

- R1.1 WHILE the viewport is 390, 360 or 320 px wide, in the dark and the Daylight theme, after a scan of 4 or more links, `document.documentElement.scrollWidth` shall be less than or equal to `window.innerWidth`.
- R1.2 The `.fogfield` rule shall clip its own content to the viewport (`overflow: hidden` or `overflow: clip`, with `contain: paint` as a second guard), and shall keep `pointer-events: none` and `position: fixed`.
- R1.3 WHEN the séance dialog is open on a small screen, its bounding rectangle shall lie inside the viewport (`left >= 0`, `right <= innerWidth`, `top >= 0`, `bottom <= innerHeight`) and its close button shall be fully visible and reachable by keyboard.
- R1.4 The dialog rule shall bound its width with `max-width: calc(100vw - <gutter>)` (or `min()` with `100vw`), so a wider layout cannot push it off screen.
- R1.5 The system shall provide `.kiro/steering/responsive.md` with the rules for decorative layers and dialogs on small screens (see design). The rules shall be the ones `tests/mobile-layout.test.ts` enforces.
- R1.6 The system shall provide `tests/mobile-layout.test.ts`, which reads `app/globals.css` and fails when a rule breaks R1.2 or R1.4, or when a new `position: fixed` rule has a descendant wider than 100% without clipping.
- R1.7 The system shall provide `scripts/qa/mobile-390.mjs`, using `playwright-core`, `BASE_URL` and `CHROME_PATH` from the environment (no default host, no default path). It shall paste a Markdown list of 4 or more links at 390, 360 and 320 px, open a séance, assert R1.1 and R1.3, and exit 0 on success, 1 on a failed assertion and 2 when `BASE_URL` or `CHROME_PATH` is missing.
- R1.8 The system shall add a `PostFileSave` hook to `.kiro/hooks/lychgate.json` that runs `pnpm vitest run tests/mobile-layout.test.ts` when `app/globals.css` or a file under `components/` is saved. `tests/kiro.test.ts` shall stay green.
- R1.9 The change shall not remove the fog, change its colour values or its opacity formula (`--fog`), or add motion.

## R2 Site metadata and crawler files (task 2)

- R2.1 The system shall export `SITE_URL` from `lib/site.ts`: the value of `NEXT_PUBLIC_SITE_URL` when it is set and parses as an `http` or `https` URL (trailing slash removed), otherwise `https://lychgate-taupe.vercel.app`.
- R2.2 `app/layout.tsx` shall set `metadataBase` to `new URL(SITE_URL)`, an `openGraph` object (`type: "website"`, `siteName`, `title`, `description`, `url`) and a `twitter` object with `card: "summary_large_image"`. The title and description shall equal the existing page title and description.
- R2.3 `app/opengraph-image.tsx` and `app/twitter-image.tsx` shall each render a 1200 x 630 PNG with `ImageResponse`, using only shapes and text: night sky, moon, the lychgate with a lit lantern, tombstones, and the line "Every dead link, and how it died." Colours shall come from the `haunted-design.md` palette. The code shall make no network request and load no external font.
- R2.4 `/favicon.ico` shall answer 200 with `content-type` `image/x-icon` (or `image/vnd.microsoft.icon`) and a body that starts with the ICO header `00 00 01 00`, holds one 32 x 32 image, and embeds a PNG that starts with the PNG signature.
- R2.5 `app/robots.ts` shall allow `/`, disallow `/r/` and `/api/`, and name the sitemap as `${SITE_URL}/sitemap.xml`.
- R2.6 `app/sitemap.ts` shall list the home page only, as `${SITE_URL}/`. It shall list no `/r/*` report page.
- R2.7 The content security policy shall stay as it is. The preview image is fetched by crawlers and is not embedded in a page.
- R2.8 `lib/site.ts` shall not read any other environment variable, and shall not throw for any value of `NEXT_PUBLIC_SITE_URL`, including the empty string and garbage.

## R3 Persistent rate limiter (task 3)

- R3.1 The system shall provide `lib/util/ratelimit-store.ts` with a fixed-window limiter backed by the Neon table `rate_limits(key text, window_start timestamptz, hits int, primary key (key, window_start))`, using one atomic statement of the form `INSERT ... ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_limits.hits + 1 RETURNING hits`.
- R3.2 The limiter shall allow a request when the returned `hits` is less than or equal to `limit`, and refuse it otherwise, with `retryAfterS` equal to the seconds left in the window (at least 1).
- R3.3 For any sequence of requests with the same key inside one window, the limiter shall allow at most `limit` of them. WHEN the window changes, the count shall start again at 1.
- R3.4 The stored `key` shall be the lowercase hex of `HMAC-SHA256(secret, bucket + ":" + ip)`. The raw IP shall not appear in any SQL parameter, key, log line or error. The same IP in two buckets shall give two different keys.
- R3.5 The HMAC secret shall be `RATE_LIMIT_SECRET` when it is set and at least 16 characters. Otherwise it shall be derived from `DATABASE_URL` as `HMAC-SHA256(DATABASE_URL, "lychgate-ratelimit-v1")`. Neither value shall be logged or returned.
- R3.6 The limiter shall delete rows whose `window_start` is older than one hour, opportunistically: on about one request in twenty (injected random, so tests are exact), never on every request, and a failed delete shall not change the answer.
- R3.7 WHEN `DATABASE_URL` is not set, or the query throws or does not answer within 2 seconds, the limiter shall fail open to the in-memory `RateLimiter`, so a database outage never blocks a scan. A comment in the code shall say so. The failure shall not be logged with the connection string or the IP.
- R3.8 The SQL for the table shall be in `lib/util/ratelimit.sql` and in the README next to the `reports` table. The application shall not create the table itself.
- R3.9 `/api/scan`, `/api/fix`, `/api/replacement` and `/api/report` shall use the shared limiter with the numbers they have today: 6, 5, 30 and 10 requests per 10 minutes per IP. The numbers shall not change. `/api/fix` shall stay keyed by IP only.
- R3.10 Each route shall keep its 429 answer with the `retry-after` header and its current message.
- R3.11 The task shall not run SQL against any database. Creating the table in production is an owner step, recorded in the task line and the README.

## R4 Same-origin protection on /api/scan (task 4)

- R4.1 The system shall export `isBrowserCrossOrigin(req: Request): boolean` from `lib/util/sameorigin.ts`. It shall return true when `Origin` is present and its origin differs from the request URL's origin (including `"null"` and an unparsable value), or when `Sec-Fetch-Site` is present and is not `same-origin` or `none`.
- R4.2 A request that carries neither `Origin` nor `Sec-Fetch-Site` shall not be refused by this helper (non-browser clients).
- R4.3 `POST /api/scan` shall answer 403 with the JSON body `{ "error": "Cross-origin requests are not accepted here." }` when `isBrowserCrossOrigin` is true. The check shall run before the limiter and before the body is read, so a refused request spends no quota.
- R4.4 `isSameOrigin` (used by `/api/fix` and `/api/replacement`) shall keep its current behaviour. A test shall pin it.
- R4.5 A request to `/api/scan` from the page itself (same `Origin`, or `Sec-Fetch-Site: same-origin`) and a script with no browser headers (the Gravekeeper cron, `crew-gravekeeper` R1.2) shall still be scanned, held by the limiter of R3.

## R5 Clear messages in the Website tab (task 5)

- R5.1 WHEN every page that `collectSite` tried failed because the guard refused the address (`FetchFailure` or `classifyError` kind `ssrf`), it shall throw an `Error` whose message is exactly "Lychgate won't fetch private or internal addresses, so it never opened that page."
- R5.2 WHEN every page that `collectSite` tried failed for other reasons (DNS, timeout, TLS, connection, non-200), it shall throw an `Error` that starts with "Lychgate couldn't read that page" and names the first reason, for example "(HTTP 404)" or "(timed out)". It shall not say "No links found".
- R5.3 WHEN at least one page was read, the existing behaviour shall stay: failed pages become warnings, and "No links found on that page." appears only when pages were read and none held a link.
- R5.4 The system shall export `validateSiteInput(input: string)` from `lib/scan/validate.ts`. It shall return `{ ok: true, url }` for an `http` or `https` URL with a host (a bare host such as `example.com` counts and gets `https://`, as `collectSite` does), and `{ ok: false, message }` with a plain message otherwise (empty, spaces inside, a scheme other than http or https, no host). It shall never throw, for any string. It shall not judge private addresses; that stays with the server guard.
- R5.5 `components/Scanner.tsx` shall call `validateSiteInput` before sending a Website scan. WHEN it fails, no request shall be sent and an inline message with `role="alert"` shall appear, linked to the field by `aria-describedby` and `aria-invalid="true"`, and focus shall go to the field.
- R5.6 The message shall clear when the person edits the field. The Website field shall not rely on the browser's native `type="url"` tooltip (`type="text"` with `inputMode="url"`), so the same message shows in every browser and for screen readers.
- R5.7 The server's error for a refused or unreadable page shall reach the person through the existing error display, and that display shall have `role="alert"`.
- R5.8 The other tabs (GitHub, Markdown) shall behave as they do today.
- R5.9 axe shall report zero violations at 1280, 390 and 320 px with the message visible, in Night and Daylight. The message colour shall meet 4.5:1 on both surfaces, using an existing class token.

## R6 CI workflow (task 6)

- R6.1 `.github/workflows/ci.yml` shall run on `pull_request` and on `push` to `main`.
- R6.2 The workflow shall set top-level `permissions: contents: read` and no other permission. It shall not use `pull_request_target` and shall reference no `secrets.`.
- R6.3 The job shall set up pnpm 10 and Node 24, then run, in this order: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm secret-scan`, `pnpm build`.
- R6.4 `pnpm build` shall run with no `DATABASE_URL` in the environment, and the build shall succeed without it.
- R6.5 Actions shall be pinned by major version (`@v5`, as `lychgate.yml` does), the job shall have `timeout-minutes`, and `actions/checkout` shall use `persist-credentials: false`.
- R6.6 `tests/ci-workflow.test.ts` shall check R6.1 to R6.5 by reading the file.

## R7 Gravekeeper design and tasks (task 7)

- R7.1 The system shall add `.kiro/specs/crew-gravekeeper/design.md` and `.kiro/specs/crew-gravekeeper/tasks.md`, describing the app as it was built and verified in `demir-sama/gravekeeper`, from the facts in `docs/kiro-briefs/gravekeeper-README.md`, `gravekeeper-app.json` and `gravekeeper-files.txt`.
- R7.2 The design shall cover: `app.json`, `agents/gravekeeper.json`, `skills/walk-the-graveyard`, `scripts/walk.mjs` and `scripts/walk_cron.py` (why the weekly walk is a script cron and not an agent cron), `backend/server.mjs`, `ui/`, `data/walks.json`, `watchlist.json`, and the tests in `test/`.
- R7.3 A task shall be ticked only where that repository has the file and a test that covers it. A task for a file with no test shall carry an "Owner note:" that says so, and shall not be ticked.
- R7.4 `tasks.md` shall say plainly that these tasks were built earlier, in Kiro CLI, in the gravekeeper repository (its `docs/kiro-runs`), and that this task only writes the missing spec documents.
- R7.5 The line "Status: requirements only. Build after the main entry is complete; ..." in `requirements.md` shall be replaced by a status line that says the app was built and verified, and points at `design.md` and `tasks.md`. The requirements themselves shall not change.
- R7.6 `tests/crew-spec.test.ts` shall check that the three files exist, that the old status line is gone, and that every task line is either ticked (`- [x]`) or contains "Owner note:".
- R7.7 The task shall write no code, shall not touch the gravekeeper repository, and shall invent no fact: a detail that is in none of the three brief files shall be left out.

## R8 Judge testing notes (task 8)

- R8.1 The system shall add `docs/TESTING.md`: a path a judge can finish in about two minutes, in this order: the "lost web" preset, pasted Markdown, scanning `demir-sama/lychgate`, the séance and a living replacement, "Open a pull request" without a token, the GitHub Action, the MCP tools, keyboard keys, Daylight, and a 390 px check.
- R8.2 For the preset it shall say what each spirit should be, with the real links Vine, Google+, Google Reader and GeoCities, and shall say that the live web changes, so a verdict may differ with a reason shown on the grave.
- R8.3 For "Open a pull request" without a token it shall state what the dialog says, copied from `components/graveyard/FixPanel.tsx` and not from memory.
- R8.4 Every command it names shall exist as a script in `package.json`. Every `https://` link in it shall be a well-formed URL.
- R8.5 The file shall be written by saving it in Kiro CLI, so the `dogfood-doc-links` hook fires on it. The hook output shall be kept as it came, in the run transcript, and shall not be edited or summarised.
- R8.6 The file lists dead links on purpose. `.github/workflows/lychgate.yml` shall exclude `docs/TESTING.md` the way it excludes `docs/kiro-runs/**`, so the dogfood Action does not fail on it.
- R8.7 `tests/testing-doc.test.ts` shall check R8.1 headings, R8.4 and R8.6.

## R9 README, Kiro scorecard and final gate (task 9)

- R9.1 `README.md` and `KIRO_USAGE.md` shall each begin, after the title, with a "Kiro scorecard" section holding a table with the columns Kiro feature, Used, Where, Honest limits.
- R9.2 The table shall cover: IDE (not used), Web (not used), Powers (Neon power: used in task 3 only, if its transcript shows it; otherwise "not used"), specs, steering files, the custom agent, hooks, the MCP server (built and dogfooded), property-based tests, the Kiro Crew app, transcripts, and credits.
- R9.3 Counts in the table (specs, steering files, hooks, transcripts) shall equal what is on disk when the test runs. The credits row shall give the last figure recorded in `KIRO_USAGE.md` with its date, and shall not guess a newer one.
- R9.4 The README top shall say "What works today" in place of "Status: milestone 3", point the demo video line at `https://drive.google.com/file/d/14VRvTOsr3YWh7Z12Me6_0ZDvwIdBiHyN/view` (v3.2) until a YouTube link exists, and mention the `/api/scan` same-origin rule, the persistent limiter (with the table SQL), `docs/TESTING.md` and CI.
- R9.5 `KIRO_USAGE.md` shall gain a section "Milestone 5: ship-polish" with one dated line per task, and a "Reviewed and changed outside Kiro" part. The existing statements about milestones 1 and 2 shall stay word for word.
- R9.6 `tests/ship-polish-docs.test.ts` shall check that every task of this spec is ticked, the scorecard exists in both files with the R9.2 rows, the counts match disk, the video line is as in R9.4, and the milestone 5 section names every transcript it cites, each of which exists.
- R9.7 The milestone shall be done when `pnpm test`, `pnpm typecheck`, `pnpm secret-scan` and `pnpm build` pass, and `scripts/qa/mobile-390.mjs` has been run against a deployed or local build by the owner (recorded, not automated).

## R10 Process and honesty

- R10.1 Every task shall run in Kiro CLI through `scripts/kiro/run-task.sh ship-polish <n>` with the `gravedigger` agent, and its transcript shall be committed in `docs/kiro-runs/`.
- R10.2 Every task shall write its test first, run it and see it fail, then implement. The transcript shall show the failing run.
- R10.3 Every task shall end with `pnpm test`, `pnpm typecheck` and `pnpm secret-scan` green, tick the task, and add one dated line to the "Milestone 5: ship-polish" section of `KIRO_USAGE.md` (task 1 creates the section).
- R10.4 WHEN a task changes a file under `lib/` that the Action or the MCP server bundles, it shall run `pnpm action:build` (and `pnpm mcp:build` when `packages/lychgate-mcp/dist` is tracked) and keep the bundles in step, because `tests/action.test.ts` compares them.
- R10.5 No task shall weaken or delete an existing test. A test that must change because a route is now async or a message changed shall change in the smallest way, and the line in `KIRO_USAGE.md` shall say which.
- R10.6 IF a task needs a secret, a paid service or a change to a steering file other than adding `responsive.md`, THEN the agent shall stop and say so in its answer.

## Manual check, not a test

After the owner has created the `rate_limits` table and deployed: send 8 scan POSTs from one IP with no `Origin` header and expect 429 from the 7th. Send one with `Origin: https://evil.example` and expect 403. Open the site at 390 px, scan 4 or more links, open a séance and see the close button. Fetch `/favicon.ico`, `/robots.txt`, `/sitemap.xml` and `/opengraph-image` and expect 200. Paste the home page into a social card validator and see the preview. No automated test depends on the deployed site.
