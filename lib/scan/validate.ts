export type SiteCheck = { ok: true; url: string } | { ok: false; message: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:(?:\/|(?!\d))/i;

/**
 * Shape check for the Website field. It never throws and does not judge private
 * addresses: the server guard in lib/net/ owns that (one copy of the IP rules).
 */
export function validateSiteInput(input: string): SiteCheck {
  const s = typeof input === "string" ? input.trim() : "";
  if (!s) return { ok: false, message: "Enter a website address, like https://example.com/page." };
  if (/\s/.test(s)) return { ok: false, message: "Remove the spaces from the address." };
  const hasScheme = SCHEME.test(s);
  if (hasScheme && !/^https?:\/\//i.test(s)) {
    return { ok: false, message: /^https?:/i.test(s) ? "That address has no website name in it." : "Use an http or https address." };
  }
  try {
    const u = new URL(hasScheme ? s : `https://${s}`);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname) {
      return { ok: false, message: "That address has no website name in it." };
    }
    return { ok: true, url: u.href };
  } catch {
    return { ok: false, message: "That address has no website name in it." };
  }
}
