# Lychgate Graveyard Lens: store listing

Text for the Chrome Web Store, Edge Add-ons and Firefox AMO forms. Version 0.1.0 is public on Firefox Add-ons (approved by Mozilla on 2 Dec 2026): https://addons.mozilla.org/en-US/firefox/addon/lychgate-graveyard-lens/. Nothing has been submitted to the Chrome Web Store or Edge Add-ons. The owner copies each section into the form by hand (see "Publish the Graveyard Lens" in `docs/PUBLISHING.md`). Written for Demir (demir-sama). Every claim below is checked against `extension/manifest.json`, `extension/popup.js`, `extension/content.js` and `extension/PRIVACY.md`; `tests/store-listing.test.ts` fails when the name, the summary or a permission row drifts from the manifest.

## Name

Lychgate Graveyard Lens

## Summary

Mark the dead links on the page you are reading, and see how each one died. Sends link addresses only, after you click.

## Category

Productivity

## Language

English

## Detailed description

Links die. A page you are reading may point at addresses that now answer 404, show a page that has been emptied, belong to a parked domain, or say something different from what the author meant.

Click the Graveyard Lens on any web page and it checks the links on that page. Dead ones are marked in place with a small button. Focus or hover the button and a tooltip says how the link died (not found, an empty page that still answers, a parked or re-registered domain, or a page whose content has drifted) and, when the Internet Archive has one, offers a link to the closest snapshot.

The toolbar popup lists the links by class with counts, and a list of the dead ones with the reason for each. A checkbox, "Show living links", also marks the healthy ones. You can press Alt+Shift+L instead of clicking the toolbar button.

What it sends: only the web addresses of the links on the page you clicked it on, and only after you click. It does not send the page address, the page title, the page text or your cookies, and the request carries no referrer. The Lychgate server fetches the linked pages itself, so the linked sites see the server and not your browser. The Lens keeps its answers for 10 minutes in session storage and one preference in local storage. It has no analytics, no account and no remote code.

The Lens is open source, part of the Lychgate project by Demir (demir-sama), and uses the same checker as the Lychgate website. One click checks up to 100 links and marks up to 100 of them. Some sites refuse automated requests, and such links are not called dead. The privacy policy is at the address given below.

## Single purpose statement

Mark the dead links on the page the user chooses to check, and say how each one died.

## Permission justifications

- `activeTab`: lets the Lens read the links of the page the user clicked it on, only after that click. The Lens does not read any other tab.
- `scripting`: injects the Lens script into that same page after the click, to read the link addresses and to draw the marks next to dead links.
- `storage`: keeps checked answers for 10 minutes in session storage so a second click is not sent again, and keeps the "Show living links" choice in local storage.
- `https://lychgate-taupe.vercel.app/*`: the only host the Lens contacts. It sends the link addresses to `/api/check` there and receives the classes. No other host is requested.

## Remote code answer

No, no remote code. All scripts are in the package, the extension page policy is `script-src 'self'`, and the Lens does not use eval or load a script from a server.

## Data usage disclosure

- Collected: website content, limited to hyperlinks only (the web addresses of the links on the page the user clicks the Lens on). Nothing else from the page is collected: no page address, title, text, cookies, history or identity.
- Not collected: personally identifiable information, health, financial, authentication, location, web history, user activity or personal communications.
- Certified: the data is not sold or transferred to third parties, outside the approved use cases.
- Certified: the data is not used or transferred for purposes unrelated to the Lens's single purpose.
- Certified: the data is not used or transferred to determine creditworthiness or for lending.

## Privacy policy URL

https://lychgate-taupe.vercel.app/privacy

## Support URL

https://github.com/demir-sama/lychgate/issues

## Edge and Firefox

Edge Add-ons takes the same zip as the Chrome Web Store, because Edge runs Chromium extensions unchanged. Edge Add-ons has no listing yet. Firefox AMO lists version 0.1.0, built with `pnpm extension:build:firefox`: https://addons.mozilla.org/en-US/firefox/addon/lychgate-graveyard-lens/. Both stores use the text above.

## Screenshot captions

Image files are made outside this document and kept with the listing assets. Chrome needs at least one 1280x800 screenshot.

1. The toolbar popup after a click: counts by class and the list of dead links with the reason for each.
2. A page with a dead link marked in place by the Lens button.
3. The tooltip on a marked link, with the reason and the Open snapshot link.
4. The popup with "Show living links" turned on.
5. The privacy sentence at the top of the popup: only link addresses are sent.

## Promo tile notes

- Small promo tile 440x280 (optional): the lychgate illustration from the website on the Night background, with the name. No text claims.
- Marquee 1400x560 (optional): the same scene, wider.
- The 128x128 icon is already in the zip (`icons/icon-128.png`).
- Made outside this spec; no tile makes a promise about use, ratings or speed.
