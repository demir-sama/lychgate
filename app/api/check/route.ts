import { z } from "zod";
import { checkUrls } from "@/lib/check/check";
import { corsHeaders, extensionOrigin, PREFLIGHT_HEADERS, refusal } from "@/lib/check/cors";
import { isHttpUrl } from "@/lib/util/url";
import { createLimiter } from "@/lib/util/ratelimit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 262_144;
const BUDGET_MS = 50_000;
// Its own bucket: one request is a whole page of links from the Lens (extension R1.4).
const limiter = createLimiter({ bucket: "check", limit: 3, windowMs: 10 * 60_000 });
const base = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

const CheckInputSchema = z.strictObject({
  urls: z.array(z.string().max(2048, "too long").refine(isHttpUrl, "not an http(s) URL")).min(1, "send at least one").max(100, "at most 100"),
});

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

/** Read at most MAX_BODY_BYTES; null when the body is larger. Content-Length is only a fast path. */
async function readCapped(req: Request): Promise<string | null> {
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

export async function OPTIONS(req: Request) {
  const origin = extensionOrigin(req);
  if (!origin) return refusal();
  return new Response(null, { status: 204, headers: { ...corsHeaders(origin), ...PREFLIGHT_HEADERS } });
}

/** Classify the links the Lens sends. Addresses are never stored or logged. */
export async function POST(req: Request) {
  const origin = extensionOrigin(req);
  if (!origin) return refusal();
  const h = { ...corsHeaders(origin), ...base };
  const fail = (status: number, error: string, extra: Record<string, string> = {}) => Response.json({ error }, { status, headers: { ...h, ...extra } });
  try {
    const rl = await limiter.check(clientIp(req));
    if (!rl.ok) return fail(429, `Too many checks. Try again in ${rl.retryAfterS}s.`, { "retry-after": String(Math.max(1, rl.retryAfterS)) });

    let text: string | null;
    try {
      text = await readCapped(req);
    } catch {
      return fail(400, "Send JSON.");
    }
    if (text === null) return fail(413, "That request is too large (256 KB at most).");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return fail(400, "Send JSON.");
    }
    const parsed = CheckInputSchema.safeParse(body);
    if (!parsed.success) {
      // Field names and fixed messages only; submitted values are never repeated.
      const msg = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.code === "unrecognized_keys" ? "unknown key" : i.message}`).join("; ");
      return fail(400, msg.slice(0, 300));
    }
    const results = await checkUrls(parsed.data.urls, { signal: req.signal, budgetMs: BUDGET_MS });
    return Response.json({ results }, { headers: h });
  } catch {
    return fail(500, "Couldn't check those links. Try again.");
  }
}
