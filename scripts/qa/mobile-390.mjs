// Small-screen check for responsive.md rule 4. Not part of `pnpm test`.
// Usage: BASE_URL=http://localhost:3000 CHROME_PATH=/path/to/chrome node scripts/qa/mobile-390.mjs
// It makes 6 scans, which is exactly the /api/scan limit (6 per 10 minutes per IP): restart the dev server or wait before a second run.
// Exit: 0 all cases pass, 1 an assertion failed, 2 BASE_URL or CHROME_PATH missing.
import { chromium } from "playwright-core";

const { BASE_URL, CHROME_PATH } = process.env;
if (!BASE_URL || !CHROME_PATH) {
  console.error("Set BASE_URL and CHROME_PATH.");
  process.exit(2);
}

const LIST = [
  "- https://example.com/",
  "- https://example.org/",
  "- https://example.net/",
  "- https://example.com/about",
  "- https://example.com/contact",
  "- https://example.com/lychgate-qa-missing-page",
  "- http://169.254.169.254/latest/meta-data/",
].join("\n");

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
let failed = false;
const line = (ok, text) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${text}`);
  if (!ok) failed = true;
};

try {
  for (const theme of ["night", "daylight"]) {
    for (const width of [390, 360, 320]) {
      const label = `${width}px ${theme}`;
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      try {
        await page.goto(BASE_URL, { waitUntil: "networkidle" });
        if (theme === "daylight") await page.evaluate(() => document.documentElement.setAttribute("data-theme", "daylight"));
        // the tab click can land before hydration; click until the textarea shows
        const box = page.locator("textarea").first();
        for (let i = 0; i < 10 && !(await box.isVisible()); i++) {
          await page.getByRole("tab", { name: /markdown/i }).first().click();
          await page.waitForTimeout(500);
        }
        await box.fill(LIST);
        await page.locator("button.btn-primary[type=submit]").first().click();
        await page.waitForSelector("li.grave", { timeout: 90_000 });
        await page.waitForTimeout(1500);

        const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        line(m.sw <= m.iw, `${label}: scrollWidth ${m.sw} <= innerWidth ${m.iw}`);

        const open = page.locator("li.grave .btn-seance").first();
        if ((await open.count()) === 0) throw new Error("no grave offers a séance (the list needs one dead link)");
        await open.click();
        const dialog = page.locator("dialog[open]").first();
        await dialog.waitFor({ timeout: 10_000 });
        await page.waitForTimeout(800);
        const r = await dialog.evaluate((d) => {
          const b = d.getBoundingClientRect();
          const x = d.querySelector("button.seance-x")?.getBoundingClientRect();
          return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, iw: innerWidth, ih: innerHeight, close: x ? { l: x.left, r: x.right, t: x.top, b: x.bottom } : null };
        });
        line(r.left >= 0 && r.right <= r.iw && r.top >= 0 && r.bottom <= r.ih, `${label}: séance inside viewport (${Math.round(r.left)}..${Math.round(r.right)} of ${r.iw})`);
        line(!!r.close && r.close.l >= 0 && r.close.r <= r.iw, `${label}: close button visible`);
      } catch (e) {
        line(false, `${label}: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
