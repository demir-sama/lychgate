# store-prep: design

## Where the change sits

```
extension/PRIVACY.md ──(sentences must appear)──▶ app/privacy/page.tsx ◀── tests/privacy-page.test.ts
app/sitemap.ts, home footer ──▶ link to /privacy
extension/manifest.json ──▶ tests/store-listing.test.ts ◀── extension/store-listing.md
scripts/extension-build.mjs --firefox ──▶ extension/dist/lychgate-lens-<v>-firefox.zip
docs/PUBLISHING.md  owner steps (Chrome, Edge, Firefox)
```

## Decisions

- **D1 Page is a server component.** `app/privacy/page.tsx` has no `"use client"`. The text lives in a small array of sections in `lib/privacy-copy.ts` so the test can read it without rendering React; the page maps it to markup.
- **D2 Drift test.** `tests/privacy-page.test.ts` splits `extension/PRIVACY.md` into bullet sentences, normalises whitespace and quotes, and requires each to be contained in the joined copy. A fast-check property shuffles and re-splits to prove the normaliser is stable.
- **D3 Facts first.** Before writing a statement about the website, find the code that makes it true (`lib/util/ratelimit*.ts`, `lib/report/store.ts`, `lib/fix/`, `app/api/*`). Where the code and `PRIVACY.md` disagree, fix the document that is wrong and say so in `KIRO_USAGE.md`.
- **D4 Listing is data, not prose only.** `store-listing.md` uses `## Heading` sections the test finds by exact title; permission rows are lines that start with `- \`<permission>\`:`.
- **D5 Firefox manifest is derived.** `buildFirefoxManifest(chrome)` is a pure function exported from `scripts/extension-build.mjs`; property test: for any manifest object, the output equals the input with exactly the R3.1 differences. Firefox 140 is the first release that reads `data_collection_permissions` on desktop; this is an estimate to confirm with `web-ext lint` at publish time and is written as such.
- **D6 Edge.** Same zip as Chrome. No second build.
- **D7 Screenshots and tiles** are image files made outside this spec by the orchestrating assistant (they cannot be written by a text tool); the listing refers to them by file name and says where they live.
