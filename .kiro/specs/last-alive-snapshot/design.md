# last-alive-snapshot: design

## Where the change sits

```
analyzeTarget (lib/scan/analyze.ts)
  verdict = classify(ev)
  dead class (tombstone | ghost | zombie) and no snapshot yet and budget left
    └─ ctx.wayback.run( findLastAlive(url, citeDate, deps, readBody) )        [R4.6, R4.7]
         1. findSnapshot(url, citeDate)          today's call, cached         [R4.2]
              ├─ a capture ─▶ chooseLastAlive({ rows: [capture] })
              │                 alive ─▶ done: { snapshot, beforeCite }       [one body read]
              └─ none, or epitaph ─▶ step 2
         2. listCaptures(url)                    one CDX query, monthly rows  [R3.1]
              ─▶ chooseLastAlive({ rows: list ∪ first capture })
                   alive      ─▶ { snapshot, beforeCite }
                   epitaphs   ─▶ { snapshot: null, onlyEpitaphs: true }
                   empty      ─▶ { snapshot: null }
              CDX failure ─▶ fall back to findSnapshot(url, null)             [R4.5]
  drifted, or budget spent, or aborted ─▶ today's findSnapshot calls          [R4.6, R4.7]
  LinkResult.snapshot / LinkResult.onlyEpitaphs
       └─ snapshotNote(r) ─▶ GraveCard, Seance, ReportView, MCP text           [R6, R8]
```

`chooseLastAlive` is pure apart from calling the injected `readBody`. `findLastAlive` is the thin shell that fetches rows. `analyzeTarget` only chooses between the two behaviours.

## The chooser (R1, R2)

File `lib/archive/last-alive.ts`. Imports `Snapshot`, `toWaybackTimestamp` from `./wayback` (types and a pure function only), `parseHtml` from `../classify/html` and `detectEpitaph` from `../classify/signals`.

```ts
export const LAST_ALIVE_MAX_ROWS = 240;     // 20 years of monthly rows
export const LAST_ALIVE_MAX_FETCHES = 12;   // 1 + ceil(log2(240)) is 9; three spare

export type LastAlive =
  | { snapshot: Snapshot; beforeCite: boolean }
  | { none: "epitaphs" }
  | { none: "empty" };

export async function chooseLastAlive(input: {
  rows: Snapshot[];
  citeDate?: Date | null;
  readBody: (s: Snapshot) => Promise<string | null>;
  maxFetches?: number;
}): Promise<LastAlive>;
```

Steps:

1. Normalise: keep `status === "200"` and `/^\d{14}$/`, de-duplicate by timestamp, sort ascending by timestamp, keep the newest 240. The result does not depend on input order.
2. Empty: `{ none: "empty" }`, zero reads.
3. Split by `limit = toWaybackTimestamp(citeDate)`: `before = rows.filter(ts <= limit)`, `after = rows.filter(ts > limit)`. With no cite date, `before` is empty.
4. The searched set `S` is `before` when it is not empty, else `after` (all rows when there is no cite date). `beforeCite = before.length > 0`. Rows outside `S` are never read (R1.13).
5. `lastAlive(S)`: a memoised `isEpitaph(i)` that calls `readBody(S[i])`, then `detectEpitaph(info.title, info.text) !== null` with `info = parseHtml(body)`. A rejected, null or non-string body is "not an epitaph". A counter enforces `maxFetches`; when the counter is spent the search ends and returns what it has verified (see "Cap" below).
   - Check the newest row. Alive: return it (one read).
   - Otherwise bisect for the boundary: `lo = -1` (a virtual alive row before the first), `hi = n - 1` (known epitaph). While `hi - lo > 1`: `mid = (lo + hi) >> 1`; if `isEpitaph(mid)` then `hi = mid` else `lo = mid`. Return `S[lo]`, or `none: "epitaphs"` when `lo = -1`. When the loop ends with `lo = -1`, `hi` is 0 and row 0 was read and is an epitaph, so "every searched row is an epitaph" is honest under the assumption.
