import { runScan } from "@/lib/scan/engine";
import { ScanInputSchema } from "@/lib/scan/input";
import { createLimiter } from "@/lib/util/ratelimit-store";
import { isBrowserCrossOrigin } from "@/lib/util/sameorigin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const limiter = createLimiter({ bucket: "scan", limit: 6, windowMs: 10 * 60_000 });

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

export async function POST(req: Request) {
  // First, so a refused cross-site request spends no quota and its body is never read (R4.3).
  if (isBrowserCrossOrigin(req)) {
    return Response.json({ error: "Cross-origin requests are not accepted here." }, { status: 403 });
  }
  const rl = await limiter.check(clientIp(req));
  if (!rl.ok) {
    return Response.json({ error: `Too many scans. Try again in ${rl.retryAfterS}s.` }, { status: 429, headers: { "retry-after": String(rl.retryAfterS) } });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Send JSON." }, { status: 400 });
  }
  const parsed = ScanInputSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ") }, { status: 400 });
  }
  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const ev of runScan(parsed.data, { budgetMs: 270_000, signal: abort.signal })) {
          controller.enqueue(encoder.encode(JSON.stringify(ev) + "\n"));
        }
      } catch (err) {
        controller.enqueue(encoder.encode(JSON.stringify({ type: "error", message: (err as Error).message }) + "\n"));
      } finally {
        controller.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
