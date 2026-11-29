import { readFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RateLimiter } from "@/lib/util/ratelimit";
import { createLimiter, limiterKey, secretFrom, type LimiterOptions, type Sql } from "@/lib/util/ratelimit-store";

const SECRET = "s".repeat(32);

/** A fake tagged-template `sql` that mimics the upsert and records every call. */
function fakeSql() {
  const table = new Map<string, number>();
  const calls: { text: string; values: unknown[] }[] = [];
  const sql: Sql = async (strings, ...values) => {
    const text = strings.join("?");
    calls.push({ text, values });
    if (/INSERT INTO rate_limits/i.test(text)) {
      const k = `${values[0]}|${values[1]}`;
      const hits = (table.get(k) ?? 0) + 1;
      table.set(k, hits);
      return [{ hits }];
    }
    return [];
  };
  return { sql, calls, table };
}

const ipArb = fc.oneof(fc.ipV4(), fc.ipV6(), fc.string({ minLength: 1, maxLength: 20 }));

function make(over: Partial<Omit<LimiterOptions, "sql">> & { sql: Sql }) {
  const { sql, ...rest } = over;
  return createLimiter({
    bucket: "scan",
    limit: 3,
    windowMs: 60_000,
    sql: () => sql,
    secret: () => SECRET,
    random: () => 0.99,
    ...rest,
  });
}

afterEach(() => vi.useRealTimers());

describe("limiterKey and secretFrom", () => {
  it("is 64 lowercase hex, differs per bucket, never holds the IP", () => {
    fc.assert(
      fc.property(ipArb, (ip) => {
        const a = limiterKey(SECRET, "scan", ip);
        const b = limiterKey(SECRET, "fix", ip);
        expect(a).toMatch(/^[0-9a-f]{64}$/);
        expect(a).not.toBe(b);
        if (ip.length > 3) expect(a).not.toContain(ip);
      }),
    );
  });
  it("uses RATE_LIMIT_SECRET when 16+ characters, else derives from DATABASE_URL, else null", () => {
    expect(secretFrom({ RATE_LIMIT_SECRET: "x".repeat(16), DATABASE_URL: "postgres://a" })).toBe("x".repeat(16));
    const derived = secretFrom({ RATE_LIMIT_SECRET: "short", DATABASE_URL: "postgres://a" });
    expect(derived).toMatch(/^[0-9a-f]{64}$/);
    expect(derived).not.toContain("postgres");
    expect(secretFrom({ DATABASE_URL: "postgres://a" })).toBe(derived);
    expect(secretFrom({ DATABASE_URL: "postgres://b" })).not.toBe(derived);
    expect(secretFrom({})).toBeNull();
  });
});

describe("shared limiter", () => {
  it("never allows more than `limit` per key per window; a new window resets", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 8 }), fc.integer({ min: 1000, max: 600_000 }), fc.integer({ min: 1, max: 30 }), ipArb, async (limit, windowMs, n, ip) => {
        const { sql } = fakeSql();
        const l = make({ sql, limit, windowMs });
        const t0 = Math.floor(1_700_000_000_000 / windowMs) * windowMs;
        let allowed = 0;
        for (let i = 0; i < n; i++) if ((await l.check(ip, t0 + (i % windowMs))).ok) allowed++;
        expect(allowed).toBe(Math.min(n, limit));
        expect((await l.check(ip, t0 + windowMs)).ok).toBe(true);
      }),
      { numRuns: 40 },
    );
  });

  it("refuses with retryAfterS of at least 1 and at most the window", async () => {
    const { sql } = fakeSql();
    const l = make({ sql, limit: 1, windowMs: 60_000 });
    const t0 = 120_000;
    await l.check("1.2.3.4", t0);
    const v = await l.check("1.2.3.4", t0 + 59_999);
    expect(v).toEqual({ ok: false, retryAfterS: 1 });
    const w = await l.check("1.2.3.4", t0 + 1);
    expect(w.retryAfterS).toBe(60);
  });

  it("keeps IPs apart and sends no IP in any parameter", async () => {
    await fc.assert(
      fc.asyncProperty(ipArb, ipArb, async (a, b) => {
        fc.pre(a !== b);
        const { sql, calls } = fakeSql();
        const l = make({ sql, limit: 1 });
        expect((await l.check(a, 5)).ok).toBe(true);
        expect((await l.check(b, 5)).ok).toBe(true);
        for (const c of calls) for (const v of c.values) for (const ip of [a, b]) if (ip.length > 3) expect(String(v)).not.toContain(ip);
      }),
      { numRuns: 40 },
    );
  });

  it("gives one IP different keys in different buckets", async () => {
    const { sql, calls } = fakeSql();
    await make({ sql, bucket: "scan" }).check("9.9.9.9", 1);
    await make({ sql, bucket: "fix" }).check("9.9.9.9", 1);
    expect(calls[0].values[0]).not.toBe(calls[1].values[0]);
  });

  it("uses one upsert statement with the window start as the second parameter", async () => {
    const { sql, calls } = fakeSql();
    await make({ sql, windowMs: 1000 }).check("1.1.1.1", 5500);
    expect(calls[0].text).toMatch(/ON CONFLICT \(key, window_start\) DO UPDATE SET hits = rate_limits\.hits \+ 1\s+RETURNING hits/);
    expect(calls[0].values[1]).toBe(new Date(5000).toISOString());
    expect(calls[0].values).toHaveLength(2);
  });
});

