# core-rebuild task 10: browser pass (`scripts/qa/mobile-390.mjs`, `pnpm dev`)

Date: 29 Nov 2026. Chrome: `/usr/bin/google-chrome`, headless. Server: `pnpm dev` with `LYCHGATE_DEV_ALLOW_FAKE_IP=1` (this box's DNS proxy answers 198.18.x.x) and `DATABASE_URL=` empty (in-memory limiter), one fresh server per run because the script uses all 6 scans of the limiter.

With the new `Seance`, `FixPanel`, `useLookups`, `ReportView` and `lib/sound/sound.ts`:

- Run 1 (warm-up was `GET /api/scan`, 405): 16 of 17 printed checks passed. The one failure is the first case, `390px night: no grave offers a séance`, the cold-server race already recorded for task 8: the séance button arrives later than the script's 1.5 s wait on a server that has just started. Its three checks (scrollWidth, séance inside the viewport, close button) did not run in that pass.
- Run 2 (warm-up was `GET /`, 200): the same result, 16 passes and the same first-case failure.
- In both runs every check that ran passed: `scrollWidth <= innerWidth` at 390, 360 and 320 px in Night and Daylight, the séance dialog inside the viewport and its close button visible at 360 and 320 px (Night) and at 390, 360 and 320 px (Daylight).

So there was no clean 18 of 18 in this session. The 390 px Night séance check was not seen to pass here. Task 9 recorded one clean 18 of 18 run for the same script with the same séance CSS, and `app/globals.css` was not changed in this task.

Not run: axe (`axe-core` is not installed and may not be added), the screenshot comparison, and the focus-order, Esc and focus-return checks of the séance and the "Open a pull request" dialog. They are left to the owner. The script was not edited.
