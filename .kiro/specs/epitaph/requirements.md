# epitaph: requirements (EARS)

Status: written in Kiro CLI on 29 Nov 2026, before any code. Tasks are in `tasks.md`, design in `design.md`.

## Why this spec exists

A judge scanned four links with cite date 2012-06-01. `https://vine.co/` came back Living, confidence 0.8, reason "HTTP 200." The page is a short farewell: title "Vine", body "Dear Vine Community… placed Vine in an archived state." Three gaps cause this, and this spec fixes the causes, not the host:

1. `looksLikeNotFound()` in `lib/classify/signals.ts` only knows 404-style phrases in the title or the first 160 characters.
2. `lib/scan/analyze.ts` runs the soft-404 probe and the cite-date drift comparison only for deep links, and `https://vine.co/` is a homepage.
3. `classify()` returns Living for any other 2xx.

Second finding from the same review: the "Fix it" pull request on awesome-css offers only Wayback URLs, although the product can already find a verified living replacement.

## Scope and constraints

- Seven classes stay seven: living, tombstone, ghost, drifted, zombie, restless, sealed. No new class, theme, page or palette.
- No change to the SSRF guard, token handling (`lib/fix/redact.ts`, `/api/fix` limits), the 300-link cap, the 270 s budget, or the rule that homepages are not drift-scored.
- No host is named in product code. `vine.co` and `plus.google.com` appear only in tests, fixtures and the existing preset.
- Fixtures first. No test depends on the live network.

## Definitions

- **Epitaph**: the one sentence on a page that announces that the service, site or product the page belongs to has ended.
- **Visible text**: the text `parseHtml` returns for a page (`lib/classify/html.ts`).
- **Way back**: a link has a way back when it has a Wayback snapshot (before or after the cite date) or a verified living replacement.
- **Dead link**: a link classified tombstone, ghost, zombie or drifted (the set `NEEDS_RESURRECTION` in `lib/classify/classify.ts`).

## R1 Epitaph detector (pure)

- R1.1 The system shall export `detectEpitaph(title: string, text: string): string | null` from `lib/classify/signals.ts`, with no I/O and no dependency on the URL or host.
- R1.2 WHEN `text` is shorter than `EPITAPH_MAX_TEXT` (1,200 characters) and a sentence of `text` contains one of the epitaph phrases, the system shall return that sentence with whitespace collapsed and trimmed, and at most `EPITAPH_MAX_SENTENCE` (300) characters long (longer sentences are cut and end with "…").
- R1.3 The epitaph phrases shall be these case-insensitive patterns and no others: `archived state`; `has (been )?shut down`; `has been discontinued`; `no longer in service`; `we('ve| have) sunset`; `service has ended`; `permanently closed`. Each shall carry a comment saying what kind of page uses it.
- R1.4 IF `text` is `EPITAPH_MAX_TEXT` characters or longer, THEN the system shall return `null`, whatever phrases it contains.
- R1.5 WHEN no sentence of `text` matches and `title` matches, the system shall return the title as the sentence. Sentences of `text` take priority over the title, and among sentences the first in document order wins.
- R1.6 The system shall return a string that is a whitespace-collapsed substring of `title` or `text` (apart from the "…" cut), or `null`. It shall never throw, for any string input including the empty string.
- R1.7 The detector shall use no regular expression with nested or overlapping unbounded quantifiers, and shall inspect at most `EPITAPH_MAX_TEXT` characters, so a hostile page cannot make it slow.
- R1.8 `detectEpitaph` shall be deterministic and idempotent over its sentence: `detectEpitaph("", s)` for a returned sentence `s` shorter than the cap returns `s`.

## R2 Classification

