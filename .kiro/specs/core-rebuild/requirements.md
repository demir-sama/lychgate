# core-rebuild: requirements (EARS)

Status: written in Kiro CLI on 29 Nov 2026, before any code. Tasks are in `tasks.md`, design in `design.md`. The brief is `docs/kiro-briefs/core-rebuild-brief.md`.

## Why this spec exists

`KIRO_USAGE.md` records that milestones 1, 1b and 2 (the scanner core, the haunted UI, the séance, sharing, sound) were written by an AI coding assistant outside Kiro. The owner wants Kiro to rewrite those modules, one module group per task, from the specs that already describe them (`scanner-classifier`, `graveyard-ui`, `resurrection-engine`, `mcp-server`, `fix-it`, `epitaph`, `ship-polish`), without changing what the product does.

The existing tests (58 files under `tests/`) are the oracle. This spec adds pin tests for what they do not cover, then replaces code behind them.

## Scope and constraints

- Behaviour does not change. Seven classes stay seven, the same limits, constants and error messages stay.
- `app/globals.css` and `.kiro/steering/haunted-design.md` do not change. The look is the product.
- Not rewritten here, because Kiro already wrote or owns them: `lib/fix/*`, `lib/util/ratelimit-store.ts`, `lib/util/sameorigin.ts`, `lib/scan/validate.ts`, `lib/presets.ts`, `lib/site.ts`, `lib/site-image.tsx`, `lib/favicon-data.ts`, `lib/report/store.ts`, `components/graveyard/spirits.ts`, everything under `app/`, `packages/lychgate-mcp/` and `action/`.
- No new runtime dependency, no `.env` write, no commit by the agent, public name Demir only.
- `lib/fetch/` and `lib/net/` are security code and have an owner review gate (R12).

## Definitions

- **Old code**: the file as it is in `HEAD` when the task starts.
- **Pin test**: a new test file, `tests/pin-<group>.test.ts`, that passes on the old code and keeps passing on the new code.
- **Characterisation table**: at least 12 inputs with the answer the old code gave, recorded by running the old code.
- **Module group**: the files one task rewrites (listed in `tasks.md`).
- **Public export**: any runtime export of a module that another file, a test, `packages/lychgate-mcp/` or `action/` imports.

## R1 The existing tests are the oracle

- R1.1 The system shall keep `tests/fixtures/core-rebuild-baseline.json`, written by task 1 before any rewrite, listing every pre-existing test file with its count of `it(` and `test(` calls. A test (`tests/core-rebuild-guard.test.ts`) shall fail when a listed file is missing or has a lower count.
- R1.2 The same test shall fail when any file under `tests/` contains `.skip(`, `.todo(`, `.only(`, `xit(`, `xdescribe(` or `it.fails`.
- R1.3 A pre-existing test file may change only to follow an import path or a renamed export. The task line in `KIRO_USAGE.md` shall list each such file and say what changed, or say "pre-existing tests touched: none".
- R1.4 The system shall never loosen an assertion, widen a tolerance, remove a case or replace a value with `expect.anything()` in a pre-existing test.
- R1.5 `tests/fixtures/classify-oracle.ts` (the frozen pre-epitaph `classify()`) and `tests/helpers.ts` shall stay as they are unless a renamed export forces an import change (R1.3).

## R2 Pin tests

- R2.1 Each task that rewrites a module group (tasks 1 to 7) shall first add `tests/pin-<group>.test.ts`, with the group names in `tasks.md`. Tasks 8 to 10 add `tests/pin-ui-<part>.test.ts`.
- R2.2 For every public function in the group, the pin test shall hold a fast-check property: it never throws for any `fc.string()` (or `fc.fullUnicodeString()`) input where its parameter is a string, and, where one exists, it is idempotent or round-trips.
- R2.3 The pin test shall hold a characterisation table of at least 12 inputs per group. The inputs shall be real-world: taken from existing tests, `tests/fixtures/`, `lib/presets.ts`, the brief, or well-known public URLs written as strings. No test shall use the live network.
- R2.4 The answers in a characterisation table shall come from running the old code (a throwaway script or a first test run that prints them), never from reading the code and guessing. The table's leading comment shall say it was recorded from the old code and give the date.
- R2.5 The pin test shall pass on the old code before the old file is removed. The transcript shall show that run.
- R2.6 The system shall keep `tests/fixtures/core-rebuild-exports.json`, written by task 1, listing the runtime export names of every file under `lib/` and every `components/**/*.tsx?` file. A test shall fail when a name disappears from a module, unless the task line records a rename (R1.3) and the fixture is updated in the same task.

## R3 Rewrite procedure

