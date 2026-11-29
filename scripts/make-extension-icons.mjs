// Draws the Lens icons: a gate arch with a lantern. Node built-ins only.
// Usage: node scripts/make-extension-icons.mjs   (writes extension/icons/icon-{16,32,48,128}.png)
// Also writes extension/icons-src.json, the text source the build turns back into PNGs
// (the repository is moved as text, so the PNGs and the zip are not tracked).
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SIZES = [16, 32, 48, 128];
const INK = [0x09, 0x0b, 0x14];
const BONE = [0xec, 0xe7, 0xdc];
const AMBER = [0xf5, 0xb9, 0x4a];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Colour of one point in unit space (0..1), 4x4 supersampled by the caller.
function sample(x, y) {
  // Rounded dark tile.
  const r = 0.18;
  const dx = Math.max(Math.abs(x - 0.5) - (0.5 - r), 0);
  const dy = Math.max(Math.abs(y - 0.5) - (0.5 - r), 0);
  if (dx * dx + dy * dy > r * r) return null;
  // Lantern: amber disc hanging under the arch.
  const lx = x - 0.5;
  const ly = y - 0.5;
  if (lx * lx + ly * ly < 0.075 * 0.075) return AMBER;
  // Gate: two posts and a round arch, stroke width 0.09.
  const w = 0.09;
  const left = 0.24;
  const right = 0.76;
  const top = 0.3;
  const base = 0.84;
  const inPost = y >= top && y <= base && ((x >= left && x <= left + w) || (x >= right - w && x <= right));
  const cx = 0.5;
  const rad = (right - left) / 2;
  const ax = x - cx;
  const ay = y - top;
  const d = Math.sqrt(ax * ax + ay * ay);
  const inArch = ay <= 0 && d <= rad && d >= rad - w;
  const inHang = x >= 0.49 && x <= 0.51 && y >= top - rad + w - 0.02 && y <= 0.42;
  if (inPost || inArch || inHang) return BONE;
  return INK;
}

export function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const n = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const c = sample((px + (sx + 0.5) / n) / size, (py + (sy + 0.5) / n) / size);
          if (!c) continue;
          r += c[0];
          g += c[1];
          b += c[2];
          a += 1;
        }
      }
      const o = (py * size + px) * 4;
      if (a > 0) {
        rgba[o] = Math.round(r / a);
        rgba[o + 1] = Math.round(g / a);
        rgba[o + 2] = Math.round(b / a);
        rgba[o + 3] = Math.round((a / (n * n)) * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

/** The four icons as base64 text, keyed by size. */
export function iconsSource() {
  return Object.fromEntries(SIZES.map((s) => [String(s), drawIcon(s).toString("base64")]));
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(here, "..", "extension");
  const dir = join(root, "icons");
  mkdirSync(dir, { recursive: true });
  for (const s of SIZES) writeFileSync(join(dir, `icon-${s}.png`), drawIcon(s));
  writeFileSync(join(root, "icons-src.json"), JSON.stringify(iconsSource(), null, 2) + "\n");
  console.log(`wrote ${SIZES.length} icons to extension/icons and extension/icons-src.json`);
}