6. A returned row is always one that `isEpitaph` answered false for (R1.8). Bisection can pick an older row than the true newest alive one if the data does not follow the assumption; it can never pick an epitaph row.

Why not read every row: 240 reads of up to 512 KB each is far too slow. The newest-first read keeps the common case (a dead page whose last capture was alive) at one read. Bisection is at most 9 reads for 240 rows.

Why before-cite rows are searched alone: the owner's rule says a before-cite alive capture is kept and `beforeCite` is true. Reading after-cite rows would add requests and could not change the answer. If every before-cite row is an epitaph, the after-cite rows (newer) are epitaphs under the same assumption, so the chooser answers `{ none: "epitaphs" }` without reading them. This is assumption A1.

### Cap

With 240 rows at most the bisection needs 9 reads, so the 12-read cap cannot be reached by a valid input; it exists as a guard against a mistaken `maxFetches` or a row bound change. If it is reached the chooser returns the newest row it verified alive, else `{ none: "epitaphs" }` is not claimed: it returns `{ none: "empty" }`. That is the least dishonest answer available ("no copy offered, and no claim that all are epitaphs"). A test passes `maxFetches: 2` on 50 rows to pin this.

### Decision record for the body reader

`readBody` is injected so tests supply fixtures per timestamp. In production it is `(s) => fetchSnapshotHtml(s, deps)`. That function already goes through `safeFetch`, builds an `id_` URL on `web.archive.org`, caps the body at 512 KB, caches per (timestamp, original) for 6 hours, and returns `null` unless the archive answers 200. A body cut by the 512 KB cap is still much longer than 1,200 characters of text, so it reads as ordinary; a farewell page is small enough to be read whole.

## Listing captures (R3)

In `lib/archive/wayback.ts`:

```ts
const LIST_LIMIT = 240;
export async function listCaptures(url: string, deps: ArchiveDeps = {}): Promise<Snapshot[]> {
  return cdxCache.wrap(`${url}|monthly`, () =>
    cdxQuery(url, { collapse: "timestamp:6", limit: `-${LIST_LIMIT}` }, deps));
}
```

`cdxQuery` already sets `output=json`, `fl=timestamp,statuscode,original` and `filter=statuscode:200`, so the extra parameters are `collapse` and `limit`. The cache key `"<url>|monthly"` cannot collide with `"<url>|<yyyymmdd>"` or `"<url>|latest"`. The answer is at most 240 rows of about 60 bytes, well inside the 256 KB `maxBytes` of `cdxQuery`. On failure it throws; there is no Availability fallback because that API gives one row (R3.2). `__clearArchiveCaches` already clears `cdxCache`.

The existing functions are not edited (R3.3), which is what keeps `tests/archive.test.ts`, `tests/backoff.test.ts`, `tests/pin-archive-domain.test.ts` and the MCP `find_snapshot` behaviour as they are.

## The shell (R4)

```ts
export async function findLastAlive(url, citeDate, deps, readBody = (s) => fetchSnapshotHtml(s, deps)) {
  try {
    const first = (await findSnapshot(url, citeDate, deps)).snapshot;
    const opts = { citeDate, readBody };
    if (first) {
      const r = await chooseLastAlive({ ...opts, rows: [first] });
      if ("snapshot" in r) return { snapshot: r.snapshot, beforeCite: !!citeDate && r.beforeCite, onlyEpitaphs: false };
    }
    let list: Snapshot[];
    try { list = await listCaptures(url, deps); }
    catch {
      if (first) return { snapshot: null, beforeCite: false, onlyEpitaphs: false };       // R4.5, epitaph in hand
      const legacy = (await findSnapshot(url, null, deps)).snapshot;                      // R4.5, today's behaviour
      return { snapshot: legacy, beforeCite: false, onlyEpitaphs: false };
    }
    const r = await chooseLastAlive({ ...opts, rows: first ? [...list, first] : list });
    if ("snapshot" in r) return { snapshot: r.snapshot, beforeCite: !!citeDate && r.beforeCite, onlyEpitaphs: false };
    return { snapshot: null, beforeCite: false, onlyEpitaphs: r.none === "epitaphs" };
  } catch {
    return { snapshot: null, beforeCite: false, onlyEpitaphs: false };
  }
}
```

