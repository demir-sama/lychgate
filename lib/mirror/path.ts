/** Reads /mirror/<timestamp>/<address> (R6.8). Pure; never throws. */
import { validateMirrorInput } from "./fetch";

const MAX_PATH = 4096;
// One literal prefix, 14 digits, a slash, then the rest taken as one run: no nested quantifiers.
const HEAD = /^\/mirror\/(\d{14})\/(.+)$/s;
const ENCODED = /^https?%3A/i;
const COLLAPSED = /^(https?):\/(?!\/)/i;

export type MirrorTarget = { timestamp: string; url: string };

/**
 * The address is one percent-encoded segment (what `mirrorPath` writes), or written out as is,
 * with a query string that belongs to it and possibly a scheme whose `//` a proxy collapsed to `/`.
 * Returns null when the result does not pass the input rules of R1.2.
 */
export function parseMirrorPath(pathname: string, search = ""): MirrorTarget | null {
  try {
    if (typeof pathname !== "string" || pathname.length > MAX_PATH) return null;
    const m = HEAD.exec(pathname);
    if (!m) return null;
    const timestamp = m[1];
    let rest = m[2];
    if (ENCODED.test(rest)) {
      rest = decodeURIComponent(rest);
    } else {
      rest = rest.replace(COLLAPSED, "$1://");
      if (typeof search === "string" && search !== "" && search !== "?") rest += search.startsWith("?") ? search : `?${search}`;
    }
    const v = validateMirrorInput(rest, timestamp);
    return v.ok ? { timestamp: v.timestamp, url: v.url } : null;
  } catch {
    return null;
  }
}
