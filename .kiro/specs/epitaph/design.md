# epitaph: design

## Where the change sits

```
fetch (unchanged, SSRF guard first)
  └─ lib/scan/analyze.ts  analyzeTarget
       parseHtml(body) ─▶ title, text
       2xx + body + not archived ─▶ detectEpitaph(title, text)      [R3.1, R3.2]  any URL, homepages too
       epitaph set ─▶ skip soft-404 probe                           [R3.3]
       drift only for deep links, unchanged                          [R3.5]
       └─ lib/classify/classify.ts  classify(ev)
            … archived, parked, takeover, errors, 4xx/5xx …
            2xx: drift match ≥ 0.8 ─▶ living                         [R2.3]
                 epitaph ─▶ ghost 0.85 (first reason quotes it)      [R2.2]
                 other ghost signals combine as before               [R2.5]
       resurrection step (existing): ghost ─▶ Wayback snapshot       [R4.1]
  └─ LinkResult.epitaph ─▶ GraveCard / Seance / report / MCP text    [R7]

patch side
  lib/patch/choice.ts  preferredChoice(r, found)                     [R5.1]
  lib/fix/plan.ts      FixReplacement.basis ─▶ prBody Why column      [R5.6, R5.7]
  Scanner.tsx          "Look for living replacements" (on demand)     [R5.9]
  lib/scan/wayback.ts  wayBackCount(results, found) ─▶ preset line    [R6]
```

## The detector (R1)

`lib/classify/signals.ts` gets:

```ts
export const EPITAPH_MAX_TEXT = 1200;
export const EPITAPH_MAX_SENTENCE = 300;

/** Phrases a farewell page uses. Short on purpose: each one says "this thing has ended". */
export const EPITAPH_PHRASES: Array<{ id: string; re: RegExp }> = [
  { id: "archived-state",  re: /\barchived state\b/i },                 // "placed Vine in an archived state"
  { id: "shut-down",       re: /\bhas (?:been )?shut down\b/i },        // "X has shut down" / "has been shut down"
  { id: "discontinued",    re: /\bhas been discontinued\b/i },          // product pages left up after the end
  { id: "out-of-service",  re: /\bno longer in service\b/i },           // status pages, telecom and API notices
  { id: "sunset",          re: /\bwe(?:'ve| have) sunset\b/i },         // company blog farewell
  { id: "service-ended",   re: /\bservice has ended\b/i },              // SaaS farewell
  { id: "closed",          re: /\bpermanently closed\b/i },             // shops, forums, sites
];

export function detectEpitaph(title: string, text: string): string | null;
```

Algorithm:

1. If `text.length >= EPITAPH_MAX_TEXT`, skip the text (R1.4). The title is still examined only when the text is short; a long document returns `null` even if the title matches, so the length rule has no exception.
2. Split `text` on `/(?<=[.!?])\s+/`. The "…" character is not a split point, so "Dear Vine Community… placed Vine in an archived state." stays one sentence if the page writes it that way.
3. For each sentence in order, collapse whitespace, trim, and test the phrases. The first match is returned, cut to 300 characters with "…" (R1.2).
4. If no sentence matched, test the collapsed title the same way (R1.5).
5. Return `null`.

All patterns are single literal phrases with bounded optional groups and no nested or overlapping unbounded quantifiers. Input is at most 1,200 characters when the patterns run, so cost is linear and small (R1.7). A fast-check property covers "never throws" and "result is a substring".

Why a length cap and not a topic model: a postmortem, a news story or a documentation page that mentions a shutdown is long. A farewell page is short. The cap is the cheap, testable separation the brief asks for. The property test is the guard: for any document at or over the cap, whatever phrase is injected at any position, the answer is `null`.

## Classification (R2)

`classify()` adds one ghost signal in the 2xx branch, after the content-match living rule and before the soft-404 reasoning:

```ts
if (ev.epitaph) ghostSignals.push([0.85, `Returns 200, but the page is an epitaph: "${quote(ev.epitaph, 160)}"`]);
```

