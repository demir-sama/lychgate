# Requirements Document

## Introduction

The provenance auditor states, file by file, who wrote the current version of every TypeScript source file in Lychgate. `KIRO_USAGE.md` must be honest about what Kiro wrote (steering `tech.md`, "Honesty"). The auditor backs that claim with one kind of evidence only: the Kiro CLI transcripts in `docs/kiro-runs/*.log`. It never uses git authorship or commit messages, and it never guesses.

Grounding from the repository (inspected before writing):

- Transcripts are named `YYYYMMDD-HHMMSS-<slug>.log` (for example `20261125-111005-mcp-server-1.log`). `docs/kiro-runs/` also holds `.md` browser-pass and hook-trace notes, which are not transcripts for this feature.
- Tool lines in transcripts look like `[tool] Creating index.ts` and `[tool] Editing requirements.md`. The name is a base name with no directory. Other tool lines (`[tool] Reading ...`, `[tool] Running: ...`, `[tool] status: Completed`) are not evidence of authorship.
- Base names repeat across the repository (for example several `index.ts` and `server.ts` files), so a base name alone can be ambiguous.
- Tests live in `tests/*.test.ts` (vitest, `fast-check` already a devDependency). Scripts live in `scripts/*.mjs` and are wired through `package.json` scripts.

## Glossary

- **Auditor**: the Node script `scripts/provenance.mjs`, which has pure functions and a command-line entry.
- **Transcript**: a file whose name ends in `.log` directly inside `docs/kiro-runs/`.
- **Transcript_Name**: the file name of a Transcript, for example `20261125-111005-mcp-server-1.log`.
- **Evidence_Line**: a Transcript line that, after trimming surrounding whitespace, matches `[tool] Creating <name>` or `[tool] Editing <name>`.
- **Base_Name**: the last path segment of a name, for example `index.ts` for `lib/scan/index.ts`.
- **Audited_File**: a file whose name ends in `.ts` or `.tsx` and whose path lies under `lib/`, `components/`, `app/`, `packages/` or `extension/`, with no path segment equal to `node_modules`, `dist` or `.next`.
- **Evidence_Map**: a mapping from each Base_Name found in Evidence_Lines to the earliest and latest Transcript_Name that contains it.
- **Status**: one of the three strings `Kiro`, `Kiro or outside Kiro (ambiguous base name)`, `outside Kiro (no transcript names it)`.
- **Provenance_Report**: the file `docs/KIRO_PROVENANCE.md`.
- **Newest_Transcript**: the Transcript whose Transcript_Name is greatest in plain code-unit string order.

## Requirements

### Requirement 1: Parse transcripts

**User Story:** As a maintainer, I want authorship evidence read only from transcript tool lines, so that the report rests on what Kiro actually logged.

#### Acceptance Criteria

1. WHEN transcript text is given, THE Auditor SHALL return the Base_Name of every Evidence_Line in the order the lines appear.
2. THE Auditor SHALL ignore every transcript line that is not an Evidence_Line or a Shell_Write_Line (Requirement 8), including `[tool] Reading` and `[tool] status` lines and every `[tool] Running` line that is not a Shell_Write_Line.
3. WHEN the name in an Evidence_Line contains a `/`, THE Auditor SHALL use the segment after the last `/` as the Base_Name.
4. IF the name in an Evidence_Line is empty after trimming, THEN THE Auditor SHALL skip that line.
5. IF the transcript text is an empty string, THEN THE Auditor SHALL return an empty list.
6. WHEN transcript text uses `\r\n` line endings, THE Auditor SHALL return the same Base_Names as for the same text with `\n` line endings.

### Requirement 2: Collect evidence

**User Story:** As a maintainer, I want each cited name tied to the first and last transcript that mentions it, so that I can open the transcript and check.

#### Acceptance Criteria

1. WHEN a list of Transcripts (Transcript_Name and text) is given, THE Auditor SHALL build an Evidence_Map from the Evidence_Lines of every Transcript in the list.
2. THE Auditor SHALL record, for each Base_Name, the least and the greatest Transcript_Name that contains it, compared in plain code-unit string order.
3. THE Auditor SHALL produce the same Evidence_Map for any ordering of the input list.
4. WHEN only one Transcript names a Base_Name, THE Auditor SHALL record that Transcript_Name as both earliest and latest.
5. THE Auditor SHALL read only files whose name ends in `.log` directly inside `docs/kiro-runs/`, and SHALL NOT read `.md` files there, git history or git author data.

