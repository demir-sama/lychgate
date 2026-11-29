// Writes extension/dist/lychgate-lens-<version>.zip from a fixed whitelist of files.
// The icon PNGs are not tracked: they are written from extension/icons-src.json first.
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildZip } from "./extension-zip.mjs";

const ROOT = "extension";
const TOP = ["manifest.json", "background.js", "content.js", "popup.html", "popup.js", "popup.css", "PRIVACY.md"];
const ICONS = ["icon-16.png", "icon-32.png", "icon-48.png", "icon-128.png"].map((n) => `icons/${n}`);

/** Writes extension/icons/icon-<n>.png from the text source, only when missing or different. */
export function ensureIcons() {
  const src = JSON.parse(readFileSync(`${ROOT}/icons-src.json`, "utf8"));
  mkdirSync(`${ROOT}/icons`, { recursive: true });
  for (const [size, b64] of Object.entries(src)) {
    const file = `${ROOT}/icons/icon-${size}.png`;
    const bytes = Buffer.from(b64, "base64");
    if (existsSync(file) && readFileSync(file).equals(bytes)) continue;
    writeFileSync(file, bytes);
  }
}

export function zipPath() {
  const { version } = JSON.parse(readFileSync(`${ROOT}/manifest.json`, "utf8"));
  return `${ROOT}/dist/lychgate-lens-${version}.zip`;
}

/** Whitelisted files that exist, sorted by name. PRIVACY.md joins the list when it exists (task 6). */
export function collectFiles() {
  ensureIcons();
  const lib = readdirSync(`${ROOT}/lib`)
    .filter((n) => n.endsWith(".js"))
    .map((n) => `lib/${n}`);
  const names = [...TOP, ...ICONS, ...lib].filter((n) => existsSync(`${ROOT}/${n}`)).sort();
  return names.map((name) => ({ name, data: new Uint8Array(readFileSync(`${ROOT}/${name}`)) }));
}

export function buildExtensionZip() {
  return buildZip(collectFiles());
}

/** Builds the zip and writes it to zipPath(); returns the path. */
export function writeExtensionZip() {
  const out = zipPath();
  mkdirSync(`${ROOT}/dist`, { recursive: true });
  writeFileSync(out, buildExtensionZip());
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`wrote ${writeExtensionZip()}`);
}
