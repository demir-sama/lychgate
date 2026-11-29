export function canonicalKey(raw: unknown): string | null;
export function filterLinks(
  hrefs: string[],
  pageUrl: string,
): { urls: string[]; total: number; skipped: Record<string, number> };
export function buildRequestBody(urls: string[]): string;