- R2.1 The `Evidence` type shall gain `epitaph?: string`.
- R2.2 WHEN the status is 2xx and `ev.epitaph` is set and the link is not archived, the system shall classify the link as `ghost` with confidence 0.85 when this is the only ghost signal, and its first reason shall quote the sentence in double quotes, truncated to 160 characters with "…" when longer, after the words "Returns 200, but the page is an epitaph: ".
- R2.3 WHEN `ev.drift.similarity` is at or above `THRESHOLDS.contentMatch`, the system shall classify the link as living before looking at `ev.epitaph`. A page that still matches what was cited is not called dead (testing steering: "never labels a 2xx with matching content as dead").
- R2.4 WHEN `ev.epitaph` is set, the system shall not return the "app shell" Restless verdict, even when the soft-404 probe looks identical.
- R2.5 WHEN `ev.epitaph` is set together with other ghost signals, the system shall combine them with the existing rule (highest signal plus 0.08 for each further one, at most 0.95), and the epitaph reason shall come first.
- R2.6 The following verdicts shall not change: a 2xx page with normal text is living; a cross-host, different-path redirect is drifted (`movedOffsite`); a same-path domain move (`twitter.com/user` to `x.com/user`) is not drift; a parked page is zombie; a 404 or 410 is tombstone; a link that is itself an archive URL is living; a Sealed target is sealed.
- R2.7 The ghost blurb in the bestiary (`components/graveyard/spirits.ts`) shall gain one clause: a 200 that is only a eulogy for the thing you cited. The README class table shall carry the same words.

## R3 Evidence from the live body

- R3.1 WHEN a probe returns a 2xx status with a body, `analyzeTarget` shall compute `detectEpitaph(title, text)` from that body, for every URL including a site root, and put the result in `Evidence.epitaph`.
- R3.2 WHEN the link is an archive URL, `analyzeTarget` shall not compute the epitaph (archived copies are frozen; R2.6 keeps them living).
- R3.3 WHEN `Evidence.epitaph` is set, `analyzeTarget` shall skip the soft-404 probe for that link, so the shared `probeBudget` is not spent on a page that is already a ghost.
- R3.4 The `LinkResult` shall carry `epitaph?: string` (the full detected sentence) only when the verdict is ghost because of an epitaph.
- R3.5 The rule that drift is judged only for deep links shall stay as it is. `analyzeTarget` shall make no drift comparison and no `fetchSnapshotHtml` call for a homepage, with or without an epitaph.

## R4 Snapshot for a dead homepage

- R4.1 WHEN a link is a site root with a cite date and the epitaph signal fired, the system shall attach the Wayback snapshot from on or before the cite date when one exists (`beforeCite: true`), through the existing resurrection-candidate step, and fall back to the latest snapshot (`beforeCite: false`) when none exists.
- R4.2 WHEN a link is a healthy site root with a cite date, the system shall make no Wayback request for it.

## R5 Prefer a living replacement over an archive link

