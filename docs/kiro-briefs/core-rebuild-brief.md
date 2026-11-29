# Brief: core-rebuild (Kiroween 2026, milestone 5)

Why: `KIRO_USAGE.md` says milestones 1 to 2 (the scanner core, the haunted UI, the séance, sharing, sound) were written by an AI coding assistant outside Kiro. The owner wants that to stop being true of the code that ships. This milestone has Kiro rewrite those modules, one module per task, from the specs that already describe them (`scanner-classifier`, `graveyard-ui`, `resurrection-engine`, `mcp-server`, `fix-it`, `epitaph`, `ship-polish`).

## Method (record it in design.md)
- The behaviour is pinned by the existing test files (45+ files, 600+ tests). They are the oracle. Kiro may change a pre-existing test only to follow an import path or a renamed export, never to loosen an assertion, and each such change is listed in the task line.
- For each module, first write an additional test pass for what the old tests do not pin: a fast-check property per public function (never throws on any string input, idempotence or round trip where one exists), and a characterisation table of at least 12 real-world inputs and the answer the old code gave. These new tests are run against the OLD code first and must pass (they pin it), then the module is rewritten from the spec and requirement text, not by editing the old file in place: write the new file, switch the imports, delete the old file, run everything.
- Security-critical code (`lib/fetch/`, `lib/net/`) is rewritten last, with a second adversarial test file (private, loopback, link-local, metadata, IPv4-mapped IPv6, decimal and hex hosts, userinfo, redirects into private space, DNS rebinding through the resolver double, port tricks), and the diff is reviewed by the owner before merge. Same limits, same constants, same error messages.
- UI tasks keep `app/globals.css` and the haunted-design steering as they are (the look is the product); Kiro rewrites the React: `components/Scanner.tsx` (735 lines) is split into a small state machine hook (`useScan`), `ScanForm`, `Summary`, `GraveList`, `Presets` and `Scanner` as the composition root; `GateScene`, `GraveCard`, `Seance`, `Plot`, `HealthGauge`, `icons` and `lib/sound` are rewritten. Class names and DOM structure that the CSS and the browser checks rely on stay. Behaviour checks: `scripts/qa/mobile-390.mjs`, axe at 1280, 390 and 320 px (Night and Daylight) and a screenshot comparison the owner runs against production before and after (recorded in `docs/kiro-runs/`).
- Each task: new tests first (green on old code), rewrite, full gate (`pnpm test`, `pnpm typecheck`, `pnpm secret-scan`, `pnpm build`), tick, one dated line in `KIRO_USAGE.md` that says which file was rewritten, how many old tests pinned it and whether any pre-existing test was touched.
- Constraints: no new runtime dependency, no change to public exports used by `packages/lychgate-mcp` and `action/` without updating both and rebuilding their bundles, no `.env` writes, the only public name is Demir.

## Tasks (one Kiro run each, in this order)
1. `lib/util/` (url, cache, ratelimit pieces that are not owned by ship-polish) and `lib/scan/types.ts`, `lib/scan/input.ts`.
2. `lib/extract/` (Markdown and HTML link extraction, the BOM and span rules).
3. `lib/classify/` (signals, html, classify, the epitaph detector).
4. `lib/archive/` and `lib/domain/` (Wayback availability and CDX, RDAP, DNS over HTTPS).
5. `lib/github/` and `lib/scan/` (sources, analyze, engine, wayback count).
6. `lib/patch/` (choice, replacement, lookups, preview, patch) and `lib/report/report.ts`.
7. `lib/fetch/` and `lib/net/` (the SSRF guard, resolver, limiter, HTTP client, IP policy), with the adversarial test file and an owner review gate.
8. UI part 1: `useScan` hook, `ScanForm`, `Presets`, `Summary`, `Scanner` composition root.
9. UI part 2: `GraveList`, `GraveCard`, `LastWords`, `Plot`, `HealthGauge`, `icons`, `GateScene`.
10. UI part 3: `Seance`, `FixPanel`, `useLookups`, `ReportView`, `lib/sound`.
11. Final gate and docs: README and `KIRO_USAGE.md` ("Milestone 6: core-rebuild"), update the Kiro scorecard counts, a test that every `.ts`/`.tsx` under `lib/`, `components/` and `app/` is listed in a table in `docs/KIRO_PROVENANCE.md` with who wrote the current version (Kiro, with the run log name, or "outside Kiro" for files not rewritten), so a judge can audit the claim.
