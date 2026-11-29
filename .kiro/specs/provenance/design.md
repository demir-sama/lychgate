# Design Document

## Overview

The provenance auditor is a single Node script, `scripts/provenance.mjs`, with four pure functions and a thin command-line entry. It reads only the Kiro CLI transcripts in `docs/kiro-runs/*.log`, extracts the base names that transcripts claim to have created or edited, matches those names against the `.ts`/`.tsx` files actually present under the five audited directories, and renders a deterministic markdown table at `docs/KIRO_PROVENANCE.md`. A `--check` flag turns the script into a CI gate that fails when the committed report has drifted from a fresh render.

The design keeps the four functions free of I/O (`parseTranscript`, `collectEvidence`, `classify`, `renderTable`) so they can be property-tested directly, and isolates all file-system and `process` access in the command-line entry, matching the `scripts/make-favicon.mjs` precedent already in the repo (pure `makeFavicon()` export plus an `if (process.argv[1] === fileURLToPath(import.meta.url))` guarded entry point).

## Architecture

```mermaid
flowchart LR
    A[docs/kiro-runs/*.log] -->|read text| B(parseTranscript)
    B -->|Base_Name list per transcript| C(collectEvidence)
    C -->|Evidence_Map| D(classify)
    E[fs walk: lib/ components/ app/ packages/ extension/] -->|Audited_File paths| D
    D -->|Entry list: path, status, earliest, latest| F(renderTable)
    C -->|Newest_Transcript| F
    F -->|markdown text| G[docs/KIRO_PROVENANCE.md]
    H[CLI entry] -->|orchestrates, no args| B
    H -->|--check: compare, exit 1 on drift| G
```

Data flows one way, left to right, through the four pure functions. The CLI entry is the only piece that touches `node:fs` and `process`; it calls the pure functions with data it has already read, and writes or compares at the end. This mirrors `lib/fetch` vs `app/api` style separation used elsewhere in the repo (steering `structure.md`): pure logic in a library-shaped unit, thin wiring at the edge.

## Components and Interfaces

All four functions and the CLI guard live in `scripts/provenance.mjs`. A hand-written ambient declaration file `scripts/provenance.d.mts` gives the exported functions types for `tsc --noEmit`, the same role `scripts/make-favicon.d.mts` plays for `makeFavicon`.

### `parseTranscript(text: string): string[]`

Requirement 1. Splits `text` on `\n` after normalizing `\r\n` to `\n` (Requirement 1.6), trims each line, and matches trimmed lines against `/^\[tool\] (?:Creating|Editing) (.+)$/`. For a match, takes the captured name, trims it, and — if non-empty after trimming (Requirement 1.4) — takes the segment after the last `/` as the Base_Name (Requirement 1.3). Returns the Base_Names in line order (Requirement 1.1). Lines that are not Evidence_Lines (`[tool] Reading`, `[tool] Running`, `[tool] status`, prose, blank lines) are skipped (Requirement 1.2). Empty input text returns `[]` (Requirement 1.5).

### `collectEvidence(transcripts: { name: string; text: string }[]): Map<string, { earliest: string; latest: string }>`

Requirement 2. For each transcript, calls `parseTranscript(transcript.text)` and, for every Base_Name produced, updates the map entry for that Base_Name: if absent, sets both `earliest` and `latest` to `transcript.name` (Requirement 2.4); if present, replaces `earliest` with the lesser and `latest` with the greater of the current value and `transcript.name`, comparing with plain `<` on strings (code-unit order, Requirement 2.2). Because the result only depends on the min/max over the set of transcript names per Base_Name, the input order of the `transcripts` array does not affect the output (Requirement 2.3). The caller (CLI entry) is responsible for reading only `*.log` files directly inside `docs/kiro-runs/` and excluding `.md` files and any git data (Requirement 2.5) — `collectEvidence` itself has no I/O and no git access by construction.

### `classify(files: string[], evidence: Map<string, { earliest: string; latest: string }>): { path: string; status: Status; earliest?: string; latest?: string }[]`

Requirement 3. First groups the input `files` by `Base_Name` (last `/`-segment) to find which base names are shared by two or more entries in `files` (duplicates counted by path, so a repeated identical path also counts toward "shared"). Requirement 3.8 asks for duplicate paths and extension-less paths to be accepted without throwing, so grouping only touches the base-name segment and never assumes an extension. For each path, in input order:
- if the Base_Name is not a key of `evidence`: Status is `outside Kiro (no transcript names it)`, no transcript pair attached (3.3, 3.7).
- else if exactly one file in `files` has that Base_Name: Status is `Kiro`, attach `evidence.get(baseName)` as earliest/latest (3.1, 3.6).
- else (two or more files share the Base_Name and it is in `evidence`): Status is `Kiro or outside Kiro (ambiguous base name)` for every file with that Base_Name, attach the same earliest/latest pair (3.2, 3.6).

