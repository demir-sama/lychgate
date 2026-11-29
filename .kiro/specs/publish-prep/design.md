# publish-prep: design

## Where the change sits

```
action.yml ──────────────▶ R1 checks (tests/action-publish.test.ts)
action/src ─ pnpm action:build ─▶ action/dist/index.js (committed)
                 └─ LYCHGATE_ACTION_OUT=<tmp> ─▶ fresh bundle ─▶ byte compare    [R2]
docs/ACTION.md ◀── compared with action.yml and action/src constants               [R3]
.github/workflows/release.yml   workflow_dispatch(version) ─▶ checks ─▶ prints plan [R4]
                                (no tag, no release, no write permission)

packages/lychgate-mcp/{package.json,README.md,LICENSE}                              [R5, R6]
scripts/secret-rules.mjs ◀── scripts/secret-scan.mjs, scripts/pack-check.mjs        [R7.6]
scripts/pack-check.mjs   npm pack --dry-run --json ─▶ checkPackList(list, read)     [R7]
.github/workflows/publish-mcp.yml  dispatch(confirm=publish) + env npm-publish      [R8]
docs/PUBLISHING.md  owner steps for both                                            [R9]
```

Nothing here touches `lib/`, `app/` or `components/`, so no bundle changes except the build script option in R2.2 (the output must stay byte-identical; task 1 checks that).

## Decisions (the brief left these open)

- **D1 Package name.** `npm view lychgate-mcp` and `npm view @demir-sama/lychgate-mcp` both returned E404 from the registry on 29 Nov 2026 at about 14:13 CET, so both names looked free. We keep the unscoped `lychgate-mcp`: `README.md` and `mcp.json` already say `npx -y lychgate-mcp`, and `tests/mcp-package.test.ts` pins the name. Free today does not mean free on publish day, and the owner may not control an npm user or org called `demir-sama`; `docs/PUBLISHING.md` lists the three edits for the scoped fallback (package `name`, README snippet, test constant) and says to re-run `npm view` first. The 404 answer is recorded as the agent's reading at that time, not a reservation.
- **D2 Bundle path.** The brief says `dist/index.js`. The committed bundle is `action/dist/index.js` and `action.yml` already points there. Moving it would touch the Action's tests and the dogfood workflow for no gain. Kept.
- **D3 Description length.** The current `action.yml` description is about 150 characters, over the Marketplace limit of 125. New text (the test counts it): "Find dead, drifted and hijacked links in a repo's Markdown, inside the runner. No token, no secret." (about 99 characters).
- **D4 Branding.** Keep `icon: link`, `color: yellow` (already in the file). `link` is a Feather icon and `yellow` is on the Marketplace list; the test holds both lists as constants, so a typo cannot pass. The Feather list in the test is the subset of names the repo uses plus a few common ones, because the full list cannot be fetched offline; the test comment says so.
- **D5 Marketplace category.** Primary "Code quality"; the optional second "Continuous integration". Both are owner picks at publish time, written in `docs/PUBLISHING.md` as a suggestion.
- **D6 Environment guard.** GitHub creates an environment with no rules and no secrets when a workflow names one that does not exist. So "must be unreachable without the owner creating that environment" cannot rest on the `environment:` line alone. The workflow fails closed in three ways: the `confirm` word, a `main`-only ref check, and a step that fails when `NPM_TOKEN` is empty. An auto-created environment has no `NPM_TOKEN` of its own, and `docs/PUBLISHING.md` says to keep the token as an environment secret only, never as a repository secret (a repository secret would be visible to an auto-created environment). The owner adds a required reviewer, which is what makes the run wait for a human.
- **D7 Provenance permissions.** `id-token: write` is required for `npm publish --provenance`. It is not a write permission on the repository, so R8.3 allows it for that job only. The release workflow (R4) does not need it and has none.
- **D8 Secret scan source.** Tests and `pack-check` must use the repo's own patterns. They move to `scripts/secret-rules.mjs` (an ES module exporting `RULES` and `ALLOW`); `secret-scan.mjs` imports them. Output and exit codes of `pnpm secret-scan` do not change, and a test runs both scripts on a planted fixture string.
- **D9 Pack check needs a build.** `packages/lychgate-mcp/dist` is git-ignored, so `pack-check` refuses to run without it instead of building (the script stays side-effect free, R7.8). The test calls `pnpm mcp:build` first, as the stdio smoke test already does. CI does not run `pack-check` in this milestone (changing `ci.yml` is out of scope); `publish-mcp.yml` and `docs/PUBLISHING.md` do.
- **D10 No YAML dependency.** Workflow tests follow `tests/ci-workflow.test.ts`: read the text and check it with line-anchored patterns. Where structure matters (the top-level `permissions`, job-level keys), the helper splits the file by indentation. If `yaml` is already a dev dependency when task 1 starts, the task may use it; it shall not add one.
- **D11 Version input safety.** `inputs.version` is user text. It reaches the shell only through an `env` variable and is matched against `^v[0-9]+\.[0-9]+\.[0-9]+$` before it is printed (R4.4). The same rule applies to `confirm` in R8.7.
- **D12 What "what a tag would contain" means.** The release check prints: version, `GITHUB_SHA`, SHA-256 of `action/dist/index.js` (`sha256sum`), `name` and `description` from `action.yml` (grep, not parsed in shell), the count and list of files `git ls-files` shows at the repo root and `action/`, and a closing line "No tag, release or publication was created." It does not run `git tag`, even with `--dry-run`.

