// Browser check for the Graveyard Lens (extension R11). Not part of `pnpm test`; an owner run.
// Usage: CHROME_PATH=/path/to/chrome node scripts/qa/extension-smoke.mjs [--live] <screenshots-folder>
//   mock (default): the request to the Lychgate origin is answered from a fixture, so nothing leaves the machine.
//   --live: the real Lychgate origin answers (3 requests per 10 minutes per IP); the script prints what it saw.
// Extensions load only in a headed Chrome, so this opens a window. Service-worker requests are routed with
// PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1, which the script sets itself.
// Chrome 137 and later branded builds ignore --load-extension, so use Chromium or Chrome for Testing
// (for example `npx playwright install chromium`, then point CHROME_PATH at that binary).
// Exit: 0 all assertions pass, 1 an assertion failed, 2 CHROME_PATH or the folder is missing, or the
// extension's service worker did not appear in 15 seconds.
import { chromium } from "playwright-core";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";

const args = process.argv.slice(2);
const live = args.includes("--live");
const outDir = args.find((a) => !a.startsWith("--"));
const { CHROME_PATH } = process.env;
if (!CHROME_PATH || !outDir) {
  console.error("Set CHROME_PATH and give a screenshots folder: node scripts/qa/extension-smoke.mjs [--live] <folder>");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ORIGIN = /LYCHGATE_ORIGIN\s*=\s*"([^"]+)"/.exec(readFileSync(path.join(root, "extension/lib/config.js"), "utf8"))?.[1];
if (!ORIGIN) {
  console.error("Could not read LYCHGATE_ORIGIN from extension/lib/config.js.");
  process.exit(2);
}