Every path gets exactly one of the three Status strings (3.4), and `Kiro` is only ever assigned when the Base_Name is unique across `files` (3.5). `classify` does not filter `files` by directory or extension — the CLI entry passes it only paths it already knows are Audited_Files (Requirement 4), so `classify` stays a total function over arbitrary string arrays per Requirement 3.8, which matters for the property test in Requirement 7.2.

### `renderTable(entries, newestTranscript: string | null): string`

Requirement 5. `entries` is the array `classify` returns (object shape `{ path, status, earliest?, latest? }`, type `Entry` in the `.d.mts`). Steps, in order:
1. Sort a *copy* of `entries` by `path` using plain `<` (Requirement 5.2, 5.10 — sorting a copy means row order never depends on input order).
2. Compute the three counts by filtering the (unsorted or sorted, counts are order-independent) entries by status (5.5, 5.6 — counts always sum to `entries.length` because every entry has exactly one status per Requirement 3.4).
3. Compute the date: if `newestTranscript` is non-null and its first 8 characters are all ASCII digits, format as `YYYY-MM-DD` by slicing `0,4`/`4,6`/`6,8`; otherwise `unknown` (5.3, 5.4).
4. Build the title line, a header line with the date and three counts, then a markdown table with columns `path`, `status`, `transcripts`, one row per sorted entry (5.1).
5. For the `path` cell, escape every `|` in the path as `\|` so the row still parses as three cells (5.11).
6. For the `transcripts` cell: `-` when the entry has no earliest/latest (5.8); `earliest` alone when `earliest === latest` (5.7); otherwise `` `${earliest} to ${latest}` ``.
7. Include one fixed sentence stating the only evidence is `docs/kiro-runs/*.log` transcripts and that git author/commit data is not used (5.12).
8. Join lines with `\n` and end with exactly one trailing `\n` (5.9).

Because every step is a pure function of `entries` (via its sorted copy) and `newestTranscript`, calling `renderTable` twice with equal inputs, or with the same entries in a different order, yields identical text (5.10).

### CLI entry

Guarded by `if (process.argv[1] === fileURLToPath(import.meta.url))`, matching `make-favicon.mjs`'s existing pattern (Requirement 6.6 — pure functions exported, CLI runs only when invoked directly, not on `import`).

1. Parse `process.argv.slice(2)`. No args → generate mode. Exactly `["--check"]` → check mode. Anything else → print a usage line to `process.stderr` and `process.exit(2)` (6.5).
2. **Discover files** (Requirement 4): walk `lib/`, `components/`, `app/`, `packages/`, `extension/` from the repo root (`fileURLToPath(new URL("..", import.meta.url))`), recursively, collecting files whose name ends in `.ts` or `.tsx` (`.d.ts` included, 4.2), using forward slashes in the returned paths regardless of OS separator (4.1), skipping any path with a segment `node_modules`, `dist` or `.next` at any depth (4.3) by pruning those directories during the walk rather than filtering after. A missing top-level directory is treated as contributing no files — `readdirSync` is skipped with a prior `existsSync` check (4.4).
3. **Read transcripts**: `readdirSync("docs/kiro-runs")` (if present), keep names ending in `.log` (not `.md`), read each as UTF-8 text, build the `{ name, text }[]` list. No git commands are invoked anywhere in the script (2.5).
4. Call `collectEvidence`, then `classify(files, evidenceMap)`.
5. Compute `Newest_Transcript` as the transcript name greatest in plain string order among the names read in step 3 (`null` if none).
6. Call `renderTable(entries, newestTranscript)`.
7. **Generate mode**: `writeFileSync("docs/KIRO_PROVENANCE.md", rendered)`, `process.exit(0)` (6.1).
8. **Check mode**: read the existing file if present; if it exists and its text equals `rendered`, `process.exit(0)` without writing (6.2); otherwise print `docs/KIRO_PROVENANCE.md is stale` (or "does not exist") to stderr and `process.exit(1)` without writing (6.3).
9. Running generate mode twice on an unchanged repository re-reads the same transcripts and files and so produces byte-identical output both times (6.4), since every function in the pipeline is pure and deterministic given the same `files`/`transcripts` inputs.

No new dependency is added; the script imports only `node:fs`, `node:path`, `node:url` (6.7). `package.json` gains two scripts (6.8):

