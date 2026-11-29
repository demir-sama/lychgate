# Lychgate link check (GitHub Action)

Reference for the Action in this repository. The Marketplace page for an Action shows the repository's root `README.md`; this file is the longer reference that the README links.

## Usage

Add the Action to a workflow. It reads the Markdown files in the checked-out workspace, checks every link from inside the runner, writes a job summary, and sets two outputs. It writes nothing to your repository.

```yaml
- uses: demir-sama/lychgate@v1
```

## Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `paths` | `**/*.md` | Globs of Markdown files to check, separated by new lines or commas. Start a glob with `!` to exclude. |
| `max-files` | `20` | Most files to read (1 to 50). README first, then `docs/`, then shallow paths. |
| `fail-on` | `tombstone,zombie` | Classes that fail the run: tombstone, ghost, drifted, zombie, restless, sealed. Empty never fails. |
| `cite-dates` | `git` | `git` dates each link from the local history (use `fetch-depth: 0`); `none` skips dating. |

## Outputs

| Output | Meaning |
| --- | --- |
| `health` | Health score from 0 to 100. |
| `dead` | Number of tombstone, ghost and zombie links. |

## Permissions

`contents: read` is enough. The Action needs no token and no secret, and the sample below sets `persist-credentials: false` so the checkout leaves no credential behind.

## Sample workflow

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
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: demir-sama/lychgate@v1
```

The `v1` tag exists only after the owner publishes the Action. Until then, use `demir-sama/lychgate@main`.

## Limits

- Files: `max-files` takes 1 to 50 (default 20).
- Links: at most 300 per run. Further links are not checked.
- Time: the scan stops after 240 s. Links it did not reach are marked restless.
- Hosts: public hosts only. Private, loopback, link-local and metadata addresses are refused as Sealed, and the address is checked before every connection.
- Exit codes: 0 when no link is in a `fail-on` class, 1 when at least one is, 2 when an input is invalid.

## Privacy

Links are fetched from the runner. Nothing is sent to a Lychgate server. The only third parties asked are the Internet Archive (Wayback) for snapshots and public RDAP servers for domain registration dates. The Action needs no token and no secret, and it collects no telemetry.
