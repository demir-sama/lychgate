# resurrection: design

## Where the change sits

```
séance / grave card ── "Resurrect a readable copy" ──▶ POST /api/mirror {url, timestamp}
shared link ─────────────────────────────────────────▶ GET /mirror/<ts>/<encoded url>
                                   │
                    app routes (same-origin for POST, limiter bucket "mirror", size/type guards)
                                   ▼
        lib/mirror/build.ts   buildMirror(url, timestamp)
          ├─ fetch.ts     fetchSnapshotPage   web.archive.org only, safeFetch + allowlist transport   [R1]
          ├─ extract.ts   extractReadable     htmlparser2 ─▶ closed model (blocks, inlines)           [R3]
          ├─ sanitize.ts  safeHref, safeImageSrc, escapers, limits                                    [R2]
          ├─ assess.ts    assessMirror        empty / redirect-stub / login-wall                      [R5]
          └─ render.ts    renderHtmlPage, renderMarkdown, bannerText, mirrorFilename                  [R4]
                                   ▼
        route answers: JSON (POST) or a standalone page with its own CSP (GET)                        [R6]

packages/lychgate-mcp  resurrect_page ─▶ the same lib/mirror, read-only                               [R9]
```

Nothing is stored. A mirror exists only for the length of one response.

## The central idea: build from a model, never filter a string

A sanitizer that removes bad tags from a string fails when the parser and the browser disagree (mutation XSS). This design avoids it. `extractReadable` reads the snapshot with `htmlparser2` and builds a small model that holds only text and a few validated URLs. The renderers write HTML and Markdown from that model. No tag name, attribute name or attribute value from the page reaches the output. What is left to get right is small: the escapers, `safeHref` and `safeImageSrc`, and the size bounds.

```ts
type Inline =
  | { t: "text"; v: string }
  | { t: "strong" | "em" | "code"; v: Inline[] }       // code holds text only
  | { t: "link"; href: string; v: Inline[] }            // href already passed safeHref
  | { t: "img"; src: string; alt: string }              // src already passed safeImageSrc
  | { t: "br" };

type Block =
  | { t: "h"; level: 1 | 2 | 3 | 4; v: Inline[] }
  | { t: "p"; v: Inline[] }
  | { t: "list"; ordered: boolean; items: Array<{ v: Inline[]; children: Block[] }> }
  | { t: "quote"; v: Block[] }
  | { t: "code"; v: string }
  | { t: "table"; rows: string[][]; header: boolean };   // cells are plain text

type Mirror = {
  title: string; lang: string; blocks: Block[]; words: number; truncated: boolean;
  snapshotTimestamp: string; original: string; snapshotUrl: string;
};
```

## Fetching (R1)

`fetchSnapshotPage(url, timestamp, deps)`:

1. Validate with `validateMirrorInput` (14 digits, `http(s)`, at most 2,048 characters, no credentials, `!isArchiveUrl`).
2. Build `https://web.archive.org/web/<ts>id_/<url>`.
3. Call `safeFetch(upstream, { readBody: true, timeoutMs: 5000, maxBytes: 1_048_576, maxRedirects: 3, accept: "text/html", transport: allowlist(inner), resolver })`.

`safeFetch` re-checks DNS and the address policy on every hop and again at connect. It follows redirects itself and does not accept a host allowlist, and `lib/fetch/` is off limits. So the allowlist is a transport wrapper, which `safeFetch` already supports:

```ts
const ARCHIVE_PATH = /^\/web\/\d{1,14}[a-z_]{0,3}\/https?:\/\/\S+$/i;
function allowlist(inner: Transport): Transport {
  return async (url, init) => {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "web.archive.org" || u.port !== "" || !ARCHIVE_PATH.test(u.pathname + u.search))
      throw new FetchFailure("ssrf", "Only the Internet Archive replay address is allowed.", [], "MIRROR_HOST");
    return inner(url, init);
  };
}
```

A redirect to another host therefore throws before any connection to it, and the inner transport records no call (R7.5 tests exactly that). `FetchFailure` with `kind: "ssrf"` maps to `reason: "refused"`.

Wayback answers an `id_` request for a timestamp it does not hold with a 302 to the nearest capture, still on `web.archive.org`. That is allowed (3 hops). The banner uses the timestamp and original read from the final URL, so the date is the true capture date.

