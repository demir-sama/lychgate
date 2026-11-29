# crew-gravekeeper: tasks

These tasks were built earlier, in Kiro CLI, in the separate repository `demir-sama/gravekeeper` (25 Nov 2026; its transcripts are in that repository's `docs/kiro-runs/`). This file only writes the missing spec documents (`design.md` and this list) after the fact. Nothing here runs again, and no code in either repository changed for it.

Tick rule: a task is ticked only where the gravekeeper repository has the file and a test file that covers it. A task for a file with no known test stays open and carries an "Owner note:". The brief files name three test files (`test/walk.test.mjs`, `test/backend.test.mjs`, `test/manifest.test.mjs`) and not their assertions, so coverage is claimed only at the level of "walker", "backend" and "manifest".

- [x] 1. Manifest `app.json`: one agent, one skill, one weekly script cron, a Node backend with `/health`, one dashboard page, permissions `cron` and `/apps/gravekeeper/api`. Evidence: `test/manifest.test.mjs`. — R1.1
- [x] 2. Walker `scripts/walk.mjs`: read `watchlist.json`, POST each repo to `/api/scan`, read the stream to `done`, POST `/api/report`, append to `data/walks.json`, write or delete `data/latest-report.md`, space scans 100 s apart, stop on 429. Evidence: `test/walk.test.mjs`. — R1.2, R1.3, R2.1, R2.2
- [x] 3. Backend `backend/server.mjs`: read-only, loopback, `/health`, data under `/apps/gravekeeper/api`. Evidence: `test/backend.test.mjs`. — R1.4, R2.2
- [ ] 4. Weekly cron script `scripts/walk_cron.py` (`run_walk`): starts the walker from the app root and reports its summary; replaces the first agent cron that stalled on approvals. Owner note: no test file in the gravekeeper repository is known to run this script; the brief files do not say.
- [ ] 5. Agent `agents/gravekeeper.json`: read-only (`fs_read`, `grep`, `glob`), answers from `data/`. Owner note: the brief files do not say that a test covers this file (the manifest test may check that it is declared).
- [ ] 6. Skill `skills/walk-the-graveyard/SKILL.md`. Owner note: no test covers this file as far as the brief files say, and they do not describe its content.
- [ ] 7. Dashboard `ui/` (`src/App.tsx`, `vite.config.ts`, `package.json`, built `dist/index.mjs`): a card per repo with health, trend sparkline, class counts, graves and the latest shared report link. Owner note: the repository has no UI test; the dashboard was checked in a real Crew gateway (see `KIRO_USAGE.md`), which is not an automated test.
- [ ] 8. Data and config files `watchlist.json` and `data/walks.json`. Owner note: no schema test is known; the walker test may exercise them, which the brief files do not say.

## Requirement map

| Requirement | Task | Evidence file |
| --- | --- | --- |
| R1.1 | 1 | `test/manifest.test.mjs` |
| R1.2, R1.3 | 2 | `test/walk.test.mjs` |
| R1.4 | 3, 7 | `test/backend.test.mjs` (data), none for the page |
| R2.1 | 2 | `test/walk.test.mjs` |
| R2.2 | 2, 3 | `test/walk.test.mjs`, `test/backend.test.mjs` |
