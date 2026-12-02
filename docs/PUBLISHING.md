# Publishing Lychgate

How the owner publishes the GitHub Action and the MCP server. Nothing here was run by an agent. Steps marked "Owner step" need your accounts and your decision.

## Before you start

Run these first, from a clean checkout of `main`:

```bash
pnpm typecheck
pnpm test
pnpm secret-scan
pnpm action:build
git status
pnpm mcp:build
pnpm pack-check
```

After `pnpm action:build`, `git status` must show no change under `action/dist`. `pnpm pack-check` needs `pnpm mcp:build` first, because `packages/lychgate-mcp/dist` is not committed.

The Graveyard Lens version 0.1.0 is public on Firefox Add-ons (approved by Mozilla on 2 Dec 2026): [Install on Firefox](https://addons.mozilla.org/en-US/firefox/addon/lychgate-graveyard-lens/). It is not on the Chrome Web Store or Edge Add-ons. The zip is not tracked in git: download the CI artifact `lychgate-lens` from the CI run of the commit you checked, or run `pnpm extension:build` (the icons come from `extension/icons-src.json`). That zip is the Chrome build and still loads unpacked.

Then check the names by hand:

- `npm view lychgate-mcp`: on 29 Nov 2026 the agent read E404 (no such package). That is the agent's reading at that time and not a reservation. Run it again on publish day.
- `npm view @demir-sama/lychgate-mcp`: on 29 Nov 2026 the agent read E404. Same caveat.
- Marketplace search for the Action name "Lychgate link check" (the `name` in `action.yml`): unverified as of 29 Nov 2026, because the search cannot be made offline. Owner step: search https://github.com/marketplace before you publish.

## Publish the GitHub Action

The Marketplace page for an Action shows the root `README.md` of the repository, not `docs/ACTION.md`. The root README is the listing page; `docs/ACTION.md` is the reference it links to.

1. Owner step: confirm you have a public repository, `action.yml` sits at its root, and your account has accepted the GitHub Marketplace Developer Agreement.
2. Run the "Release check" workflow (`.github/workflows/release.yml`) from the Actions tab with a version such as `v1.0.0`. It checks the repository and prints what a tag would contain. It creates no tag and no release.
3. Owner step: create the tag by hand on the commit you checked, for example `git tag v1.0.0` and push it.
4. Owner step: draft a release from that tag.
5. Owner step: tick "Publish this Action to the GitHub Marketplace" and accept the terms.
6. Pick a primary category. Suggestion: Code quality. Optional second: Continuous integration.
7. Publish the release. Then move a `v1` tag to the same commit if you want `uses: demir-sama/lychgate@v1` in `docs/ACTION.md` to work.

## Publish the MCP server to npm

The workflow `.github/workflows/publish-mcp.yml` publishes `packages/lychgate-mcp` with provenance. It cannot publish unless you set up the pieces below.

1. Owner step: create a granular access token on npm, limited to the one package, with publish permission. For a first publish the package does not exist yet, so npm may ask for a wider scope for that one run; narrow it afterwards.
2. Owner step: in the GitHub repository settings create the environment `npm-publish` and add a required reviewer. The reviewer is what makes the run wait for a person.
3. Owner step: add `NPM_TOKEN` as an environment secret, not repository secret, of `npm-publish`. A repository secret would be visible to an environment that GitHub creates on its own when the name does not exist. Never put a token in a file, a workflow, a test or a commit.
4. Run "Publish MCP server" from `main` with `confirm` equal to `publish`. Any other word starts no job.
5. Verify: `npm view lychgate-mcp`, then `npm audit signatures` in a scratch project that installs it, then start it once with `npx -y lychgate-mcp` and check that it answers over stdio.

If `lychgate-mcp` is taken on publish day, use the scoped name `@demir-sama/lychgate-mcp`. That needs an npm user or organization called `demir-sama` that you control. Change three places, then run `pnpm test` and `pnpm pack-check` again:

- the package `name` in `packages/lychgate-mcp/package.json`;
- the `npx` snippet in `packages/lychgate-mcp/README.md`;
- the name test constant in `tests/mcp-package.test.ts`.

## Publish the Graveyard Lens

Version 0.1.0 is public on Firefox Add-ons, approved by Mozilla on 2 Dec 2026: [Install on Firefox](https://addons.mozilla.org/en-US/firefox/addon/lychgate-graveyard-lens/). Nothing has been submitted to the Chrome Web Store or Edge Add-ons. The Chrome and Edge zip is built from the repository (`pnpm extension:build`). Listing text, permission justifications and the data disclosure are in `extension/store-listing.md`; the privacy policy page is `/privacy` on the live site. Screenshots and promo tiles are image files you add yourself.

1. Run `pnpm extension:build` for the Chrome and Edge zip, and `pnpm extension:build:firefox` for the Firefox zip. Both write to `extension/dist/` (not tracked). Two builds of the same sources give identical bytes.
2. Chrome Web Store. Owner step: register a developer account (one-time fee of $5, your decision), upload the Chrome zip, paste the text from `extension/store-listing.md`, add at least one 1280x800 screenshot, a 128x128 icon is already in the zip, and set the privacy policy URL to the `/privacy` page of the live site. Submit for review.
3. Edge Add-ons (free). Owner step: upload the same Chrome zip. Edge runs Chromium extensions unchanged, so there is no second build.
4. Firefox AMO (free). Version 0.1.0 was approved on 2 Dec 2026 and is the public listing linked above. Source code was not needed because nothing is minified or generated apart from the manifest. For a later upload, run `web-ext lint` on the Firefox zip before you submit and fix what it reports. The minimum Firefox version (140.0) and the `data_collection_permissions` key were estimates at the first upload.
5. Owner step: after the Chrome Web Store or Edge Add-ons accepts a listing, record the date in `KIRO_USAGE.md` under "Reviewed and changed outside Kiro".

Undo: each store lets you unpublish a listing from its dashboard; a version number cannot be uploaded twice, so raise `version` in `extension/manifest.json` for any new upload. Users who already installed it keep it until they remove it.

## After publishing

- Add the real version to `docs/ACTION.md` only if you changed the `v1` placeholder.
- Record the publish date and the commit in `KIRO_USAGE.md` under "Reviewed and changed outside Kiro", since an agent did not do it.
- Revoke or narrow the npm token you used.

## Undo

- npm: `npm unpublish` works within 72 hours of publishing, when npm's rules allow it (no other package depends on it). Otherwise run `npm deprecate` with a message.
- GitHub: delete the release and delete the tag. Removing the Marketplace listing is done from the release page.
- What cannot be undone: a package name once used stays reserved by npm, and a version number can never be published again, even after an unpublish.