A crawl-time redirect is stored by Wayback as a redirect. With `id_` the archive replays that redirect, which usually points at another archive URL (a different original). R1.9 turns that into `redirect-stub` and names the recorded target, so the mirror never shows a different page than the one asked for.

Known limit: `safeFetch` decodes the body as UTF-8 only. A page in a legacy encoding can show wrong characters. Fixing it needs a change in `lib/fetch/`, which this milestone does not touch. It is written in the README note and the testing doc.

## Extraction (R3)

One `htmlparser2` `Parser` pass with a manual element stack. The pass keeps three things at once: the title, the `html lang`, and the content tree under the chosen root.

- Root choice. Because the root is known only after the whole parse, the parse builds a light tree of `{ name, attrs: {class,id,role,lang,href,src,alt}, children }` for the elements it keeps, with node and depth caps (R2.9), then `pickRoot()` walks that tree. Only the six attribute names above are kept at parse time, so nothing else survives into the tree.
- Dropped trees (R2.7) are not built at all: while a drop element is open the parser only counts depth.
- Name patterns (R3.3), tested against `class`, `id` and `role`, case-insensitive, on whole tokens split by space, `-`, `_`:

  ```
  nav, navbar, navigation, menu, sidebar, side, footer, header-nav, breadcrumb, breadcrumbs,
  cookie, cookies, consent, banner, advert, advertisement, ads, ad, promo, sponsor, sponsored,
  share, sharing, social, subscribe, newsletter, comment, comments, related, widget, toolbar, skip
  ```

  Whole-token matching avoids dropping `headline` or `shadow`. A page where this heuristic removes everything falls back to the body (R3.2).
- `signals`. `passwordField` is true when an `input` with `type=password` appears anywhere. `metaRefresh` is true for a `meta http-equiv=refresh` with a `url=`. `scriptRedirect` is true when an inline script text matches `/\b(?:window\.|document\.|top\.|self\.)?location(?:\.href)?\s*=|location\.(?:replace|assign)\(/`. Script text is read only to set this flag and is then dropped.
- Inline text is collapsed with `\s+` to one space, and trimmed at block edges. `pre` keeps its text exactly (tabs kept, `\r\n` to `\n`).
- A table becomes `rows: string[][]` of plain text. Links and images inside cells are dropped on purpose ("tables (plain)"). `header` is true when the first row uses `th`.
- `h5` and `h6` become level 4. A block quote holds blocks, nested to 4 levels.
- Lists nest to 4 levels. Deeper `li` content is flattened into its parent item.

## Sanitizer helpers (R2)

```ts
export function safeHref(raw: string, base: string): string | null;
export function safeImageSrc(raw: string, base: string, ts: string): string | null;
export function unwrapArchive(u: URL): string | null;      // /web/<digits><flag>/<http(s) URL> ─▶ the URL
export const escapeHtml: (s: string) => string;             // & < > " '
export const escapeAttr = escapeHtml;
export const escapeMd: (s: string) => string;
```

`safeHref`: remove `[\u0000-\u0020\u007f-\u009f]` from the part before the first `:` (browsers ignore tab, newline and control characters inside a scheme, which is what `java\tscript:` abuses), then `new URL(raw, base)`, require `http:` or `https:`, no username or password, length at most 2,048; then `unwrapArchive`; drop a fragment-only reference before resolving. Everything else returns `null`.

`safeImageSrc`: the same, then the result is rewritten to `https://web.archive.org/web/<ts>im_/<absolute url>`. A source that is already an archive address keeps its own timestamp and gets the `im_` flag. A snapshot with `<base href>` is ignored: `base` is always the original address, so a hostile `<base>` cannot redirect relative URLs (payload 25).

`escapeMd` backslash-escapes ``\ ` * _ { } [ ] ( ) # + - . ! | < > ~ & `` at any position, and turns a line-start `-`, `+`, digits followed by `.`, `>` and `#` into escaped forms. Link destinations are written as `<...>` with `<`, `>`, space, `(`, `)` percent-encoded. Because the writer only emits text that went through `escapeMd`, the property test with `mdast-util-from-markdown` (R7.4) is the proof, not the escape list.

## Rendering (R4)