(The listing above shows intent. Task 3 writes the real code and may restructure it.)

Details:

- The first call is today's exact call, so a link whose before-cite capture is alive costs one body read and no new CDX query. A link with no cite date asks `findSnapshot(url, null)` (the latest three rows), reads the newest, and only lists when that is an epitaph.
- The second chooser call re-reads the first capture through `fetchSnapshotHtml`'s cache, so it costs no new request. Worst case for one link: 2 CDX queries (one cached by the first call), 1 list query, at most 9 reads beyond the cached one.
- `beforeCite` is `!!citeDate && r.beforeCite`: with no cite date it is false, as `analyzeTarget` sets it today.
- In the list case with a cite date and no before-cite row, the chooser searches after-cite rows and returns `beforeCite: false`, which is the Vine case.
- `findSnapshot` returns `source: "availability"` when CDX failed. Then `listCaptures` will most likely fail too and R4.5 applies.

### analyzeTarget wiring

Today:

```ts
if (NEEDS_RESURRECTION.has(verdict.cls) && !snapshot && !aborted()) {
  snapshot = findSnapshot(url, citeDate) ...; if (!snapshot && citeDate) { snapshot = findSnapshot(url, null); beforeCite = false; }
}
```

New: when `verdict.cls` is tombstone, ghost or zombie, `!snapshot`, `ctx.lastAliveBudget > 0` and not aborted: decrement the budget, run `findLastAlive` inside `ctx.wayback.run`, set `snapshot`, `beforeCite` and a local `onlyEpitaphs`. Otherwise (drifted, or budget spent) run the old block unchanged. The result gets `onlyEpitaphs: onlyEpitaphs ? true : undefined`, and the snapshot line stays `snapshot ? { ..., beforeCite: beforeCite && !!citeDate } : undefined`.

`snapshot` is always null at that point for a dead class, because the drift block runs only for a live 2xx page (`probe.ok && probe.body`), and a tombstone is not. A ghost can have a drift snapshot (a long page that looks gone plus a drift comparison on a deep link): in that case `snapshot` is already set and that snapshot is a before-cite capture the drift step read. It is kept as is, because it was compared with the live page and found to be real content (`then.length > 200`). Task 3 pins this with a test.

`lastAliveBudget = 40` per scan is a decision: a scan has at most 300 links, so at most 40 dead links pay for the body read and the list. Past that, links get today's behaviour (a possibly epitaph snapshot). 40 matches `driftBudget` and keeps a scan inside the 270 s budget; each link costs a few Wayback calls behind a 4-wide semaphore.

## Fields (R5)

`lib/scan/types.ts`: `onlyEpitaphs?: true` on `LinkResult` with a comment. `lib/report/report.ts`: `onlyEpitaphs: z.literal(true).optional()` in `ResultSchema`, copied in `toShared`. `z.object` is not strict, so old clients that omit the field and new ones that send it both parse, and `POST /api/report` still recomputes the health score from the classes. `true` only (never `false`) keeps stored reports small.

## Copy (R6)

A pure function in `lib/scan/note.ts` (React-free, so the MCP bundle and the components can both import it; decision made here, task 4 creates it). `fmt` is passed in, so the module does not import `components/`:

```ts
export function snapshotNote(r: Pick<LinkResult, "cls" | "citeDate" | "snapshot" | "onlyEpitaphs">, fmt: (ts: string) => string): string | null
```

| Case | Line |
| --- | --- |
| dead class, `onlyEpitaphs` | `Every archived copy of this page is a farewell notice, so there is no way back to offer.` |
| dead class, cite date, snapshot with `beforeCite: false` | `No snapshot from before this link was cited. Last version that was still alive: <date>.` |
| snapshot with `beforeCite: true` | none from this function; the existing "Closest copy before it was cited" label stays |
| anything else (drifted, no cite date) | none; today's "Latest surviving copy" stays |

