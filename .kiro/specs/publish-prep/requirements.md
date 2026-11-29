# publish-prep: requirements (EARS)

Status: written in Kiro CLI on 29 Nov 2026, before any code. Design is in `design.md`, tasks in `tasks.md`.

## Why this spec exists

Two parts of Lychgate can be used by strangers: the GitHub Action (`action.yml`, bundle `action/dist/index.js`) and the MCP server (`packages/lychgate-mcp`). Neither is ready to publish. Known gaps, read from the repo on 29 Nov 2026:

1. The `description` in `action.yml` is longer than the 125 characters the Marketplace accepts.
2. There is no Marketplace-style readme for the Action and no release check.
3. `packages/lychgate-mcp/package.json` has no `repository`, `homepage`, `bugs`, `publishConfig` or `LICENSE` file, and its `files` list is `dist`, `README.md`. `packages/lychgate-mcp/dist` is git-ignored (`dist/` in `.gitignore`), so a package check must build first.
4. Nothing checks what `npm pack` would upload.

## Scope and constraints

- This milestone makes two things ready to publish and publishes neither. No task runs `npm publish`, creates a GitHub release, creates or pushes a tag, or runs a publishing workflow. Publishing needs the owner's explicit OK and the owner's accounts.
- No change to product code under `lib/`, `app/`, `components/`, to `lib/fetch/`, to limiter settings, or to the SSRF guard. The Action's inputs, outputs and exit codes stay as they are.
- No new dependency. The checks use Node built-ins, `npm`, and what the repo already has.
- No `.env` writes. No secret in any file. Workflows reference secrets only by name, and only where R8 allows.
- Public text credits Demir / demir-sama only.
- No test depends on the live network. The npm and Marketplace name checks are made by hand and recorded as text.

## Definitions

- **Bundle**: `action/dist/index.js` and `action/dist/package.json`, produced by `pnpm action:build`. The brief says `dist/index.js`; the real path is `action/dist/index.js` and `action.yml` points at it.
- **Package**: `packages/lychgate-mcp`, built by `pnpm mcp:build` into `packages/lychgate-mcp/dist/index.js`.
- **Allowlist**: the exact set of files an npm tarball of the package may contain: `package.json`, `README.md`, `LICENSE`, and files under `dist/`.
- **Owner steps**: actions only the repository owner can take (create a token, create an environment, tag, publish). They are written in `docs/PUBLISHING.md` and never run by the agent.

## R1 `action.yml` is Marketplace-ready

- R1.1 The `description` of `action.yml` shall be at most 125 characters and at least 20, on one line, with no trailing space.
- R1.2 `branding.icon` shall be a name from the Feather icon set that the Marketplace accepts, and `branding.color` shall be one of `white`, `yellow`, `blue`, `green`, `orange`, `red`, `purple`, `gray-dark`. The test shall hold both lists as constants and check the pair.
- R1.3 `name` shall be non-empty. The result of searching the Marketplace for that name shall be written in `docs/PUBLISHING.md` as "unverified" with the date, because the search cannot be made offline.
- R1.4 Every input and output in `action.yml` shall have a non-empty `description`, every input shall have `required` and a `default`, and the set of input names shall equal `paths`, `max-files`, `fail-on`, `cite-dates`; the set of output names shall equal `health`, `dead`.
- R1.5 `runs.using` shall be `node24` and `runs.main` shall be a path that exists in the repo.

## R2 The bundle is in step with the source

