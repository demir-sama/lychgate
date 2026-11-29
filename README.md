# Lychgate

**Find every dead link, see how it died, and resurrect it in one click.**

Lychgate is a haunted graveyard for broken links, built for [Kiroween 2026](https://kiroween.devpost.com) (Costume Contest). Paste a website, a public GitHub repo or a Markdown list, and every link rises as one of:

| Spirit | Meaning |
| --- | --- |
| Living | Healthy: the lantern is lit |
| Tombstone | 404 / 410 / the domain no longer resolves |
| Ghost | Soft-404: returns 200 but the content is gone, or a 200 that is only a eulogy for the thing you cited |
| Drifted | Live, but no longer says what it said when it was cited |
| Zombie | Domain parked or re-registered since it was cited (a security risk) |
| Restless | Couldn't confirm (bot-blocked, timeout, server error), so not called dead |
| Sealed | Refused: points at a private or internal address |

Each grave shows cause of death, evidence, confidence and the Wayback Machine snapshot closest **before** the date the link was added (for GitHub repos, read from git history). Pick which links to resurrect, then download the patched Markdown, a unified diff, a ready PR description or a report.

**Live:** https://lychgate-taupe.vercel.app
**Demo video:** https://drive.google.com/file/d/14VRvTOsr3YWh7Z12Me6_0ZDvwIdBiHyN/view (v3.2)
**A real Fix it pull request:** https://github.com/demir-sama/awesome-css/pull/1 (opened from the live site, 29 Nov 2026, on a fork of [sotayamashita/awesome-css](https://github.com/sotayamashita/awesome-css): 18 dead links replaced with Wayback snapshots, one file)

**A second real pull request, with the Why column:** https://github.com/demir-sama/awesome-css/pull/2 (opened from the live site on 29 Nov 2026 after the epitaph milestone: 19 links, one file; 18 point at Wayback snapshots and one, a dead Kubernetes docs page, at a living replacement found in the same site's sitemap). That fork gained one disclosed demo line (commit fad73c5, a link to `kubernetes.io/docs/user-guide/kubectl-overview/`, which answers 404) so the demo has a link with a living replacement; the upstream README has none.

## Kiro scorecard

| Kiro feature | Used | Where | Honest limits |
| --- | --- | --- | --- |
| IDE | Yes, once | Kiro IDE 1.5.49 on the Linux box, signed in with the owner's Google account. It wrote the `provenance` spec (`.kiro/specs/provenance/`: requirements, design, 17 tasks), `scripts/provenance.mjs`, `tests/provenance.test.ts` and `docs/KIRO_PROVENANCE.md`, and one hook file, `.kiro/hooks/provenance-check.kiro.hook` | Only this one feature came from the IDE; everything else is Kiro CLI. The prompt was typed into the IDE by hand because pasting truncated it; its content matches `judge/ide-brief.md`. The hook file exists and fired on a save of `lib/favicon-data.ts` (it reported the table up to date), but it did not show in the Agent Hooks panel, which displayed a legacy-hooks notice. Screenshots of the IDE session are in the gallery. |
| Web | No | Not used | |
| Powers | Installed, not used | The Neon power is installed in the IDE and in Kiro CLI | It is not authenticated in the IDE and no task used it. The task 3 transcript says the Neon power was not consulted, so the rate limiter follows `lib/report/store.ts`. |
| Specs | Yes | `.kiro/specs/`: 13 here, 1 in the Gravekeeper repo | EARS requirements, design and tasks. The first scanner spec was expanded after the code existed (milestone 1). |
| Steering files | Yes | `.kiro/steering/`: 7 files | `responsive.md` was added by Kiro in ship-polish task 1. |
| Custom agent | Yes | `.kiro/agents/gravedigger.json` | Runs one spec task per headless session through `scripts/kiro/run-task.sh`. `git push`, `git commit`, `curl`, `vercel` and `.env` access are denied, so commits and the deploy were made outside Kiro. |
| Hooks | Yes | 8 in `.kiro/hooks/lychgate.json`, 2 on the agent | Kiro CLI shows `postToolUse` output to the person, not to the model. |
| MCP server | Yes | `packages/lychgate-mcp`, used as `@lychgate` and by `dogfood-doc-links` | Built in Kiro CLI (milestone 3). The hook scans Markdown the agent writes. |
| Property-based tests | Yes | fast-check in 55 test files under `tests/` | Pure logic only. No test depends on the live network. |
| Kiro Crew app | Yes | [demir-sama/gravekeeper](https://github.com/demir-sama/gravekeeper) | Built and verified in a real Crew gateway. Its design and tasks were written after the build (ship-polish task 7). |
| Transcripts | Yes | 90 files in `docs/kiro-runs/` | Task commits were made by an AI assistant outside Kiro after the suite passed. |
| Credits | Yes | 95.40 of 4,000 (`/usage`, 26 Nov 2026) | Last figure recorded. Later runs are not counted here; the owner updates it at submission. |

Not built in Kiro: milestones 1, 1b and 2 (the original scanner, the haunted UI, sharing, sound), the demo video and the deploy. See [KIRO_USAGE.md](KIRO_USAGE.md).

Which source file was written in a Kiro run, file by file, is in [docs/KIRO_PROVENANCE.md](docs/KIRO_PROVENANCE.md). It is generated by `pnpm provenance` from the transcripts in `docs/kiro-runs/` and shows only what the transcripts name. It cannot prove who wrote a file, and a file no transcript names is listed as outside Kiro.

Every Kiro CLI run was recorded as it happened. The recordings are in [docs/kiro-runs/rec/](docs/kiro-runs/rec/) as asciinema v2 `.cast` files (plain text, 48 runs). Replay one with `asciinema play docs/kiro-runs/rec/extension-9.cast`, or open it in the [asciinema-player](https://docs.asciinema.org/manual/player/) web component. Details in [docs/kiro-runs/rec/README.md](docs/kiro-runs/rec/README.md).

## What works today

- Scanner for GitHub repos (README + up to 20 Markdown files, cite dates from git history, no token needed), web pages / sitemaps, and pasted Markdown or URL lists (≤ 300 links)
- SSRF-hardened fetch layer (DNS checked before every hop *and* at socket connect), HEAD→GET, 8 s timeouts, 5 redirects, 512 KB body cap, 8 requests per host
- Classifier for all seven states, Wayback CDX/Availability lookup, RDAP takeover checks
- Streaming haunted UI: an original SVG lychgate whose doors open while it scans, fog that thickens as health drops, a plot where each link rises from the ground, worst-first graves with evidence, j/k keyboard walking, and a Daylight mode (high contrast, no motion)
- Resurrect switches, patched Markdown / unified diff / PR description / report
- **The séance:** hold a dead link and its last good copy side by side (a script-free sandboxed Wayback frame next to today's status, landing URL and drift) and see the exact lines the patch will change before you resurrect it (`s` on a focused grave)
- **Share the graveyard:** a public read-only report page and a README health badge, stored in Neon Postgres for 30 days, then deleted
- Original synthesized sound (Web Audio, off by default): a lantern chime for the living, a distant bell for each tombstone, a falling wail for ghosts
- "Try the lost web": a preset of world-famous dead links (GeoCities, Google+, Vine, Google Reader…) cited in 2012
- **A living replacement:** in the séance, ask for a live replacement (a GitHub repo rename, a same-site redirect or the site's own sitemap, verified Living before it is offered), then choose per link: Wayback snapshot, living replacement, or keep as is. The choice drives the patch, diff and PR description
- **`lychgate-mcp`:** an MCP server (stdio) with six tools (`scan_links`, `classify_url`, `find_snapshot`, `check_drift`, `suggest_replacement` and `resurrect_page`), so Kiro or any MCP client can check docs for dead links. Build with `pnpm mcp:build`; `.kiro/settings/mcp.json` already points at it
- Kiro hooks: the gravedigger agent scans every Markdown file it writes through `lychgate-mcp` (`postToolUse`), plus the test suites, `.env` write block, secret scan and spec checklist sync in `.kiro/hooks/lychgate.json`
- **Resurrection:** for a dead or drifted link with a Wayback snapshot, "Resurrect a readable copy" rebuilds the archived page as a sanitized, attributed page you can open, share, or download as Markdown or HTML (see [Resurrect a readable copy](#resurrect-a-readable-copy))
- **Fix it:** after a GitHub repo scan, open a pull request that applies the links you chose to resurrect (see [Fix it](#fix-it))
- **GitHub Action:** check the Markdown of your own repo on every pull request and every week, inside the runner (see [GitHub Action](#github-action))
- **Epitaphs:** a short page that only announces the end of the thing you cited (for example a farewell on a site's front page) is a Ghost, with the sentence shown as "Its last words". Long articles that merely mention a shutdown are not touched
- **A way back count:** after the "lost web" preset finishes, one line says how many of its broken links (dead, unsafe or drifted) have a Wayback snapshot or a verified living replacement, with the dead and drifted counts named so it agrees with the summary above it
- **Same-origin rule on `/api/scan`:** a browser request from another origin is refused with 403 before the limiter runs; scripts that send no browser headers still work (see [API](#api))
- **A limiter shared across instances:** the four API routes count requests in a Neon `rate_limits` table (SQL in [Run locally](#run-locally)); without the table they fall back to per-instance memory
- **Clear Website tab errors**, a metadata and preview image for links shared on social sites, and a phone-width fix for the séance dialog
- **Judge notes:** a two-minute path through the product in [docs/TESTING.md](docs/TESTING.md)
- **CI:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs typecheck, tests, the secret scan and a build on every pull request and push to `main`
- **Graveyard Lens:** a Chrome (Manifest V3) extension that marks the dead links on any page you open, after one click, with how each one died and its Wayback snapshot. It sends only the link addresses, never the page address, title, text or cookies, to `POST /api/check`. The zip is in the repo (`extension/dist/`, build with `pnpm extension:build`) and is not on the Chrome Web Store; see [extension/README.md](extension/README.md)
- **Gravekeeper**, a Kiro Crew app that walks your watched repos weekly with Lychgate: [demir-sama/gravekeeper](https://github.com/demir-sama/gravekeeper)

## Resurrect a readable copy

For a tombstone, ghost or zombie with a Wayback snapshot (and for a drifted link in the séance), "Resurrect a readable copy" fetches the raw archived page from `web.archive.org` only, keeps the readable content (headings, paragraphs, lists, quotes, code, plain tables, links and images) and writes a new page from that. It drops scripts, styles, forms, frames, embeds, navigation, footers, cookie notices, advertising and comments. Images load from the archive and links are checked before they are written.

- **The copy is marked.** It opens with a banner: "Resurrected from the Internet Archive snapshot of <date>. Original address: <url>. This is a readable copy, not the original site." The original address is text, not a link, and the banner links to the snapshot.
- **Nothing is stored.** A copy exists for one response. Open it at `/mirror/<timestamp>/<address>` or download it as Markdown and HTML.
- **The copy is `noindex`** (meta tag, `X-Robots-Tag` and `robots.txt`), so it does not compete with the original in search.
- **Not every snapshot can be rebuilt.** An empty page, a redirect stub or a login wall gets a plain message and the snapshot link instead of a copy.
- **Legacy encodings are not handled.** The fetch layer reads UTF-8 only, so a page in an older character encoding can show wrong characters.
- **Fix it does not offer it.** Fix it still chooses between a Wayback snapshot, a living replacement and keeping the link.
- Routes: `POST /api/mirror` (same-origin, 10 per 10 minutes per IP) and `GET /mirror/<timestamp>/<address>`. The MCP tool `resurrect_page` returns the same copy as Markdown, labelled as untrusted data.

## Fix it

After a scan of a public GitHub repository, "Open a pull request" in "Leave with the fix" turns the links you chose to resurrect (Wayback snapshot or living replacement) into a pull request on the default branch of that repository. It creates a branch named `lychgate/fix-<date>-<suffix>`, commits each changed Markdown file, and opens the pull request with a table of every old link, its new address and why. It never writes to the default branch, never force-pushes and never deletes anything.

- **Token:** a fine-grained GitHub token limited to that one repository, with Contents read and write and Pull requests read and write. For a repository you cannot push to, fork it and scan the fork.
- **Your token is used for one request and not stored.** It goes through the Lychgate server to `api.github.com` only, and is never logged, cached or put in a URL.
- **Which address each link gets:** a verified living replacement first, then the Wayback snapshot from before the link was cited, then a snapshot from after it, otherwise the link is left as it is. Replacements are looked up only when you press "Look for living replacements" (20 links at most, two at a time). Your own choice in the séance always wins, and the pull request table says why each link points where it does.
- **Without a token** the downloads stay as they were: patched Markdown, unified diff and the PR description.
- Private and archived repositories are refused. The route is `POST /api/fix`, limited to 5 requests per 10 minutes per IP.

### Manual check

After a deploy, scan these four links with cite date 2012-06-01: `https://example.com/`, a host that does not exist, `https://plus.google.com/` and `https://vine.co/`. Expect Living, Tombstone, Drifted (with a snapshot from before the cite date) and Ghost. No automated test depends on the live network, so a person runs this by hand.

## GitHub Action

Lychgate also runs as an Action. It reads the Markdown in the checked-out workspace, checks the links inside the runner (same engine and SSRF guard as the site), writes a job summary and sets outputs. It needs no token and no secret, and writes nothing to your repository.

```yaml
name: Links
on:
  pull_request:
    paths: ["**/*.md"]
  schedule:
    - cron: "17 6 * * 1"
  workflow_dispatch:
permissions:
  contents: read
jobs:
  links:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: demir-sama/lychgate@main
```

Inputs:

| Input | Default | Meaning |
| --- | --- | --- |
| `paths` | `**/*.md` | Globs separated by new lines or commas; start one with `!` to exclude |
| `max-files` | `20` | Most files to read (1 to 50), README first, then `docs/` |
| `fail-on` | `tombstone,zombie` | Classes that fail the run: `tombstone`, `ghost`, `drifted`, `zombie`, `restless`, `sealed`. Empty never fails |
| `cite-dates` | `git` | `git` dates each link from local history (needs `fetch-depth: 0`); `none` skips dating |

Outputs: `health` (0 to 100) and `dead` (tombstone, ghost and zombie links).

The full reference (inputs, outputs, limits, privacy) is in [docs/ACTION.md](docs/ACTION.md).

How the owner publishes the Action and the MCP server (nothing is published yet): [docs/PUBLISHING.md](docs/PUBLISHING.md).

The run exits 1 when at least one link has a class listed in `fail-on`, and 2 when an input is invalid. Links the budget did not reach count as restless, which fails only if `restless` is in `fail-on`. This repository runs the Action on itself in `.github/workflows/lychgate.yml`.

## Run locally

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm test         # vitest + fast-check
pnpm secret-scan  # run before every commit
```

Optional server-side env: `GITHUB_TOKEN` (raises GitHub API limits; never needed, never sent to the browser) and `DATABASE_URL` (Neon Postgres, turns on shared reports). Create the table with:

```sql
CREATE TABLE IF NOT EXISTS reports (
  id text PRIMARY KEY, source text NOT NULL, health int NOT NULL,
  summary jsonb NOT NULL, results jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days'
);
```

Rate limits are shared across serverless instances through a second table (owner step: run it once; the app never creates it). Until the table exists, the limiter falls back to per-instance memory, so the limits stay best effort:

```sql
CREATE TABLE IF NOT EXISTS rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  hits int NOT NULL,
  PRIMARY KEY (key, window_start)
);
```

Keys are `HMAC-SHA256(secret, bucket:ip)`, so no IP is stored. The secret is `RATE_LIMIT_SECRET` (16 characters or more) or, when that is unset, derived from `DATABASE_URL`. Windows are fixed, so a burst across a window boundary can reach twice the limit. A database error or a 2 s timeout falls back to memory and never blocks a scan. Rows older than an hour are deleted on about one request in twenty.

If your machine uses a fake-IP DNS proxy (every host resolves into 198.18.0.0/15), set `LYCHGATE_DEV_ALLOW_FAKE_IP=1` for local dev. It is ignored in production and on Vercel.

## API

`POST /api/scan` with one of:

```json
{ "kind": "github", "repo": "owner/repo" }
{ "kind": "site", "url": "https://example.com/post", "sitemap": false, "citeDate": "2019-05-01" }
{ "kind": "markdown", "text": "- https://example.com/", "citeDate": "2019-05-01" }
```

Response: `application/x-ndjson`, one event per line: `status`, `meta`, `result` (one per link), `done`.

A browser request from another origin (a mismatched `Origin`, `Origin: null`, or `Sec-Fetch-Site` other than `same-origin` or `none`) is refused with 403 before the limiter runs. Scripts that send neither header are still accepted and held by the rate limit.

`POST /api/replacement` with `{ "url": "https://…" }` (same-origin) returns `{ replacement: { url, reason, confidence } | null, timedOut }`.

`POST /api/report` with `{ source, results }` saves a finished scan and returns `{ id, path: "/r/<id>", badge: "/api/badge/<id>" }`. The server recomputes the health score itself.

## Security

- Only http/https on ports 80/443/8080/8443, no credentials in URLs, no internal hostnames
- Every DNS answer must be global unicast (blocks private, loopback, link-local, CGNAT, metadata IPs like 169.254.169.254 and fd00:ec2::254, IPv4-mapped/NAT64/6to4/Teredo tricks)
- Redirects followed manually and re-checked per hop; the dialled IP is re-validated at connect time (DNS rebinding)
- Body cap 512 KB, 300-link cap, per-IP rate limit, 270 s scan budget

## Built with Kiro

- `.kiro/steering/` covers product, tech, structure, security, haunted design and testing
- `.kiro/specs/` holds EARS requirements, design and task lists for the scanner, resurrection engine, graveyard UI, MCP server and gravekeeper crew
- `.kiro/agents/gravedigger.json` is the Kiro CLI custom agent that built milestone 3 one spec task at a time, test-first: steering and spec as resources, the `@lychgate` MCP tools, `postToolUse` and `stop` hooks, and `git push`, `git commit`, `curl` and `.env` access denied; `scripts/kiro/run-task.sh <spec> <n>` runs a task headless and `docs/kiro-runs/` keeps every transcript
- `.kiro/hooks/lychgate.json` (v1 schema) wires the test suites, a `.env` write block, the secret scan and spec-checklist sync into the agent loop; `tests/kiro.test.ts` keeps the hooks pointing at real files and scripts
- See [KIRO_USAGE.md](KIRO_USAGE.md) for how each part was built, including what was not built in Kiro

## Credits

Snapshots: [Internet Archive Wayback Machine](https://web.archive.org/). Domain data: public RDAP via the IANA bootstrap registry.

## Licence

MIT © Demir ([demir-sama](https://github.com/demir-sama))
