# Implementation Plan: Provenance

## Overview

The plan is test-first, as required by Requirement 7.1 and steering `testing.md` (property-based tests first for pure logic). Task 1 writes `tests/provenance.test.ts` and the type declarations, and confirms the suite fails because `scripts/provenance.mjs` does not exist. Task 2 implements the four pure functions. Task 3 adds the command-line entry and the `package.json` scripts. Task 4 generates `docs/KIRO_PROVENANCE.md`. Task 5 is the final check.

The script uses only `node:fs`, `node:path` and `node:url`. No dependency is added; `fast-check` and `vitest` are already devDependencies. Tests are not marked optional because Requirement 7 makes them mandatory.

## Tasks

- [x] 1. Write the failing tests and type declarations first
  - [x] 1.1 Create `scripts/provenance.d.mts`
    - Declare `ProvenanceStatus`, `TranscriptEvidence`, `ProvenanceEntry`, `Transcript` and the signatures of `parseTranscript`, `collectEvidence`, `classify` and `renderTable`, exactly as in the design
    - Follow the role `scripts/make-favicon.d.mts` plays for `tsc --noEmit`
    - _Requirements: 6.6_

  - [x] 1.2 Create `tests/provenance.test.ts` with example tests
    - Import the four functions from `../scripts/provenance.mjs`
    - `parseTranscript`: `Creating` and `Editing` lines give the Base_Name, `lib/scan/index.ts` gives `index.ts`, `Reading`/`Running`/`status` lines are ignored, a whitespace-only name is skipped, `""` gives `[]`, `\r\n` and `\n` give the same list
    - `collectEvidence`: one transcript gives `earliest === latest`; two transcripts in both list orders give the same pair
    - `classify`: one example for each of the three Statuses, and the attached or absent Transcript_Names
    - `renderTable`: a path containing `|` is escaped and keeps three cells; no transcripts gives the date `unknown` and `-` in the transcripts column; equal earliest and latest prints one name; otherwise `earliest to latest`; output ends in exactly one `\n`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.3, 2.4, 3.1, 3.2, 3.3, 3.6, 3.7, 5.3, 5.4, 5.7, 5.8, 5.9, 5.11, 7.6_

  - [x] 1.3 Add the property test for `classify` totality
    - **Property 1: classify never throws**
    - fast-check over arbitrary path arrays (empty, duplicates, no extension) and arbitrary Evidence_Maps; assert no throw and `result.length === files.length`
    - Tag with `Feature: provenance, Property 1`
    - **Validates: Requirements 3.8, 7.2**

  - [x] 1.4 Add the property test for `renderTable` determinism and sorting
    - **Property 2: renderTable is deterministic and row-sorted**
    - Render the entries and a shuffled copy; assert identical text and that the path column is in non-decreasing code-unit order
    - Tag with `Feature: provenance, Property 2`
    - **Validates: Requirements 5.2, 5.10, 7.3**

  - [x] 1.5 Add the property test for header counts
    - **Property 3: header counts sum to the row count**
    - Parse the three counts from the rendered header, assert they sum to `entries.length` and that the body has `entries.length` rows
    - Tag with `Feature: provenance, Property 3`
    - **Validates: Requirements 5.5, 5.6, 7.4**

  - [x] 1.6 Add the property test for shared base names
    - **Property 4: a shared base name is never Kiro**
    - Generate paths from a pool of base names, with at least one base name shared by two or more paths, plus an Evidence_Map; assert no entry with a shared Base_Name has Status `Kiro`
    - Tag with `Feature: provenance, Property 4`
    - **Validates: Requirements 3.1, 3.2, 3.5, 7.5**

  - [x] 1.7 Add CLI and drift tests, then confirm the suite fails
    - Spawn the script with `node` in a temporary directory that holds a copy of `scripts/provenance.mjs` and a stub `docs/`, so the repository root resolves to the temporary directory
    - Assert: `--check` against a stale or missing report exits 1, names `docs/KIRO_PROVENANCE.md` on stderr and leaves the file unchanged; an unknown flag exits 2 with a usage line; generate mode writes the file and exits 0; two runs give byte-identical output; `.d.ts` files are included and `node_modules`, `dist` and `.next` are excluded
    - Add the drift test: render from the real repository and compare with `docs/KIRO_PROVENANCE.md` on disk
    - Run `pnpm vitest --run tests/provenance.test.ts` and confirm it fails because `scripts/provenance.mjs` is missing (red state)
    - _Requirements: 2.5, 4.1, 4.2, 4.3, 4.4, 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 7.7_

- [x] 2. Implement the pure functions in `scripts/provenance.mjs`
  - [x] 2.1 Create the file with `parseTranscript` and `collectEvidence`
    - Normalize `\r\n`, trim lines, match `^\[tool\] (?:Creating|Editing) (.+)$`, skip empty names, take the segment after the last `/`
    - Build the map with least and greatest Transcript_Name using plain `<` comparison, independent of input order
    - Use only Node built-in imports; export both functions with no I/O
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 6.6, 6.7_

  - [x] 2.2 Implement `classify`
    - Group paths by Base_Name; assign `Kiro`, the ambiguous Status or `outside Kiro (no transcript names it)`; attach earliest and latest only for the first two
    - Make it total for empty lists, duplicate paths and paths without an extension
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

  - [x] 2.3 Implement `renderTable`
    - Sort a copy of the entries by path with `<`; render title, header with the date and three counts, the table and the evidence sentence about `docs/kiro-runs/*.log` with no git data
    - Date from the first eight digits of the newest transcript name, else `unknown`; escape `|` in paths; `-`, single name or `earliest to latest` in the transcripts cell; end with exactly one `\n`
    - Run `pnpm vitest --run tests/provenance.test.ts`; the example and property tests should now pass
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12_

