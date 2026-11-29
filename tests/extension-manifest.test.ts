import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { LYCHGATE_ORIGIN, VERSION } from "../extension/lib/config.js";

const root = join(__dirname, "..", "extension");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));

describe("manifest (R8.1 to R8.4)", () => {
  it("is Manifest V3 with the fixed identity (R8.1)", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe("Lychgate Graveyard Lens");
    expect(manifest.version).toBe("0.1.0");
    expect(manifest.version).toBe(VERSION);
    expect(manifest.minimum_chrome_version).toBe("120");
    expect(typeof manifest.description).toBe("string");
    expect(manifest.description.length).toBeLessThanOrEqual(132);
    expect(manifest.action.default_popup).toBe("popup.html");
    expect(manifest.background).toEqual({ service_worker: "background.js", type: "module" });
    expect(Object.keys(manifest.icons).sort()).toEqual(["128", "16", "32", "48"]);
    expect(Object.keys(manifest.action.default_icon).sort()).toEqual(["128", "16", "32", "48"]);
    expect(manifest.commands._execute_action.suggested_key.default).toBeTruthy();
  });

  it("asks for exactly three permissions and one host (R8.2)", () => {
    expect(manifest.permissions).toEqual(["activeTab", "scripting", "storage"]);
    expect(manifest.host_permissions).toEqual([LYCHGATE_ORIGIN + "/*"]);
  });

  it("has none of the forbidden keys or words (R8.3)", () => {
    for (const key of [
      "content_scripts",
      "web_accessible_resources",
      "externally_connectable",
      "optional_permissions",
      "optional_host_permissions",
      "update_url",
    ]) {
      expect(manifest, key).not.toHaveProperty(key);
    }
    const text = JSON.stringify(manifest);
    for (const word of ["<all_urls>", "webRequest", "cookies", "history", "declarativeNetRequest", "*://*/*"]) {
      expect(text.includes(word), word).toBe(false);
    }
    expect(manifest.permissions).not.toContain("tabs");
  });

  it("sets the extension page CSP (R8.4)", () => {
    expect(manifest.content_security_policy).toEqual({
      extension_pages: "script-src 'self'; object-src 'self'",
    });
  });

  it("ships PNG icons of the declared sizes (R8.6)", () => {
    for (const size of [16, 32, 48, 128]) {
      const rel = manifest.icons[String(size)];
      expect(rel).toBe(`icons/icon-${size}.png`);
      const file = join(root, rel);
      expect(existsSync(file), rel).toBe(true);
      const buf = readFileSync(file);
      expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
      expect(buf.readUInt32BE(16)).toBe(size);
      expect(buf.readUInt32BE(20)).toBe(size);
    }
  });

  it("registers no tab or navigation listener in background.js (R5.1, R5.12)", () => {
    const src = readFileSync(join(root, "background.js"), "utf8");
    expect(src).not.toMatch(/chrome\.tabs\.on/);
    expect(src).not.toMatch(/webNavigation/);
    expect(src).not.toMatch(/onClicked/);
    expect(src).not.toMatch(/chrome\.tabs\.query/);
    expect(src).toMatch(/runtime\.onMessage\.addListener/);
  });
});