### Requirement 3: Classify files

**User Story:** As a maintainer, I want every file labelled by fixed rules, so that nothing is claimed without evidence.

#### Acceptance Criteria

1. WHEN the Base_Name of an Audited_File appears in the Evidence_Map and no other Audited_File has that Base_Name, THE Auditor SHALL assign the Status `Kiro`.
2. WHEN the Base_Name of an Audited_File appears in the Evidence_Map and at least one other Audited_File has the same Base_Name, THE Auditor SHALL assign the Status `Kiro or outside Kiro (ambiguous base name)` to every Audited_File with that Base_Name.
3. WHEN the Base_Name of an Audited_File does not appear in the Evidence_Map, THE Auditor SHALL assign the Status `outside Kiro (no transcript names it)`.
4. THE Auditor SHALL assign exactly one Status to each Audited_File.
5. THE Auditor SHALL NOT assign the Status `Kiro` to an Audited_File whose Base_Name is shared by two or more Audited_Files.
6. WHEN an Audited_File has the Status `Kiro` or the ambiguous Status, THE Auditor SHALL attach the earliest and latest Transcript_Name for its Base_Name.
7. WHEN an Audited_File has the Status `outside Kiro (no transcript names it)`, THE Auditor SHALL attach no Transcript_Name.
8. THE Auditor SHALL accept any list of path strings, including empty lists, duplicate paths and paths without an extension, without throwing.

### Requirement 4: Discover files

**User Story:** As a maintainer, I want the audited set defined by one rule, so that the report covers the same files on every machine.

#### Acceptance Criteria

1. WHEN the command-line entry runs, THE Auditor SHALL list every Audited_File below the repository root, using forward slashes in paths.
2. THE Auditor SHALL treat a `.d.ts` file as an Audited_File.
3. THE Auditor SHALL exclude any file that has a path segment equal to `node_modules`, `dist` or `.next`, at any depth.
4. IF one of the five top-level directories does not exist, THEN THE Auditor SHALL treat it as containing no files and continue.

### Requirement 5: Render the report

**User Story:** As a reader, I want one sorted table with counts and a stable date, so that the file diffs only when the evidence changes.

#### Acceptance Criteria

1. WHEN classified entries and the Newest_Transcript name are given, THE Auditor SHALL render markdown that starts with a title, then a header of the generation date and the three counts, then a table with the columns `path`, `status` and `transcripts`.
2. THE Auditor SHALL sort table rows by path in plain code-unit string order.
3. THE Auditor SHALL take the generation date from the first eight digits of the Newest_Transcript name, formatted `YYYY-MM-DD`, and SHALL NOT read the system clock.
4. IF no Transcript exists or the Newest_Transcript name does not start with eight digits, THEN THE Auditor SHALL write the date as `unknown`.
5. THE Auditor SHALL report in the header the number of files with Status `Kiro`, the number with the ambiguous Status, and the number with Status `outside Kiro (no transcript names it)`.
6. THE Auditor SHALL render a number of table rows equal to the number of entries, and the three header counts SHALL add up to that number.
7. WHEN an entry has a Transcript_Name pair, THE Auditor SHALL write the earliest name alone if earliest equals latest, and otherwise write `earliest` and `latest` separated by ` to `.
8. WHEN an entry has no Transcript_Name, THE Auditor SHALL write `-` in the transcripts column.
9. THE Auditor SHALL end the output with exactly one trailing `\n` and use `\n` line endings.
10. WHEN rendered twice from equal inputs, or from the same entries in a different order, THE Auditor SHALL return identical text.
11. THE Auditor SHALL escape the `|` character in a path so that each table row keeps three cells.
12. THE Auditor SHALL state in the report text that the only evidence is the transcripts in `docs/kiro-runs/*.log` and that git author and commit messages are not used.

### Requirement 6: Command-line entry and drift check

**User Story:** As a maintainer, I want to regenerate the report and to fail CI when it is stale, so that the claim never drifts from the evidence.

#### Acceptance Criteria

