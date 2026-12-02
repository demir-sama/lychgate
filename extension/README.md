# Lychgate Graveyard Lens

A Chrome (Manifest V3) extension. Click it on any web page and it marks the dead links on that page (Tombstone, Ghost, Zombie, Drifted), with how each one died and a Wayback snapshot when there is one.

[Install on Firefox](https://addons.mozilla.org/en-US/firefox/addon/lychgate-graveyard-lens/) (version 0.1.0, approved by Mozilla on 2 Dec 2026). The Lens is not published to the Chrome Web Store, and it is not on Edge Add-ons yet. The zip is not tracked in git: it is a build output. Get it from the CI artifact `lychgate-lens` (the "CI" workflow builds it after the tests) or build it yourself with the command below. That Chrome zip still loads unpacked.

## Build

```bash
pnpm extension:build
```

This writes `extension/dist/lychgate-lens-0.1.0.zip`. Two builds give identical bytes. The icon PNGs are not tracked either: the build writes them from the text source `extension/icons-src.json` (made once by `node scripts/make-extension-icons.mjs`), so a fresh checkout needs nothing else.

## Load unpacked

1. Open `chrome://extensions` and turn on Developer mode.
2. Choose "Load unpacked" and select the `extension/` folder (or unzip the zip and select that folder).
3. Pin the Lens. Click it on a page, or press Alt+Shift+L (Chrome leaves the shortcut unbound if another extension has it).

## Permissions

- `activeTab`: lets the Lens read the links of the page you clicked it on, and only then.
- `scripting`: injects the script that reads the links and draws the marks.
- `storage`: keeps answers for 10 minutes (session) and your "show living" choice (local).
- Host access to `https://lychgate-taupe.vercel.app/*` only, to call `/api/check`.

See [PRIVACY.md](PRIVACY.md) for what is sent.

## Browser smoke run

`scripts/qa/extension-smoke.mjs` needs Chromium or Chrome for Testing. Chrome 137 and later branded builds ignore `--load-extension`, so the script cannot load the Lens there. Run `npx playwright install chromium`, then set `CHROME_PATH` to that binary. The script exits 2 with this message when the service worker does not appear in 15 seconds.