- R5.1 The system shall export `preferredChoice(r, found)` from `lib/patch/choice.ts` and use this order per link: (1) a verified living replacement, (2) the Wayback snapshot from before the cite date, (3) a snapshot from after it, (4) keep the link as it is.
- R5.2 The living replacement shall be a `Found` value returned by `POST /api/replacement` for that link, which is verified Living by the scanner's own probe (resurrection-engine R4.6). `preferredChoice` shall never pick a replacement the lookup did not return.
- R5.3 `preferredChoice` shall choose automatically only for tombstone, ghost and zombie links (the existing `DEFAULT_RESURRECT` set). A drifted link stays "keep" until the person chooses.
- R5.4 WHEN no living replacement exists for a link, the Wayback snapshot shall remain the choice, as today. A snapshot is never dropped because a lookup found nothing or failed.
- R5.5 This requirement supersedes resurrection-engine R5.5 ("the default is never the replacement") for links whose lookup returned a replacement. For all other links R5.5 stands.
- R5.6 `FixReplacement` and the `replacements[]` items of `FixInputSchema` shall accept an optional `basis` with one of the values `snapshot-before-cite`, `snapshot-after-cite`, `replacement-github-rename`, `replacement-redirect`, `replacement-sitemap`. The schema shall stay strict, and any other key or value shall be refused with the same 400 as today.
- R5.7 The "Why" column of the pull-request table (`prBody`) shall say, in plain text chosen by the server from `basis` and never taken from the client: `living replacement: GitHub rename`, `living replacement: same-site redirect`, `living replacement: same-site sitemap`, `Wayback snapshot from before it was cited`, `Wayback snapshot from after it was cited`. WHEN `basis` is absent, the column shall say `Wayback snapshot` or `living replacement` exactly as `whyOf` does today, so existing clients and tests keep working.
- R5.8 The patch, the unified diff, the PR description and `POST /api/fix` shall all use the same per-link target. WHEN a link has both a living replacement and a snapshot and the person has not changed the choice, the target shall be the replacement.
- R5.9 The Fix panel and the patch area shall offer one button, "Look for living replacements", that runs the existing on-demand lookup for each link chosen for resurrection that has none yet, at most 20 per press, two at a time. It shall never run during a scan or on page load. The route and its 30-per-10-minutes limit stay as they are.
- R5.10 WHEN the person picks "Wayback snapshot", "living replacement" or "keep as is" for a link in the séance, that choice shall win over `preferredChoice`.
- R5.11 The README "Fix it" section shall state the order of R5.1.

## R6 The resurrection count on the lost-web preset

- R6.1 The system shall export `wayBackCount(results, found)` from a pure module. It shall return `{ dead, withWayBack }`: `dead` is the number of results whose class is in `NEEDS_RESURRECTION`; `withWayBack` is the number of those that have a snapshot or whose `found[url]` is a replacement.
- R6.2 WHEN a scan started from the "the lost web" preset has finished, and the input has not been edited since the preset was applied, the page shall show one line: `<withWayBack> of <dead> dead links have a way back.` with the two numbers computed from that scan. It shall show nothing for any other input.
- R6.3 To compute the line, the page shall run the replacement lookup (R5.9 rules) once, automatically, only for dead links that have no snapshot, and show "Counting the ways back…" until the lookups end. A lookup that fails or times out counts as no way back.
- R6.4 The line shall contain no hardcoded count and no percentage. IF `dead` is 0, THEN the system shall show nothing.
- R6.5 The preset text shall live in a module the test can import (`lib/presets.ts`), shall keep `https://vine.co/` and `https://plus.google.com/`, and the cite date 2012-06-01.
- R6.6 The line shall appear in a region with `role="status"` so a screen reader announces it once.
- R6.7 (added 29 Nov 2026 after an independent review of the demo video) The way-back line shall be consistent with the scan summary line above it. The summary's "dead or unsafe" count is tombstone + ghost + zombie; `NEEDS_RESURRECTION` also holds drifted, so the two lines showed different numbers ("5 of 7 dead links have a way back" under "5 dead or unsafe"). `wayBackCount(results, found)` shall therefore return `{ broken, dead, drifted, withWayBack }`: `dead` is the number of tombstone, ghost and zombie results (the summary's set), `drifted` the number of drifted results, `broken = dead + drifted`, and `withWayBack` the number of those `broken` results that have a snapshot or a verified replacement. The line shall name its denominator: `<withWayBack> of <broken> broken links have a way back (<dead> dead or unsafe, <drifted> drifted).`, and when `drifted` is 0, `<withWayBack> of <broken> broken links have a way back.` It shall show nothing when `broken` is 0. It shall contain no hardcoded count and no percentage. This replaces the sentence in R6.2 and the `dead` meaning in R6.1; R6.3 targets and the 20-lookup cap are unchanged.

## R7 Presentation

