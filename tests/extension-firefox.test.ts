import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { readFileSync, existsSync } from "node:fs";
import {
  buildExtensionZip,
  buildFirefoxManifest,
  buildFirefoxZip,
  collectFiles,
  firefoxZipPath,
  writeFirefoxZip,
  zipPath,
} from "../scripts/extension-build.mjs";

type Json = Record<string, unknown>;

// Independent reader: central directory, store method only (that is all buildZip writes).
function readZip(z: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  let eocd = -1;
  for (let i = z.length - 22; i >= 0; i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("no end record");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out.set(name, z.subarray(start, start + size));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const chromeManifest = (): Json => JSON.parse(readFileSync("extension/manifest.json", "utf8")) as Json;

const jsonValue: fc.Arbitrary<unknown> = fc.jsonValue();
const manifestArb = fc.record(
  {
    manifest_version: fc.constant(3),
    name: fc.string(),
    version: fc.string(),
    minimum_chrome_version: fc.string(),
    description: fc.string(),
    background: jsonValue,
    browser_specific_settings: jsonValue,
    permissions: fc.array(fc.string()),
    extra: jsonValue,
  },
  { requiredKeys: ["manifest_version", "name", "version"] },
);

describe("buildFirefoxManifest (D5)", () => {
  it("equals the input with exactly the R3.1 differences, for any manifest", () => {
    fc.assert(
      fc.property(manifestArb, (m) => {
        const before = JSON.stringify(m);
        const out = buildFirefoxManifest(m as Json) as Json;
        expect(JSON.stringify(m)).toBe(before); // pure: input untouched
        const expected: Json = { ...(m as Json) };
        delete expected.minimum_chrome_version;
        expected.background = { scripts: ["background.js"], type: "module" };
        expected.browser_specific_settings = {
          gecko: {
            id: "lychgate-lens@demir-sama.github.io",
            strict_min_version: "140.0",
            data_collection_permissions: { required: ["websiteContent"] },
          },
        };
        expect(out).toEqual(expected);
        expect("minimum_chrome_version" in out).toBe(false);
      }),
    );
  });

  it("is deterministic", () => {
    fc.assert(fc.property(manifestArb, (m) => JSON.stringify(buildFirefoxManifest(m as Json)) === JSON.stringify(buildFirefoxManifest(m as Json))));
  });

  it("on the real manifest changes only background, gecko settings and minimum_chrome_version", () => {
    const c = chromeManifest();
    const f = buildFirefoxManifest(c) as Json;
    const keys = new Set([...Object.keys(c), ...Object.keys(f)]);
    const changed = [...keys].filter((k) => JSON.stringify(c[k]) !== JSON.stringify(f[k])).sort();
    expect(changed).toEqual(["background", "browser_specific_settings", "minimum_chrome_version"]);
    expect(f.background).toEqual({ scripts: ["background.js"], type: "module" });
    const gecko = (f.browser_specific_settings as { gecko: Json }).gecko;
    expect(gecko.id).toBe("lychgate-lens@demir-sama.github.io");
    expect(gecko.strict_min_version).toBe("140.0");
    expect(gecko.data_collection_permissions).toEqual({ required: ["websiteContent"] });
  });
});

describe("Firefox zip (R3.1, R3.3)", () => {
  it("is named after the manifest version", () => {
    expect(firefoxZipPath()).toBe(`extension/dist/lychgate-lens-${chromeManifest().version as string}-firefox.zip`);
  });

  it("holds the same files as the Chrome zip, and its manifest differs key by key only as R3.1 says", () => {
    const chrome = readZip(buildExtensionZip());
    const ff = readZip(buildFirefoxZip());
    expect([...ff.keys()]).toEqual([...chrome.keys()]);
    for (const [name, data] of chrome) {
      if (name === "manifest.json") continue;
      expect(Buffer.from(ff.get(name)!).equals(Buffer.from(data)), name).toBe(true);
    }
    const cm = JSON.parse(new TextDecoder().decode(chrome.get("manifest.json")!)) as Json;
    const fm = JSON.parse(new TextDecoder().decode(ff.get("manifest.json")!)) as Json;
    for (const k of new Set([...Object.keys(cm), ...Object.keys(fm)])) {
      if (["background", "browser_specific_settings", "minimum_chrome_version"].includes(k)) continue;
      expect(fm[k], k).toEqual(cm[k]);
    }
    expect(fm.background).toEqual({ scripts: ["background.js"], type: "module" });
    expect("minimum_chrome_version" in fm).toBe(false);
    expect(fm.browser_specific_settings).toEqual({
      gecko: { id: "lychgate-lens@demir-sama.github.io", strict_min_version: "140.0", data_collection_permissions: { required: ["websiteContent"] } },
    });
  });

  it("two builds give identical bytes (R3.3)", () => {
    expect(Buffer.from(buildFirefoxZip()).equals(Buffer.from(buildFirefoxZip()))).toBe(true);
  });

  it("writeFirefoxZip writes what buildFirefoxZip returns", () => {
    const p = writeFirefoxZip();
    expect(p).toBe(firefoxZipPath());
    expect(existsSync(p)).toBe(true);
    expect(Buffer.from(readFileSync(p)).equals(Buffer.from(buildFirefoxZip()))).toBe(true);
  });
});

describe("Chrome zip unchanged (R3.2)", () => {
  it("is still the whitelist as it is on disk, with the manifest file byte for byte", () => {
    const files = collectFiles();
    const chrome = readZip(buildExtensionZip());
    expect([...chrome.keys()]).toEqual(files.map((f) => f.name));
    expect(Buffer.from(chrome.get("manifest.json")!).equals(readFileSync("extension/manifest.json"))).toBe(true);
    expect(zipPath()).toBe(`extension/dist/lychgate-lens-${chromeManifest().version as string}.zip`);
  });

  it("has a package script for the Firefox build and the Chrome script is unchanged", () => {
    const s = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;
    expect(s["extension:build"]).toBe("node scripts/extension-build.mjs");
    expect(s["extension:build:firefox"]).toBe("node scripts/extension-build.mjs --firefox");
  });
});