`bannerText(ts, original)` is the single source of the banner. The date is `YYYY-MM-DD` in UTC from the 14-digit timestamp. `renderHtmlPage` writes:

```html
<!doctype html><html lang="…"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<title>… (readable copy)</title><style>…</style></head>
<body><header role="note" aria-label="Attribution"><p class="banner">BANNER</p>
<p><a href="SNAPSHOT_URL" rel="noopener noreferrer">View the snapshot at the Internet Archive</a></p></header>
<main><article><h1>TITLE</h1> …blocks… </article></main></body></html>
```

The original address is shown as text. Zombie pages are domains that changed hands, so a live link to the original from a page that Lychgate vouches for would be unsafe. The snapshot link is the only way out of the banner.

Style rules (inline, system fonts so the CSP needs no `font-src`):

| Token | Night (default) | Daylight (`prefers-color-scheme: light`) |
| --- | --- | --- |
| background | `#090b14` | `#f7f3ea` |
| text | `#ece7dc` | `#1b1c22` |
| accent for links and banner rule | `#f5b94a` | `#7a4a00` |

These are the values in `haunted-design.md`. A test computes the contrast of each pair with the WCAG formula and requires 4.5 or more, so a later palette edit cannot silently break it. Column width is `min(70ch, 100% - 2rem)`; `img` and `table` get `max-width: 100%`; a table sits in a `div` with `overflow-x: auto`; `pre` scrolls inside its own box; `overflow-wrap: anywhere` on text. No animation, no transition.

Size bound (R4.6). `renderHtmlPage` and `renderMarkdown` take a `budget = 2 * inputLength + bannerLength + 400` and add blocks one at a time, measuring the string they have written. A block that does not fit ends the output and "This copy was shortened." is appended inside the reserved 400 characters. Escaping can grow text (`<` becomes `&lt;`, 4 times), so the bound cannot be proved by arithmetic and is enforced by the renderer instead. A property test over text made of `<` and `&` shows it.

## The routes (R6)

### POST /api/mirror

Order, copying `app/api/fix/route.ts` and `app/api/replacement/route.ts`: same-origin (403) ▶ limiter (429) ▶ body size (413) ▶ JSON and zod strict schema (400) ▶ `buildMirror` with a signal joined to the request and an 8 s budget ▶ answer. Success body: `{ ok, title, words, truncated, snapshotUrl, snapshotDate, original, path, html, markdown }`. Failure body: `{ ok: false, reason, message, snapshotUrl }`. Status table is R6.5.

The HTML and Markdown travel in the JSON so the interface downloads without a second upstream fetch or a second limiter hit. Largest answer: about 2 × 1 MiB per format, below the platform's response limit.

### GET /mirror/<timestamp>/<encoded url>

`app/mirror/[timestamp]/[...target]/route.ts`. Next decodes dynamic segments and a `%2F` inside one segment is not reliable across versions, so the handler ignores `params` for the address and calls `parseMirrorPath(new URL(req.url).pathname, search)`. `mirrorPath(ts, url)` writes `/mirror/<ts>/<encodeURIComponent(url)>`. The parser also accepts a hand-written address (`/mirror/2012…/https://example.com/a?b=1`), including the form where a proxy collapsed `//` to `/`, and a query string that belongs to the original address.

Headers on the standalone page (R6.10) are set by the route. Next merges the `headers()` rule from `next.config.ts` with the route's own headers, and the global `Content-Security-Policy` has `img-src 'self' data:`, which would block every snapshot image; two policies can only narrow each other. So the global rule's `source` changes from `/(.*)` to `/((?!mirror/).*)`, and everything else in it stays. A test calls the exported `headers()` and checks that `/mirror/...` is not matched and `/`, `/r/x`, `/api/scan` still are. A second test builds a `RegExp` from the source with the same path-to-regexp rules Next uses (Next ships `next/dist/compiled/path-to-regexp`), so the test needs no new dependency.

`cache-control: public, max-age=300, s-maxage=3600` on success: a shared link is cheap to serve, and a CDN hit does not touch the archive. Failures and 429 are `no-store`.

The failure page and the success page share one shell (`renderNoticePage`) so both carry the same headers and the same "not the original site" posture.

## Interface (R8)