and the app-shell Restless branch gets `&& !ev.epitaph`. The existing combine rule (top signal plus 0.08 per extra, cap 0.95, sorted by weight) puts the epitaph reason first because 0.85 is the largest base weight. Order of checks for a 2xx page stays: archived living, parked zombie, takeover zombie, drift match living, ghost signals, drift low, movedOffsite, living fallback. Everything before "ghost signals" is untouched, which is what keeps the regression list in R2.6 green.

`movedOffsite` still comes after ghost signals, as it does for the other signals. For plus.google.com the landing page is a long blog post, so `detectEpitaph` returns null and the verdict stays Drifted (the fixture for it has more than 1,200 characters of text).

## Evidence in analyze.ts (R3)

In the block that already parses the body:

```ts
if (probe.ok && !archived) {
  const e = detectEpitaph(info.title, info.text);
  if (e) ev.epitaph = e;
}
```

This runs for any path, so a homepage is covered. The soft-404 guard gets `&& !ev.epitaph`. The drift block keeps `isDeep(url)`, so no homepage drift scoring and no `fetchSnapshotHtml` for homepages. `LinkResult.epitaph` is set from `ev.epitaph` only when `verdict.cls === "ghost"`.

## Snapshot for a dead homepage (R4)

No new network code. The resurrection-candidate step already runs for every class in `NEEDS_RESURRECTION`, and ghost is one. For a ghost homepage with a cite date it calls `findSnapshot(url, citeDate)` (latest 200 capture on or before the cite date) and falls back to the latest capture with `beforeCite: false`. Task 3 pins this with a test that counts Wayback calls: one `findSnapshot` for the epitaph homepage, none for a healthy homepage, no snapshot HTML fetch for either.

## Preferring a living replacement (R5)

```ts
export function preferredChoice(
  r: Pick<LinkResult, "cls" | "snapshot">,
  found: Found | null | undefined,
): Choice {
  if (!DEFAULT_RESURRECT.has(r.cls)) return "keep";        // R5.3
  if (found && found.url !== r.url) return "replacement";   // R5.1 (1)
  if (r.snapshot) return "snapshot";                        // R5.1 (2), (3)
  return "keep";                                            // R5.1 (4)
}
```

Snapshot ordering (2) before (3) is already decided by `analyzeTarget`: it looks for the capture on or before the cite date and only then for the latest one, and records `snapshot.beforeCite`. `preferredChoice` therefore needs no second ordering; `basisOf` turns the flag into the PR text.

```ts
export function basisOf(r, choice, found): Basis | undefined
// replacement ─▶ replacement-github-rename | -redirect | -sitemap, from found.reason
// snapshot    ─▶ r.citeDate ? (r.snapshot.beforeCite ? "snapshot-before-cite" : "snapshot-after-cite") : undefined
```

`defaultChoice` stays as it is (it has no lookup input); the Scanner uses `preferredChoice` where it seeds the choice map once lookups exist. `replacementMap`, `choiceSummary` and `targetFor` are unchanged, so the diff, the patch and the PR description already follow whatever choice is in the map (R5.8).

Fix payload: `Scanner.tsx` builds `replacements: [{ from, to, basis? }]`. In `lib/fix/plan.ts`:

- `FixReplacement` gains `basis?: Basis`; `Replacement` zod object gains `basis: z.enum([...]).optional()` and stays `strictObject`.
- `PlannedLink` gains `basis?: Basis`; `whyOf(to, basis?)` returns the plain text of R5.7 from a fixed table, falling back to today's two strings when `basis` is missing. The text is chosen on the server from the enum, so a client cannot inject Markdown into the PR table.
- `planFix` copies `basis` from the replacement into `PlannedLink`. Nothing else in the writer changes.

`Why` type widens from two literals to a string union of the five phrases plus the two old ones; existing tests that compare to the old literals keep passing because the no-basis path returns them unchanged.