- R3.1 The system shall write each new file from the requirement text, the design and the tests, not by editing the old file in place.
- R3.2 Before writing, the agent shall copy the old file's `git show HEAD:<path>` output to a scratch path outside the repository (`/tmp/core-rebuild/<path>`), then remove the old file from the working tree. It shall not read the scratch copy to write code. It may read it, or `git show`, only (a) to take a constant or an error message the spec does not state, or (b) to explain a failing test it cannot explain from the spec. The task line shall list each such read.
- R3.3 The new file shall keep the old path and the same public export names and signatures. A change needs a task-line entry (R1.3).
- R3.4 After a task, no file named `*.old.*`, `*.bak`, `*.orig` or `*.legacy.*` and no `legacy/` directory shall exist under `lib/`, `components/` or `app/`.
- R3.5 WHEN a pin test or a pre-existing test fails after the rewrite, the agent shall fix the new code. It shall not change the test (R1.4) and shall not restore the old file.

## R4 Gate and records, for every task

- R4.1 A task is done only when `pnpm test`, `pnpm typecheck`, `pnpm secret-scan` and `pnpm build` pass.
- R4.2 WHEN a rewritten file is bundled by the Action or the MCP server (`lib/classify/*`, `lib/extract/*`, `lib/fetch/*`, `lib/net/*`, `lib/github/*`, `lib/scan/*`, `lib/archive/*`, `lib/patch/replacement.ts`, `lib/util/url.ts`), the task shall run `pnpm action:build` and `pnpm mcp:build` and leave the committed bundles fresh (`tests/action.test.ts`).
- R4.3 The task shall tick itself in `tasks.md` and add one dated line to the section "Milestone 6: core-rebuild" of `KIRO_USAGE.md` (task 1 creates the section). The line shall name each file rewritten, the number of pre-existing tests that import it (R4.4), the name of the pin test with its property and table counts, any read of the old code (R3.2) and the R1.3 statement.
- R4.4 "Pre-existing tests that import it" shall be the count of baseline test files (R1.1) whose source imports the module, found by a search, and printed in the transcript.

## R5 Constraints

- R5.1 The system shall add no entry to `dependencies` or `devDependencies` in `package.json`. A test shall compare the two lists with the list recorded in the baseline fixture.
- R5.2 The system shall make no network call except through `lib/fetch/http.ts`, the fixed-host writers (`lib/fix/github.ts`, `lib/report/store.ts`) and the browser `fetch` of the app's own `/api/*` routes. A static test shall scan `lib/`, `components/` and `app/` for `fetch(`, `undici` and `node:http(s)` outside an allow-list recorded in the baseline fixture.
- R5.3 No task shall write a `.env` file or put a secret in a file. `pnpm secret-scan` shall stay green.
- R5.4 Public text shall credit Demir / demir-sama only.
- R5.5 No task shall edit `app/globals.css`, any file under `.kiro/steering/`, `.kiro/agents/` or `packages/lychgate-mcp/src/`, or a spec other than this one. IF a task needs such an edit, THEN it shall stop and say so.

## R6 Task 1: `lib/util/`, `lib/scan/types.ts`, `lib/scan/input.ts`

- R6.1 The URL helpers of `lib/util/url.ts` shall keep canonicalisation idempotent: for every string for which the canonicaliser returns a value, canonicalising that value returns the same value.
- R6.2 The URL helpers shall never throw for any string, and shall return the same answers as the table of R2.3.
- R6.3 The cache of `lib/util/cache.ts` shall keep its get, set and expiry behaviour and its size bound as pinned. It shall never throw for any string key.
- R6.4 The in-memory limiter of `lib/util/ratelimit.ts` shall keep its window, its limit semantics and its `retryAfter` value as pinned, with an injected clock.
- R6.5 `lib/scan/types.ts` shall keep every type and constant it exports, with the same names. `lib/scan/input.ts` shall keep `ScanInputSchema` accepting and refusing the same inputs (R2.3 table), including that `kind: "docs"` is not accepted.

## R7 Task 2: `lib/extract/`

- R7.1 `extractMarkdownLinks` shall return, for every string, the same links, order and line numbers as the old code on the table of R2.3.
- R7.2 Each link's span shall address the original string. For a document that starts with a byte-order mark, every span shall equal the span of the same document without the mark, shifted by one. A property shall pin this (fix-it task 1).
- R7.3 The extractor shall return an empty list, not throw, for the empty string and for any string of control characters.
- R7.4 The extractor shall keep the link kinds it finds today (inline, reference, autolink, bare URL, HTML anchor) and shall find no link inside a fenced or indented code block, as pinned.
- R7.5 The system shall keep the 300-link cap and its dedupe rule exactly as pinned.

