# core-rebuild task 8: browser pass (`scripts/qa/mobile-390.mjs`, `pnpm dev`)

Date: 29 Nov 2026. Chrome: `/usr/bin/google-chrome`, headless. Server: `pnpm dev -p 3111` with `LYCHGATE_DEV_ALLOW_FAKE_IP=1` (this box's DNS proxy answers 198.18.x.x) and, from the third run on, `DATABASE_URL=` set empty so the rate limiter uses memory and a restart resets it. The first two runs used `.env.local` as it is, which has a shared limiter: its count survived restarts and later scans got 429.

The script makes six scans (the `/api/scan` limit is six per 10 minutes per IP), at 390, 360 and 320 px in Night and Daylight, and checks `scrollWidth <= innerWidth`, that the séance dialog lies inside the viewport and that its close button is visible.

## Result: no single run passed all 18 checks

A case that fails before the séance opens prints one or two lines instead of three, so the PASS counts below are lines printed.

| Run | Server | Result |
| --- | --- | --- |
| 1 | cold, shared limiter | 16 PASS, 1 FAIL: `390px night: no grave offers a séance` |
| 2 | restarted, shared limiter | 15 PASS, 1 FAIL: `390px night`, no grave in 90 s. The cause was not established; a 429 from the shared limiter (left from run 1) is likely but was not observed |
| 3 | restarted, in-memory limiter, one `POST {}` as warm-up | 15 PASS, 1 FAIL: `320px daylight` timed out, because the warm-up POST used the sixth limiter slot (429). The 390 px Night case passed in full here |
| 4 | restarted, in-memory limiter, `GET /api/scan` as warm-up (uses no slot) | 16 PASS, 1 FAIL: `390px night: no grave offers a séance` |

Every one of the 18 checks passed in at least one run, and no run had a failed `scrollWidth`, séance-inside-viewport or close-button check. The failures are the first case on a cold server (runs 1, 2, 4) and a limiter slot used by my own warm-up request (run 3). This is not a clean 18 of 18.

## Why the first case fails on a cold server, and the check that it is not this task

The script waits 1.5 s after the first grave appears, then looks for a séance button, which only a dead link has. On a cold server the dead links arrive later than that. A one-scan probe (`/tmp/diag8b.mjs`, same list as the script, 390 px, Night, not committed) measured time from pressing the button:

| Scanner | First grave | First séance button |
| --- | --- | --- |
| old `components/Scanner.tsx` (from `git show HEAD:`, put back temporarily, cold server) | 1865 ms | 3166 ms |
| new `components/Scanner.tsx` (cold server) | 1850 ms | 3169 ms |

The timings are the same to within 20 ms, and 3.17 s is close to the script's 1.5 s window after the first grave (1.85 + 1.5 = 3.35 s). So the failing check is a race in the script on a cold server, which this task did not change. The script was not edited. After the swap the new Scanner was restored (297 lines).

## Not run

- axe: `axe-core` is not installed and this task may not add it. Left to the owner.
- Screenshot comparison of production before and after, at 1280 and 390 px: left to the owner.
- Focus order, Esc and keyboard walking in a real browser: the key handler is the old code moved to `useGraveKeys.ts`; no browser check was done here.
- The lost-web `role="status"` line was not seen in a browser; its markup is pinned by `tests/pin-ui-scan.test.ts` through the old outline and by the source checks in `tests/wayback-count.test.ts`.
