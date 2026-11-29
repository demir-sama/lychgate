import { FAVICON_BASE64 } from "@/lib/favicon-data";

export const dynamic = "force-static";

const BYTES = Buffer.from(FAVICON_BASE64, "base64");

export async function GET(): Promise<Response> {
  return new Response(new Uint8Array(BYTES), {
    status: 200,
    headers: {
      "content-type": "image/x-icon",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
