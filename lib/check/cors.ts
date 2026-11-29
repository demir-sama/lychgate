/** Cross-origin rules for POST /api/check. A courtesy for browsers, not authentication (design R2.7). */
export const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

/** The request's Origin when it has the shape of a Chrome extension origin, otherwise null. */
export function extensionOrigin(req: Request): string | null {
  const origin = req.headers.get("origin");
  return origin !== null && EXTENSION_ORIGIN.test(origin) ? origin : null;
}

/** Headers for every answer to an accepted origin. Never credentials, never a wildcard. */
export function corsHeaders(origin: string): Record<string, string> {
  return { "access-control-allow-origin": origin, vary: "Origin" };
}

export const PREFLIGHT_HEADERS: Readonly<Record<string, string>> = {
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "600",
};

/** 403 for any other origin, with no access-control header. */
export function refusal(): Response {
  return Response.json(
    { error: "Only the Lychgate Lens may call this route." },
    { status: 403, headers: { vary: "Origin", "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
}
