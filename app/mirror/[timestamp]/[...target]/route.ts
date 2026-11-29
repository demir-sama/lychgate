import { buildMirror } from "@/lib/mirror/build";
import { MIRROR_BUDGET_MS, PAGE_HEADERS, clientIp, mirrorLimiter, statusOf } from "@/lib/mirror/http";
import { parseMirrorPath } from "@/lib/mirror/path";
import { renderNoticePage } from "@/lib/mirror/render";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

const TITLE = "No readable copy";
const OK_CACHE = "public, max-age=300, s-maxage=3600";

function notice(status: number, message: string, snapshotUrl: string | undefined, head: boolean, extra: Record<string, string> = {}) {
  const html = renderNoticePage({ title: TITLE, message, snapshotUrl });
  return new Response(head ? null : html, { status, headers: { ...PAGE_HEADERS, "cache-control": "no-store", ...extra } });
}

/**
 * A shareable readable copy. The address comes from the request URL (not `params`), because a
 * percent-encoded slash inside one segment is not reliable across Next versions (design D5).
 * No same-origin check: a shared link is opened by navigation from anywhere (R6.9).
 */
async function serve(req: Request, head: boolean): Promise<Response> {
  const url = new URL(req.url);
  const target = parseMirrorPath(url.pathname, url.search);
  if (!target) return notice(400, "That address or snapshot date is not one Lychgate can rebuild.", undefined, head);

  const rl = await mirrorLimiter.check(clientIp(req));
  if (!rl.ok) return notice(429, `Too many copies. Try again in ${rl.retryAfterS}s.`, undefined, head, { "retry-after": String(rl.retryAfterS) });

  try {
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(MIRROR_BUDGET_MS)]);
    const r = await buildMirror(target.url, target.timestamp, { signal });
    if (!r.ok) return notice(statusOf(r.reason), r.message, r.snapshotUrl, head);
    return new Response(head ? null : r.html, { status: 200, headers: { ...PAGE_HEADERS, "cache-control": OK_CACHE } });
  } catch {
    return notice(500, "Couldn't rebuild that page. Try again.", undefined, head);
  }
}

export async function GET(req: Request, _ctx?: unknown) {
  return serve(req, false);
}

export async function HEAD(req: Request, _ctx?: unknown) {
  return serve(req, true);
}