- [x] 3. Add the command-line entry and package scripts
  - [x] 3.1 Add the guarded CLI entry to `scripts/provenance.mjs`
    - Run only when `process.argv[1] === fileURLToPath(import.meta.url)`, as in `scripts/make-favicon.mjs`
    - Walk `lib/`, `components/`, `app/`, `packages/`, `extension/` (skip missing directories, prune `node_modules`, `dist` and `.next`, include `.ts`, `.tsx` and `.d.ts`, forward slashes)
    - Read only `docs/kiro-runs/*.log`, never `.md` files or git; pick the newest transcript name by string order
    - No argument writes `docs/KIRO_PROVENANCE.md` and exits 0; `--check` exits 0 when equal, otherwise names the file on stderr, exits 1 and does not write; any other argument prints usage to stderr and exits 2
    - _Requirements: 2.5, 4.1, 4.2, 4.3, 4.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

  - [x] 3.2 Add the scripts to `package.json`
    - Add `"provenance": "node scripts/provenance.mjs"` and `"provenance:check": "node scripts/provenance.mjs --check"`
    - Add no dependency and change no other field
    - _Requirements: 6.7, 6.8_

- [x] 4. Generate the provenance report
  - Run `pnpm provenance` to create `docs/KIRO_PROVENANCE.md`, then `pnpm provenance:check` to confirm exit 0
  - Run `pnpm vitest --run tests/provenance.test.ts` so the CLI tests and the drift test pass against the generated file
  - Do not hand-edit the report
  - _Requirements: 6.1, 6.2, 6.4, 7.7_

- [x] 5. Final checkpoint - Ensure all tests pass
- [x] 18. Teach the auditor about files written through the shell (found by core-rebuild task 11, which stopped and asked). In the core-rebuild transcripts Kiro wrote most files with `[tool] Running: ... cat > lib/x.ts <<'EOF'`, not with a `[tool] Creating` line, so `docs/KIRO_PROVENANCE.md` says "outside Kiro" for files that Kiro did write, and it matches on base name only, so `lib/fetch/http.ts` is "ambiguous" next to `lib/mirror/http.ts`. Amend `requirements.md` (the rule that ignores `[tool] Running` lines) and `design.md` first, in the same style as the existing text, then tests first in `tests/provenance.test.ts`, then `scripts/provenance.mjs` and `scripts/provenance.d.mts`. Rules: (a) a `[tool] Running:` line counts as evidence for a path only when it contains `cat > <path>`, `cat >> <path>` or `tee <path>` (also `tee -a`) with a path inside the repository: relative (`lib/x.ts`, `./lib/x.ts`) or starting with `/workspace/hackathons/kiroween/lychgate/`; paths under `/tmp/`, `/dev/` or any other absolute directory never count; `cp`, `mv`, `sed -i`, `python`, `echo >` and `git` never count; transcript lines are cut at about 200 characters, so only paths that appear whole in the line count; (b) evidence also records the full repo-relative path when the line gives a directory (`Creating lib/fetch/http.ts`, `Editing lib/x.ts` and the shell forms), and `classify` uses a full-path match first: a file whose full path has evidence is `Kiro` even when another file shares its base name; a base-name-only match keeps the old rule (`Kiro` when the base name is unique, ambiguous otherwise); (c) the status words, the table columns and the byte-for-byte output for a transcript set that holds no shell-write lines do not change, so every existing test stays green; (d) properties: `parseTranscript` and the new parser never throw on any string, a path from `/tmp/` never appears in the output, and `classify` stays total and deterministic. Add rows for these recorded lines from the core-rebuild transcripts (copy 6 real lines, plus 6 lines that must not count). Then run `pnpm provenance` and look at the table: say how many rows changed from outside/ambiguous to `Kiro` and name any file that is still not `Kiro` and why; do not edit the table by hand. Do not touch `docs/KIRO_PROVENANCE.md` except by running the command. Add a dated line to `KIRO_USAGE.md` saying the Kiro IDE built the auditor and the Kiro CLI extended it in this task, and why. — R1.2, R3.8
  - Run the full suite with `pnpm vitest --run` and `pnpm tsc --noEmit`; confirm `package.json` has no new dependency
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks 1.2 to 1.7 all write `tests/provenance.test.ts`, and 2.1 to 2.3 and 3.1 all write `scripts/provenance.mjs`, so each sits in its own wave.
- Property tests use `numRuns` of at least 100 and carry the tag `Feature: provenance, Property N`.
- Report content comes only from `docs/kiro-runs/*.log` transcripts, consistent with the Honesty rule in steering `tech.md`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["1.5"] },
    { "id": 5, "tasks": ["1.6"] },
    { "id": 6, "tasks": ["1.7"] },
    { "id": 7, "tasks": ["2.1"] },
    { "id": 8, "tasks": ["2.2"] },
    { "id": 9, "tasks": ["2.3"] },
    { "id": 10, "tasks": ["3.1", "3.2"] },
    { "id": 11, "tasks": ["4"] },
    { "id": 12, "tasks": ["5"] }
  ]
}
```
