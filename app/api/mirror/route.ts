import { z } from "zod";
import { buildMirror } from "@/lib/mirror/build";
import { API_HEADERS, MIRROR_BUDGET_MS, clientIp, mirrorLimiter, readCapped, statusOf } from "@/lib/mirror/http";
import { validateMirrorInput } from "@/lib/mirror/fetch";
import { mirrorPath, servedNote, snapshotDate } from "@/lib/mirror/render";
import { isSameOrigin } from "@/lib/util/sameorigin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

// The shape only; the address and date rules of R1.2 are applied by the builder.
const MirrorInputSchema = z.strictObject({ url: z.string().min(1).max(2048), timestamp: z.string().regex(/^\d{14}$/) });

const fail = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...API_HEADERS, ...extra } });

/** Rebuild one Wayback snapshot as a readable copy. Nothing is stored or logged. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return fail(403, "Same-origin requests only.");
  const rl = await mirrorLimiter.check(clientIp(req));
  if (!rl.ok) return fail(429, `Too many copies. Try again in ${rl.retryAfterS}s.`, { "retry-after": String(rl.retryAfterS) });

  let text: string | null;
  try {
    text = await readCapped(req);
  } catch {
    return fail(400, "Send JSON.");
  }
  if (text === null) return fail(413, "That request is too large (4 KB at most).");

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(400, "Send JSON.");
  }
  const parsed = MirrorInputSchema.safeParse(body);
  if (!parsed.success) {
    // Field names only; the submitted values are never repeated.
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "input")).filter((f) => /^[a-z]{1,20}$/.test(f)))];
    return fail(400, `Send { url, timestamp } with a 14-digit timestamp. Check: ${fields.join(", ") || "input"}.`);
  }

  const valid = validateMirrorInput(parsed.data.url, parsed.data.timestamp);
  if (!valid.ok) return fail(400, "That address or snapshot date is not one Lychgate can rebuild.");

  try {
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(MIRROR_BUDGET_MS)]);
    const r = await buildMirror(valid.url, valid.timestamp, { signal });
    if (!r.ok) {
      return Response.json({ ok: false, reason: r.reason, message: r.message, snapshotUrl: r.snapshotUrl }, { status: statusOf(r.reason), headers: API_HEADERS });
    }
    const m = r.mirror;
    return Response.json(
      {
        ok: true,
        title: m.title,
        words: m.words,
        truncated: m.truncated,
        snapshotUrl: m.snapshotUrl,
        snapshotDate: snapshotDate(m.snapshotTimestamp),
        ...(m.requestedTimestamp ? { served: "nearest", requestedDate: snapshotDate(m.requestedTimestamp), servedNote: servedNote(m.requestedTimestamp, m.snapshotTimestamp) } : {}),
        original: m.original,
        path: mirrorPath(m.snapshotTimestamp, m.original),
        html: r.html,
        markdown: r.markdown,
      },
      { headers: API_HEADERS },
    );
  } catch {
    return fail(500, "Couldn't rebuild that page. Try again.");
  }
}
