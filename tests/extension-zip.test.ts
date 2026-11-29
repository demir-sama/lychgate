import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import zlib from "node:zlib";
import { crc32, buildZip } from "../scripts/extension-zip.mjs";
import { collectFiles, buildExtensionZip, writeExtensionZip, zipPath } from "../scripts/extension-build.mjs";

type Entry = { name: string; size: number; crc: number; method: number; flags: number; time: number; date: number; data: Uint8Array };

// A small independent reader: walks the central directory.
function readZip(z: Uint8Array): Entry[] {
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
  const out: Entry[] = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("bad central entry");
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const time = v.getUint16(p + 12, true);
    const date = v.getUint16(p + 14, true);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen));
    if (v.getUint32(local, true) !== 0x04034b50) throw new Error("bad local header");
    const lNameLen = v.getUint16(local + 26, true);
    const lExtraLen = v.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    out.push({ name, size, crc, method, flags, time, date, data: z.subarray(start, start + size) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const fileSet = fc.uniqueArray(
  fc.record({
    name: fc.stringMatching(/^[a-z0-9][a-z0-9._-]{0,11}(\/[a-z0-9][a-z0-9._-]{0,11}){0,2}$/),
    data: fc.uint8Array({ maxLength: 200 }),
  }),
  { selector: (f) => f.name, maxLength: 8 },
);

describe("crc32", () => {
  it("known answer", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
  it("equals zlib.crc32 when available", () => {
    const z = (zlib as unknown as { crc32?: (b: Uint8Array) => number }).crc32;
    if (typeof z !== "function") return;
    fc.assert(fc.property(fc.uint8Array({ maxLength: 500 }), (b) => crc32(b) === z(b)));
  });
});

describe("buildZip", () => {
  it("round-trips names, sizes, CRCs, store method, UTF-8 flag and fixed timestamp, sorted", () => {
    fc.assert(
      fc.property(fileSet, (files) => {
        const zip = buildZip(files);
        const got = readZip(zip);
        const sorted = [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        expect(got.map((e) => e.name)).toEqual(sorted.map((f) => f.name));
        got.forEach((e, i) => {
          expect(e.size).toBe(sorted[i].data.length);
          expect(e.crc).toBe(crc32(sorted[i].data));
          expect(e.method).toBe(0);
          expect(e.flags & 0x0800).toBe(0x0800);
          expect(e.time).toBe(0);
          expect(e.date).toBe(0x21); // 1980-01-01
          expect(Buffer.from(e.data).equals(Buffer.from(sorted[i].data))).toBe(true);
          expect(e.name.endsWith("/")).toBe(false);
        });
      }),
    );
  });
  it("is a pure function of its input", () => {
    fc.assert(fc.property(fileSet, (files) => Buffer.from(buildZip(files)).equals(Buffer.from(buildZip([...files].reverse())))));
  });
  it("refuses a name with .. or a backslash, or an absolute or empty name", () => {
    const d = new Uint8Array([1]);
    for (const name of ["../x", "a/../b", "a\\b", "/abs", "", "a//b", "dir/"]) {
      expect(() => buildZip([{ name, data: d }])).toThrow();
    }
  });
});

describe("extension build", () => {
  it("two builds are byte-identical", () => {
    expect(Buffer.from(buildExtensionZip()).equals(Buffer.from(buildExtensionZip()))).toBe(true);
  });
  it("names the zip after the manifest version and holds only whitelisted files that exist", () => {
    const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    expect(zipPath()).toBe(`extension/dist/lychgate-lens-${manifest.version}.zip`);
    const names = collectFiles().map((f) => f.name);
    expect(names).toEqual([...names].sort());
    for (const n of names) {
      expect(n).not.toMatch(/\.d\.ts$|(^|\/)\.|README\.md$|\.test\./);
      expect(n).not.toMatch(/^dist\//);
    }
    expect(names).toEqual(expect.arrayContaining(["manifest.json", "background.js", "content.js", "popup.html", "popup.js", "popup.css", "icons/icon-128.png"]));
    expect(names.filter((n) => n.startsWith("lib/")).every((n) => n.endsWith(".js"))).toBe(true);
  });
  it("the zip the build writes equals a fresh build (the zip is a build output, not tracked)", () => {
    const p = writeExtensionZip();
    expect(p).toBe(zipPath());
    expect(existsSync(p)).toBe(true);
    expect(Buffer.from(readFileSync(p)).equals(Buffer.from(buildExtensionZip()))).toBe(true);
  });
  it(".gitignore ignores the zip and the icon PNGs, and the package script exists", () => {
    const gi = readFileSync(".gitignore", "utf8");
    expect(gi).toMatch(/^extension\/dist\/$/m);
    expect(gi).toMatch(/^extension\/icons\/\*\.png$/m);
    expect(gi).not.toMatch(/^!\/extension\/dist\/$/m);
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts["extension:build"]).toBe("node scripts/extension-build.mjs");
  });
  it("secret-scan covers extension/ (it scans every committable file)", () => {
    const src = readFileSync("scripts/secret-scan.mjs", "utf8");
    expect(src).toMatch(/ls-files/);
    expect(src).not.toMatch(/extension\/dist|["']extension["']\s*\)\s*continue/);
  });
});

describe("package contents (R9.3, R9.6, R10)", () => {
  const WANT = [
    "PRIVACY.md",
    "background.js",
    "content.js",
    "icons/icon-128.png",
    "icons/icon-16.png",
    "icons/icon-32.png",
    "icons/icon-48.png",
    "manifest.json",
    "popup.css",
    "popup.html",
    "popup.js",
    ...readdirSync("extension/lib").filter((n) => n.endsWith(".js")).map((n) => `lib/${n}`),
  ].sort();
  it("the built zip holds exactly the R9.3 list", () => {
    writeExtensionZip();
    const names = readZip(new Uint8Array(readFileSync(zipPath()))).map((e) => e.name);
    expect(names).toEqual(WANT);
  });
  it("no entry is a .d.ts, dotfile, test or README.md", () => {
    for (const e of readZip(new Uint8Array(readFileSync(zipPath())))) {
      expect(e.name).not.toMatch(/\.d\.ts$|(^|\/)\.|\.test\.|(^|\/)README\.md$/);
    }
  });
  it("no entry matches a secret pattern", () => {
    const rules = [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/, /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/, /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, /\bsk-[A-Za-z0-9_-]{32,}\b/, /\bAIza[0-9A-Za-z_-]{35}\b/];
    for (const e of readZip(new Uint8Array(readFileSync(zipPath())))) {
      if (e.name.endsWith(".png")) continue;
      const t = new TextDecoder().decode(e.data);
      for (const r of rules) expect(t).not.toMatch(r);
    }
  });
});
