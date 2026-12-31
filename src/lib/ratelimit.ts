/**
 * In-memory token bucket rate limiter — 5 requests / minute / agent.
 *
 * HONEST LIMITATION: state lives in this process's memory. On serverless
 * each warm instance has its own bucket, so the limit is per-instance,
 * not global. Documented in the README.
 */

export const RUN_RATE_LIMIT_CAPACITY = 5;
export const RUN_RATE_LIMIT_REFILL_PER_SEC = 5 / 60; // tokens per second

export interface Bucket {
  tokens: number;
  lastRefillMs: number;
}

const buckets = new Map<string, Bucket>();

export interface RateLimitResult {
  allowed: boolean;
  tokensLeft: number;
  retryAfterSec: number;
}

export function checkRateLimit(key: string, now: number = Date.now()): RateLimitResult {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { tokens: RUN_RATE_LIMIT_CAPACITY, lastRefillMs: now };
  }
  const elapsedSec = Math.max(0, (now - bucket.lastRefillMs) / 1000);
  bucket.tokens = Math.min(
    RUN_RATE_LIMIT_CAPACITY,
    bucket.tokens + elapsedSec * RUN_RATE_LIMIT_REFILL_PER_SEC,
  );
  bucket.lastRefillMs = now;

  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    buckets.set(key, bucket);
    return { allowed: true, tokensLeft: Math.floor(bucket.tokens), retryAfterSec: 0 };
  }
  buckets.set(key, bucket);
  const retryAfterSec = Math.ceil((1 - bucket.tokens) / RUN_RATE_LIMIT_REFILL_PER_SEC);
  return { allowed: false, tokensLeft: 0, retryAfterSec };
}

export function resetRateLimits(): void {
  buckets.clear();
}

/** Test/inspection hook: read the raw bucket for a key. */
export function peekBucket(key: string): Bucket | undefined {
  return buckets.get(key);
}
