# empty-shell-snapshot: design

## Where the change sits

```
analyzeTarget (lib/scan/analyze.ts)                      unchanged
  └─ findLastAlive (lib/archive/last-alive.ts)           unchanged
       └─ chooseLastAlive                                 one line changes
            isEpitaph(i)  ──▶  isDead(i) = judgeCapture(body) !== "alive"      [R2.1]
                 judgeCapture(body)                                            [R1]  NEW, pure
                    not a string                         ─▶ "alive"
                    detectEpitaph(title, text) != null   ─▶ "epitaph"
                    text < 200 && length < 32768 && no links && no meta refresh ─▶ "shell"
                    otherwise                            ─▶ "alive"
       result { none: "epitaphs" } ─▶ onlyEpitaphs: true  (name and wording kept)  [R2.4, R5.3]
```

Everything else (listing, wiring, budget, report schema, card copy, MCP text) is untouched, which is what keeps the existing suites green (R5.1).

## The definition and why it has four parts

The brief measured real captures with the repo's own `parseHtml`:

| Capture | length | text | links | refresh | wanted |
| --- | --- | --- | --- | --- | --- |
| vine.co real, 2016 to 2017-02 | 512 KB (reader cap) | 0 | 0 | none | alive |
| vine.co loader, 2017-03 on | 4,883 | 0 | 0 | none | shell |
| ie6 "File has moved" stub | 325 | 0 | 0 | yes | alive |
| del.icio.us/popular | 22,752 | 5,672 | many | none | alive |
| geocities Lakes | 9,212 | 1,350 | many | none | alive |

- Text alone fails: the real vine.co pages and the loader both have 0, so "text under 200" would reject every vine.co capture and offer none. The size condition separates them: a script-rendered app is hundreds of KB, a loader is a few KB.
- Size alone fails: it would call a short, honest page a shell, and would call a large page of script alive even when it is blank. It is a guard on the text condition, not a test of its own.
- The links condition keeps pages whose content is a link list or a frameset-like index of anchors.
- The meta refresh condition keeps the ie6 stub. It has no text and is small, but it forwards somewhere, so it is not empty, and Wayback follows its redirect when the person opens the copy.

All four conditions must hold, so a false "shell" needs a page that is small, silent, link-free and redirect-free at once.

## `judgeCapture` (R1)

```ts
// lib/archive/last-alive.ts
/** A capture whose readable text is shorter than this says (almost) nothing. */
export const SHELL_MAX_TEXT = 200;
/** A loader is a few KB; a script-rendered app is hundreds of KB. At or above this length it is a real page. */
export const SHELL_MAX_BYTES = 32768;

export type CaptureKind = "epitaph" | "shell" | "alive";

export function judgeCapture(body: unknown): CaptureKind {
  try {
    if (typeof body !== "string") return "alive";
    const info = parseHtml(body);
    if (detectEpitaph(info.title, info.text) !== null) return "epitaph";
    if (info.text.length < SHELL_MAX_TEXT && body.length < SHELL_MAX_BYTES && info.links.length === 0 && !info.metaRefresh) return "shell";
    return "alive";
  } catch {
    return "alive";
  }
}
```

(Intent shown; task 1 writes the real code.) The check that `info.metaRefresh` is "not set" is `=== undefined`, as `parseHtml` sets it only when the content has a `url=` part. A refresh without a target (`content="30"`) leaves it undefined: such a page is judged on the other three conditions, which is correct, because it forwards nowhere.

### Why the constants live in `last-alive.ts`

The brief asks for them "next to the epitaph check and not inside `signals.ts` thresholds". `signals.ts` holds the epitaph thresholds the owner forbade retuning, and the existing docs test pins that `last-alive.ts` does not mention them. Putting `SHELL_*` in `last-alive.ts` keeps one file for "what counts as a usable capture" and leaves `signals.ts` byte for byte unchanged (R6.2). The constants are exported so tests assert the boundaries from the named values and not from copies of the numbers.

### Why one function returns a word

The chooser needs only "dead or not". A three-valued answer lets tests assert which kind a fixture is, which is what fixture F's boundaries need (199 vs 200 characters, 32,767 vs 32,768), without the chooser caring. It also keeps the epitaph-first order explicit (R1.4): an epitaph is an epitaph before it is a shell, so a tiny farewell page is reported as the stronger signal. For the chooser both mean dead, so the order changes nothing in outcomes.