## R8 Task 3: `lib/classify/`

- R8.1 `classify(ev)` shall return the same verdict, confidence and reasons as `tests/fixtures/classify-oracle.ts` for every generated evidence object with no `epitaph`.
- R8.2 `classify` shall keep the verdicts of epitaph R2.6 and R2.2 to R2.5 (epitaph is ghost 0.85, a drift match at 0.8 or more is living, no app-shell Restless with an epitaph).
- R8.3 `detectEpitaph` shall keep epitaph R1.1 to R1.8: the seven phrases and no others, the 1,200 and 300 caps, text before title, never throws, result is a collapsed substring.
- R8.4 `parseHtml` shall return title and visible text for the fixtures `tests/fixtures/vine.html` and the HTML strings of the table (R2.3), and shall not throw for any string. It shall return within 1,000 ms for a 512 KB string of nested tags and for a 512 KB string of one repeated character.
- R8.5 The soft-404 and parked-page signals in `signals.ts` shall return the same booleans as pinned on the table, and shall use no regular expression with nested or overlapping unbounded quantifiers (shown by the timing property of R8.4).
- R8.6 `lib/classify/*` shall name no host. `vine.co` and `plus.google.com` stay in tests, fixtures and `lib/presets.ts` only.

## R9 Task 4: `lib/archive/`, `lib/domain/`

- R9.1 The snapshot picker shall return the latest snapshot at or before the cite date, or none (testing steering), and shall pick the same snapshots as the table.
- R9.2 The CDX and availability parsers shall return "no snapshot" or an empty list, never throw, for any string and for any JSON value, including `null`, arrays of wrong shape and huge numbers.
- R9.3 Archive lookups shall keep their cache behaviour and the per-host cooldown and bounded retry (scanner-classifier R3.5) as pinned by `tests/backoff.test.ts`.
- R9.4 The RDAP helper shall keep the IANA bootstrap lookup, the registration-date parse and the "recently registered since cited" rule as pinned in `tests/rdap.test.ts` and the table, and shall return "unknown" for any malformed answer.
- R9.5 The DNS-over-HTTPS helper shall confirm NXDOMAIN only on an `NXDOMAIN` answer from the second resolver (scanner-classifier R5.11) and shall treat every other answer, error or malformed body as "not confirmed".
- R9.6 Every request these modules make shall go through `lib/fetch/http.ts` with the injected transport and resolver, as today.

## R10 Task 5: `lib/github/`, `lib/scan/`

- R10.1 `isRepoName` and the slug parser shall accept and refuse the same strings as pinned. `lib/fix/` shall keep importing the one definition.
- R10.2 The GitHub reader shall keep: README plus at most 20 Markdown files, cite dates from git history, `canAfford()` rate-limit awareness, no token in the default path.
- R10.3 `analyzeTarget` shall keep the epitaph rules R3.1 to R3.5 and R4.1 to R4.2 of the epitaph spec and the drift rule (deep links only).
- R10.4 `runScan` shall keep the 300-link cap, the 270 s budget, concurrency 8 per host, the soft-404 `probeBudget`, the order and shape of streamed events (`status`, `meta`, `result`, `done`) and the summary arithmetic, as pinned by `tests/engine.test.ts` and `tests/route.test.ts`.
- R10.5 `collectSite` and the other `sources` functions shall keep the fixed refusal messages of ship-polish R5 and the "No links found on that page." message.
- R10.6 `wayBackCount` shall return `{ broken, dead, drifted, withWayBack }` with `withWayBack <= broken` and `broken = dead + drifted`, and `wayBackLine` shall keep the sentence of epitaph R6.7, with no digit in its template and no `%`.

## R11 Task 6: `lib/patch/`, `lib/report/report.ts`

- R11.1 `patchMarkdown` shall change only the targeted URLs: for any document and any replacement map, removing the targeted spans from the old and the new text leaves equal strings (testing steering).
- R11.2 The unified diff shall apply: for any document and map, applying the diff to the old text gives the patched text.
- R11.3 `preferredChoice`, `basisOf`, `basisMap` and `replacementMap` shall keep epitaph R5.1 to R5.5 and R5.8: no "replacement" without a `found` value, only tombstone, ghost and zombie are chosen automatically, and a `touched` choice is never overwritten.
- R11.4 The replacement finder shall keep resurrection-engine R4.1 to R4.13 as pinned in `tests/replacement.test.ts`: GitHub rename through `GitHubClient.repo()`, same-domain redirect, capped sitemap, verified Living before it is offered, sitemap-index document order on equal scores.
- R11.5 The lookup helpers shall keep `lookupTargets` at most 20 links and `runPool` at most two at a time.
- R11.6 `lib/report/report.ts` shall recompute health on the server, cap `epitaph` at 300 characters, and reject the same bodies as `tests/report.test.ts` and the table do.

