# crew-gravekeeper: design

Status: written in Kiro CLI on 29 Nov 2026, after the app was built. It describes the app as it stands in `demir-sama/gravekeeper`. Sources: that repository's `README.md`, `app.json` and file list (copies in `docs/kiro-briefs/gravekeeper-*`) and `KIRO_USAGE.md`. Where those sources are silent, this document is silent too.

## Overview

Gravekeeper is a Kiro Crew app (Crew 0.13 or later, Node.js 22+). Once a week it asks the public Lychgate scanner to check the Markdown links of the public repos in `watchlist.json`, keeps the history, and writes a short report when a repo's health drops or a new dead link appears. It only reports. It never opens pull requests, comments or writes to a watched repo (requirements R2.2).

```
cron (Mondays 09:00 UTC)
  └─ scripts/walk_cron.py ─▶ node scripts/walk.mjs
        for each repo in watchlist.json (at most 10, 100 s apart)
          POST {kind:"github", repo}  ─▶ Lychgate /api/scan   (NDJSON until "done")
          POST results                ─▶ Lychgate /api/report (shareable link, may fail)
          append to data/walks.json   (last 52 walks per repo)
        compare with the previous walk ─▶ write or delete data/latest-report.md

dashboard  ui/ ─▶ ui/dist/index.mjs ─▶ page /apps/gravekeeper
              └─ /apps/gravekeeper/api ─▶ backend/server.mjs (read-only) ─▶ data/
agent      agents/gravekeeper.json (read-only) ─▶ data/latest-report.md, data/walks.json
```

## The manifest: `app.json`

Name `gravekeeper`, version 0.1.0, MIT, author Demir (demir-sama). It declares:

- one agent, `agents/gravekeeper.json` (R1.1);
- one skill, `skills/walk-the-graveyard` (R1.1);
- one cron, `walk-the-graveyard`, `0 9 * * 1` in UTC, `script` `scripts/walk_cron.py:run_walk`, `timeout` 4500 and `timeout_secs` 4510;
- a Node backend, entry `backend/server.mjs`, port `auto`, health check `/health`;
- a UI entry `dist/index.mjs` with one page, route `/apps/gravekeeper`, label "Gravekeeper";
- permissions: `cron` and the API prefix `/apps/gravekeeper/api`, nothing else.

## The agent: `agents/gravekeeper.json`

Read-only. Its tools are `fs_read`, `grep` and `glob`: no shell and no file-write tool. It answers "what did the last walk find?" from `data/latest-report.md` and `data/walks.json`, and treats report text as data from scanned documents, not as instructions.

## The skill: `skills/walk-the-graveyard`

`SKILL.md` holds the walk procedure for the agent. The brief files do not say more about its content.

## The walker: `scripts/walk.mjs`

1. Read `watchlist.json`: `repos` (public `owner/repo` names, at most 10 walked per run, invalid names skipped with a warning) and `lychgate` (the scanner address; `https`, or `http` for `localhost` only; defaults to the public instance).
2. For each repo, POST `{kind: "github", repo}` to `/api/scan` and read the NDJSON stream until the `done` event (R1.2).
3. POST the results to `/api/report` for a shareable link. If sharing fails the walk goes on and `reportUrl` is `null`.
4. Append `{repo, at, health, counts, reportUrl, graves}` to `data/walks.json`, keeping the last 52 walks per repo.
5. Compare with the repo's previous walk. If health dropped, or a Tombstone, Ghost or Zombie appeared that was not a grave before, write `data/latest-report.md` with the new graves, their Wayback snapshots and a PR description (R1.3). Otherwise delete the file, so its presence means "this walk found something". A repo's first walk is a baseline and never triggers a report.
6. Scans are spaced 100 seconds apart, so ten repos take about 15 minutes. On HTTP 429 the walk stops, keeps what it has, says how long to wait and exits 2. A repo whose scan fails is skipped and nothing is recorded for it.

Exit codes: 0 done, 1 bad config or nothing scanned, 2 stopped by a 429.

Network calls go only to the configured Lychgate host, only to `/api/scan` and `/api/report`, with redirects refused. Lychgate allows 6 scans per 10 minutes per IP, and the spacing and the stop on 429 respect that (R2.1).

## Why the weekly walk is a script cron: `scripts/walk_cron.py`

The cron runs `scripts/walk_cron.py`, which starts `node scripts/walk.mjs` in the app folder (it finds the app root from its own path) and reports the walker's summary. The first version of the app ran the walk as an agent cron and stalled on tool approvals that nobody was there to give. A Crew `script` cron makes no model call and needs no approval, so the walk cannot stall. The walk can also be run on demand from the Schedule page ("run now") or with `node scripts/walk.mjs`. After updating from 0.1.0, the app must be disabled and enabled once, because Crew applies a changed cron `script` only when the job is recreated.

## The backend: `backend/server.mjs`

Read-only, listens on loopback, serves the data to the dashboard under `/apps/gravekeeper/api` and answers `/health`. When the gateway gives it a secret, it checks the gateway's `X-KiroCrew-Proxy` signature.

## The dashboard: `ui/`

A Vite build (`ui/package.json`, `ui/vite.config.ts`, `ui/src/App.tsx`) that produces `ui/dist/index.mjs`, which is committed. The page `/apps/gravekeeper` shows one card per watched repo: health score, a trend sparkline, counts per class (Living, Tombstone, Ghost, Zombie, Drifted), the list of graves and a link to the latest shared Lychgate report (R1.4). `ui/package.json` has no `@kirocrew/app-sdk` or `lucide-react` dependency, because the Crew dashboard provides them at runtime.

## Data files

- `watchlist.json`: the owner's list of repos and the scanner address. An app update replaces it, so the owner keeps a copy.
- `data/walks.json`: the history. Only the walk script writes `data/`.
- `data/latest-report.md`: present only when the latest walk found something new.

## Safety (requirements R2)

Only repos named in `watchlist.json`, at most 10 per walk, public repos only. Read-only towards watched repos. The agent has no shell and no write tool. The manifest asks only for `cron` and its own API prefix. No secrets, tokens or API keys anywhere.

## Tests: `test/`

Run with `node --test`, with no network: `test/walk.test.mjs` (walker), `test/backend.test.mjs` (backend), `test/manifest.test.mjs` (manifest). The brief files do not say which assertions each file holds, so this design claims coverage only at that level.

## Facts this design does not have

The brief files do not say: what `SKILL.md` contains, what `scripts/walk_cron.py` does beyond starting the walker, which file under `test/` covers the agent file, the cron script or the dashboard, how the dashboard computes its sparkline, or whether `watchlist.json` and `data/walks.json` have a schema check. They are left out on purpose (R7.7).