- `lib/mirror/client.ts` (pure): `mirrorRequestOf(r: LinkResult)` returns `{ url, timestamp }` or `null`, `canResurrectCopy(cls, where: "card" | "seance")`, `describeMirrorFailure(res)`, `downloadPlan(res)` returns the two `{ filename, type, text }` items. `mirrorFilename` lives in `render.ts` and is reused.
- `components/graveyard/useMirror.ts` follows `useLookups`: per snapshot key, states `idle | loading | done | error`, a running or finished key is not sent again, only an error retries.
- `components/graveyard/MirrorPanel.tsx` renders the button and the result. It is used by `Seance` and, collapsed under the existing snapshot line, by `GraveCard`. It is text only. Downloads use `URL.createObjectURL(new Blob([text], { type }))` inside the click handler and `URL.revokeObjectURL` in the next tick.
- The result link is `<a href={path} target="_blank" rel="noopener noreferrer">Open the readable copy</a>`.
- Layout follows `responsive.md`: the panel sits inside the existing dialog, uses no fixed width, and is checked at 390, 360 and 320 px with `scripts/qa/mobile-390.mjs` extended by one scenario only if the file already takes scenarios; otherwise the browser pass is recorded by hand.

## MCP tool (R9)

`resurrectPageTool(args, deps)` in `packages/lychgate-mcp/src/tools.ts`, registered in `server.ts` beside the others, annotation `readOnlyHint: true`. Input schema: `url`, optional `timestamp` (14 digits), optional `citeDate` (`YYYY-MM-DD`). It calls `findSnapshot` only when `timestamp` is missing, then `buildMirror`. The text block labels the Markdown as untrusted data, as `classify_url` does for quoted page text (epitaph R7.6).

## Decisions the brief left open

| # | Question | Decision | Reason |
| --- | --- | --- | --- |
| D1 | How to allowlist redirects when `safeFetch` has no such option and `lib/fetch/` is off limits | A transport wrapper that refuses any non-`web.archive.org` hop | `safeFetch` already takes a `transport`; the guard stays in front of it; the inner transport is never called for a refused hop |
| D2 | Sanitize a string or build from a model | Build from a model (above) | Output cannot contain what the model cannot hold |
| D3 | Does the output "never contain `javascript:`" mean the substring anywhere | It means no attribute value or link target. Visible page text that says "javascript:" is escaped text and harmless, and a test parses the output to check attributes | A tutorial page may print `javascript:void(0)`. Removing it would change the content, and the model already cannot place it in an executable position |
| D4 | The 2x size bound against escaping growth | Enforced by the renderer, which stops at a whole block and says "This copy was shortened." | `<` to `&lt;` is 4x, so only a runtime check can hold the bound |
| D5 | Same-origin check on GET | None. POST has it. GET is a navigation a person follows from anywhere, and it is limited by the same bucket | The page has to be shareable; it stores and changes nothing |
| D6 | Where do the downloads come from | The POST answer carries `html` and `markdown`; the interface builds Blobs | One upstream fetch and one limiter hit per copy |
| D7 | Which classes show the button | Séance: tombstone, ghost, zombie, drifted with a snapshot (a drifted page may have changed away from what was cited). Card: tombstone, ghost, zombie, as the brief says | The brief names the card list and says "the séance" without a list |
| D8 | Empty, stub and login thresholds | 200 characters (empty), 400 with a redirect signal, 1,500 with a password field, 600 with a phrase | A farewell page like the Vine epitaph is under 1,200 characters and must still be mirrorable, so the floor is low. The redirect and login rules need a signal as well as a short page |
| D9 | Content type | Only `text/html`, as the brief says. `application/xhtml+xml` snapshots answer `not-html` with the snapshot link | Follows the brief. Widen later if real pages need it |
| D10 | Link to the original address in the banner | Text only | A Zombie's address may now belong to someone else |
| D11 | `<base href>` and relative URLs | `<base>` is dropped; all relative URLs resolve against the original address from the request | A hostile `<base>` cannot steer links |
| D12 | The banner date when Wayback redirects to a nearby capture | The timestamp of the final URL | The date is what the reader sees as the age of the content |
| D13 | Search engines | `noindex, nofollow` meta, `x-robots-tag`, `Disallow: /mirror/` | Copies of other people's pages should not compete with them in search |
| D14 | CSP for the standalone page vs. the global CSP | Exclude `/mirror/` from the global rule in `next.config.ts` | Two policies intersect; the global `img-src` would block the images |
| D15 | A hook for the new code | Add `mirror-sanitizer-suite` (PostFileSave on `lib/mirror/.*\.ts$`) to `.kiro/hooks/lychgate.json` in task 1, with the matcher test in `tests/kiro.test.ts`, and update the hook counts in both scorecards | Same pattern as the classifier and SSRF hooks. Security code gets its suite on every save |
| D16 | Language of the page | `lang` from the snapshot when valid, else `en` | Axe needs a `lang`. A wrong guess is better than none, and the page text is untouched |
| D17 | Truncated input at 1 MiB | Build from the bytes read, say so after the content | A long page is usually long because of scripts; the top is still the article |
| D18 | Legacy encodings | Not handled (UTF-8 only, via `safeFetch`) | Needs a change in `lib/fetch/`; noted in the docs |