## R12 Task 7: `lib/fetch/`, `lib/net/` (security code)

- R12.1 The system shall keep the same limits, constants and error messages: ports 80, 443, 8080 and 8443 only, no credentials in URLs, no internal hostnames, 8 s timeout, 5 redirects, 512 KB body cap, 8 requests per host, HEAD then GET. The characterisation table shall compare every message byte for byte.
- R12.2 The task shall add a second test file, `tests/adversarial-net.test.ts`, before the rewrite. It shall pass on the old code and shall hold at least one case, with the expected refusal, for each of: private ranges (10/8, 172.16/12, 192.168/16), loopback (127/8, `::1`, `localhost`), link-local (169.254/16, `fe80::/10`), cloud metadata (`169.254.169.254`, `fd00:ec2::254`), IPv4-mapped IPv6 (`::ffff:127.0.0.1`, `::ffff:7f00:1`), NAT64, 6to4 and Teredo forms, CGNAT (100.64/10), decimal (`2130706433`), hex (`0x7f000001`), octal (`0177.0.0.1`) and short (`127.1`) hosts, userinfo (`http://a@127.0.0.1/`, `http://127.0.0.1@example.com/`), a redirect from a public host into each private class, a redirect that changes scheme or port to a refused one, a resolver double that returns a public address first and a private one at connect time (DNS rebinding), a resolver that returns a mix of public and private addresses, and port tricks (`:0`, `:22`, `:65536`, `:80@`, a trailing dot host).
- R12.3 Every address a resolver returns shall be global unicast, or the request is refused, and the dialled address shall be checked again at connect time.
- R12.4 No code path shall reach a socket before the policy check. A test with a transport double that fails the test when called shall show it for every refused case of R12.2.
- R12.5 The task shall not tick itself. It shall add the line "Owner review: pending" under its entry in `tasks.md` and in the `KIRO_USAGE.md` line, and stop. The owner replaces it with "Owner review: approved <date>" after reading the diff.
- R12.6 `tests/core-rebuild-gate.test.ts`, written by task 7, shall fail when any of tasks 8 to 11 is ticked while task 7 has no "Owner review: approved" line.

## R13 Task 8: `useScan`, `ScanForm`, `Presets`, `Summary`, `Scanner`

- R13.1 `components/Scanner.tsx` shall become the composition root and shall be at most 300 lines. Each new file shall be at most 300 lines.
- R13.2 The scan lifecycle (idle, running, done, failed, aborted) shall be a pure reducer in `components/graveyard/scanState.ts`, with no React import, and a thin hook `components/graveyard/useScan.ts` that reads the NDJSON stream and dispatches to it.
- R13.3 For any sequence of events, the reducer shall never throw, shall keep `results.length <= total` when a total is known, and shall end in `done` or `failed` after `done` or an error event. A property shall pin it, together with a table of recorded event streams.
- R13.4 The hook shall abort the previous request when a new scan starts and when the component unmounts, and shall clear its token-free state on abort.
- R13.5 `ScanForm`, `Presets` and `Summary` shall keep the labels, `aria-*` attributes, ids, class names and DOM structure of the old components for the same props. `renderToStaticMarkup` of each, for the inputs in the table, shall equal the markup recorded from the old code after the class-name set and tag structure are compared (R13.6).
- R13.6 The pin test shall compare, per fixed props, the multiset of class names and the nested tag-and-attribute outline of the old markup (text content and generated ids excluded) with the new markup.
- R13.7 The Website field shall keep ship-polish R5 behaviour (`type="text"`, `inputMode="url"`, inline `role="alert"` error, focus on failure). The lost-web line shall keep `role="status"` and epitaph R6.
- R13.8 `scripts/qa/mobile-390.mjs` shall pass at 390, 360 and 320 px, Night and Daylight, against the dev server.

## R14 Task 9: `GraveList`, `GraveCard`, `LastWords`, `Plot`, `HealthGauge`, `icons`, `GateScene`