1. WHEN the Auditor runs with no arguments, THE Auditor SHALL write the Provenance_Report at `docs/KIRO_PROVENANCE.md` and exit with code 0.
2. WHEN the Auditor runs with `--check` and the Provenance_Report on disk equals a fresh render, THE Auditor SHALL exit with code 0 and leave the file unchanged.
3. IF the Provenance_Report on disk differs from a fresh render or does not exist, THEN THE Auditor SHALL exit with code 1, name the file on stderr and leave the file unchanged.
4. WHEN the Auditor runs twice on an unchanged repository, THE Auditor SHALL produce byte-identical output.
5. IF an argument other than `--check` is given, THEN THE Auditor SHALL print a usage line to stderr and exit with code 2.
6. THE Auditor SHALL export the pure functions `parseTranscript`, `collectEvidence`, `classify` and `renderTable`, and SHALL run its command-line entry only when executed directly, not when imported.
7. THE Auditor SHALL add no dependency to `package.json` and use only Node built-in modules.
8. THE package.json SHALL define the script `provenance` that runs the Auditor and the script `provenance:check` that runs the Auditor with `--check`.

### Requirement 7: Tests

**User Story:** As a maintainer, I want the rules proven by tests written before the code, so that a regression in the evidence rules is caught.

#### Acceptance Criteria

1. THE test file `tests/provenance.test.ts` SHALL be written and seen failing before `scripts/provenance.mjs` exists.
2. THE test file SHALL include a fast-check property that `classify` never throws for arbitrary path lists and arbitrary Evidence_Maps.
3. THE test file SHALL include a fast-check property that `renderTable` is deterministic and that its rows are sorted by path, including when the entries are shuffled.
4. THE test file SHALL include a fast-check property that the three header counts add up to the number of files.
5. THE test file SHALL include a fast-check property that a Base_Name used by two or more files never receives the Status `Kiro`.
6. THE test file SHALL include example tests for each parsing rule in Requirement 1 and for the three Statuses.
7. THE test file SHALL include a test that runs the check against the real repository and fails if `docs/KIRO_PROVENANCE.md` is stale.

### Requirement 8: Files written through the shell and full-path evidence

**User Story:** As a maintainer, I want files that Kiro wrote with a shell command counted, and two files that share a base name told apart by full path, so that the report neither under-claims nor stays ambiguous when the transcript is clear.

Grounding: in the core-rebuild transcripts Kiro wrote most files with `[tool] Running: ... cat > lib/x.ts <<'EOF'` and not with a `[tool] Creating` line. Transcript lines are cut at about 200 characters with a trailing `...`.

#### Glossary additions

- **Shell_Write_Line**: a line that, after trimming, starts with `[tool] Running:` and contains `cat > <path>`, `cat >> <path>`, `tee <path>` or `tee -a <path>`, where `<path>` is a Repo_Path and appears whole in the line.
- **Repo_Path**: a path that is relative (`lib/x.ts`, `./lib/x.ts`) or starts with `/workspace/hackathons/kiroween/lychgate/`, has no `..` segment, no shell expansion character (`$`, backtick, `*`, `~`, `{`) and, once the `./` and the repository prefix are removed, names a file. A path under `/tmp/`, `/dev/` or any other absolute directory is never a Repo_Path.
- **Full_Path**: the Repo_Path written relative to the repository root with forward slashes.

#### Acceptance Criteria

1. WHEN a Shell_Write_Line is given, THE Auditor SHALL treat the Base_Name of each Repo_Path in it as evidence, exactly as for an Evidence_Line.
2. THE Auditor SHALL NOT treat as evidence a `[tool] Running` line whose only writes are `cp`, `mv`, `sed -i`, `python`, `echo >`, `git` or a path that is not a Repo_Path.
3. IF a path is cut by the end of the line (the line ends with `...` and the path touches that end), THEN THE Auditor SHALL NOT count it.
4. WHEN an Evidence_Line or a Shell_Write_Line gives a directory, THE Auditor SHALL also record the Full_Path as evidence, with the same earliest and latest Transcript_Name rule as a Base_Name.
5. WHEN the Full_Path of an Audited_File has evidence, THE Auditor SHALL assign the Status `Kiro` and attach the pair of that Full_Path, even if another Audited_File has the same Base_Name.
6. WHEN the Full_Path of an Audited_File has no evidence, THE Auditor SHALL apply Requirement 3 to its Base_Name unchanged.
7. WHEN no transcript holds a Shell_Write_Line or a name with a directory, THE Auditor SHALL produce the same Statuses, columns and text as before this requirement.
8. THE Auditor SHALL accept any string, without throwing, in the transcript parsers and in `classify`, SHALL NOT write a `/tmp/` path to its output, and SHALL give the same output for equal inputs.
