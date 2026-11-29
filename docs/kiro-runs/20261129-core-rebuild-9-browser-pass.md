# core-rebuild task 9: browser pass (`scripts/qa/mobile-390.mjs`, `pnpm dev`)

Date: 29 Nov 2026. Chrome: `/usr/bin/google-chrome`, headless. Server: `pnpm dev -p 3112` with `LYCHGATE_DEV_ALLOW_FAKE_IP=1` (this box's DNS proxy answers 198.18.x.x) and `DATABASE_URL=` empty (in-memory limiter). The warm-up was a `GET /api/scan` (405, uses no limiter slot).

Result: 18 of 18 checks passed in one run, with the new `GraveList`, `GraveCard`, `LastWords`, `Plot`, `HealthGauge`, `icons` and `GateScene`: `scrollWidth <= innerWidth`, the séance dialog inside the viewport and its close button visible, at 390, 360 and 320 px, Night and Daylight. The cold-server race recorded for task 8 did not show in this run.

Not run: axe, the screenshot comparison, the focus-order and Esc checks (left to the owner). The script was not edited.