```json
"provenance": "node scripts/provenance.mjs",
"provenance:check": "node scripts/provenance.mjs --check"
```

### `scripts/provenance.d.mts`

Ambient type declarations for `tsc --noEmit`, following `scripts/make-favicon.d.mts`:

```ts
export type ProvenanceStatus =
  | "Kiro"
  | "Kiro or outside Kiro (ambiguous base name)"
  | "outside Kiro (no transcript names it)";

export interface TranscriptEvidence {
  earliest: string;
  latest: string;
}

export interface ProvenanceEntry {
  path: string;
  status: ProvenanceStatus;
  earliest?: string;
  latest?: string;
}

export interface Transcript {
  name: string;
  text: string;
}

export function parseTranscript(text: string): string[];
export function parseTranscriptPaths(text: string): string[];
export function collectEvidence(transcripts: Transcript[]): Map<string, TranscriptEvidence>;
export function classify(files: string[], evidence: Map<string, TranscriptEvidence>): ProvenanceEntry[];
export function renderTable(entries: ProvenanceEntry[], newestTranscript: string | null): string;
```

## Shell writes and full paths (Requirement 8)

`parseTranscript(text)` keeps its contract and returns Base_Names, now also for Shell_Write_Lines. A new export `parseTranscriptPaths(text)` returns every evidence name in line order: the Base_Name, and for a name with a directory also its Full_Path (`./` and the repository prefix removed). Shell_Write_Lines are read by one regular expression for `cat >`, `cat >>`, `tee` and `tee -a`, applied to every match in the line. A candidate is skipped when it is not a Repo_Path or when the line ends in `...` and the candidate touches that end. `Creating`/`Editing` names that are absolute outside the repository give a Base_Name only.

`collectEvidence` stores Base_Names and Full_Paths in the same map. A Full_Path always contains `/` and a Base_Name never does, so the keys cannot collide.

`classify` looks up the Full_Path first. A hit gives `Kiro` with that pair, whatever the other files are called. Otherwise the Base_Name rule of Requirement 3 applies as before. The sharing count is still taken over all `files`.

Known limit: a path after `cd /elsewhere &&` is read as repository-relative. The Auditor does not track the working directory.

## Data Models

No persisted data model beyond the two file artifacts:

- **Transcript** (read-only input): `{ name: string; text: string }`, sourced from `docs/kiro-runs/*.log`.
- **TranscriptEvidence**: `{ earliest: string; latest: string }`, one per Base_Name, held in a `Map<string, TranscriptEvidence>` (the Evidence_Map).
- **ProvenanceEntry**: `{ path: string; status: ProvenanceStatus; earliest?: string; latest?: string }`, one per Audited_File, produced by `classify` and consumed by `renderTable`.
- **ProvenanceStatus**: the closed string union of the three Status values in the glossary.
- **Provenance_Report**: plain text at `docs/KIRO_PROVENANCE.md`, `\n`-terminated markdown, not a structured format consumers parse — its shape is fixed by `renderTable`.

These four shapes are exactly the ones in `scripts/provenance.d.mts` above; there is no separate internal representation.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: `classify` never throws

For all arrays of path strings (including empty, containing duplicates, and containing paths with no `.` in the last segment) and for all `Map<string, TranscriptEvidence>` evidence maps, calling `classify(files, evidence)` returns an array of length `files.length` without throwing.

**Validates: Requirements 3.8, 7.2**

### Property 2: `renderTable` is deterministic and row-sorted

For all arrays of `ProvenanceEntry` and any permutation of that array, `renderTable(entries, newestTranscript)` called on the original array and on the permuted array returns identical text, and the `path` value in each table row of that text appears in non-decreasing plain string order.

**Validates: Requirements 5.2, 5.10, 7.3**

### Property 3: Header counts sum to the row count

For all arrays of `ProvenanceEntry`, the three counts written in the header of `renderTable(entries, newestTranscript)` (the number of `Kiro` rows, the number of ambiguous rows, and the number of `outside Kiro` rows) sum to `entries.length`, and the table body contains exactly `entries.length` rows.

**Validates: Requirements 5.5, 5.6, 7.4**

### Property 4: A shared base name is never `Kiro`

For all arrays of path strings containing at least one base name shared by two or more paths, and for all evidence maps, `classify(files, evidence)` never assigns the Status `Kiro` to any entry whose `Base_Name` is shared by two or more entries in `files`.

**Validates: Requirements 3.1, 3.2, 3.5, 7.5**

## Error Handling

