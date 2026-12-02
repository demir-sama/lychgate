# Impact evidence

What Lychgate has been used for outside its own repository, as of 2 Dec 2026. Everything here is checkable from a public link. Nothing is claimed that is not listed.

## Dead-link fix pull requests on other people's repositories

On 29 Nov 2026 Lychgate (production API, first 300 links of each list) was run over public "awesome" lists that were active that day. Each dead link it reported was then checked by hand with `curl` and by opening the replacement page. Only links with a clear living replacement or an Internet Archive snapshot were changed. Lists whose repository forbids AI or automated pull requests were skipped (for example `ivbeg/awesome-status-pages` and `0PandaDEV/awesome-windows`, whose `AGENTS.md` says so).

| Repository | Links fixed | Pull request | Status when written |
| --- | --- | --- | --- |
| cipher387/API-s-for-OSINT | 9 | [cipher387/API-s-for-OSINT #110](https://github.com/cipher387/API-s-for-OSINT/pull/110) | Open, not merged. Opened 29 Nov 2026 (22:25 WAT), awaiting maintainer review |
| doyensec/awesome-electronjs-hacking | 5 | [doyensec/awesome-electronjs-hacking #18](https://github.com/doyensec/awesome-electronjs-hacking/pull/18) | **Merged** on 29 Nov 2026 (23:04 WAT) by the repository maintainer `ikkisoft`, as opened (5 lines changed). Opened 29 Nov 2026 (22:25 WAT) |
| taishi-i/awesome-japanese-nlp-resources | 1 | [taishi-i/awesome-japanese-nlp-resources #40](https://github.com/taishi-i/awesome-japanese-nlp-resources/pull/40) | **Merged** on 30 Nov 2026 (14:02 WAT) by the repository maintainer `taishi-i`, as opened (1 line changed). Opened 29 Nov 2026 (22:25 WAT) |

Each pull request changes only the broken URLs, lists every old link with its replacement and how it was checked, and mentions Lychgate once. They were opened from the `demir-sama` account. Two are merged and one is open, awaiting maintainer review. An open pull request is not a merged fix. The table is updated by hand when a maintainer answers, and the merge status above was read from the GitHub API on 2 Dec 2026.

## One real before and after (the merged pull request)

From `doyensec/awesome-electronjs-hacking`, a list of Electron security research:

| | Link |
| --- | --- |
| Before | `https://know.bishopfox.com/research/reasonably-secure-electron` (answers HTTP 500 when checked on 30 Nov 2026) |
| After | `https://bishopfox.com/blog/reasonably-secure-electron` (loads) |
| Before | `http://haxx.ml/post/145508617751/hacking-mattermost-2-year-of-nodejs-on-the` (answers HTTP 500) |
| After | `https://web.archive.org/web/20160712041345/http://haxx.ml/post/145508617751/hacking-mattermost-2-year-of-nodejs-on-the` (Internet Archive capture of 12 Jul 2016) |

The other three links in that pull request were moved to Internet Archive captures in the same way. One merged pull request is one fixed list; it does not show wide use.

## Public post

Demir posted about Lychgate on X (link recorded 30 Nov 2026), starting with the required #KiroweenHackathon26 hashtag: https://x.com/samaisback/status/2127350753228706158. It is a post, not a measure of use: it is not counted as an install or a user.

## What was not fixed

Many dead entries have no replacement (a service that shut down, a deleted repository). They were left alone and the pull request text says so, in case the maintainers want to remove them. Links that only look dead to a checker (sites that block automated requests, such as Amazon) were not touched.

## Store listings

The Graveyard Lens version 0.1.0 is public on Firefox Add-ons, approved by Mozilla on 2 Dec 2026: [Install on Firefox](https://addons.mozilla.org/en-US/firefox/addon/lychgate-graveyard-lens/). Checked the same day from the public add-on API (https://addons.mozilla.org/api/v5/addons/addon/lychgate-graveyard-lens/): file status public, reviewed 2026-12-02T21:45:21Z, 0 average daily users and 0 weekly downloads, so there is no install count to claim. Chrome Web Store and Edge Add-ons listings are prepared (`extension/store-listing.md`, `docs/PUBLISHING.md`, `/privacy`) but not submitted.

## What this does not show

No user has told us they use Lychgate. The only outside use so far is the checks above and the pull requests they produced.

## Work done outside Kiro

Finding the candidate repositories, checking each link by hand, forking, writing the pull request text and opening the pull requests were done by the orchestrating assistant, not in Kiro. The product code that found the dead links was built in Kiro (see `KIRO_USAGE.md`).
