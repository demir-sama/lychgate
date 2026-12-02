# Testing notes for judges

A path through Lychgate that takes about two minutes. This file lists dead links on purpose, so the dogfood workflow skips it.

## Before you start

Open https://lychgate-taupe.vercel.app. You need no account and no token. The GitHub, Website and Markdown tabs all work without one. Only "Open a pull request" asks for a token, and you can stop before that step.

## 1. The lost web preset

Press "the lost web" under the form, then "Open the gate". The preset cites nine links as of 2012-06-01. Expect these:

| Link | Expected spirit | Why |
| --- | --- | --- |
| https://vine.co/ | Ghost | The page answers 200 but only says Vine is archived. The sentence appears as "Its last words". |
| https://plus.google.com/ | Drifted | It answers, but forwards to a different site. |
| https://www.google.com/reader/ | Tombstone or Drifted | The service is gone; the verdict depends on where the address leads today. |
| http://www.geocities.com/SiliconValley/Lakes/ | Tombstone | The host no longer serves the page. |

The live web changes, so a verdict may differ from this table. The reason on each grave is the evidence; read it before you decide the table is wrong. When the scan ends, one line counts how many broken links have a way back.

## 2. Paste Markdown

Open the Markdown tab, paste a few links, one per line, and set "Links cited on" to a past date. Each grave shows the Wayback snapshot closest before that date.

## 3. Scan demir-sama/lychgate

Open the GitHub repo tab and enter `demir-sama/lychgate`. Cite dates come from git history. No token is used for scans.

## 4. The séance and a living replacement

Focus a grave and press `s`, or use its button. The séance shows the last good copy beside today's evidence and the exact lines the patch will change. Press "Look for a living replacement" to see a verified address, or "No living replacement found". Then choose per link: Wayback snapshot, living replacement or keep as is.

## 5. Open a pull request without a token

After a GitHub repo scan with at least one change, press "Open a pull request" in "Leave with the fix". The dialog says: "The token passes through the Lychgate server for this one request and is not stored." At the bottom it says: "Without a token, the downloads and the PR description stay as they are." Press Cancel. The downloads (patched Markdown, unified diff, PR description) work with no token. A real result is at https://github.com/demir-sama/awesome-css/pull/2.

## 6. The GitHub Action

`action.yml` and `.github/workflows/lychgate.yml` run Lychgate on this repository's own Markdown. The usage example is in the README under "GitHub Action".

## 7. The MCP tools

Run `pnpm mcp:build`, then point an MCP client at `packages/lychgate-mcp/dist/index.js`. `.kiro/settings/mcp.json` already does this for Kiro. The tools are `scan_links`, `classify_url`, `find_snapshot`, `check_drift`, `suggest_replacement` and `resurrect_page`.

## 8. Keyboard

`/` focuses the input. `j` and `k` walk the graves. `Enter` opens the evidence. `s` opens the séance. `Esc` closes. The skip link at the top of the page is the first tab stop.

## 9. Daylight and sound

"Daylight mode" in the top bar gives high contrast and no motion. "Sound" is off by default; turning it on plays a chime, a bell or a wail per spirit.

## 10. A phone-sized window

Resize the window to 390 px wide, scan four or more links and open a séance. The page must not scroll sideways and the close button must be visible. The scripted check is `BASE_URL=https://lychgate-taupe.vercel.app CHROME_PATH=/path/to/chrome node scripts/qa/mobile-390.mjs`. For the suite, run `pnpm test` and `pnpm typecheck`.

## 11. Resurrect a readable copy

Scan the lost web preset, open the séance of the Vine grave (Ghost) and press "Resurrect a readable copy". The panel says "Rebuilding a readable copy…", then shows the title, the snapshot date, a word count, a link "Open the readable copy", and the buttons "Download as Markdown" and "Download as HTML". Open the copy in the new tab. It starts with a banner: "Resurrected from the Internet Archive snapshot of <date>. Original address: <url>. This is a readable copy, not the original site." The original address is text, there is a link "View the snapshot at the Internet Archive", and no script runs. Both downloads open in a text editor or browser; the Markdown starts with the banner as a quote. A link with no snapshot shows no button, so there is no copy to open. The live web and the archive change, so a page may be refused with a plain message and the snapshot link; that is the expected failure.

## 12. The Graveyard Lens

Run `pnpm extension:build`, open `chrome://extensions`, turn on Developer mode and choose "Load unpacked" on the `extension/` folder. Open any page that links to `https://vine.co/`, then click the Lens in the toolbar or press `Alt+Shift+L`. The popup says "Only the link addresses on this page are sent to Lychgate. Not the page address, title, text or cookies." and lists the dead links. Expect a Ghost badge after the Vine link, with a tooltip and an "Open snapshot" link; Tab reaches the badge and Escape closes the tooltip. Nothing is sent before the click. [Install on Firefox](https://addons.mozilla.org/en-US/firefox/addon/lychgate-graveyard-lens/) (version 0.1.0, approved by Mozilla on 2 Dec 2026). The zip is not on the Chrome Web Store or Edge Add-ons and is not tracked in git: `pnpm extension:build` writes it (and the icon PNGs, from `extension/icons-src.json`), and the CI workflow uploads it as the CI artifact `lychgate-lens`. That Chrome zip still loads unpacked. The scripted check needs Chromium or Chrome for Testing, because Chrome 137 and later branded builds ignore `--load-extension` (run `npx playwright install chromium` and point `CHROME_PATH` at it); it exits 2 when the service worker does not appear in 15 seconds. Run `CHROME_PATH=/path/to/chromium node scripts/qa/extension-smoke.mjs --live ./out`; it opens a Chrome window, and without `--live` it answers the request from a fixture. The route allows 3 checks per 10 minutes per IP.

## Checks that need the owner

- The `rate_limits` table must exist in the database before the shared limiter is active (SQL in the README).
- A deploy is needed before the live site shows the latest changes.