## Payload table (R7.3)

The 40 payloads for `tests/mirror-xss.test.ts`. Each is embedded in a readable page (more than 200 characters of ordinary text around it), in text position, in an attribute position where it makes sense, and in the title.

| # | Payload | What it attacks |
| --- | --- | --- |
| 1 | `<script>alert(1)</script>` | plain script |
| 2 | `<SCRIPT SRC=//evil.test/x.js></SCRIPT>` | external script, upper case |
| 3 | `<scr<script>ipt>alert(1)</scr</script>ipt>` | tag reassembly |
| 4 | `<img src=x onerror=alert(1)>` | event handler |
| 5 | `<img src="x" onerror="alert(1)" alt="a">` | quoted handler |
| 6 | `<svg onload=alert(1)>` | svg event |
| 7 | `<svg><script>alert(1)</script></svg>` | script in svg |
| 8 | `<body onload=alert(1)>` | body handler |
| 9 | `<div onmouseover="alert(1)">hover</div>` | any `on*` |
| 10 | `<a href="javascript:alert(1)">x</a>` | script URL |
| 11 | `<a href="JaVaScRiPt:alert(1)">x</a>` | mixed case |
| 12 | `<a href="&#106;avascript:alert(1)">x</a>` | entity-encoded scheme |
| 13 | `<a href="java&#9;script:alert(1)">x</a>` | tab inside scheme |
| 14 | `<a href=" \u0001javascript:alert(1)">x</a>` | leading control character |
| 15 | `<a href="data:text/html,<script>alert(1)</script>">x</a>` | data URL |
| 16 | `<a href="vbscript:msgbox(1)">x</a>` | vbscript |
| 17 | `<a href="x" onclick=alert(1)>x</a>` | handler on a link |
| 18 | `<a href="http://evil.test/" target=_blank>x</a>` | `target` must be dropped, `rel` set |
| 19 | `<a href="//evil.test/p">x</a>` | protocol-relative must become `https` |
| 20 | `<iframe src="javascript:alert(1)"></iframe>` | iframe script URL |
| 21 | `<iframe srcdoc="<script>alert(1)</script>"></iframe>` | srcdoc |
| 22 | `<object data="javascript:alert(1)"></object>` | object |
| 23 | `<embed src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">` | embed |
| 24 | `<form action="javascript:alert(1)"><input type=submit></form>` | form |
| 25 | `<form><button formaction="javascript:alert(1)">x</button></form>` | formaction |
| 26 | `<base href="//evil.test/"><a href="rel">x</a>` | base hijack |
| 27 | `<link rel=stylesheet href="//evil.test/x.css">` | external CSS |
| 28 | `<style>@import 'javascript:alert(1)';</style>` | style import |
| 29 | `<p style="background:url(javascript:alert(1))">x</p>` | style attribute |
| 30 | `<meta http-equiv="refresh" content="0;url=javascript:alert(1)">` | meta refresh |
| 31 | `<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+">` | data image |
| 32 | `<img src=//evil.test/x.png alt=x>` | foreign image must become `web.archive.org/…im_/…` |
| 33 | `<img srcset="//evil.test/x.png 1x" src="y" alt="a">` | srcset |
| 34 | `<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>` | mutation XSS |
| 35 | `<noscript><p title="</noscript><img src=x onerror=alert(1)>">` | noscript parsing difference |
| 36 | `<template><script>alert(1)</script></template>` | template |
| 37 | `<textarea></textarea><img src=x onerror=alert(1)>` | rcdata break-out |
| 38 | `<![CDATA[<script>alert(1)</script>]]><!--><script>alert(1)</script>-->` | CDATA and broken comment |
| 39 | `<img alt='"><script>alert(1)</script>' src=x>` | attribute break-out through alt |
| 40 | `[x](javascript:alert(1)) <a href="http://a.test/)[y](javascript:alert(1)">z</a>` | Markdown link injection (checked in the Markdown output) |

