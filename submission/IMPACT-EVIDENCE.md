# Impact evidence

What Lychgate has been used for outside its own repository, as of 29 Nov 2026 (22:30 WAT). Everything here is checkable from a public link. Nothing is claimed that is not listed.

## Dead-link fix pull requests on other people's repositories

On 29 Nov 2026 Lychgate (production API, first 300 links of each list) was run over public "awesome" lists that were active that day. Each dead link it reported was then checked by hand with `curl` and by opening the replacement page. Only links with a clear living replacement or an Internet Archive snapshot were changed. Lists whose repository forbids AI or automated pull requests were skipped (for example `ivbeg/awesome-status-pages` and `0PandaDEV/awesome-windows`, whose `AGENTS.md` says so).

| Repository | Links fixed | Pull request | Status when written |
| --- | --- | --- | --- |
| cipher387/API-s-for-OSINT | 9 | [cipher387/API-s-for-OSINT #110](https://github.com/cipher387/API-s-for-OSINT/pull/110) | Open, not merged. Opened 29 Nov 2026 (22:25 WAT), awaiting maintainer review |
| doyensec/awesome-electronjs-hacking | 5 | [doyensec/awesome-electronjs-hacking #18](https://github.com/doyensec/awesome-electronjs-hacking/pull/18) | Open, not merged. Opened 29 Nov 2026 (22:25 WAT), awaiting maintainer review |
| taishi-i/awesome-japanese-nlp-resources | 1 | [taishi-i/awesome-japanese-nlp-resources #40](https://github.com/taishi-i/awesome-japanese-nlp-resources/pull/40) | Open, not merged. Opened 29 Nov 2026 (22:25 WAT), awaiting maintainer review |

Each pull request changes only the broken URLs, lists every old link with its replacement and how it was checked, and mentions Lychgate once. They were opened from the `demir-sama` account. A pull request that is open is not a merged fix; the table is updated by hand when a maintainer answers.

## What was not fixed

Many dead entries have no replacement (a service that shut down, a deleted repository). They were left alone and the pull request text says so, in case the maintainers want to remove them. Links that only look dead to a checker (sites that block automated requests, such as Amazon) were not touched.

## Store listings

Not published. The Graveyard Lens is prepared for the Chrome Web Store, Edge Add-ons and Firefox AMO (`extension/store-listing.md`, `docs/PUBLISHING.md`, `/privacy`), and is waiting for the owner to register and submit. There are no installs to report.

## What this does not show

No user has told us they use Lychgate. The only outside use so far is the checks above and the pull requests they produced.

## Work done outside Kiro

Finding the candidate repositories, checking each link by hand, forking, writing the pull request text and opening the pull requests were done by the orchestrating assistant, not in Kiro. The product code that found the dead links was built in Kiro (see `KIRO_USAGE.md`).
