export type CacheEntry = { result: any; at: number };
export type Cache = Record<string, CacheEntry>;
export function planRequest(
  urls: string[],
  cache: Cache,
  now: number,
): { hits: { url: string; result: any }[]; misses: string[] };
export function mergeCache(cache: Cache, results: { url: string; [key: string]: any }[], now: number, max?: number): Cache;
