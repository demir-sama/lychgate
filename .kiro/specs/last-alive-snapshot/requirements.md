# last-alive-snapshot: requirements (EARS)

Status: written in Kiro CLI on 30 Nov 2026, before any code, from `docs/kiro-briefs/last-alive-snapshot-brief.md`. Tasks are in `tasks.md`, design in `design.md`.

## Why this spec exists

`POST /api/scan` of `https://vine.co/` with `citeDate` 2012-06-01 returns Ghost (correct) with the snapshot `20261129005438` and `beforeCite: false`. That capture is the eulogy. Vine launched in 2013, so nothing exists from before the cite date, and `analyzeTarget` falls through to `findSnapshot(url, null)`. That call asks CDX for the last three 200 rows (`limit=-3`), which for vine.co are all eulogies. The product then offers the farewell page as the way back. Wayback also holds long, ordinary captures of vine.co from before the shutdown (2016 and January 2017). Those are the useful ones.

Causes this spec fixes, not the host:

1. `findSnapshot` and `pickSnapshot` in `lib/archive/wayback.ts` choose by date and status only. They never look at what a capture says.
2. The CDX query sees only the last three rows, so a run of recent eulogies hides every older capture.
3. The card says "Latest surviving copy" for an after-cite fallback, which is false when that copy is a farewell notice.

## Rule (verbatim from the owner)

When the link is a tombstone, ghost, or zombie, the snapshot you offer is the newest capture that is not itself an epitaph. Use the existing epitaph phrase list (`EPITAPH_PHRASES`, `detectEpitaph`, `EPITAPH_MAX_TEXT` in `lib/classify/signals.ts`). If a before-cite capture exists and is not an epitaph, keep it and set `beforeCite` true. If the only captures are epitaphs, offer none and say so. Never label an epitaph capture as the way back.

## Scope and constraints

- Seven classes stay seven. No new class, theme, page, colour or font. No visual restyle.
- No change to the SSRF guard (`lib/fetch/guard.ts`, `lib/fetch/http.ts`), `lib/fix/redact.ts`, limiter settings, the 300-link cap, the 270 s budget, the thresholds `EPITAPH_MAX_TEXT` and `EPITAPH_MAX_SENTENCE`, or the phrase list. The brief forbids retuning them to make fixtures pass.
- No host is named in product code. `vine.co` appears only in tests, fixtures and the existing preset.
- No new dependency. No test depends on the live network.
- The MCP server tools and the mirror/resurrect flow are not changed (see design, "What does not change").
- Out of scope: new spirit classes, restyle, more pull requests, editing earlier `KIRO_USAGE.md` history (append only).

## Definitions

- **Capture**: a Wayback CDX row with status 200 and a 14-digit timestamp (the `Snapshot` type in `lib/archive/wayback.ts`).
- **Epitaph capture**: a capture whose raw archived HTML, read with `parseHtml` (`lib/classify/html.ts`), gives `detectEpitaph(title, text) !== null`.
- **Body reader**: a function `(snapshot) => Promise<string | null>` that returns the raw archived HTML of a capture, or `null` when it cannot. In production it is `fetchSnapshotHtml`. In tests it returns fixture HTML per timestamp.
- **Alive capture**: a capture that is not an epitaph capture. A capture whose body the reader cannot return (`null`, a throw) is alive for this purpose, because an unreadable body is not proof of an epitaph.
- **Dead class**: tombstone, ghost or zombie. Drifted is not a dead class here.
- **Before-cite**: a capture whose timestamp is on or before the cite date, compared as `toWaybackTimestamp(citeDate)` as `pickSnapshot` already does.

## R1 The chooser (pure)