## The chooser (R2)

In the existing code, `isEpitaph(i)` does `parseHtml` and `detectEpitaph` inline. It becomes:

```ts
verdict = typeof body === "string" ? judgeCapture(body) !== "alive" : false;
```

A throw or rejection from `readBody` still gives `false` (alive). The memo, the read counter, the bisection and the result shapes stay. The helper is renamed `isDead` and the comments say "dead capture (epitaph or shell)". `parseHtml` and `detectEpitaph` imports move with the code into `judgeCapture`; the static test of `last-alive-snapshot` (no `fetch/` import, no host, no `EPITAPH_MAX_TEXT` or phrase name) still holds, because the new code names none of them.

Bisection is unchanged. For vine.co: 48 monthly rows from 2016-01 to 2019-12, the boundary between `20170201004154` (real) and `20170301002945` (shell) is found in `1 + ceil(log2 48) = 7` reads at most. `findLastAlive` first reads the one capture `findSnapshot` returned (`20180430154224`, a shell), then lists monthly rows and runs the chooser again. That second run re-reads the first capture from `fetchSnapshotHtml`'s cache, so it costs no request.

The monotone assumption (A1) now has to hold for "dead = epitaph or shell". For vine.co it does: real up to 2017-02, shells after. A site that dies in two steps (first a farewell, then a loader) is also monotone. The only break is a site that comes back to life, and then the answer is an older, still verified alive row (R2.3).

### What the result is called

`{ none: "epitaphs" }` and `onlyEpitaphs` keep their names (R2.4, R5.1). Renaming them would touch the report schema, the MCP text, the card and about ten tests. The card line "Every archived copy of this page is a farewell notice, so there is no way back to offer." is a little narrow when some copies are shells. The wording is asserted by existing tests, so this spec leaves it and records the gap here. A later spec can reword it.

## Decisions (the brief left a choice)

| # | Decision | Why |
| --- | --- | --- |
| D1 | `judgeCapture` and `SHELL_*` live in `lib/archive/last-alive.ts` | Next to the epitaph decision, away from the frozen thresholds in `signals.ts` |
| D2 | `judgeCapture` takes only the body and returns `"epitaph" \| "shell" \| "alive"` | Pure, host-free, boundary-testable; the chooser maps it to dead or alive |
| D3 | Epitaph is judged first | One definition of epitaph, unchanged; an epitaph is the stronger signal |
| D4 | Size is `body.length` (string length), not UTF-8 bytes | The reader returns a string; for non-Latin text the length is smaller than the byte count, so a CJK body is slightly more likely to be called a shell, but only when it also has under 200 characters of text and no links, which a real CJK page does not |
| D5 | Boundaries: text `< 200`, length `< 32768`; 200 and 32,768 are alive | Matches the brief's "under"; tests pin both sides |
| D6 | `metaRefresh` set means alive | A redirect stub forwards; the ie6 preset capture depends on it |
| D7 | Any anchor with an `href` means alive | Brief condition 3; `parseHtml` counts only `<a href>` |
| D8 | `none: "epitaphs"` and `onlyEpitaphs` keep their names and wording | Existing tests assert them; renaming is a schema change for no user gain |
| D9 | No change to `findLastAlive`, `analyze.ts`, the budget, the schema or the copy | The rule fits in the chooser; fewer edits, fewer broken pins |
| D10 | No new read: a shell is detected from the body the chooser already reads | No extra request per link; the read bound is unchanged |
| D11 | An unreadable body stays alive | Unreadable is not proof of a shell; matches the existing rule |
| D12 | Scan-level fixture test is its own task | The brief's "done when" is about the scan and the preset links; unit fixtures cannot show the preset captures are kept |

## Known limits (recorded honestly)

- A real page with under 200 characters of text, no `<a href>`, no meta refresh and under 32 KB (a bare "coming soon" page, a frameset, an image-only page) is called a shell. This only runs for tombstone, ghost and zombie links, where a copy that says nothing is a poor way back.
- A loader that carries one anchor (even `href="#"`) or a meta refresh is called alive. A site could defeat the rule with a single link. The measured vine.co loader has none.
- A script-rendered app that is itself blank and large (over 32 KB) is called alive. The text and the size conditions cannot see that; only rendering would.
- The size test counts characters, not bytes (D4).
- A body cut by the reader's 512 KB cap is parsed as it is. A cut mid-tag does not matter: such a body is far over `SHELL_MAX_BYTES`.
- The monotone assumption (A1) covers shells too. A site that returns to life after a loader period can give a slightly older alive capture than the newest one.