## The bundle check (R2)

`scripts/action-build.mjs` changes in one line: `const OUT = process.env.LYCHGATE_ACTION_OUT ?? "action/dist"`, used for `outfile` and for the `package.json` it writes. The test sets the variable to a `mkdtemp` directory, runs `node scripts/action-build.mjs`, reads both files, compares with the committed ones and removes the directory. `tests/action.test.ts` has a comparison already (it "checks the committed bundle equals a fresh build"); the new test does not replace it. It adds the temp-directory build, the path scan and the secret scan. If the existing test already builds into `action/dist`, task 1 leaves it unchanged, since it passes today.

## `docs/ACTION.md` (R3)

Marketplace shows the root `README.md` of the repo for an Action, not `docs/ACTION.md`. That is a fact about the platform and the root README is the product's page, so `docs/ACTION.md` is the Action's own reference and the root README links it (R3.6). `docs/PUBLISHING.md` says so, so the owner is not surprised by what the listing page shows.

Tests read `action.yml` with the same line-based reader used in `tests/action.test.ts` and compare names and defaults to the tables. Limits are checked against `action/src/inputs.ts` defaults (file cap) and `lib/scan` constants (300 links, 270 s) by importing the constants where they are exported, and by a text match on the source where they are not.

## `pack-check` (R7)

```ts
// scripts/pack-check.mjs
export const ALLOW = ["package.json", "README.md", "LICENSE"]; // plus any path starting "dist/"
export function checkPackList(list: { path: string }[], readFile: (p: string) => string | null): string[]; // problems, empty = ok
```