- R1.1 The system shall export `chooseLastAlive(input)` from `lib/archive/last-alive.ts`, with `input = { rows: Snapshot[], citeDate?: Date | null, readBody: (s: Snapshot) => Promise<string | null>, maxFetches?: number }`, returning `Promise<{ snapshot: Snapshot, beforeCite: boolean } | { none: "epitaphs" } | { none: "empty" }>`. It shall perform no I/O except calls to `readBody`, and shall import no module that does network access.
- R1.2 The chooser shall consider only rows with status `200` and a 14-digit timestamp, de-duplicated by timestamp, and at most the newest `LAST_ALIVE_MAX_ROWS` (240) of them. It shall not depend on the order of `rows`.
- R1.3 WHEN there are no usable rows, the chooser shall return `{ none: "empty" }` and call `readBody` zero times.
- R1.4 WHEN `citeDate` is given and at least one row is before-cite, the chooser shall search the before-cite rows only. IF it finds an alive capture, THEN it shall return the newest alive before-cite capture with `beforeCite: true`. A later alive capture shall not replace it.
- R1.5 WHEN `citeDate` is given and no row is before-cite, or `citeDate` is absent, the chooser shall search all rows and return the newest alive capture with `beforeCite: false`.
- R1.6 WHEN the searched rows contain no alive capture, the chooser shall return `{ none: "epitaphs" }`.
- R1.7 The chooser shall decide a row is an epitaph capture only by `detectEpitaph(info.title, info.text)` where `info = parseHtml(body)`. It shall not read `EPITAPH_MAX_TEXT` or the phrases itself, and shall not alter them.
- R1.8 The chooser shall return only a row it has examined and found alive (a row whose body was read and gave no epitaph, or whose body was unreadable). It shall never return a row for which `detectEpitaph` returned a sentence, for any input, including inputs where the epitaph rows are not contiguous.
- R1.9 The search shall check the newest searched row first. WHEN that row is alive, the chooser shall make exactly one `readBody` call.
- R1.10 WHEN the newest searched row is an epitaph capture, the chooser shall search the older rows by bisection, on the assumption that a site which has become an epitaph does not come back. For `n` searched rows it shall make at most `1 + ceil(log2(n))` `readBody` calls, and never more than `maxFetches` (default `LAST_ALIVE_MAX_FETCHES`, 12). For rows that follow the assumption, the result shall equal the newest alive row found by reading every row.
- R1.11 The chooser shall treat a `readBody` that rejects, throws, or returns `null` or a non-string as "unreadable" and shall continue. It shall never throw.
- R1.12 The chooser shall call `readBody` at most once per timestamp in one call.
- R1.13 The chooser shall make no call to `readBody` for a row outside the rows it must search by R1.4 and R1.5 (no reading of after-cite rows when before-cite rows exist).

## R2 The three fixtures

- R2.1 Fixture A: no row is before the cite date, the newest row is a short epitaph page, an older row is a long ordinary page. The chooser shall return the older row with `beforeCite: false`.
- R2.2 Fixture B: a before-cite row is not an epitaph (rows after the cite date may be epitaphs). The chooser shall return that row with `beforeCite: true`.
- R2.3 Fixture C: every row is an epitaph. The chooser shall return `{ none: "epitaphs" }`.
- R2.4 The fixtures shall be data in the test: CDX rows plus a body reader that returns, per timestamp, the short farewell page (`tests/fixtures/vine.html`) or a generated ordinary page whose visible text is at least `EPITAPH_MAX_TEXT` characters. No test shall use the network, and no test shall change `EPITAPH_MAX_TEXT` or the phrase list.

## R3 Listing captures

- R3.1 The system shall export `listCaptures(url, deps)` from `lib/archive/wayback.ts`, returning `Promise<Snapshot[]>` built from one CDX query with `collapse=timestamp:6` (one row per month), `filter=statuscode:200` and `limit=-240`, through `safeFetch` and the existing `ArchiveDeps`. It shall reuse `cdxQuery`, `parseCdx` and the CDX cache (`cdxCache`), with a cache key that differs from the `findSnapshot` keys.
- R3.2 A failure of the CDX query shall reject with the same `CDX HTTP <n>` style error as `findSnapshot`. It shall not call the Availability API, because that API returns one capture and cannot list.
- R3.3 `findSnapshot`, `pickSnapshot`, `parseCdx` and `fetchSnapshotHtml` shall keep their current behaviour, signatures and `limit=-3` queries, so every existing caller and test is unchanged.
- R3.4 `listCaptures` shall make no request other than to `web.archive.org` through `safeFetch`.

## R4 The scan uses the rule