- R2.1 A test shall build the Action into a temporary directory (not into `action/dist`) with the same options as `pnpm action:build` and shall fail when the bytes differ from the committed `action/dist/index.js`, or when `action/dist/package.json` differs.
- R2.2 `scripts/action-build.mjs` shall take its output directory from the environment variable `LYCHGATE_ACTION_OUT` when set, and default to `action/dist`, so that R2.1 and the release workflow build without touching the committed files.
- R2.3 The test shall fail with a message that names the command to run (`pnpm action:build`).
- R2.4 The committed bundle shall contain no absolute path of the build machine (`/home/`, `/Users/`, `C:\`) and no secret pattern from `scripts/secret-scan.mjs`.

## R3 `docs/ACTION.md`

- R3.1 `docs/ACTION.md` shall have these headings in this order: Usage, Inputs, Outputs, Permissions, Sample workflow, Limits, Privacy.
- R3.2 The Inputs and Outputs tables shall list exactly the names of R1.4, with the defaults of `action.yml`, and a test shall compare them.
- R3.3 The sample workflow shall be valid YAML, shall use `permissions: contents: read`, `fetch-depth: 0`, `persist-credentials: false`, no secret, and `uses: demir-sama/lychgate@<ref>` where `<ref>` is the literal placeholder `v1`, with a sentence that says the tag exists only after the owner publishes.
- R3.4 The Limits section shall state: the file cap (1 to 50), the 300-link cap, the 270 s budget, public hosts only, and the exit codes 0, 1 and 2, each taken from `action/src` and checked by a test against the same constants or defaults.
- R3.5 The Privacy section shall state that links are fetched from the runner, that nothing is sent to a Lychgate server, that Wayback and RDAP are the only third parties asked, and that the Action needs no token. A test shall check that the words "no token" and "no secret" appear and that `action/src` imports no host of `lychgate-taupe.vercel.app`.
- R3.6 The root `README.md` shall link `docs/ACTION.md` from the GitHub Action section.
- R3.7 Every `https://` link in `docs/ACTION.md` shall be well formed. The dogfood workflow (`.github/workflows/lychgate.yml`) shall keep checking the file; it shall be added to its exclusions only if the file contains a placeholder address on purpose.

## R4 `.github/workflows/release.yml` (dry run only)

- R4.1 The workflow's only trigger shall be `workflow_dispatch`, with one required input `version` of type `string`.
- R4.2 The workflow shall have no `push`, `pull_request`, `pull_request_target`, `release`, `schedule` or `workflow_run` trigger, and no `tags` filter anywhere.
- R4.3 The workflow shall declare `permissions: contents: read` at the top level and no other permission anywhere. It shall not contain `contents: write`, `id-token`, any `secrets.` reference, `GITHUB_TOKEN` passed to a step, `git tag`, `git push`, `gh release`, `gh api`, `npm publish`, `actions/create-release` or any release-creating action.
- R4.4 The first step that uses `inputs.version` shall pass it through an environment variable and check it against `^v[0-9]+\.[0-9]+\.[0-9]+$`; no `run:` line shall contain `${{ inputs.version }}`.
- R4.5 The workflow shall, in order: check out with `persist-credentials: false`, install with `pnpm install --frozen-lockfile`, run `pnpm typecheck`, `pnpm test`, `pnpm secret-scan`, build the bundle into a temporary directory and compare it to `action/dist`, and print what a tag would contain.
- R4.6 The printed text shall contain: the version, the commit SHA, the SHA-256 of `action/dist/index.js`, the `description` and `name` from `action.yml`, and the line "No tag, release or publication was created."
- R4.7 The last step shall be a comment (a YAML `#` line, not a command) saying that the owner tags by hand, as `docs/PUBLISHING.md` describes. The job shall have `timeout-minutes` of 15 or less and use `actions/checkout@v5`, `pnpm/action-setup@v4` and `actions/setup-node@v5` with Node 24, as `ci.yml` does.

## R5 Package metadata

- R5.1 `packages/lychgate-mcp/package.json` shall have `name` `lychgate-mcp`, `version` `0.1.0`, `type` `module`, `license` `MIT`, and `bin` `{ "lychgate-mcp": "dist/index.js" }` (decision D1 in `design.md`).
- R5.2 `files` shall be exactly `["dist", "README.md", "LICENSE"]`.
- R5.3 `engines.node` shall be `>=20`, and `repository` shall be `{ "type": "git", "url": "git+https://github.com/demir-sama/lychgate.git", "directory": "packages/lychgate-mcp" }`, `homepage` shall be `https://github.com/demir-sama/lychgate/tree/main/packages/lychgate-mcp#readme`, `bugs.url` shall be `https://github.com/demir-sama/lychgate/issues`.
- R5.4 `keywords` shall include `mcp`, `model-context-protocol`, `kiro`, `links`, `wayback`, `dead-links`.
- R5.5 `publishConfig` shall be `{ "access": "public", "provenance": true }`.
- R5.6 `private` shall be absent or false. `scripts` shall not contain `prepublish`, `postinstall`, `preinstall` or `install` (no lifecycle script runs on the user's machine). The package shall have no `dependencies` (the bundle is self-contained), and the test shall say so.
- R5.7 The package name check made with `npm view` shall be recorded in `docs/PUBLISHING.md` with its date and result; if the name is taken at publish time, the fallback is `@demir-sama/lychgate-mcp`, and `docs/PUBLISHING.md` shall list the three places to change.
- R5.8 `tests/mcp-package.test.ts` shall stay green. If an existing assertion must change, it changes in the smallest way and the task line says which.

## R6 Package README and LICENSE

- R6.1 `packages/lychgate-mcp/LICENSE` shall be the MIT text with "Copyright (c) 2026 Demir (demir-sama)", byte-equal to the root `LICENSE`.
- R6.2 `packages/lychgate-mcp/README.md` shall begin with a one-line install for Kiro: a Kiro `mcp.json` snippet using `"command": "npx"` and `"args": ["-y", "lychgate-mcp"]`, and shall keep the build-from-checkout snippet under a separate heading.
- R6.3 The README shall list the five tools (`scan_links`, `classify_url`, `find_snapshot`, `check_drift`, `suggest_replacement`) with one sentence each, and a test shall compare the list with the tools registered in `packages/lychgate-mcp/src/server.ts`.
- R6.4 The README shall have a Security section that states: read-only, no file writes outside reading Markdown inside the working directory, the SSRF guard (public hosts only, DNS checked before connect and at connect), the 300-link and 120 s caps, no telemetry, no token, and that `path` cannot leave the working directory.
- R6.5 Every statement of R6.4 shall be checked by a test against the code or a constant (caps from `packages/lychgate-mcp/src`, no `process.env` read beyond `LYCHGATE_DEV_ALLOW_FAKE_IP`, no import of a telemetry package).
- R6.6 The README shall not contain the sentence "The remaining work is listed in `.kiro/specs/mcp-server/tasks.md`", which is true of a repo and wrong on a package page.

## R7 `scripts/pack-check.mjs`

- R7.1 The script shall run `npm pack --dry-run --json` in `packages/lychgate-mcp` (through `execFile`, no shell) and parse the JSON; it shall exit 1 with a message when the command fails or the JSON is malformed.
- R7.2 It shall fail when any listed path is outside the Allowlist, naming the path.
- R7.3 It shall fail when the list contains a `.env` file (any path whose basename starts with `.env`), a `.map` file, a `.pem`, `.key` or `.npmrc` file, or a path containing `node_modules`.
- R7.4 It shall fail when `dist/index.js` is missing from the list, and when `package.json`, `README.md` or `LICENSE` is.
- R7.5 It shall read each file in the list and fail when a line matches any secret rule (R7.6) or `dist/index.js` contains an absolute build path (`/home/`, `/Users/`, `C:\`). Source maps are refused outright by R7.3.
- R7.6 The secret rules shall come from one source. `scripts/secret-scan.mjs` shall export nothing new that changes its command-line behaviour; the rules shall move to `scripts/secret-rules.mjs`, imported by both scripts, and `pnpm secret-scan` shall behave as before.
- R7.7 The checking logic shall be exported as pure functions (`checkPackList(list, readFile)`) so that a property test can drive it without `npm`. The script shall run `main()` only when it is the entry point.
- R7.8 `package.json` of the repo shall gain the script `pack-check` (`node scripts/pack-check.mjs`). The script shall not run `pnpm mcp:build`; it shall fail with "run pnpm mcp:build first" when `dist/index.js` is absent.
- R7.9 `tests/mcp-pack.test.ts` shall build the package, run the script and expect exit 0, and shall drive `checkPackList` with generated lists (fast-check): any list with an extra path outside the Allowlist, a `.env`, a `.map` or a secret-looking line is refused, and the Allowlist alone is accepted.
- R7.10 The script shall never run `npm publish`, `npm login` or any command that writes to a registry, and shall not read `~/.npmrc` or any environment variable whose name contains `TOKEN`.

## R8 `.github/workflows/publish-mcp.yml` (guarded, never run here)

- R8.1 The only trigger shall be `workflow_dispatch`, with a required string input `confirm`. No other trigger, no `tags`, no `schedule`.
- R8.2 The job shall have `if: inputs.confirm == 'publish'` and `environment: npm-publish`, so that a wrong word starts no job that can see a secret.
- R8.3 The permissions shall be exactly `contents: read` and `id-token: write` (the second is what npm provenance needs), set on the job, with `permissions: contents: read` at the top level. `contents: write`, `packages: write` and any other permission shall be absent.
- R8.4 The only secret the workflow may mention is `secrets.NPM_TOKEN`, and it shall appear exactly twice, each time as `NODE_AUTH_TOKEN` in the `env` of one step: the guard of R8.5 and the step that runs `npm publish`. It shall not appear in a job-level or workflow-level `env` (decision D13). `secrets: inherit`, `GITHUB_TOKEN`, `pull_request_target` and `workflow_run` shall be absent.
- R8.5 The first step shall fail with a clear message unless `github.ref` is `refs/heads/main`. The second shall fail unless the environment secret is non-empty, because GitHub creates an unprotected, secret-less environment when the named one does not exist (decision D6); this makes the workflow fail closed without the owner's setup.
- R8.6 The steps shall be, in order: the two guards, checkout (`persist-credentials: false`), pnpm and Node 24 setup with `registry-url: https://registry.npmjs.org`, `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm secret-scan`, `pnpm mcp:build`, `pnpm pack-check`, then `npm publish --provenance --access public` with `working-directory: packages/lychgate-mcp`. No step after the publish step shall write anything.
- R8.7 No `run:` line shall contain `${{ inputs.` or any other `${{ }}` expression except `secrets.NPM_TOKEN` in an `env` block; the inputs shall be read through `env`.
- R8.8 `timeout-minutes` shall be 15 or less. Actions shall be pinned to the same majors as `ci.yml`.
- R8.9 The workflow file shall start with a comment saying it publishes to npm, is run by the owner only, and was never run in this milestone.
- R8.10 No file, test or script in this milestone shall run this workflow, call `gh workflow run`, or call the GitHub API.

## R9 `docs/PUBLISHING.md`

- R9.1 The file shall have these headings in this order: Before you start, Publish the GitHub Action, Publish the MCP server to npm, After publishing, Undo.
- R9.2 "Before you start" shall list the checks to run first, as commands that exist: `pnpm typecheck`, `pnpm test`, `pnpm secret-scan`, `pnpm action:build` (then `git status` clean), `pnpm mcp:build`, `pnpm pack-check`, and the two name checks (`npm view lychgate-mcp`, a Marketplace search by hand). A test shall check that each `pnpm` command is a script in `package.json`.
- R9.3 "Publish the GitHub Action" shall give the manual steps: run the Release check workflow with a version, tag by hand on the checked commit, draft a release from that tag, tick "Publish this Action to the GitHub Marketplace", accept the terms, pick a primary category (decision D5) and an optional second, publish. It shall say that the Marketplace listing needs a public repository, a root `action.yml`, and an owner who has accepted the Developer Agreement, and shall mark each as an owner step.
- R9.4 "Publish the MCP server to npm" shall give: create a granular automation token limited to the one package with publish permission, create the environment `npm-publish` with a required reviewer, add `NPM_TOKEN` as an environment secret and not a repository secret, run the workflow with `confirm` equal to `publish` on `main`, verify with `npm view`, `npm audit signatures` and a clean `npx -y lychgate-mcp` start.
- R9.5 The file shall record, each with a date and the word "unverified" where the check could not be made offline: the `npm view lychgate-mcp` result, the `npm view @demir-sama/lychgate-mcp` result, the Marketplace name search.
- R9.6 "Undo" shall say what can be undone (`npm unpublish` within 72 hours when the rules allow it, deprecate otherwise; delete the release and the tag) and what cannot (a name once used, a version number).
- R9.7 Every command and path the file names shall exist (a test checks `pnpm` scripts, workflow file names and the paths), and every `https://` link shall be well formed. The file shall contain no token or secret (`pnpm secret-scan` green) and no instruction to put a token in a file.
- R9.8 The same rule as R3.7 applies to `docs/PUBLISHING.md`: it is excluded from the dogfood workflow only if it contains a placeholder address on purpose, and the exclusion is tested like the `docs/TESTING.md` one.

## R10 Process and honesty

- R10.1 Every task shall run in Kiro CLI through `scripts/kiro/run-task.sh publish-prep <n>` with the `gravedigger` agent, and its transcript shall be committed in `docs/kiro-runs/`.
- R10.2 `KIRO_USAGE.md` shall gain one section "Milestone 6: publish-prep (29 Nov 2026)" with the three headings used by earlier sections (what Kiro wrote, reviewed and changed outside Kiro, still not built in Kiro). It shall say that nothing was published, no tag or release was created, and neither new workflow was run. It shall not claim earlier milestones as Kiro's work.
- R10.3 WHEN the milestone's scorecard figures change (file counts, hooks, transcripts), the scorecards in `README.md` and `KIRO_USAGE.md` shall be updated and `tests/ship-polish-docs.test.ts` shall stay green, or the task line shall say which count moved.
- R10.4 The milestone is done when `pnpm test`, `pnpm typecheck`, `pnpm secret-scan`, `pnpm mcp:build` and `pnpm pack-check` pass, the Action bundle equals a fresh build, and a text search of the repo finds no instance of this milestone running `npm publish`, `gh release`, `git tag` or `git push`.
