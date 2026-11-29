import { createHmac } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { RateLimiter } from "./ratelimit";

export type Verdict = { ok: boolean; retryAfterS: number };
export type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>;

const CLEANUP_ODDS = 1 / 20;
const DEFAULT_TIMEOUT_MS = 2000;

/** Lowercase hex HMAC-SHA256(secret, bucket:ip). The raw IP never reaches the database. */
export function limiterKey(secret: string, bucket: string, ip: string): string {
  return createHmac("sha256", secret).update(`${bucket}:${ip}`).digest("hex");
}

/** RATE_LIMIT_SECRET (16+ characters), else derived from DATABASE_URL, else null (no shared store). */
export function secretFrom(env: { RATE_LIMIT_SECRET?: string; DATABASE_URL?: string }): string | null {
  if (env.RATE_LIMIT_SECRET && env.RATE_LIMIT_SECRET.length >= 16) return env.RATE_LIMIT_SECRET;
  if (env.DATABASE_URL) return createHmac("sha256", env.DATABASE_URL).update("lychgate-ratelimit-v1").digest("hex");
  return null;
}

function defaultSql(): Sql | null {
  const url = process.env.DATABASE_URL;
  return url ? (neon(url) as unknown as Sql) : null;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

export interface LimiterOptions {
  bucket: string;
  limit: number;
  windowMs: number;
  memory?: RateLimiter;
  sql?: () => Sql | null;
  secret?: () => string | null;
  random?: () => number;
  timeoutMs?: number;
}

/**
 * Fixed-window limiter shared across serverless instances through one Neon upsert.
 * It fails open: with no DATABASE_URL, a missing table, an error or a timeout, the in-memory
 * limiter decides, so a database outage never blocks a scan. Nothing about a failure is logged.
 */
export function createLimiter(o: LimiterOptions): { check(ip: string, now?: number): Promise<Verdict> } {
  const memory = o.memory ?? new RateLimiter(o.limit, o.windowMs);
  const getSql = o.sql ?? defaultSql;
  const getSecret = o.secret ?? (() => secretFrom({ RATE_LIMIT_SECRET: process.env.RATE_LIMIT_SECRET, DATABASE_URL: process.env.DATABASE_URL }));
  const random = o.random ?? Math.random;
  const timeoutMs = o.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async check(ip, now = Date.now()) {
      try {
        const sql = getSql();
        const secret = getSecret();
        if (!sql || !secret) return memory.check(ip, now);
        const start = Math.floor(now / o.windowMs) * o.windowMs;
        const key = limiterKey(secret, o.bucket, ip);
        const windowStart = new Date(start).toISOString();
        const rows = (await withTimeout(
          sql`INSERT INTO rate_limits (key, window_start, hits)
            VALUES (${key}, ${windowStart}, 1)
            ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_limits.hits + 1
            RETURNING hits`,
          timeoutMs,
        )) as Array<{ hits: number | string }>;
        const hits = Number(rows[0]?.hits);
        if (!Number.isFinite(hits)) return memory.check(ip, now);
        if (random() < CLEANUP_ODDS) {
          try {
            // Awaited: a serverless function may freeze after the response. Failure is ignored.
            await withTimeout(sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 hour'`, timeoutMs);
          } catch {
            /* ignore */
          }
        }
        if (hits <= o.limit) return { ok: true, retryAfterS: 0 };
        return { ok: false, retryAfterS: Math.max(1, Math.ceil((start + o.windowMs - now) / 1000)) };
      } catch {
        return memory.check(ip, now);
      }
    },
  };
}