- R4.1 The system shall export `findLastAlive(url, citeDate, deps, readBody?)` from `lib/archive/last-alive.ts`. It shall return `{ snapshot: Snapshot | null, beforeCite: boolean, onlyEpitaphs: boolean }` and shall never throw.
- R4.2 `findLastAlive` shall first call `findSnapshot(url, citeDate, deps)` (the call `analyzeTarget` makes today). WHEN it returns a capture, `findLastAlive` shall run `chooseLastAlive` on that one row. IF the result is a capture, THEN `findLastAlive` shall return it (`beforeCite` as the chooser says, and `true` only when a cite date exists), with `onlyEpitaphs: false`.
- R4.3 WHEN the first call returned no capture, or its capture is an epitaph capture, `findLastAlive` shall call `listCaptures`, add the first call's capture to the rows, and run `chooseLastAlive` on all of them.
- R4.4 WHEN the final chooser result is `{ none: "epitaphs" }`, `findLastAlive` shall return `snapshot: null` and `onlyEpitaphs: true`. WHEN it is `{ none: "empty" }`, it shall return `snapshot: null` and `onlyEpitaphs: false`.
- R4.5 IF `listCaptures` fails and the first call returned no capture, THEN `findLastAlive` shall fall back to `findSnapshot(url, null, deps)` and return that capture with `beforeCite: false` and `onlyEpitaphs: false` (today's behaviour). IF `listCaptures` fails and the first capture is an epitaph capture, THEN it shall return `snapshot: null` and `onlyEpitaphs: false`, because an epitaph is never offered and "every capture is an epitaph" is not known.
- R4.6 `analyzeTarget` shall call `findLastAlive` in place of its resurrection-candidate `findSnapshot` calls only WHEN the verdict is tombstone, ghost or zombie, and it shall run those calls inside the existing `ctx.wayback` semaphore. For drifted (and the drift comparison block) it shall keep today's calls and behaviour.
- R4.7 `ScanContext` shall gain `lastAliveBudget` (40 per scan, like `driftBudget`). WHEN it is spent or the scan was aborted, `analyzeTarget` shall use today's `findSnapshot` calls for that link.
- R4.8 `analyzeTarget` shall use `fetchSnapshotHtml(snap, ctx.deps)` as the body reader, so the existing text cache and the SSRF guard apply. No other network call shall be added.
- R4.9 WHEN a snapshot is offered for a dead class with a cite date, `beforeCite` shall be true only if the offered capture is before-cite. WHEN no cite date exists, `beforeCite` shall be false, as today.
- R4.10 WHEN the verdict is a dead class and the result has `onlyEpitaphs`, `LinkResult.snapshot` shall be absent.
- R4.11 WHEN a healthy page is classified living, no Wayback request shall be added by this spec.

## R5 Result and report fields

- R5.1 `LinkResult` shall gain `onlyEpitaphs?: true`, set only when R4.4 says so, and absent otherwise. No existing field shall be renamed or changed in meaning.
- R5.2 `ResultSchema` in `lib/report/report.ts` shall accept `onlyEpitaphs: z.literal(true).optional()`. `toShared` shall copy it. A report that lacks the field shall still parse, and health shall still be recomputed on the server.
- R5.3 The shared report page shall show the same copy as the grave card (R6).

## R6 Copy

- R6.1 A pure function `snapshotNote(r)` shall return the one line to show, from the timestamp the result actually carries, using the date format `fmtTs` already gives.
- R6.2 WHEN the class is tombstone, ghost or zombie, `r.citeDate` is set, `r.snapshot` exists and `r.snapshot.beforeCite` is false, the line shall be exactly: `No snapshot from before this link was cited. Last version that was still alive: <date>.`
- R6.3 WHEN `r.snapshot.beforeCite` is true, the existing wording ("Closest copy before it was cited") shall stay.
- R6.4 WHEN `r.onlyEpitaphs` is true, the line shall be one line: `Every archived copy of this page is a farewell notice, so there is no way back to offer.`
- R6.5 For drifted links, for results without a cite date, and for any other case today's wording ("Latest surviving copy") shall stay.
- R6.6 `GraveCard` and `Seance` shall use `snapshotNote` and shall not hold the strings themselves. In the séance, WHEN `onlyEpitaphs` is true, the empty "Then" pane shall carry the R6.4 sentence and not "The Wayback Machine never captured this page".
- R6.7 The copy shall add no new class, icon, page, colour or font. Text colours keep at least 4.5:1 contrast in Night and Daylight. `j`/`k`, `s`, Daylight, sound off by default and the skip link keep working.
- R6.8 The line shall be plain text. The date shall come from the 14-digit timestamp, never from page content.

## R7 Fix it, patch and counts

- R7.1 WHEN a dead link has `onlyEpitaphs`, it has no snapshot, so `preferredChoice`, `defaultChoice`, the patch, the diff, the PR description, `/api/fix` payloads and `wayBackCount` shall treat it as having none (no change in code is needed; a test shall pin it).
- R7.2 The "Why" basis `snapshot-after-cite` shall keep its meaning (an alive capture after the cite date). It shall never describe an epitaph capture, because none is offered.

## R8 MCP text

- R8.1 The `classify_url` and `scan_links` text blocks shall include the R6.4 sentence for a result with `onlyEpitaphs`, and the R6.2 sentence for a dead result with a cite date and `beforeCite: false`, each on one line.
- R8.2 The tools `find_snapshot`, `check_drift`, `suggest_replacement` and `resurrect_page` shall be unchanged. They shall keep using `findSnapshot` as today.

## R9 Safety, process and honesty

- R9.1 Page text read from a capture is untrusted. It shall be parsed and tested only. It shall never be copied into a result, a log, a URL, a shell command or HTML. The result carries timestamps and a boolean only.
- R9.2 `readBody` shall be called only for a capture whose URL `listCaptures` or `findSnapshot` produced, and only through `fetchSnapshotHtml`, which builds a `web.archive.org` URL and goes through `safeFetch`.
- R9.3 The number of body reads for one link shall be at most `LAST_ALIVE_MAX_FETCHES` per `chooseLastAlive` call, and the number of `chooseLastAlive` calls for one link at most two.
- R9.4 No existing test shall be weakened, skipped or deleted. WHEN a task finds that an existing assertion fails only because a dead link now causes one more archive request, the task shall stop, record it in `KIRO_USAGE.md`, and leave the decision to the owner.
- R9.5 Every task shall run in Kiro CLI through `scripts/kiro/run-task.sh last-alive-snapshot <n>` with the `gravedigger` agent, its transcript shall be in `docs/kiro-runs/`, and `KIRO_USAGE.md` shall gain one appended dated line per task in a new section "Milestone 8: last-alive-snapshot" with the three headings of earlier milestones (what Kiro wrote, reviewed and changed outside Kiro, still not built in Kiro). It shall not claim the haunted UI or the original scanner as Kiro's work.
- R9.6 WHEN a task changes a file under `lib/` that the Action or the MCP server bundles, the task shall run `pnpm action:build` and `pnpm mcp:build`, because `tests/action.test.ts` compares the committed bundle with a fresh build.
- R9.7 The milestone is done when `pnpm test`, `pnpm typecheck` and `pnpm secret-scan` pass and the three fixtures pass. The live check below is a manual step and not a test.

## Manual check, not a test

After deploy, a fresh scan of the "the lost web" preset (cite date 2012-06-01) against https://lychgate-taupe.vercel.app shall show the snapshot of `https://vine.co/` from 2016 or early 2017, not from 2026. CDX lists long vine.co captures up to early February 2017, so the honest answer may be 2017. The rule is not special-cased for that date. A person records the timestamp the rule gave in `KIRO_USAGE.md`. If the production answer is still a 2026 capture, record that too and say why.

## Assumptions (no answer was given, so these were chosen)

- A1. A site that becomes an epitaph does not come back, so searching by bisection is sound. A site that is later restored, or an alternating run (alive, epitaph, alive), can make bisection return an older alive row than the newest one. The returned row is still verified alive (R1.8), so the product never offers an epitaph. The loss is a slightly older copy.
- A2. The month is the resolution of the list (`collapse=timestamp:6`). The first capture of a month is the one sampled, so the offered copy is the newest alive sampled row, which can be some days older than the newest alive capture overall.
- A3. Non-HTML rows (images, PDFs at the same address) are not filtered out of the CDX query, because the existing `cdxQuery` sends one `filter`. A non-HTML capture reads as alive. For the page addresses this scanner checks this is rare, and it is not worse than today.
- A4. Zombie captures from after a domain was re-registered (parked pages) are not epitaphs by the phrase list. This spec does not change that; they can still be offered as before.
- A5. The optional sentence "The cite date is before the earliest capture." from the brief is not added: it would need the earliest capture's timestamp on every result, a larger schema change than the owner's wording needs.
