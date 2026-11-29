# Responsive rules

Small screens are 390, 360 and 320 px wide. `tests/mobile-layout.test.ts` enforces rules 1 to 3 and 5. Rule 4 is checked by `scripts/qa/mobile-390.mjs`.

1. A decorative layer that is wider than its container sets `overflow: hidden` or `overflow: clip` on its own box, not on `body`. `.fogfield` also sets `contain: paint`.
2. A fixed or absolute layer never sets a width above 100% or 100vw on itself. A child may be wider only inside a clipped parent.
3. Dialogs set `max-width` from the viewport (`calc(100vw - 2rem)`) and keep `margin: auto`.
4. Every layout change is checked at 390, 360 and 320 px, Night and Daylight, with `document.documentElement.scrollWidth <= window.innerWidth`.
5. A hook re-runs `tests/mobile-layout.test.ts` on any save of `app/globals.css` or a file under `components/`.

Do not put `overflow-x: hidden` on `html` or `body`. It hides the next real overflow instead of fixing it.
