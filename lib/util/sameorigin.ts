/**
 * True when a browser made this request from our own origin. A present `Origin` must match the
 * request URL's origin (`"null"` and other origins fail). Without `Origin` (some same-origin
 * requests omit it) the browser's `Sec-Fetch-Site: same-origin` must say so. Scripts and curl that
 * send neither are refused: these endpoints are for the page, not a public API.
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).origin === new URL(req.url).origin;
    } catch {
      return false;
    }
  }
  return req.headers.get("sec-fetch-site") === "same-origin";
}

/**
 * True when a browser says this request came from another origin. A present `Origin` must match
 * the request URL's origin (`"null"`, garbage and the empty string count as foreign), and a present
 * `Sec-Fetch-Site` must be `same-origin` or `none` (an address typed by a person). A request with
 * neither header is a script or curl and is not refused here; the shared limiter holds those.
 */
export function isBrowserCrossOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin !== null) {
    try {
      if (new URL(origin).origin !== new URL(req.url).origin) return true;
    } catch {
      return true;
    }
  }
  const site = req.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}
