type Window = { count: number; resetAt: number };

/** Above this many tracked keys, expired windows are swept on the next check. */
const SWEEP_ABOVE = 5000;

/** Fixed-window limiter, one per key (per serverless instance, best effort). */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
  ) {}

  check(key: string, now = Date.now()): { ok: boolean; retryAfterS: number } {
    if (this.windows.size > SWEEP_ABOVE) {
      for (const [k, w] of this.windows) if (w.resetAt < now) this.windows.delete(k);
    }
    const current = this.windows.get(key);
    if (current === undefined || current.resetAt < now) {
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return { ok: true, retryAfterS: 0 };
    }
    if (current.count >= this.limit) {
      return { ok: false, retryAfterS: Math.ceil((current.resetAt - now) / 1000) };
    }
    current.count++;
    return { ok: true, retryAfterS: 0 };
  }
}
