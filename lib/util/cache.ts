type Entry<V> = { value: V; expiresAt: number };

/**
 * In-memory cache with a time to live and a size bound (one per serverless instance).
 * Entries leave in least-recently-used order. It often stores promises, so concurrent
 * callers of `wrap` share one request.
 */
export class TtlCache<V> {
  /** Test helpers elsewhere (lib/archive/wayback.ts) reach this field by name to clear it, so the name stays `map`. */
  private readonly map = new Map<string, Entry<V>>();

  constructor(
    private readonly ttlMs: number,
    private readonly max = 2000,
  ) {}

  get size(): number {
    return this.map.size;
  }

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt < Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    // Re-insert so the Map's order is least recently used first.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    if (this.map.size >= this.max) {
      const first = this.map.keys().next();
      if (!first.done) this.map.delete(first.value);
    }
    this.map.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  /** Return the cached value, or make, store and return one. A rejected promise is dropped so the next call retries. */
  wrap(key: string, make: () => V): V {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const value = make();
    this.set(key, value);
    if (value instanceof Promise) value.catch(() => this.delete(key));
    return value;
  }
}