- **Missing `docs/kiro-runs/`**: treated as zero transcripts; `Newest_Transcript` is `null`, every Base_Name lookup misses, every Audited_File gets `outside Kiro (no transcript names it)`. No error thrown — this is a valid repository state, not a failure.
- **Missing one of the five top-level directories** (`lib/`, `components/`, `app/`, `packages/`, `extension/`): per Requirement 4.4, treated as contributing no files; the walk checks `existsSync` before `readdirSync` on each top-level root.
- **`--check` with a stale or missing report**: not a script bug, so it is reported on `stderr` and signalled only through the exit code (1), never a thrown exception reaching the top of the process (Requirement 6.3). The file on disk is left untouched in this path.
- **Unknown CLI argument**: usage printed to `stderr`, exit code 2 (Requirement 6.5), the report file is never touched.
- **Malformed Evidence_Line names** (empty after trim): silently skipped at the `parseTranscript` level (Requirement 1.4) — this is specified behavior, not an error.
- **Unreadable/undecodable transcript or source file**: outside the contract of the four pure functions; the CLI entry lets `readFileSync` throw and the process exits non-zero with Node's default error reporting, since the requirements do not define a recovery behavior for a corrupt repository checkout.

## Testing Strategy

Per steering `testing.md` ("Property-based tests first for pure logic (fast-check)") and Requirement 7.1, `tests/provenance.test.ts` is written and observed failing before `scripts/provenance.mjs` exists.

**Property tests** (fast-check, `fc.assert(fc.property(...), { numRuns: 100 })` or higher, each tagged with its design property in a comment):
- Property 1 → arbitrary `fc.array(fc.string())` for paths plus a generated `Map` built from `fc.array(fc.tuple(fc.string(), fc.string(), fc.string()))` entries, asserting no throw and the length invariant. **Feature: provenance, Property 1: classify never throws for arbitrary path lists and arbitrary Evidence_Maps.**
- Property 2 → `fc.array(entryArbitrary)` plus `fc.shuffledSubarray` or a permutation helper, asserting text equality and sortedness of the extracted `path` column. **Feature: provenance, Property 2: renderTable is deterministic and sorted by path regardless of input order.**
- Property 3 → `fc.array(entryArbitrary)`, parsing the header counts back out of the rendered text with a small regex and asserting they sum to `entries.length`, and counting body rows (lines starting with `| `) equal `entries.length`. **Feature: provenance, Property 3: header counts add up to the number of files.**
- Property 4 → a generator that first builds a pool of base names, then builds two-or-more paths sharing a random pool member, mixed with unrelated single-occurrence paths, asserting none of the shared-base-name entries get `Kiro`. **Feature: provenance, Property 4: a base name used by two or more files never receives Kiro.**

**Unit/example tests** (Requirement 7.6), one `it` per rule, kept deliberately small since the properties already cover the input space:
- `parseTranscript`: a `[tool] Creating index.ts` line and a `[tool] Editing lib/scan/index.ts` line both yield `index.ts` (1.1, 1.3); `[tool] Reading`, `[tool] Running: pnpm test`, `[tool] status: Completed` lines are ignored (1.2); a line naming only whitespace is skipped (1.4); `""` input returns `[]` (1.5); the same text with `\r\n` vs `\n` line endings returns the same list (1.6).
- `collectEvidence`: a single transcript naming a file gives `earliest === latest` (2.4); two transcripts naming the same file in both list orders give the same earliest/latest pair (2.3).
- `classify`: one example per Status — unique base name in evidence → `Kiro`; two Audited_Files sharing a base name that is in evidence → both ambiguous; a base name absent from evidence → `outside Kiro (no transcript names it)`.
- `renderTable`: one example with a path containing `|` to check escaping (5.11); one example with no transcripts at all to check the `unknown` date (5.4) and `-` cell (5.8).
- File discovery and the CLI: an integration-style test running the built script's discovery logic (or a small exported helper) confirms `.d.ts` files are included (4.2) and `node_modules`/`dist`/`.next` are excluded (4.3); `--check` against a deliberately stale fixture file exits 1 and leaves the fixture unchanged, and an unknown flag exits 2 with a stderr usage line (6.3, 6.5).
- Requirement 7.7's drift check — a test that runs `classify`/`renderTable` against the real repository's current files and transcripts and compares the result to `docs/KIRO_PROVENANCE.md` on disk — doubles as this feature's own CI gate (mirrors `pnpm provenance:check`), run inside `tests/provenance.test.ts` so `pnpm test` also catches drift.

No PBT is applied to the CLI entry itself (argument parsing, file writing, process exit codes): those are side-effecting and few-valued, so they are covered by the example tests above per the "When NOT to use PBT" guidance (configuration/CLI wiring, not a pure transformation with a large input space).
