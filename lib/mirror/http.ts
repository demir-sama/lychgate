/** What the two mirror routes share: the limiter bucket, the status table, the security headers (R6.2, R6.5, R6.10). */
import { createLimiter } from "@/lib/util/ratelimit-store";

// One bucket for POST and GET: 10 per 10 minutes per IP, keyed by IP only.
export const mirrorLimiter = createLimiter({ bucket: "mirror", limit: 10, windowMs: 10 * 60_000 });

export const MIRROR_BUDGET_MS = 8_000;
export const MAX_BODY_BYTES = 4_096;

export const STATUS: Record<string, number> = {
  invalid: 400,
  "no-snapshot": 404,
  "not-html": 422,
  empty: 422,
  "redirect-stub": 422,
  "login-wall": 422,
  refused: 502,
  unavailable: 502,
  "archive-busy": 503,
  timeout: 504,
};

export const statusOf = (reason: string): number => STATUS[reason] ?? 502;

export const API_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

export const PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src https://web.archive.org data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Headers of the standalone page, on success and on failure; the caller adds cache-control. */
export const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": PAGE_CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "x-robots-tag": "noindex, nofollow",
};

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

/** Reads at most MAX_BODY_BYTES; null when the body is larger. Content-Length is only a fast path. */
export async function readCapped(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