`GraveCard` replaces its snapshot label text with the function's line when it returns one, keeping the `<strong>` date for the other cases. The date inside the sentence is `fmtTs(snapshot.timestamp)`. `Seance` shows the same sentence in the "Then" pane tag note (`<em>`) and, when `onlyEpitaphs` is true, in the empty frame in place of "The Wayback Machine never captured this page…". The empty-frame text for a truly uncaptured page is unchanged. `ReportView` renders `GraveCard`, so the shared page follows. No CSS, token, icon or class is added; the `<em>` and `.snap-label` styles exist.

The optional sentence "The cite date is before the earliest capture." is not added (assumption A5): it needs the earliest capture's timestamp on every result.

## MCP text (R8)

`scan_links` and `classify_url` format results in `packages/lychgate-mcp/src/tools.ts`. They already print a snapshot line. Task 4 adds the same one-line sentences from `snapshotNote` in `lib/scan/note.ts`, so the MCP bundle does not pull in components. The MCP side passes its own date formatter.

## What does not change

- `find_snapshot` (MCP) still returns what `findSnapshot` returns. It can still return an epitaph capture. This is deliberate: it is the low-level tool and its tests pin today's behaviour. The tool text is not changed by this spec.
- `check_drift` still compares against `findSnapshot(url, citeDate)`.
- `resurrect_page` (MCP) and the mirror flow (`/api/mirror`, `lib/mirror/`, `MirrorPanel`) still use the timestamp they are given. In the web UI that timestamp is the one the scan chose, so with this spec the readable copy is built from the alive capture. The MCP `resurrect_page` without a timestamp still asks `findSnapshot` for the capture at or before `citeDate`, or the latest, and can pick an epitaph. Out of scope; recorded here so a later spec can decide.
- `lib/patch/replacement.ts` (the verification step that calls `findSnapshot(target, null)`) is untouched.
- Classification, thresholds, phrases, class names, colours, fonts, rate limits and the SSRF guard are untouched.
- The living-replacement preference (`preferredChoice`) is untouched. A dead link whose only snapshot was an epitaph now has none, so the Fix-it default for it is the living replacement if the person looked one up, otherwise keep. That is the intended effect.

## Decisions (the brief left a choice)

| # | Decision | Why |
| --- | --- | --- |
| D1 | Chooser is pure and takes rows plus a reader (`lib/archive/last-alive.ts`); a separate `findLastAlive` does the fetching | Fixtures A, B and C need no transport, and the property tests are cheap |
| D2 | Epitaph test is `detectEpitaph(parseHtml(body))`, nothing else | One definition of epitaph in the product; the brief forbids retuning |
| D3 | Unreadable body is alive | Existing behaviour and tests keep passing; unreadable is not proof |
| D4 | Newest row first, then bisection, at most 12 reads; monotone assumption recorded as A1 | Common case is one read; worst case is 9 for 240 rows |
| D5 | Wider list by one CDX query with `collapse=timestamp:6`, `limit=-240`, new function `listCaptures`; `findSnapshot` untouched | Existing callers, MCP `find_snapshot` and their tests do not change |
| D6 | Keep today's first `findSnapshot` call and read that capture before listing | A link whose before-cite capture is alive costs one read and no new CDX query |
| D7 | Before-cite rows are searched alone; all-epitaph before-cite rows answer "epitaphs" without reading after-cite rows | The owner's rule; fewer requests |
| D8 | `onlyEpitaphs?: true` on `LinkResult` and the report schema | Optional and backwards compatible; no field renamed |
| D9 | `lastAliveBudget = 40` per scan, falling back to today's behaviour | Bounded time and Wayback load |
| D10 | CDX list failure with an epitaph in hand offers none and does not set `onlyEpitaphs` | An epitaph is never offered; "all are epitaphs" is not known |
| D11 | Copy only for tombstone, ghost and zombie with a cite date; drifted keeps today's labels | The brief says dead links with a cite date |
| D12 | The "cite date is before the earliest capture" sentence is left out | Needs a new field on every result for an optional line |
| D13 | MCP `find_snapshot`, `check_drift`, `resurrect_page` unchanged | Out of scope in the brief; recorded above |
| D14 | The `Latest surviving copy` text moves into `snapshotNote` only for the cases it replaces | One place for the strings, testable without React |

