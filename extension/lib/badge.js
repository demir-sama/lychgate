// What a mark in the page looks like, as data (R6.1, R6.8). Pure; the DOM work is in content.js.

export const MIN_TARGET_PX = 24;

// Dark badge with a light inner ring and a dark outer ring, so the edge shows on white and on black pages.
export const PALETTE = {
  background: "#090b14",
  text: "#ece7dc",
  ringInner: "#ece7dc",
  ringOuter: "#090b14",
  focus: "#f5b94a",
};

const TABLE = {
  tombstone: { label: "Tombstone", glyph: "✝" },
  ghost: { label: "Ghost", glyph: "◌" },
  zombie: { label: "Zombie", glyph: "☣" },
  drifted: { label: "Drifted", glyph: "≈" },
  living: { label: "Living", glyph: "●" },
};

const SNAPSHOT = /^https:\/\/web\.archive\.org\/web\/\d{4,14}[a-z_]*\/https?:\/\//;
const UNSAFE = /[\s\u0000-\u001f\u007f]/;
const MAX_HREF = 4096;
const TIP_MAX = 300;

/**
 * Returns the address only when it is a Wayback replay link.
 * @param {{ url?: unknown } | null | undefined} snapshot
 * @returns {string | null}
 */
export function snapshotHrefOf(snapshot) {
  try {
    if (!snapshot || typeof snapshot !== "object") return null;
    const url = /** @type {{ url?: unknown }} */ (snapshot).url;
    if (typeof url !== "string" || url.length > MAX_HREF || UNSAFE.test(url)) return null;
    if (!SNAPSHOT.test(url)) return null;
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "web.archive.org") return null;
    return url;
  } catch {
    return null;
  }
}

/** @param {unknown} s */
function cut(s) {
  if (typeof s !== "string") return "";
  if (s.length <= TIP_MAX) return s;
  let head = s.slice(0, TIP_MAX - 1);
  const last = head.charCodeAt(head.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1);
  return head + "…";
}

/**
 * @param {any} result
 * @param {{ showLiving?: boolean }} [opts]
 * @returns {{ cls: string, label: string, glyph: string, aria: string, tip: string, snapshotHref: string | null } | null}
 */
export function badgeModel(result, opts = {}) {
  try {
    if (!result || typeof result !== "object") return null;
    const cls = result.cls;
    if (typeof cls !== "string" || !Object.prototype.hasOwnProperty.call(TABLE, cls)) return null;
    if (cls === "living" && !opts.showLiving) return null;
    const { label, glyph } = TABLE[/** @type {keyof typeof TABLE} */ (cls)];
    const tip = cut(result.reason);
    return {
      cls,
      label,
      glyph,
      aria: `${label}: ${tip}`,
      tip,
      snapshotHref: snapshotHrefOf(result.snapshot),
    };
  } catch {
    return null;
  }
}