- R7.1 WHEN a grave is a ghost with `LinkResult.epitaph`, the grave card shall show that sentence as a quotation in the evidence area, as text (never as HTML), with the label "Its last words".
- R7.2 The séance and the shared report page shall show the same quotation when they show evidence for that grave.
- R7.3 The change shall add no new class, icon set, page, colour or font. It shall use existing tokens, and every text colour keeps at least 4.5:1 contrast in Night and Daylight.
- R7.4 `j`/`k` walking, the séance (`s`), Daylight mode, sound off by default and the skip link shall keep working. A browser pass at 1280, 390 and 320 px in both themes, with axe, shall report no violations.
- R7.5 `POST /api/report` shall accept and store `epitaph` (a string of at most 300 characters) on a result and shall still recompute health on the server.
- R7.6 The MCP tools `classify_url` and `scan_links` shall include the quoted sentence in their text block, labelled as quoted from the page, so a client treats it as data.

## R8 Safety

- R8.1 The epitaph is untrusted page text. The system shall render it only as text, store it at most 300 characters long, and never put it in a shell command, URL or HTML attribute.
- R8.2 No task shall edit `lib/fetch/guard.ts`, `lib/fetch/http.ts`, `lib/fix/redact.ts`, the limiter settings or `app/api/fix/route.ts` limits, except that task 5 may extend the strict body schema as R5.6 says. A test shall fail if the token appears in a response or console call, as it does today.
- R8.3 No new dependency shall be added.
- R8.4 No existing test shall be weakened, skipped or deleted to make a new one pass.

## R9 Process and honesty

- R9.1 Every task shall run in Kiro CLI through `scripts/kiro/run-task.sh epitaph <n>` with the `gravedigger` agent, and its transcript shall be committed in `docs/kiro-runs/`.
- R9.2 `KIRO_USAGE.md` shall gain one section for this milestone only. It shall state what Kiro wrote, what a human changed after review, and what is still not built in Kiro. It shall not claim the haunted UI or the original scanner as Kiro's work.
- R9.3 WHEN a task changes any file under `lib/` that the Action or the MCP server bundles, the task shall rebuild `action/dist/index.js` with `pnpm action:build` (and `packages/lychgate-mcp/dist` with `pnpm mcp:build` when that directory is tracked), because `tests/action.test.ts` compares the committed bundle with a fresh build.
- R9.4 The milestone is done when `pnpm test`, `pnpm typecheck` and `pnpm secret-scan` pass, the Vine fixture classifies as Ghost, and the lost-web preset shows a computed line.

## Manual check, not a test

After deploy, the judge's payload (cite date 2012-06-01: `https://example.com/`, a nonexistent host, `https://plus.google.com/`, `https://vine.co/`) re-run against https://lychgate-taupe.vercel.app shall give Living, Tombstone, Drifted (with a pre-cite snapshot) and Ghost. The result is recorded by a person in `KIRO_USAGE.md`. No automated test depends on it.

## Assumptions (no answer was given, so these were chosen)

- A1. The Vine fixture is a reconstruction. The agent cannot fetch (`curl` is denied) and the brief quotes only part of the page. The fixture keeps the title "Vine", the sentence "…placed Vine in an archived state." and a few neighbouring lines, and says so in a comment. A person may replace it with the captured page later; the test asserts only that the visible text is under 1,200 characters, the class is Ghost and the reason contains the detected sentence.
- A2. 1,200 characters is measured on visible text only, not on the title or the raw HTML.
- A3. Drift on a healthy match (R2.3) beats the epitaph. A homepage has no drift evidence (R3.5), so for Vine the epitaph decides.
- A4. A short page about some other product ending (for example a two-line news item) can be called Ghost at 0.85. This is accepted: the quote is shown as the evidence, so a person can see why, and the default fix only points the link at a snapshot.
- A5. Replacement lookups stay on demand (the route is limited to 30 per 10 minutes per IP). The preset's automatic lookups are capped at 20 for that reason.
- A6. When no cite date is known, `basis` is omitted and the Why column keeps today's wording.