Flow: `execFile("npm", ["pack", "--dry-run", "--json"], { cwd: "packages/lychgate-mcp" })` writes the JSON on stdout (the file list is `[0].files[].path`). Problems are collected, all printed, exit 1 if any. `checkPackList` is pure and takes `readFile` so the property test can inject content. File content is read from `packages/lychgate-mcp/<path>` and skipped above 2 MB like the secret scan. A fast-check generator builds lists from the Allowlist plus one injected offender (extra path, `.env`, `.map`, `.npmrc`, a line from a table of secret samples built from the rules' own shapes); the property says offender ⇒ at least one problem naming it, and no offender ⇒ none. The secret samples are assembled at run time from fragments (as `tests/` does elsewhere with `test-token-not-real`) so the test file itself passes `pnpm secret-scan`.

`npm pack --dry-run` needs no network and no login. The script strips environment variables whose names contain `TOKEN` from the child's environment (R7.10).

## `package.json` (R5)

```json
{
  "name": "lychgate-mcp",
  "version": "0.1.0",
  "description": "…(unchanged)…",
  "license": "MIT",
  "author": "Demir (demir-sama)",
  "type": "module",
  "bin": { "lychgate-mcp": "dist/index.js" },
  "files": ["dist", "README.md", "LICENSE"],
  "engines": { "node": ">=20" },
  "repository": { "type": "git", "url": "git+https://github.com/demir-sama/lychgate.git", "directory": "packages/lychgate-mcp" },
  "homepage": "https://github.com/demir-sama/lychgate/tree/main/packages/lychgate-mcp#readme",
  "bugs": { "url": "https://github.com/demir-sama/lychgate/issues" },
  "keywords": ["mcp", "model-context-protocol", "kiro", "links", "wayback", "dead-links"],
  "publishConfig": { "access": "public", "provenance": true }
}
```

The bundle has a shebang and `bin` points at it; npm sets the executable bit on install, so no `chmod` step is needed. The bundle inlines all dependencies (esbuild), hence no `dependencies`. `engines` stays `>=20` because the bundle targets `node20`.

## `publish-mcp.yml` skeleton (R8)

```yaml
# Publishes lychgate-mcp to npm. The owner runs it by hand. It was never run in this milestone.
name: Publish MCP server
on:
  workflow_dispatch:
    inputs:
      confirm:
        description: Type the word publish to continue
        required: true
        type: string
permissions:
  contents: read
jobs:
  publish:
    if: inputs.confirm == 'publish'
    runs-on: ubuntu-latest
    timeout-minutes: 15
    environment: npm-publish
    permissions:
      contents: read
      id-token: write
    steps:
      - name: Only from main
        env: { REF: "${{ github.ref }}" }   # allowed: a github context, not an input
        run: test "$REF" = "refs/heads/main" || { echo "Run this from main." >&2; exit 1; }
      - name: Environment secret present
        env: { NODE_AUTH_TOKEN: "${{ secrets.NPM_TOKEN }}" }
        run: test -n "$NODE_AUTH_TOKEN" || { echo "…" >&2; exit 1; }
      - uses: actions/checkout@v5
        with: { persist-credentials: false }
      …setup, install, typecheck, test, secret-scan, mcp:build, pack-check…
      - name: Publish
        working-directory: packages/lychgate-mcp
        env: { NODE_AUTH_TOKEN: "${{ secrets.NPM_TOKEN }}" }
        run: npm publish --provenance --access public
```

This is a shape, not final text. The secret appears twice, once in the guard and once in the publish step, which is what R8.4 says. Decision D13: the guard needs the secret to test it, and a job-level `env` would expose it to the install and test steps, which is worse.

Alternative considered for the guard: `if: ${{ secrets.NPM_TOKEN != '' }}` is not allowed in step `if` (the `secrets` context is unavailable there), so the shell test is the way.

## Tests

| File | Covers |
| --- | --- |
| `tests/action-publish.test.ts` | R1, R2, R3 (reads `action.yml`, builds into a temp dir, reads `docs/ACTION.md`) |
| `tests/release-workflow.test.ts` | R4 |
| `tests/mcp-package.test.ts` (extend) | R5 |
| `tests/mcp-readme.test.ts` | R6 |
| `tests/mcp-pack.test.ts` | R7 (spawns the script after `pnpm mcp:build`; property test on `checkPackList`) |
| `tests/publish-workflow.test.ts` | R8 |
| `tests/publishing-docs.test.ts` | R9, R10 |

## Risks

- `npm pack --dry-run --json` output differs between npm majors (`files[].path`). The test pins the shape it reads and fails with the raw output when it changes.
- The Marketplace may reject a description or name for reasons the tests cannot see. The tests cover only the documented rules; the owner's final check is the real one, which is why R1.3 writes "unverified".
- The workflows are tested as text. They have never run on GitHub. The first real run is the owner's, and `docs/PUBLISHING.md` says to run `release.yml` first, since it cannot publish.
