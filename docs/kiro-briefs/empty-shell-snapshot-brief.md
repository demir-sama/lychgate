# Brief: empty-shell-snapshot

Owner brief (written outside Kiro by the orchestrating assistant for Demir, 30 Nov 2026). Spec name: `empty-shell-snapshot`. Kiro writes requirements.md (EARS), design.md and tasks.md; later runs implement it task by task. It extends the merged spec `last-alive-snapshot` (PR #22) and must keep all of its behaviour.

## Problem, checked on production after PR #22

`POST /api/scan` of `https://vine.co/` with `citeDate` 2012-06-01 now returns snapshot `20180430154224`, `beforeCite` false. That capture is a 4,883-byte loader page: a `<title>Vine</title>`, an empty Ember mount point with a loading spinner, and no readable text and no farewell wording. The epitaph phrase list therefore calls it "alive". The Wayback list (CDX, one row per month) shows the real pages, 146 to 176 KB compressed, from January 2016 to 1 February 2017 (`20170201004154`), and the loader shells, 2.5 to 3.5 KB, from `20170301002945` on. The owner wants the way back to be the last real page, so a dead shell must never be offered, the same as an epitaph.

## Rule (from the owner)

When picking the last-alive snapshot for a tombstone, ghost or zombie, a capture that is a **dead shell** counts as dead, the same as an epitaph. Never offer it as the way back. A dead shell is a page with almost nothing in it. Keep all existing last-alive-snapshot behaviour, fixtures A, B and C, and the epitaph thresholds (`EPITAPH_MAX_TEXT`, `EPITAPH_PHRASES`) unchanged. Do not retune them.

## Measured facts that decide the definition (do not guess; these were measured on real captures with the repo's own `parseHtml`)

| Capture | Raw bytes read | `parseHtml` text length | links | meta refresh |
|---|---|---|---|---|
| vine.co 20160101 to 20170201 (real, JS-rendered Ember app) | 0.9 to 1.07 MB (the body reader keeps the first 512 KB) | 0 | 0 | none |
| vine.co 20170301 to 20191203 (dead loader) | 4,883 | 0 | 0 | none |
| microsoft.com/windows/ie/ie6/ 20070520022904 (a good preset capture, "File has moved") | 325 | 0 | 0 | `0;URL=/windows/ie/ie6/default.mspx` |
| del.icio.us/popular 20060221111722 | 22,752 | 5,672 | many | none |
| geocities Lakes 20000929044227 | 9,212 | 1,350 | many | none |

So **visible text alone cannot tell the real vine.co pages from the dead loader: both have zero readable text.** A rule of "under 200 characters" on text only would reject every vine.co capture and offer none. The definition must therefore also look at how much page there is. It must also not reject the ie6 redirect stub, which the preset currently offers and which is a real way back (Wayback follows its redirect).

## Definition to implement (decide the exact wording in requirements.md; record the reasoning in design.md)

A capture is a dead shell when **all** of these hold for its body as the body reader returns it:
1. `parseHtml(body).text.length` is under `SHELL_MAX_TEXT` = 200 characters;
2. the body is under `SHELL_MAX_BYTES` = 32768 characters (a loader is a few KB; a real script-rendered app is hundreds of KB);
3. `parseHtml(body).links` is empty (no outgoing links);
4. `parseHtml(body).metaRefresh` is not set (a redirect stub forwards somewhere, so it is not empty).

Both constants are named, exported, and documented in the spec and in a code comment, next to the epitaph check and not inside `signals.ts` thresholds. A capture that is an epitaph is still an epitaph first. An unreadable body (null, throw, reject, non-string) still counts as alive, as before. The check is pure and has no network.

Known limits to record honestly in design.md: a real page of under 200 characters, no links, no redirect and under 32 KB (for example a bare "coming soon" page or a frameset) would be treated as a shell; this only runs for tombstone, ghost and zombie links, where a copy that says nothing is a poor way back.

## Where it goes

`lib/archive/last-alive.ts`: the same place the epitaph decision is made in `chooseLastAlive`. The verdict "dead" becomes epitaph or shell. The bisection assumption (a site does not come back after it dies) is unchanged; record that it now covers shells too (vine.co: real pages up to 2017-02, shells after). `findLastAlive`, `analyze.ts`, the card copy, `onlyEpitaphs` and the report schema keep their names and wording. If every capture is an epitaph or a shell, the result is the same `{ none: "epitaphs" }` and `onlyEpitaphs: true` as today (note in design.md that the existing card line says "farewell notice", which is slightly narrow when some copies are shells; do not change the wording in this spec, because existing tests assert it). MCP tools and the mirror/resurrect flow are out of scope; note what they still do.

## Tests first, no network

Add `tests/empty-shell.test.ts` using injected CDX-like rows and a `readBody` function with generated fixture bodies (no network, no files outside `tests/`):
- Fixture D: the newest non-epitaph capture is a ~4.9 KB loader shell (title "Vine", no readable text, no links); an older capture is large and script-rendered (zero readable text, over 32 KB of script). Expect the older timestamp. Include a vine.co-shaped row list (monthly rows 2016-01 to 2019-12; real until 2017-02, shell after) and expect `20170201004154`; assert the read count stays within `LAST_ALIVE_MAX_FETCHES`.
- Fixture E: every capture is an epitaph or a shell (a mix). Expect `{ none: "epitaphs" }`.
- Fixture F, guards against dropping good captures: the ie6-shaped stub (325 bytes, title "File has moved", meta refresh, no text) is alive; a ~1,350-character page with links is alive; a page with text 199 vs 200 characters at the boundary; a page of exactly `SHELL_MAX_BYTES` is not a shell; a shell with one anchor is not a shell.
- Fixture G: a before-cite shell and a before-cite real page: the real page is chosen and `beforeCite` is true; if the only before-cite capture is a shell, it is skipped and the search does not fall back to an after-cite shell (it follows the existing before-cite rule: before-cite captures are searched alone).
- Property (fast-check, as the other last-alive tests do): the result is never an epitaph or a shell when something alive exists, and the existing contiguous-dead-suffix oracle holds with shells counted as dead.
- A static test that `signals.ts` thresholds and phrase list are unchanged (the existing docs test already checks `last-alive.ts` does not touch them; keep it passing).

The existing last-alive suites and every other test stay unchanged and green. If an existing test conflicts with the rule, stop, leave it unchanged and say so in the task log; do not edit it to pass.

## Out of scope

New spirit classes, visual restyle, more pull requests, editing KIRO_USAGE history (append only), changing `EPITAPH_MAX_TEXT` or the phrase list, MCP tools, the mirror flow.

## Done when

Fixtures D, E, F, G pass with no network; A, B, C and the full suite stay green; a production scan of `https://vine.co/` with `citeDate` 2012-06-01 gives a snapshot on or before `20170201004154` whose body is a real page; the lost-web preset's other links keep their snapshots (the ie6 redirect stub, geocities, del.icio.us and plus.google.com captures are not dropped as shells).

## Docs

A short note where the snapshot rule is described in README (extend the existing bullet), and an append-only KIRO_USAGE.md line per task.
