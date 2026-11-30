# Brief: last-alive-snapshot

Owner brief (written outside Kiro by the orchestrating assistant for Demir, 30 Nov 2026). Spec name: `last-alive-snapshot`. Kiro writes requirements.md (EARS), design.md and tasks.md; later runs implement it task by task.

## Problem, checked on production

`POST /api/scan` of `https://vine.co/` with `citeDate` 2012-06-01 returns Ghost (correct) and snapshot timestamp `20261129005438`, `beforeCite` false. That capture is the eulogy. Vine launched in 2013, so a snapshot from before 2012-06-01 does not exist, and the picker falls through to the newest capture (`lib/scan/analyze.ts`: `findSnapshot(url, citeDate)` then `findSnapshot(url, null)` with `beforeCite = false`; `pickSnapshot` and `findSnapshot` in `lib/archive/wayback.ts` ask CDX for the last three 200 rows). Wayback has long text/html captures of vine.co from before the shutdown (about 170 KB compressed in CDX, 2016 and January 2017); later ones are about 2.5 to 3.5 KB eulogies. Those long, living captures are the product.

## Rule (verbatim from the owner)

When the link is a tombstone, ghost, or zombie, the snapshot you offer is the newest capture that is not itself an epitaph. Use the existing epitaph phrase list (`EPITAPH_PHRASES`, `detectEpitaph`, `EPITAPH_MAX_TEXT` in `lib/classify/signals.ts`). If a before-cite capture exists and is not an epitaph, keep it and set `beforeCite` true. If the only captures are epitaphs, offer none and say so. Never label an epitaph capture as the way back.

## Card copy

One line, from the timestamp you actually got: "No snapshot from before this link was cited. Last version that was still alive: <date>." If the cite date is earlier than every capture, you may add "The cite date is before the earliest capture." Where the product shows "Latest surviving copy" for an after-cite fallback today (`components/graveyard/GraveCard.tsx`, `components/graveyard/Seance.tsx`), the new line replaces that wording for dead links with a cite date. When none is offered because every capture is an epitaph, say so in one line.

## Tests first, no network

Fixture A: no row before the cite, latest row is a short epitaph, an older row is long and is not. Expect the older timestamp and `beforeCite` false.
Fixture B: a before-cite row that is not an epitaph. Expect that row and `beforeCite` true.
Fixture C: every row is an epitaph. Expect no snapshot.
Do not retune thresholds (`EPITAPH_MAX_TEXT`, the phrase list) to make these pass.

## Out of scope

New spirit classes, visual restyle, more pull requests, editing KIRO_USAGE history (append only).

## Done when

The three fixtures pass, and a fresh scan of the lost-web preset shows vine.co's snapshot in 2016, not 2026. (CDX shows long vine.co captures up to early February 2017, so the honest answer may be 2017; do not special-case the date. Record what the rule gives.)

## Design guidance (decide and record in design.md; these are suggestions, not rules)

- Epitaph decision without network in tests: a capture is an epitaph when `detectEpitaph(title, text)` of its raw archived HTML (parsed with the existing `parseHtml`) returns a sentence. Tests give the picker CDX rows as data and a body reader function that returns fixture HTML per timestamp (short farewell page, long ordinary page), so nothing touches the network. In production the body reader is `fetchSnapshotHtml`. An unreadable body is not proof of an epitaph (existing behaviour and tests must keep passing).
- Put the choice in a small pure, injectable function (for example `lib/archive/last-alive.ts`) that takes rows, the cite date and a body reader, and returns `{ snapshot, beforeCite } | { none: "epitaphs" }`. `analyze.ts` calls it only for tombstone, ghost and zombie. Drifted keeps today's behaviour.
- The current CDX query asks for only the last three rows, which for vine.co are all eulogies. Ask for a wider list (for example one row per month, `collapse=timestamp:6`, bounded) and keep the number of body fetches small and capped (the newest row first; if it is an epitaph, search older rows, for example by bisection, which assumes a site does not come back after it becomes an epitaph; record that assumption). Reuse the existing caches and the `ctx.wayback` semaphore.
- Add an optional field to the scan result and report schema to say "every capture is an epitaph" (backwards compatible; `lib/scan/types.ts`, `lib/report/report.ts`). Do not rename existing fields. Keep the existing suites unchanged and green.
- Do not change the MCP server tools or the mirror/resurrect flow in this spec; note in design.md what they still do.
- Docs: a short note in README or docs where the snapshot rule is described, if any, and an append-only KIRO_USAGE.md line per task.