// R11.5: the temporary copy differs from extension/ only in host_permissions (the fixture origin is added).
function copyWithFixtureOrigin(fixtureOrigin) {
  const dir = mkdtempSync(path.join(tmpdir(), "lychgate-lens-"));
  cpSync(path.join(root, "extension"), dir, { recursive: true, filter: (src) => !src.includes(`${path.sep}dist`) });
  const file = path.join(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  manifest.host_permissions = [...manifest.host_permissions, `${fixtureOrigin}/*`];
  writeFileSync(file, JSON.stringify(manifest, null, 2));
  return dir;
}

// R11.1: four links, a living address, a dead host, the Vine front page and a private address.
const LIVING = "https://example.com/";
const DEAD = "https://lychgate-smoke-dead.example.invalid/gone";
const VINE = "https://vine.co/";
const PRIVATE = "http://127.0.0.1:9/private";
const PAGE = `<!doctype html><meta charset="utf-8"><title>Lens fixture</title>
<main><p><a id="living" href="${LIVING}">living</a></p>
<p><a id="dead" href="${DEAD}">dead host</a></p>
<p><a id="vine" href="${VINE}">vine</a></p>
<p><a id="private" href="${PRIVATE}">private</a></p></main>`;

const server = createServer((_req, res) => {
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end(PAGE);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const fixtureOrigin = `http://127.0.0.1:${server.address().port}`;
const pageUrl = `${fixtureOrigin}/`;

const extDir = copyWithFixtureOrigin(fixtureOrigin);
const userData = mkdtempSync(path.join(tmpdir(), "lychgate-lens-profile-"));

let failed = false;
const line = (ok, text) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${text}`);
  if (!ok) failed = true;
};

let context;
try {
  context = await chromium.launchPersistentContext(userData, {
    executablePath: CHROME_PATH,
    headless: false,
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });

  let requestBody = null;
  if (!live) {
    await context.route(`${ORIGIN}/api/check`, async (route) => {
      const req = route.request();
      const cors = { "access-control-allow-origin": req.headers()["origin"] ?? "*", vary: "Origin" };
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...cors, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" } });
      requestBody = req.postData();
      const results = [
        { url: LIVING, cls: "living", reason: "Answered 200." },
        { url: DEAD, cls: "tombstone", reason: "The domain no longer resolves." },
        { url: VINE, cls: "ghost", reason: "We have now placed Vine in an archived state.", snapshot: { url: "https://web.archive.org/web/20160101000000/https://vine.co/", timestamp: "20160101000000" } },
      ];
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify({ results }) });
    });
  } else {
    context.on("request", (r) => {
      if (r.url() === `${ORIGIN}/api/check` && r.method() === "POST") requestBody = r.postData();
    });
  }

  let [sw] = context.serviceWorkers();
  if (!sw) {
    try {
      sw = await context.waitForEvent("serviceworker", { timeout: 15_000 });
    } catch {
      console.error(
        "The extension's service worker did not appear in 15 seconds. Chrome 137 and later branded builds ignore --load-extension: use Chromium or Chrome for Testing (npx playwright install chromium) and set CHROME_PATH to it.",
      );
      await context.close().catch(() => {});
      process.exit(2);
    }
  }
  const extId = new URL(sw.url()).host;

  const page = await context.newPage();
  await page.goto(pageUrl);
  await page.bringToFront();
  const tabId = await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return t?.id ?? null;
  });
  if (!Number.isInteger(tabId)) throw new Error("could not find the fixture tab id");

  const before = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")));

  // The popup opens as a tab with the tabId query parameter (design D15).
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${tabId}`);
  await popup.waitForFunction(() => /Checked|No links|could not|cannot/i.test(document.getElementById("state")?.textContent ?? ""), null, { timeout: 70_000 });
  await popup.screenshot({ path: path.join(outDir, "popup.png") });
  await page.bringToFront();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, "page.png") });

  // The request body: exactly the key urls, three addresses, no private address, no page address.
  let body = null;
  try {
    body = requestBody ? JSON.parse(requestBody) : null;
  } catch {
    body = null;
  }
  const keys = body ? Object.keys(body) : [];
  line(keys.join() === "urls" && Array.isArray(body?.urls), `request body is exactly {"urls":[…]} (keys: ${keys.join() || "none"})`);
  const urls = Array.isArray(body?.urls) ? body.urls : [];
  line(urls.length === 3 && [LIVING, DEAD, VINE].every((u) => urls.includes(u)), `request body carries the three public addresses (${urls.length})`);
  line(!requestBody?.includes("127.0.0.1:9"), "request body has no private address");
  line(!requestBody?.includes(fixtureOrigin) && !requestBody?.includes(pageUrl), "request body has no page address (the fixture page's own address is absent)");

  // The closed shadow roots hide the badges from selectors, so read them through the accessibility tree.
  const cdp = await context.newCDPSession(page);
  await cdp.send("Accessibility.enable");
  const axButtons = async () => {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    return nodes
      .filter((n) => n.role?.value === "button" && n.name?.value && /^(Tombstone|Ghost|Zombie|Drifted|Living): /.test(n.name.value))
      .map((n) => ({ name: n.name.value, expanded: n.properties?.find((p) => p.name === "expanded")?.value?.value ?? null }));
  };
  const badges = await axButtons();
  const names = badges.map((b) => b.name);
  line(names.some((n) => n.startsWith("Tombstone: ")), `Tombstone badge present (${names.find((n) => n.startsWith("Tombstone: ")) ?? "none"})`);
  line(names.some((n) => n.startsWith("Ghost: ")), `Ghost badge present (${names.find((n) => n.startsWith("Ghost: ")) ?? "none"})`);
  if (!live) {
    line(names.some((n) => n.startsWith("Tombstone: The domain no longer resolves.")), "accessible name of the Tombstone badge equals the model's aria text (label, colon, reason)");
    line(names.some((n) => n.startsWith("Ghost: We have now placed Vine in an archived state.")), "accessible name of the Ghost badge equals the model's aria text (label, colon, reason)");
  }
  line(badges.length === 2, `no badge on the living or the private link (${badges.length} badges in all)`);

  // Where the hosts sit: right after the dead and Vine anchors, none after the living or private ones.
  const hosts = await page.evaluate(() =>
    Array.from(document.querySelectorAll("a[href]")).map((a) => ({ id: a.id, marked: a.nextElementSibling?.hasAttribute("data-lychgate-lens") ?? false })),
  );
  const marked = Object.fromEntries(hosts.map((h) => [h.id, h.marked]));
  line(marked.dead && marked.vine && !marked.living && !marked.private, `badge hosts follow the dead and Vine links only (${JSON.stringify(marked)})`);

  // Keyboard: Tab reaches each badge, the tooltip opens on focus and Escape closes it.
  await page.evaluate(() => document.getElementById("living")?.focus());
  let focusedHosts = 0;
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const onHost = await page.evaluate(() => document.activeElement?.hasAttribute("data-lychgate-lens") ?? false);
    if (!onHost) continue;
    focusedHosts++;
    const open = (await axButtons()).filter((b) => b.expanded === true);
    line(open.length === 1, `Tab focus ${focusedHosts}: the tooltip opens on focus (expanded true on one badge)`);
    await page.screenshot({ path: path.join(outDir, `tooltip-${focusedHosts}.png`) });
    await page.keyboard.press("Escape");
    const still = (await axButtons()).filter((b) => b.expanded === true);
    line(still.length === 0, `Escape closes the tooltip (focus ${focusedHosts})`);
  }
  line(focusedHosts === 2, `each of the two badges takes Tab focus (${focusedHosts})`);

  // Every anchor's href is unchanged by the Lens.
  const after = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")));
  line(JSON.stringify(before) === JSON.stringify(after), "every anchor's href is unchanged");

  if (live) {
    const ghost = names.find((n) => n.startsWith("Ghost: "));
    const dead = names.find((n) => n.startsWith("Tombstone: ") || n.startsWith("Restless: "));
    console.log(`LIVE Vine badge: ${ghost ?? "none"}`);
    console.log(`LIVE dead host badge: ${dead ?? "none (restless links carry no mark)"}`);
  }
} catch (err) {
  line(false, `smoke run stopped: ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await context?.close().catch(() => {});
  server.close();
}

if (failed) process.exit(1);
console.log("All assertions passed. Screenshots are in " + outDir);
