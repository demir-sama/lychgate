# Brief: resurrection (Kiroween 2026, milestone 5)

Feature: Resurrection mode. For a dead link that has a Wayback snapshot, Lychgate rebuilds a readable, sanitized "living mirror" of the page from that snapshot, with a clear attribution, so the reader gets the content back and not only a link to an archive frame.

## Behaviour
- In the séance (and on the grave card for Tombstone, Ghost and Zombie links that have a snapshot), a button "Resurrect a readable copy". It calls a new route `POST /api/mirror` with `{ url, timestamp }` (the snapshot the scan found) or `GET /mirror/<timestamp>/<encoded url>` for a shareable page.
- Server: fetch the raw snapshot from `web.archive.org` only (host allowlist, `https://web.archive.org/web/<timestamp>id_/<url>`), through the existing guarded fetch layer, 5 s timeout, 1 MB body cap, `text/html` only, same-origin check, the persistent limiter (own bucket, 10 per 10 minutes per IP).
- Extract the readable content: title, headings h1 to h4, paragraphs, lists, block quotes, code blocks, tables (plain), links and images. Drop navigation, footers, ads, forms, scripts, styles, iframes, objects, embeds, inline event handlers, `javascript:` and `data:` URLs. Use an allowlist sanitizer built on `htmlparser2` (already a dependency): only allowlisted tags and attributes are written out; every `href` is `http` or `https` with `rel="noopener noreferrer nofollow ugc"`, links to the Wayback form are unwrapped to the original URL; images are kept only when their source is on `web.archive.org` (the `im_` form) and are lazy, with alt text.
- Output: a standalone page in the haunted style (Night and Daylight) with a mandatory attribution banner: "Resurrected from the Internet Archive snapshot of <date>. Original address: <url>. This is a readable copy, not the original site." and a link to the snapshot itself. The route sends a strict CSP (`default-src 'none'; style-src 'unsafe-inline'; img-src https://web.archive.org data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`), `nosniff`, `Referrer-Policy: no-referrer`.
- Also "Download as Markdown" (the same content as Markdown, attribution as the first lines) and "Download as HTML".
- If the snapshot is empty, a redirect stub, a login wall or not HTML, say so plainly and offer the snapshot link; never show an empty mirror.
- Fix it and the PR description may link a mirror as a third resolution choice only if the owner enables it later: do NOT add it to Fix it in this milestone.

## Safety (security-and-hardening)
- Property tests (fast-check) over generated HTML including hostile fragments: the output never contains `<script`, `<iframe`, `<object`, `<embed`, `<form`, `on*=` attributes, `javascript:` or `data:text/html`, always contains the attribution banner with the date and the original URL (escaped), and never grows past 2x the input size plus the banner. Mutation-style table of 40 known XSS payloads.
- SSRF: the only upstream host is `web.archive.org`; a redirect out of it is refused. Test with the existing resolver double.
- No storage: nothing is written to Neon for mirrors.

## Tasks (one Kiro run each, in this order)
1. Sanitizer and readable-content extractor (`lib/mirror/sanitize.ts`, `lib/mirror/extract.ts`) with the property tests and the XSS table.
2. Snapshot fetch and HTML/Markdown renderers (`lib/mirror/fetch.ts`, `lib/mirror/render.ts`), banner text, attribution tests.
3. Routes `POST /api/mirror` and `GET /mirror/...` with the CSP, limiter, origin check, size and type guards, and route tests.
4. UI: the button in the séance and on grave cards, loading and error states, links, accessibility (axe at 1280, 390, 320 px), tests.
5. Docs: README, `docs/TESTING.md` section, `KIRO_USAGE.md`, MCP tool `resurrect_page` (read-only) in `packages/lychgate-mcp` with a test, rebuild the MCP bundle.
