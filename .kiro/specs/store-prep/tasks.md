# store-prep: tasks

Run these in Kiro CLI with `scripts/kiro/run-task.sh store-prep <n>`, one at a time, in order. Each task is test-first: write the named test, watch it fail, then make it pass. Each task ends with `pnpm test`, `pnpm typecheck` and `pnpm secret-scan` green, a tick here, and one dated line in a section "Milestone 7: store-prep" of `KIRO_USAGE.md` (task 1 creates the section with the same headings as earlier milestones). Do not weaken or delete an existing test. Rules of R4 apply to every task: nothing is published, submitted or paid; no `lib/fetch/`, `lib/net/`, `lib/fix/redact.ts`, SSRF or cap change; no dependency; no `.env` write. If a task needs a secret, a paid service or a steering change, stop and say so.

- [x] 1. Privacy page (R1.1 to R1.5). Test first: `tests/privacy-page.test.ts` for the drift check (D2), the facts in R1.3 against the code named in D3, no legal name or email, sitemap entry, footer link, no `"use client"`, and the axe run if the repo's existing axe helper can be reused (else record that axe was not run). Then `lib/privacy-copy.ts`, `app/privacy/page.tsx`, the sitemap entry and the footer link. Update `tests/sitemap*.test.ts` only by adding the new URL. Create the "Milestone 7: store-prep" section in `KIRO_USAGE.md` and add the dated line.
- [x] 2. Store listing (R2.1 to R2.3). Test first: `tests/store-listing.test.ts` (headings by exact title; name and summary equal the manifest; length limits; one justification per permission and host permission, and failing when one is missing, shown by a test over a modified manifest copy; credit and legal-name checks; privacy URL equals the page of task 1 on the default site address from `lib/site.ts`). Then write `extension/store-listing.md`. Read `extension/README.md`, `extension/PRIVACY.md`, `extension/popup.js` and `content.js` before writing so no claim goes beyond the code. Add the dated line.
- [x] 3. Firefox build and owner guide (R3.1 to R3.4). Test first: `tests/extension-firefox.test.ts` (D5 property test; the zip manifest compared key by key; two builds identical; the Chrome zip bytes unchanged compared with the existing build test). Then change `scripts/extension-build.mjs` (and its `.d.mts`), add `extension:build:firefox` to `package.json` scripts, add the section to `docs/PUBLISHING.md`, extend `tests/publishing-docs.test.ts` only to require the new section and the words "Owner step". Add the dated line.

## Requirement map

| Requirement | Task | Test file |
| --- | --- | --- |
| R1.1 to R1.5 | 1 | `tests/privacy-page.test.ts` |
| R2.1 to R2.3 | 2 | `tests/store-listing.test.ts` |
| R3.1 to R3.4 | 3 | `tests/extension-firefox.test.ts`, `tests/publishing-docs.test.ts` |
| R4.1, R4.2 | 1, 2, 3 | `pnpm test`, `pnpm typecheck`, `pnpm secret-scan` |
