# ship-polish task 5: browser pass (29 Nov 2026)

Playwright (`playwright-core`) with local Chrome against `pnpm dev -p 3111`, Website tab, at 1280, 390 and 320 px, Night and Daylight.

- Empty field: "Enter a website address, like https://example.com/page." in a `role="alert"` paragraph, field focused, `aria-invalid="true"`, no `/api/scan` request, no horizontal overflow.
- `htp:/x`: "Use an http or https address.", same checks.
- `http://127.0.0.1/`: the request is sent (the validator does not judge private addresses). In this dev run the server answered "Cross-origin requests are not accepted here." for most cases, because the page was opened as `127.0.0.1:3111` while the dev server builds the request URL from `localhost`; the server's refusal text (`Lychgate won't fetch private or internal addresses...`) is covered by `tests/sources-errors.test.ts`. The owner should repeat this case against the deployed site.
- axe: not run. `axe-core` is not installed and this task may not add a dependency. R5.9 (zero axe violations) is left to the owner.
