# store-prep: requirements (EARS)

Status: written outside Kiro by the orchestrating assistant on 29 Nov 2026 (see `KIRO_USAGE.md`); the tasks below are built in Kiro CLI. Nothing is submitted or published: the owner does that by hand after reading `extension/store-listing.md`.

## Why

The Graveyard Lens zip is not on any store, and a store reviewer needs three things the repo lacks: a public privacy policy URL, listing text with a justification for every permission, and a build that Firefox will load. Source of the facts: Chrome Web Store docs (developer.chrome.com/docs/webstore), checked 29 Nov 2026: privacy policy URL required when user data is handled; 128x128 icon in the zip; at least one 1280x800 screenshot; optional 440x280 small promo tile and 1400x560 marquee; one-time $5 registration fee (owner decision, not paid by anyone yet). Edge Add-ons and Firefox AMO charge nothing.

## Requirements

### R1 Privacy page
- R1.1 The site shall serve `/privacy`, a static page (no client script needed to read it) titled "Privacy: Lychgate" that states, in plain language, what the website and the Graveyard Lens send, keep and do not keep.
- R1.2 Every factual statement in `extension/PRIVACY.md` shall appear on the page (the test checks the bullet sentences against the page text), so the two cannot drift apart.
- R1.3 The page shall also state what the website does: scans take no account and no token; the opt-in Fix it request takes the user's GitHub token for that one request only and never stores, logs or echoes it; shared reports are kept 30 days; rate limiting keeps only a keyed hash of the IP. Each of these shall be checked against `.kiro/steering/security.md` and the code before it is written; a statement the code does not support shall not be written.
- R1.4 The page shall give the contact as the GitHub issues page `https://github.com/demir-sama/lychgate/issues` and no legal name, email or phone.
- R1.5 `/privacy` shall be in `app/sitemap.ts`, linked from the home page footer, use the existing haunted design tokens (Night and Daylight) and pass axe at 1280, 390 and 320 px with zero violations.

### R2 Store listing text
- R2.1 `extension/store-listing.md` shall hold, under fixed headings: Name (must equal `manifest.json` `name`, at most 75 chars), Summary (must equal `manifest.json` `description`, at most 132 chars), Category, Language, Detailed description (400 to 4000 chars, plain text, no keyword stuffing, no claims the code does not meet), Single purpose statement, a permission justification for each entry in `permissions` and `host_permissions` (one test row per entry, found by name), Remote code answer ("No, no remote code"), Data usage disclosure (what is collected: website content = hyperlinks only; the three certifications, which are all true), Privacy policy URL (`https://lychgate-taupe.vercel.app/privacy`), Support URL (the GitHub issues page), Screenshot captions (5), and promo tile notes.
- R2.2 A test shall fail when a permission is added to `manifest.json` without a justification row, and when the summary or name drifts from the manifest.
- R2.3 The text shall credit Demir only, name no legal name, and promise nothing about stars, installs, speed or coverage that was not measured.

### R3 Firefox and Edge builds
- R3.1 `node scripts/extension-build.mjs --firefox` shall write `extension/dist/lychgate-lens-<version>-firefox.zip` from the same whitelist, with a generated `manifest.json` that differs from the Chrome one only by: `background` as `{ "scripts": ["background.js"], "type": "module" }`, `browser_specific_settings.gecko` with `id` `lychgate-lens@demir-sama.github.io`, `strict_min_version` `140.0`, and `data_collection_permissions` `{ "required": ["websiteContent"] }`; and `minimum_chrome_version` removed.
- R3.2 The Chrome zip shall stay byte-identical to what `pnpm extension:build` writes today. The Edge Add-ons upload is that same Chrome zip (Edge runs Chromium extensions unchanged); the listing document says so.
- R3.3 Two Firefox builds shall give identical bytes. A test shall read the built manifest from the zip and compare it with the Chrome manifest key by key.
- R3.4 `docs/PUBLISHING.md` shall gain a section "Publish the Graveyard Lens" with the owner steps for the Chrome Web Store (fee $5 one time, owner decision), Edge Add-ons (free) and Firefox AMO (free, source code not needed because nothing is minified), marked "Owner step", and the undo notes. It shall say nothing was submitted.

### R4 Limits
- R4.1 No change to `lib/fetch/`, `lib/net/`, `lib/fix/redact.ts`, the 300-link cap or the SSRF guard. No new dependency. No `.env` write. Nothing is published, submitted or paid.
- R4.2 No test is weakened or deleted.
