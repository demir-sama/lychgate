# Brief: publish-prep (Kiroween 2026, milestone 5)

Goal: make two things ready to publish and publish NEITHER. Publishing needs the owner's explicit OK and the owner's accounts. Nothing in this milestone runs `npm publish`, creates a GitHub release, or pushes a tag.

## GitHub Action (Marketplace readiness)
- `action.yml`: unique name check (record the result of searching the Marketplace listing by hand in the task line as "unverified" if it cannot be done offline), `description` under 125 characters, `branding` icon and colour valid, inputs and outputs documented, `runs.using: node24`, `dist/index.js` committed and in step with `action/src` (a test builds into a temp dir and compares).
- `docs/ACTION.md` (Marketplace-style readme: usage, inputs, outputs, permissions, a sample workflow, limits, privacy), the root README links it.
- `.github/workflows/release.yml`: runs only on `workflow_dispatch` with an input `version`; builds, runs the tests, checks that `dist` is in step, and prints what a tag would contain. It does NOT create a tag or release; the last step is a comment saying the owner tags by hand. Test that the workflow has no `push` tag trigger, no `contents: write`, no secrets.
- `docs/PUBLISHING.md`: the exact manual steps the owner follows to publish the Action (draft a release, tick "Publish to Marketplace", pick category), with the checks to run first.

## MCP server on npm (readiness)
- `packages/lychgate-mcp/package.json`: decide the package name (check `npm view` for availability and record the answer; fall back to a scoped name that the owner controls, `@demir-sama/lychgate-mcp`), `version 0.1.0`, `bin`, `files` (only `dist`, `README.md`, `LICENSE`), `engines`, `repository`, `homepage`, `bugs`, `keywords`, `publishConfig: { access: "public", provenance: true }`, `license MIT`, `type`.
- `packages/lychgate-mcp/README.md` (one-line install for Kiro: the `mcp.json` snippet, the tools list, security notes), `LICENSE`.
- `scripts/pack-check.mjs`: runs `npm pack --dry-run --json` for the package, fails if the file list contains anything outside the allowlist, a `.env`, a source map with absolute paths, or a secret pattern (reuse the repo's secret scan patterns). Test `tests/mcp-pack.test.ts` runs it.
- `.github/workflows/publish-mcp.yml`: `workflow_dispatch` only, requires an input `confirm` equal to the word `publish` and a protected environment named `npm-publish`; uses npm provenance. It must be unreachable without the owner creating that environment. Tests check the guards. It is never run in this milestone.
- `docs/PUBLISHING.md` gets the npm steps (create the token, add the environment secret, run the workflow, verify).

## Tasks
1. Action readiness (action.yml checks, ACTION.md, dist-in-step test, release workflow and tests).
2. MCP package readiness (package.json, README, LICENSE, pack-check, tests).
3. publish-mcp workflow, PUBLISHING.md, docs, `KIRO_USAGE.md`.
