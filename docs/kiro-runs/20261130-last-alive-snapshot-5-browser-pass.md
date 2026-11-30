# last-alive-snapshot task 5: browser pass

Run on 30 Nov 2026 by the gravedigger agent with `pnpm dev` and `scripts/qa/mobile-390.mjs` (local Chrome, `/usr/bin/google-chrome`).

## What ran
- Layout checks at 390, 360 and 320 px, Night and Daylight: `scrollWidth <= innerWidth` passed in all six.

## What did not run or did not pass
- The six "séance" checks failed with "no grave offers a séance (the list needs one dead link)". The sandbox has no network, so the scan found no dead link and the script had nothing to open. This is an environment limit, not a layout result. The séance dialog and the new sentences were therefore not seen in a browser.
- axe was not run: `axe-core` is not installed and this task may not add it.
- Not run at 1280 px, and `j`/`k`, `s`, the skip link and the sound-off default were not exercised in a browser.
- No CSS changed in this task (the sentences reuse `.snap-label` and the pane `<em>`), so no colour or contrast change is expected. The owner runs the séance and keyboard checks against a deployed build.

Rendering of the new sentences is covered by `renderToStaticMarkup` tests in `tests/last-alive-ui.test.ts`.