UI: one button, "Look for living replacements", next to the choice summary in "Leave with the fix". It reuses `useLookups` and the existing `POST /api/replacement`, for links currently chosen for resurrection that have no lookup result, 20 at most, two at a time. Results seed the choice with `preferredChoice` only for links the person has not touched (the Scanner keeps a `touched` set). The séance's three-way choice writes to the same map and marks the link touched (R5.10).

## The count (R6)

```ts
// lib/scan/wayback.ts (pure)
export function wayBackCount(results: LinkResult[], found: Record<string, Found | null | undefined>) {
  const dead = results.filter((r) => NEEDS_RESURRECTION.has(r.cls));
  return { dead: dead.length, withWayBack: dead.filter((r) => r.snapshot || found[r.url]).length };
}
```

`lib/presets.ts` exports `LOST_WEB_MD`, `PRESETS` and a `LOST_WEB_ID`. `Scanner.tsx` imports them instead of defining them (a move, with no change to the text except what the milestone needs). The component keeps `presetId`: set by `applyPreset`, cleared on any edit of the input. When the scan reaches `done` and `presetId === "lost-web"`, it looks up replacements for dead links with no snapshot (at most 20, two at a time) and then renders:

```
<p role="status" className="…existing summary style…">3 of 4 dead links have a way back.</p>
```

(numbers shown are illustrative; the line is computed). While lookups run it shows "Counting the ways back…". Dead links that already have a snapshot are not looked up: they count either way, so the lookup would add traffic and no information.

## Presentation (R7)

`GraveCard` renders, when `result.epitaph` is set, a `<blockquote>` with a small label "Its last words" in the evidence area, using the existing evidence styles. React escapes the text. `Seance` and `ReportView` use the same small component. `app/api/report` extends its result schema with `epitaph: z.string().max(300).optional()`. The MCP text block adds a line `Quoted from the page: "…"` for a ghost with an epitaph.

## Security notes

- Epitaph text is untrusted. It is rendered as text, capped at 300 characters, never interpolated into a shell command, URL, SQL or HTML attribute.
- No new fetch, no new host, no change to the guard. `detectEpitaph` reads a body that `probeLink` already fetched through the guard (512 KB cap).
- `basis` is a closed enum on a route that already validates strictly. The token path is untouched.
- The PR table cell for Why is server text from a constant table.

## Test plan

| Area | File | What it proves |
| --- | --- | --- |
| Detector | `tests/epitaph.test.ts` | each phrase fires on short text; fast-check: for any text at or over 1,200 characters with any injected phrase the result is `null`; never throws; result is a substring; sentence at most 300 characters; title fallback; text beats title; a long article that mentions a shutdown is `null`; no host names in `signals.ts` |
| Classifier | `tests/classify.test.ts` (extended) | epitaph on 2xx is Ghost 0.85 with the quoted reason; drift match beats it; archived beats it; no Restless shell verdict with it; regression matrix of R2.6 |
| Analyze + fixture | `tests/epitaph-analyze.test.ts`, `tests/fixtures/vine.html` | Vine fixture is Ghost and the reason contains the detected sentence; visible text under 1,200; probe budget not spent; one Wayback lookup for the epitaph homepage with a cite date, none for a healthy homepage; plus.google.com-style redirect is Drifted; twitter to x same path is Living; parked is Zombie; 404 is Tombstone; archive URL is Living |
| Surfaces | `tests/epitaph-ui.test.ts`, `tests/report.test.ts`, `tests/mcp-tools.test.ts` | report accepts and caps `epitaph`; MCP text carries the quote; card shows the quote as text; class list still has seven entries |
| Preference | `tests/choice.test.ts` (extended), `tests/fix-plan.test.ts` (extended) | one rename-style replacement and one archive-only link: the patch uses the live URL for the first and the snapshot for the second; Why text per basis; unknown basis refused; no-basis wording unchanged |
| Count | `tests/wayback-count.test.ts` | pure function over generated results; preset contains Vine and plus.google.com and cite date 2012-06-01; no digits hardcoded in the line template |

The manual re-run of the judge's four links after deploy is in `requirements.md` and is not a test.
