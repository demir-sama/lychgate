# Product

Working name: Lychgate (provisional until Lee locks branding).
Hackathon: Kiroween 2026, Costume Contest.
Credit publicly as Demir / demir-sama only. Never put a legal name in the product, README, licence, or UI.

## Problem
Links die. Docs, READMEs, course lists, and blogs get 404s, soft-404s, content drift, and hijacked domains with no guided fix.

## Who
OSS and docs maintainers, technical writers and bloggers, teachers and researchers with link lists.

## Promise
Find every dead link, see how it died, resurrect it in one click.

## Core flow
1. Enter a site URL, a public GitHub repo, or pasted Markdown/list.
2. Classify each link: Living, Tombstone, Ghost, Drifted, Zombie.
3. Inspect cause, evidence, confidence, and the Wayback snapshot closest before the citation date.
4. Resurrect: pick snapshot or suggested replacement, preview, accept.
5. Leave with patched Markdown or a unified diff, a PR description, a shareable report, and a README badge.

## Out of scope
Accounts, private repos, OAuth, automatic PR creation (a PR opens only when a person presses "Open a pull request" with their own token), Save-Page-Now, WordPress, PDF/DOCX, crawling beyond sitemap/page + 300 links, non-English UI, payments/crypto.

In scope from 29 Nov 2026: the Lychgate Graveyard Lens, a Chrome (Manifest V3) extension whose zip lives in the repo and is not published. The Lens sends nothing before a click.
