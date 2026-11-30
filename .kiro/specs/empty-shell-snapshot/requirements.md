# empty-shell-snapshot: requirements (EARS)

Status: written in Kiro CLI on 30 Nov 2026, before any code, from `docs/kiro-briefs/empty-shell-snapshot-brief.md`. Tasks are in `tasks.md`, design in `design.md`. It extends the merged spec `last-alive-snapshot` and keeps all of its behaviour.

## Why this spec exists

After `last-alive-snapshot` (PR #22), `POST /api/scan` of `https://vine.co/` with `citeDate` 2012-06-01 returns the snapshot `20180430154224` with `beforeCite: false`. That capture is a 4,883-byte loader page: `<title>Vine</title>`, an empty Ember mount point, a loading spinner, no readable text and no farewell wording. `detectEpitaph` finds no phrase, so the chooser calls it alive and offers it as the way back. Wayback also holds the real pages (146 to 176 KB compressed, January 2016 to `20170201004154`) and loader shells (2.5 to 3.5 KB) from `20170301002945` on.

Cause this spec fixes, not the host: `chooseLastAlive` knows one kind of dead capture, the epitaph. A page that has almost nothing in it is just as useless as a way back.

## Rule (from the owner)

When picking the last-alive snapshot for a tombstone, ghost or zombie, a capture that is a **dead shell** counts as dead, the same as an epitaph. Never offer it as the way back. A dead shell is a page with almost nothing in it.

## Measured facts (from the brief, real captures read with the repo's own `parseHtml`)

| Capture | Body as the reader returns it | `text` | `links` | `metaRefresh` |
| --- | --- | --- | --- | --- |
| vine.co 20160101 to 20170201 (real, script-rendered) | 0.9 to 1.07 MB, the reader keeps the first 512 KB | 0 | 0 | none |
| vine.co 20170301 to 20191203 (dead loader) | 4,883 | 0 | 0 | none |
| microsoft.com/windows/ie/ie6/ 20070520022904 ("File has moved") | 325 | 0 | 0 | `0;URL=/windows/ie/ie6/default.mspx` |
| del.icio.us/popular 20060221111722 | 22,752 | 5,672 | many | none |
| geocities Lakes 20000929044227 | 9,212 | 1,350 | many | none |

Visible text alone cannot tell the real vine.co pages from the loader (both give 0). The definition therefore also looks at how much page there is, and it must not drop the ie6 redirect stub, which is a real way back because Wayback follows its redirect.

## Scope and constraints

- Seven classes stay seven. No new class, theme, page, colour or font. No change to card or report wording.
- No change to `EPITAPH_MAX_TEXT`, `EPITAPH_MAX_SENTENCE`, `EPITAPH_PHRASES`, `detectEpitaph`, the SSRF guard (`lib/fetch/`), `lib/fix/redact.ts`, limiter settings, the 300-link cap or the 270 s budget. Nothing is retuned to make a fixture pass.
- No host named in product code. `vine.co` and the other hosts appear only in tests, fixtures and the existing preset.
- No new dependency, route or network call. No test uses the network or files outside `tests/`.
- Out of scope: new spirit classes, restyle, more pull requests, editing earlier `KIRO_USAGE.md` history (append only), the MCP tools, the mirror flow.

## Definitions

- **Body**: the string a `readBody` function returns for a capture (in production `fetchSnapshotHtml`, which keeps at most the first 512 KB).
- **Epitaph capture**: as in `last-alive-snapshot`: `detectEpitaph(info.title, info.text) !== null` with `info = parseHtml(body)`.
- **Dead shell**: a capture whose body is a string, is not an epitaph capture, and meets all four conditions of R1.4.
- **Dead capture**: an epitaph capture or a dead shell.
- **Alive capture**: any other capture, including one whose body is unreadable (`null`, a throw, a rejection, a non-string).
- **Dead class**: tombstone, ghost or zombie.

## R1 The judgement (pure)

- R1.1 The system shall export `SHELL_MAX_TEXT = 200` and `SHELL_MAX_BYTES = 32768` from `lib/archive/last-alive.ts`, each with a comment that says what it measures and why it has this value. They shall not be defined in or imported from `lib/classify/signals.ts`, and `signals.ts` shall be unchanged by this spec.
- R1.2 The system shall export `judgeCapture(body: unknown): "epitaph" | "shell" | "alive"` from `lib/archive/last-alive.ts`. It shall do no I/O, import no module that does network access, call `parseHtml` at most once, and never throw for any input.
- R1.3 WHEN `body` is not a string, `judgeCapture` shall return `"alive"`.
- R1.4 WHEN `body` is a string and `detectEpitaph(info.title, info.text)` is not null, `judgeCapture` shall return `"epitaph"`, before any shell test. OTHERWISE it shall return `"shell"` when all of these hold, and `"alive"` when any does not:
  1. `info.text.length < SHELL_MAX_TEXT`;
  2. `body.length < SHELL_MAX_BYTES`;
  3. `info.links.length === 0`;
  4. `info.metaRefresh` is not set (undefined).
- R1.5 `body.length` is the length of the string. The boundaries are exact: text of 199 characters meets condition 1 and text of 200 does not; a body of 32,767 characters meets condition 2 and a body of exactly 32,768 does not.
- R1.6 `judgeCapture` shall not read `EPITAPH_MAX_TEXT` or a phrase pattern, and shall not alter them. The epitaph decision stays `detectEpitaph`.
- R1.7 `judgeCapture` shall be deterministic, and its answer shall not depend on the host or the URL, because it takes only the body.

## R2 The chooser

- R2.1 `chooseLastAlive` shall call `judgeCapture` on each body it reads and treat both `"epitaph"` and `"shell"` as dead. Its signature, its return type `LastAlive` and its input shall not change.
- R2.2 Every requirement of `last-alive-snapshot` R1.1 to R1.13 shall hold with "epitaph" read as "dead capture": normalise, at most 240 rows, newest searched row first, one read when it is alive, bisection with at most `1 + ceil(log2 n)` and at most `maxFetches` (default 12) reads, one read per timestamp, an unreadable body is alive, never throws, before-cite rows searched alone and after-cite rows never read when a before-cite row exists.
- R2.3 The chooser shall never return a row for which `judgeCapture` answered `"epitaph"` or `"shell"`, for any input, including inputs where the dead rows are not contiguous.
- R2.4 WHEN every searched row is a dead capture (any mix of epitaphs and shells), the chooser shall return `{ none: "epitaphs" }`. The name stays; it now means "no alive capture". No new `none` value shall be added.
- R2.5 WHEN the read cap is spent before an alive capture is verified, the chooser shall return `{ none: "empty" }` as before and shall not claim that all captures are dead.
- R2.6 The bisection assumption (a site that has died does not come back) shall be the one already recorded as A1 in `last-alive-snapshot`; it now covers shells as well as epitaphs.

## R3 Fixtures D, E, F, G

All are data in `tests/empty-shell.test.ts`: CDX-like rows plus a `readBody` function over generated bodies. No network.

- R3.1 Fixture D: the newest non-epitaph capture is a loader shell of about 4.9 KB (title "Vine", an empty mount point, no readable text, no links) and an older capture is script-rendered (zero readable text, more than `SHELL_MAX_BYTES` of script). The chooser shall return the older timestamp. A vine.co-shaped list (one row per month, 2016-01 to 2019-12; real up to and including `20170201004154`, shells from `20170301002945`) with citeDate 2012-06-01 shall give `20170201004154` with `beforeCite: false`, and the reads shall stay within `LAST_ALIVE_MAX_FETCHES`.
- R3.2 Fixture E: every capture is an epitaph or a shell (a mix). The chooser shall return `{ none: "epitaphs" }`.
- R3.3 Fixture F (good captures are not dropped), each judged `"alive"`: the ie6-shaped stub (325 characters, title "File has moved", `<meta http-equiv="refresh" content="0;URL=/windows/ie/ie6/default.mspx">`, no text); a page of about 1,350 characters of text with links; a page of 199 characters of text with no links that is otherwise a shell is `"shell"`, and the same page with 200 characters is `"alive"`; a page of exactly `SHELL_MAX_BYTES` characters with no text, no links and no refresh is `"alive"`, and one of `SHELL_MAX_BYTES - 1` is `"shell"`; a shell with one anchor (`<a href="/x">`) is `"alive"`.
- R3.4 Fixture G: with a before-cite shell and a before-cite real page, the chooser shall return the real page with `beforeCite: true`. WHEN the only before-cite capture is a shell, it shall be skipped and the chooser shall return `{ none: "epitaphs" }` without reading any after-cite row.
- R3.5 Fixtures A, B and C of `tests/last-alive.test.ts` shall pass unchanged.

## R4 Properties

- R4.1 For generated ascending rows, a boundary `k` and a generated per-row kind (`epitaph` or `shell`) for rows from `k` on, the result shall equal the newest alive row found by reading every row (`none: "epitaphs"` when `k` is 0), with at most `1 + ceil(log2 n)` reads, at most `LAST_ALIVE_MAX_FETCHES`, and one read per timestamp.
- R4.2 For arbitrary per-row kinds (`alive`, `epitaph`, `shell`, `null`, `throw`, `reject`), the returned row shall have been read and judged not dead (or unreadable), the call shall never throw, and shuffling the input rows shall give the same answer.
- R4.3 For arbitrary strings and arbitrary generated HTML, `judgeCapture` shall never throw and shall return one of the three words; a body whose `parseHtml` text is at least `SHELL_MAX_TEXT`, or that has a link, or a meta refresh, or is at least `SHELL_MAX_BYTES` long, shall never be `"shell"`.

## R5 The scan

- R5.1 `findLastAlive`, `analyzeTarget`, `ScanContext.lastAliveBudget`, `LinkResult.onlyEpitaphs`, `ResultSchema` and the card, séance and MCP copy shall keep their names, types and wording. No code outside `chooseLastAlive` (and the new `judgeCapture` and constants in the same file) shall change for the rule to apply.
- R5.2 WHEN the first capture `findLastAlive` reads is a shell, it shall list monthly captures exactly as it does for an epitaph, and the snapshot it returns shall not be a shell.
- R5.3 WHEN every capture is dead, `analyzeTarget` shall produce no `snapshot` and `onlyEpitaphs: true`, as today. The card line that says "farewell notice" is slightly narrow when some copies are shells. It shall not be changed here, because existing tests assert it.
- R5.4 A scan-level test with the fake transport and resolver shall show: a vine-shaped archive (real pages up to `20170201004154`, shells after) gives a snapshot on or before `20170201004154` whose body is a real page; the lost-web preset's other captures (an ie6-shaped redirect stub, a geocities-shaped page, a del.icio.us-shaped page and a plus.google.com-shaped page) keep their snapshots and are read once each.
- R5.5 The number of `readBody` calls per link shall stay within R9.3 of `last-alive-snapshot` (at most `LAST_ALIVE_MAX_FETCHES` per `chooseLastAlive` call, at most two calls).

## R6 What does not change

- R6.1 The MCP tools `find_snapshot`, `check_drift` and `resurrect_page`, the mirror flow (`/api/mirror`, `lib/mirror/`) and `lib/patch/replacement.ts` shall be unchanged. `find_snapshot` and `resurrect_page` without a timestamp can still return a shell capture. This is recorded in `design.md` and left to a later spec.
- R6.2 `lib/classify/signals.ts` shall not change: a static test shall pin `EPITAPH_MAX_TEXT`, `EPITAPH_MAX_SENTENCE` and `EPITAPH_PHRASES` (their values, and that `signals.ts` names neither `SHELL_MAX_TEXT` nor `SHELL_MAX_BYTES`).
- R6.3 `tests/last-alive-docs.test.ts` and every existing test shall stay green and unedited. IF an existing assertion conflicts with the rule (for example a fixture whose archive body is a tiny page), THEN the task shall stop, leave the test unchanged, and record the conflict in `KIRO_USAGE.md` for the owner.

## R7 Safety

- R7.1 Capture bodies are untrusted. `judgeCapture` shall return only one of three words. No body, title, text or link shall be copied into a result, a log, a URL or a shell command.
- R7.2 `judgeCapture` shall use no regular expression of its own. It shall compare lengths and test a link array and a refresh value, so a hostile body cannot make it slow beyond `parseHtml`'s own bounded cost.
- R7.3 No new network call and no new host. Reads still go through the injected `readBody` (in production `fetchSnapshotHtml`, which uses `safeFetch`).

## R8 Process and docs

- R8.1 Every task shall run in Kiro CLI through `scripts/kiro/run-task.sh empty-shell-snapshot <n>` with the `gravedigger` agent, test first, and its transcript shall be in `docs/kiro-runs/`.
- R8.2 `KIRO_USAGE.md` shall gain a new section "Milestone 9: empty-shell-snapshot" with the three headings of earlier milestones (what Kiro wrote, reviewed and changed outside Kiro, still not built in Kiro) and one appended dated line per task. No earlier text shall be edited. It shall not claim the haunted UI or the original scanner as Kiro's work.
- R8.3 The README bullet "The way back is a copy that was still alive" shall be extended in place: a capture that is a near-empty page (a loader or a blank shell, with no text, no links and no redirect) counts as dead like a farewell notice. The "Manual check" vine.co paragraph shall say the expected snapshot is a real page on or before `20170201004154`.
- R8.4 WHEN a task changes a file under `lib/` that the Action or the MCP server bundles, it shall run `pnpm action:build` and `pnpm mcp:build`, because `tests/action.test.ts` compares the committed bundle with a fresh build.
- R8.5 The milestone is done when `pnpm test`, `pnpm typecheck` and `pnpm secret-scan` pass and fixtures D, E, F and G pass. The live check below is a manual step and not a test.

## Manual check, not a test

After deploy, a scan of `https://vine.co/` with `citeDate` 2012-06-01 against https://lychgate-taupe.vercel.app shall give a snapshot on or before `20170201004154` whose body is a real page (not the 4,883-byte loader), and the lost-web preset's other links shall keep their snapshots. A person records the timestamp in `KIRO_USAGE.md`. The agent cannot reach the network, so it shall write "not run" until a person records it.

## Assumptions (no answer was given, so these were chosen)

- A1. The bisection assumption of `last-alive-snapshot` holds for shells too: once a site is a loader or a farewell, it stays one. Data that breaks this can return an older alive capture than the newest one. It can never return a dead one.
- A2. A real page that is under 200 characters of text, has no link, no redirect and is under 32 KB (a bare "coming soon" page or a frameset) is treated as a shell. This only runs for tombstone, ghost and zombie links, where a copy that says nothing is a poor way back.
- A3. A shell that has a meta refresh, or one anchor (even `href="#"`), is alive. A redirect stub forwards somewhere, and an anchor is a sign of content. A loader with a `#` link would slip through; this is accepted.
- A4. The size test uses the string length the reader returns. A body cut by the 512 KB reader cap is far over `SHELL_MAX_BYTES`, so a large script-rendered app is never a shell.
- A5. A frameset or an image-only page reads as a shell (no text, no `<a>` link). This is accepted for the same reason as A2.
