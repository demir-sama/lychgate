# resurrection task 4: browser pass (R8.6)

Status: **not run in this session.** The owner runs it.

- This session had no network: `pnpm build` could not fetch Google fonts in task 3, and a scan needs the live web and the Wayback Machine to produce a grave with a snapshot. Without one the séance has no "Resurrect a readable copy" button to press, and `/mirror/…` needs a live Wayback snapshot.
- `axe-core` is not installed and this task may not add a dependency, so the axe run is left to the owner, as in ship-polish task 5.
- Chrome exists at `/usr/bin/google-chrome`; `playwright-core` is a devDependency.

What the owner checks, at 1280, 390 and 320 px, Night and Daylight, with reduced motion:

1. Scan the "a haunted reading list" preset. Open a tombstone's séance (`s`), press "Resurrect a readable copy": the status line reads "Rebuilding a readable copy…", then the title, date, word count, "Open the readable copy", "Download as Markdown" and "Download as HTML" appear.
2. Open the copy: the standalone `/mirror/…` page shows its banner and the snapshot link.
3. `j`/`k`, `s`, Esc and the skip link still work. Focus order in the séance is unchanged.
4. `document.documentElement.scrollWidth <= window.innerWidth` at every width (`scripts/qa/mobile-390.mjs` covers the scan part).
5. axe on the séance and on the mirror page: no violations.

What the tests cover instead (`tests/mirror-ui.test.ts`): the class table, one request per press with the exact body, nothing during a scan, no resend of a running or finished key, retry only after an error, download names and types, the failure text and snapshot link, and static checks (no `dangerouslySetInnerHTML`, `srcDoc` or `innerHTML`, object URL revoked, no colour literal in the new CSS).