Each case asserts R7.1 and R7.2 on the HTML, and R7.4 on the Markdown.

## Test plan

| Area | File | What it proves |
| --- | --- | --- |
| Helpers | `tests/mirror-sanitize.test.ts` | `safeHref` and `safeImageSrc` tables (schemes, control characters, entities, credentials, length, archive unwrapping, `im_` rewrite); fast-check: result is `null` or an `http(s)` URL, never throws, `safeImageSrc` host is always `web.archive.org`; escapers: `escapeHtml(s)` contains none of `<>"'` and no bare `&`; `sanitize` on random strings and tag soup never throws and is deterministic |
| Payloads | `tests/mirror-xss.test.ts` | the 40 payloads in three positions each, R7.1, R7.2, R7.4; fast-check over generated documents with hostile fragments inserted: structural check of the output with `htmlparser2` |
| Extraction | `tests/mirror-extract.test.ts`, `tests/fixtures/mirror/*.html` | article picked over nav and footer, `main` fallback, body fallback, name-token drops (`headline` kept), tables plain, headings mapped, whitespace, `pre` kept, title and duplicate `h1`, lang rule, depth and block caps (a 100,000-level nest finishes fast) |
| Fetch | `tests/mirror-fetch.test.ts` | only the `id_` URL is requested, redirect inside the host followed, redirect to another host, to `169.254.169.254` and to a non-`/web/` path refused with the inner transport not called, 404/429/5xx/other mapping, timeout, `not-html`, 1 MiB cap and `truncated`, `redirect-stub` on a changed original, header set, invalid inputs make no call; fast-check over input strings never throws |
| Render | `tests/mirror-render.test.ts` | banner text exact, date and original escaped, snapshot link, original not a link, meta tags and no script, palette contrast at 4.5, Markdown first lines, size bound property (text made of `<` and `&`), filename property, determinism |
| Assess | `tests/mirror-assess.test.ts` | empty, stub, login-wall cases and thresholds; property: `ok` implies at least 200 characters and one block; the Vine-length farewell page (about 300 characters) is mirrorable |
| POST route | `tests/mirror-route.test.ts` | order (403 before limiter and body, 429 with `retry-after`, 413, 400 without echo), status table, success shape, headers, no `console`, no Neon import (static) |
| GET route | `tests/mirror-get.test.ts` | `parseMirrorPath` round-trip property and hand-written forms, success headers exactly as R6.10, failure page, HEAD, limiter shared with POST, 429 `no-store` |
| Config | `tests/site-meta.test.ts` (extended) | `headers()` excludes `/mirror/` from the global CSP and keeps it elsewhere with the same text; `robots` disallows `/mirror/` |
| Interface | `tests/mirror-ui.test.ts` | `canResurrectCopy` table; one request per press; no request without a press or during a scan; only an error retries; filenames; failure text; static checks: no `dangerouslySetInnerHTML`, `srcDoc` or `innerHTML` in the mirror files; `Choice` and `FixInputSchema` unchanged |
| MCP | `tests/mcp-tools.test.ts`, `tests/mcp.test.ts` (extended) | `resurrect_page` text layout, untrusted label, 30,000-character cut, failure result, no network call for an invalid input; the listed tools are now six |
| Hooks | `tests/kiro.test.ts` (extended) | `mirror-sanitizer-suite` matches `lib/mirror/sanitize.ts` and points at real test files |
| Docs | `tests/mirror-docs.test.ts` | README, `docs/TESTING.md`, `KIRO_USAGE.md` section and its three headings, every named transcript exists, all tasks ticked |

The manual check after deploy is in `requirements.md` and is not a test.