## What does not change

- `find_snapshot` (MCP) returns what `findSnapshot` returns, and can return a shell. `resurrect_page` without a timestamp asks `findSnapshot` for the capture at or before `citeDate`, or the latest, and can pick a shell. `check_drift` compares against `findSnapshot(url, citeDate)`. The mirror flow builds from the timestamp it is given; in the web UI that is the one the scan chose, so with this spec the readable copy comes from a real page. Out of scope; recorded so a later spec can decide.
- `lib/patch/replacement.ts` (the verification step that calls `findSnapshot(target, null)`), classification, thresholds, phrases, class names, colours, fonts, rate limits and the SSRF guard are untouched.
- The drifted path and the budget-spent path in `analyzeTarget` still use `findSnapshot` directly and can still return a shell. The brief names tombstone, ghost and zombie only.

## Risks and how tasks handle them

- **Existing tests with tiny archive bodies.** `tests/engine.test.ts`, `tests/pin-github-scan.test.ts`, `tests/pin-archive-domain.test.ts` and `tests/mcp-tools.test.ts` serve bodies for `id_` requests. If one serves a page that is under 200 characters, link-free and under 32 KB for a dead link and asserts the snapshot, the rule now rejects it. Task 1 runs the full suite before writing code to record the baseline, and again after. A conflict means: stop, leave the test unchanged, record it in `KIRO_USAGE.md` (R6.3). The generated pages in `tests/last-alive.test.ts` and `tests/last-alive-analyze.test.ts` have at least 1,200 characters of text, and the farewell fixture is an epitaph, so they are expected to stay as they are.
- **Fixture sizes.** The real-app fixture must be over 32,768 characters and have zero readable text, so its bulk goes in a `<script>` (skipped by `parseHtml`). Tests build it with `"x".repeat(n)` and assert `parseHtml(body).text === ""` first, so a wrong fixture fails loudly instead of passing for the wrong reason.
- **Production data.** The final vine.co check needs the live network and is manual.

## Test plan

| Area | File | What it proves |
| --- | --- | --- |
| Judgement and fixtures D, E, F, G | `tests/empty-shell.test.ts` | `judgeCapture` table including the 199/200 and 32,767/32,768 boundaries, the ie6 stub, the anchor and refresh guards; the chooser on D (4.9 KB shell vs script-rendered app; vine-shaped monthly list gives `20170201004154`, reads within 12), E (mix gives `none: "epitaphs"`), G (before-cite rules) |
| Properties | `tests/empty-shell.test.ts` | contiguous dead suffix equals a read-everything oracle with epitaphs and shells mixed; arbitrary kinds never return a dead row, never throw, order-independent; `judgeCapture` never throws and never says "shell" for a body that breaks one of the four conditions |
| Static | `tests/empty-shell.test.ts` | `signals.ts` pins (`EPITAPH_MAX_TEXT` 1200, `EPITAPH_MAX_SENTENCE` 300, seven phrases) and names no `SHELL_*`; `last-alive.ts` has no `fetch/` import, no host, no regular expression literal of its own in `judgeCapture` |
| Scan level | `tests/empty-shell-analyze.test.ts` | fake transport and resolver: vine-shaped archive gives a real page on or before `20170201004154`; lost-web preset captures (ie6 stub, geocities, del.icio.us, plus.google.com shapes) keep their snapshots with one read each; all dead gives no snapshot and `onlyEpitaphs`; no body text in the result |
| Docs | `tests/empty-shell-docs.test.ts` | README bullet and manual check, `KIRO_USAGE.md` section, tasks ticked, transcripts exist |
| Existing | whole suite | `last-alive*`, `epitaph*`, `archive`, `engine`, `pin-*` unchanged and green |

## Security notes

- Capture bodies are untrusted. `judgeCapture` reads a body, answers one of three words and keeps nothing. No page text reaches a result, a log, a URL or a command (R7.1).
- No new host, route, dependency or network call. Cost per link is unchanged: the same reads, judged by length, text, link and refresh, on a parse that already happens.
- `judgeCapture` has no regular expression of its own; its cost is `parseHtml`'s, which is linear and bounded by the reader's 512 KB cap.
