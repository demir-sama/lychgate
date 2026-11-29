// Vitest globalSetup: the icon PNGs and the zip are not tracked (text-only transport),
// so a fresh checkout writes them from extension/icons-src.json before any test runs.
import { ensureIcons, writeExtensionZip } from "../../scripts/extension-build.mjs";

export default function setup() {
  ensureIcons();
  writeExtensionZip();
}