## Risks and how tasks handle them

- **Request counts in existing tests.** Some tests count archive requests for a dead link (`tests/epitaph-analyze.test.ts`, `tests/engine.test.ts`, `tests/wayback-count.test.ts`, `tests/pin-github-scan.test.ts`, `tests/pin-archive-domain.test.ts`). The new path adds one body read (and a list query when the capture is an epitaph or absent) for a dead class. A fake transport that answers 404 or an error for those requests gives "unreadable, alive" or a failed list, which falls back to today's result (D3, R4.5). If an assertion still fails only on a request count, R9.4 says stop and record, not edit.
- **Fake transports in pin tests record exact responses.** Task 3 runs the whole suite before writing code to see the baseline, and again after.
- **Production data.** The final check on vine.co needs the live network and is a manual step. The agent cannot `curl`.
- **A page that is an epitaph by text but long.** Not an epitaph by the owner's definition (1,200 character cap), so it can be offered. That is the existing behaviour of the phrase list.

## Test plan

| Area | File | What it proves |
| --- | --- | --- |
| Chooser, fixtures | `tests/last-alive.test.ts` | Fixtures A, B and C (R2); empty; unreadable body is alive; one read when newest is alive; no read of after-cite rows when a before-cite row is alive or all before-cite rows are epitaphs; cap behaviour; no throw |
| Chooser, properties | `tests/last-alive.test.ts` | fast-check over generated row lists with a boundary (rows from `k` are epitaphs): equals a read-everything oracle, at most `1 + ceil(log2 n)` reads, one read per timestamp; over arbitrary epitaph flags: the returned row was read and is not an epitaph, never throws, input order does not matter |
| Listing | `tests/last-alive-list.test.ts` | the request carries `collapse=timestamp:6`, `limit=-240`, `filter=statuscode:200`, only `web.archive.org`; parse and cache; key differs from `findSnapshot` keys; failure rejects; `findSnapshot` request unchanged (`limit=-3`) |
| Shell and analyze | `tests/last-alive-analyze.test.ts` | fake transport and resolver: Vine fixture homepage with cite 2012-06-01 and an archive whose newest rows are eulogies gives the older alive row, `beforeCite` false; before-cite alive row kept, `beforeCite` true, one body read; all epitaphs gives no snapshot and `onlyEpitaphs`; CDX list failure falls back; budget spent uses the old path; drifted and living unchanged; ghost with a drift snapshot keeps it |
| Report and MCP | `tests/report.test.ts`, `tests/mcp-tools.test.ts` | schema accepts and omits the field; health recomputed; text lines present |
| Copy and UI | `tests/last-alive-ui.test.ts` | `snapshotNote` table of R6; GraveCard, Seance and ReportView render it; drifted and no-cite cases keep today's text; the strings live only in `snapshotNote`; no new CSS colour literal |
| Docs | `tests/last-alive-docs.test.ts` | README note, `scanner-classifier` R6.2 pointer, KIRO_USAGE section, tasks all ticked, transcripts named exist |

## Security notes

- Capture bodies are untrusted. They are read through the existing guarded transport and discarded after `detectEpitaph`. Only timestamps and one boolean leave the chooser (R9.1).
- No new host, no new dependency, no new route and no change to limits. The only new request type is one more CDX query to `web.archive.org` and body reads through `fetchSnapshotHtml`.
- `snapshotNote` builds a sentence from the class, a boolean and a 14-digit timestamp. It never includes page text.
