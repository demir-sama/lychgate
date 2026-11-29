// The one place that names this project's own public address.
const DEFAULT_SITE_URL = "https://lychgate-taupe.vercel.app";

/** An http(s) URL without a trailing slash, or the default. Never throws. */
export function pickSiteUrl(value: string | undefined): string {
  try {
    const raw = (value ?? "").trim();
    if (!raw) return DEFAULT_SITE_URL;
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return DEFAULT_SITE_URL;
    return u.origin + (u.pathname === "/" ? "" : u.pathname.replace(/\/+$/, ""));
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export const SITE_URL = pickSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