- R14.1 The new files shall keep class names, DOM structure and accessible names (R13.5, R13.6) for the recorded props.
- R14.2 `GraveList` shall own the sort (worst first, then arrival order), the filter and the `j`/`k` walking, and the keyboard handler shall be a pure function that a property test drives with generated key sequences: the focused index stays inside the list, and it never changes for any other key.
- R14.3 `GateScene` shall keep the doors open only while a scan runs and `--fog = max(0.12, (100 - health) / 100)` for every health from 0 to 100 (haunted-design steering).
- R14.4 `icons` shall keep one icon per class, each with `currentColor` and a text class label next to it, and exactly seven classes in `ORDER`.
- R14.5 `LastWords` shall keep epitaph R7.1 and R8.1 (text only, label "Its last words", only for a ghost with `epitaph`).
- R14.6 `HealthGauge` and `Plot` shall render for every health from 0 to 100 and for 0 to 300 results without throwing, and keep their role and label attributes.

## R15 Task 10: `Seance`, `FixPanel`, `useLookups`, `ReportView`, `lib/sound`

- R15.1 `Seance` shall keep the native `dialog` behaviour, focus on open and return on close, Esc, the script-free sandboxed Wayback frame (the `sandbox` attribute with no `allow-scripts`), the three-way choice and the "Look for a living replacement" button that makes one request per press.
- R15.2 `FixPanel` shall keep fix-it R4: password field, token only in component state, cleared in `finally` and on close, never in storage, cookie, URL or console, and the static checks of `tests/fix-ui.test.ts`.
- R15.3 `useLookups` shall keep at most 20 lookups per press, two at a time, none without a press, and shall never overwrite a `touched` choice.
- R15.4 `ReportView` shall render the same results as before for a shared report, escape every field, and show the epitaph quotation.
- R15.5 `lib/sound/sound.ts` shall stay off by default, create no `AudioContext` before the person turns sound on, synthesise every sound (no sample file, no `fetch`), and never throw when `AudioContext` is missing.
- R15.6 The browser pass (Playwright and `scripts/qa/mobile-390.mjs`) shall be recorded in `docs/kiro-runs/`. IF `axe-core` is not installed, THEN the record shall say the axe run was not done and is left to the owner (R16.4).

## R16 Task 11: final gate and docs

- R16.1 The system shall add `docs/KIRO_PROVENANCE.md` with one table row per `.ts` and `.tsx` file under `lib/`, `components/` and `app/`, and no row for a file that does not exist. Columns: File, Written by, Evidence.
- R16.2 "Written by" shall be one of `Kiro`, `outside Kiro`, `mixed`. `Kiro` means the whole current file was written by a Kiro run and carries a run log name that exists in `docs/kiro-runs/`. `mixed` means a Kiro run edited a file first written outside Kiro, or the reverse, and names the log. `outside Kiro` is the default and needs no log.
- R16.3 A file is `Kiro` only if this milestone (or an earlier Kiro task that created it) wrote it. The task shall decide from `KIRO_USAGE.md` and `git log --follow`, shall not guess, and shall write `outside Kiro` when the history does not show a Kiro run.
- R16.4 `README.md` and `KIRO_USAGE.md` shall gain "Milestone 6: core-rebuild" (what Kiro wrote, what an owner or assistant changed, what is still outside Kiro, including any `outside Kiro` file named in the provenance table), update the Kiro scorecard counts (spec folders as `ls .kiro/specs` shows them, transcripts, test files), and state which checks were not run (axe, screenshot comparison, owner review).
- R16.5 A test shall compare the scorecard counts in `README.md` and `KIRO_USAGE.md` with the disk (spec folders, transcript files, test files) as `tests/ship-polish-docs.test.ts` does.
- R16.6 The document shall not claim the haunted look, the demo video or the deploy were made in Kiro.
- R16.7 The milestone is done when `pnpm test`, `pnpm typecheck`, `pnpm secret-scan` and `pnpm build` pass, all eleven tasks are ticked, and task 7 has "Owner review: approved".

## Manual checks, not tests

- Screenshot comparison of production before and after, at 1280 and 390 px, Night and Daylight, run by the owner and recorded in `docs/kiro-runs/`.
- axe at 1280, 390 and 320 px (Night and Daylight) after tasks 8 to 10, run by the owner if `axe-core` is not installed.
- The owner's read of the task 7 diff.
- The four-link manual check in the README after the deploy.

## Assumptions (no answer was given, so these were chosen)

- A1. The brief's file names are the truth where they differ from the tree. `ReportView` is `components/ReportView.tsx`, `useLookups` is `components/graveyard/useLookups.ts`, and `Scanner.tsx` is 754 lines today.
- A2. The static-markup comparison (R13.6) stands in for a browser comparison inside the suite. The browser and screenshot checks stay manual.
- A3. Recording the characterisation answers with a throwaway script is allowed, and the script is not committed.
- A4. The agent may not install `axe-core` or any package (R5.1).
