// Writes extension/dist/lychgate-lens-<version>.zip from a fixed whitelist of files.
// With --firefox it writes lychgate-lens-<version>-firefox.zip: the same files, with a derived manifest.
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

/** Pure: the Chrome manifest with only the Firefox differences (never mutates its input). */
export function buildFirefoxManifest(chrome) {
  const out = { ...chrome };
  delete out.minimum_chrome_version;
  out.background = { scripts: ["background.js"], type: "module" };
  out.browser_specific_settings = {
    gecko: {
      id: "lychgate-lens@demir-sama.github.io",
      strict_min_version: "140.0",
      data_collection_permissions: { required: ["websiteContent"] },
    },
  };
  return out;
}

export function firefoxZipPath() {
  return zipPath().replace(/\.zip$/, "-firefox.zip");
}

export function buildFirefoxZip() {
  const files = collectFiles().map((f) => {
    if (f.name !== "manifest.json") return f;
    const chrome = JSON.parse(new TextDecoder().decode(f.data));
    const text = JSON.stringify(buildFirefoxManifest(chrome), null, 2) + "\n";
    return { name: f.name, data: new TextEncoder().encode(text) };
  });
  return buildZip(files);
}

export function writeFirefoxZip() {
  const out = firefoxZipPath();
  mkdirSync(`${ROOT}/dist`, { recursive: true });
  writeFileSync(out, buildFirefoxZip());
  return out;
}

/** Builds the zip and writes it to zipPath(); returns the path. */
export function writeExtensionZip() {
  const out = zipPath();
  mkdirSync(`${ROOT}/dist`, { recursive: true });
  writeFileSync(out, buildExtensionZip());
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`wrote ${process.argv.includes("--firefox") ? writeFirefoxZip() : writeExtensionZip()}`);
}