describe("cleanup", () => {
  it("runs only when random() is under 1/20", async () => {
    for (const [r, expected] of [[0.049, 1], [0.05, 0], [0.9, 0]] as const) {
      const { sql, calls } = fakeSql();
      await make({ sql, random: () => r }).check("1.1.1.1", 1);
      expect(calls.filter((c) => /DELETE FROM rate_limits/i.test(c.text))).toHaveLength(expected);
    }
  });
  it("a failing delete does not change the verdict", async () => {
    const f = fakeSql();
    const sql: Sql = async (s, ...v) => {
      if (/DELETE/i.test(s.join("?"))) throw new Error("boom");
      return f.sql(s, ...v);
    };
    const l = make({ sql, random: () => 0, limit: 1 });
    expect((await l.check("1.1.1.1", 1)).ok).toBe(true);
    expect((await l.check("1.1.1.1", 2)).ok).toBe(false);
  });
});

describe("fail open", () => {
  it("falls back to memory with no sql (no DATABASE_URL)", async () => {
    const memory = new RateLimiter(2, 60_000);
    const l = createLimiter({ bucket: "scan", limit: 2, windowMs: 60_000, sql: () => null, memory });
    expect((await l.check("1.1.1.1", 1)).ok).toBe(true);
    expect((await l.check("1.1.1.1", 2)).ok).toBe(true);
    expect((await l.check("1.1.1.1", 3)).ok).toBe(false);
  });
  it("falls back to memory with no secret", async () => {
    const { sql, calls } = fakeSql();
    const l = make({ sql, secret: () => null, limit: 1 });
    expect((await l.check("1.1.1.1", 1)).ok).toBe(true);
    expect((await l.check("1.1.1.1", 2)).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it("falls back on a throw, never rejects, never logs the IP or the secret", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const sql: Sql = async () => {
      throw new Error("relation rate_limits does not exist");
    };
    const l = make({ sql, limit: 1 });
    expect((await l.check("7.7.7.7", 1)).ok).toBe(true);
    expect((await l.check("7.7.7.7", 2)).ok).toBe(false);
    for (const s of spies) {
      expect(s).not.toHaveBeenCalled();
      s.mockRestore();
    }
  });
  it("falls back on a timeout", async () => {
    vi.useFakeTimers();
    const sql: Sql = () => new Promise(() => {});
    const l = make({ sql, limit: 1, timeoutMs: 2000 });
    const p = l.check("1.1.1.1", 1);
    await vi.advanceTimersByTimeAsync(2001);
    expect((await p).ok).toBe(true);
    const q = l.check("1.1.1.1", 2);
    await vi.advanceTimersByTimeAsync(2001);
    expect((await q).ok).toBe(false);
  });
  it("calls sql once per check on the fail-open path", async () => {
    let n = 0;
    const sql: Sql = async () => {
      n++;
      throw new Error("x");
    };
    await make({ sql, random: () => 0.99 }).check("1.1.1.1", 1);
    expect(n).toBe(1);
  });
});

describe("sql file", () => {
  it("creates the rate_limits table with the documented columns", () => {
    const text = readFileSync("lib/util/ratelimit.sql", "utf8");
    expect(text).toMatch(/CREATE TABLE IF NOT EXISTS rate_limits/);
    expect(text).toMatch(/key text NOT NULL/);
    expect(text).toMatch(/window_start timestamptz NOT NULL/);
    expect(text).toMatch(/hits int NOT NULL/);
    expect(text).toMatch(/PRIMARY KEY \(key, window_start\)/);
  });
  it("the README carries the same SQL", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(readme).toMatch(/CREATE TABLE IF NOT EXISTS rate_limits/);
    expect(readme).toMatch(/RATE_LIMIT_SECRET/);
  });
});
