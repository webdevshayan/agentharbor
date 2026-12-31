import { beforeEach, describe, expect, it } from "vitest";
import { checkRateLimit, peekBucket, resetRateLimits } from "@/lib/ratelimit";

describe("rate limiter (in-memory token bucket, 5/min/agent)", () => {
  const key = "run:agent-1";
  const t0 = 1_700_000_000_000;

  beforeEach(() => {
    resetRateLimits();
  });

  it("allows 5 requests then blocks", () => {
    for (let i = 0; i < 5; i++) {
      const result = checkRateLimit(key, t0);
      expect(result.allowed).toBe(true);
    }
    const blocked = checkRateLimit(key, t0);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(12);
  });

  it("refills after the window passes", () => {
    for (let i = 0; i < 5; i++) checkRateLimit(key, t0);
    expect(checkRateLimit(key, t0).allowed).toBe(false);
    // 61s later the bucket has fully refilled (5 tokens capacity, 5/60s refill)
    const refilled = checkRateLimit(key, t0 + 61_000);
    expect(refilled.allowed).toBe(true);
    expect(refilled.tokensLeft).toBe(4);
  });

  it("partial refill after roughly half the window", () => {
    for (let i = 0; i < 5; i++) checkRateLimit(key, t0);
    // 13s elapsed -> ~1.08 tokens accrued -> one request allowed
    const after13s = checkRateLimit(key, t0 + 13_000);
    expect(after13s.allowed).toBe(true);
    expect(checkRateLimit(key, t0 + 13_000).allowed).toBe(false);
  });

  it("buckets are isolated per agent key", () => {
    expect(checkRateLimit("run:agent-1", t0).allowed).toBe(true);
    expect(checkRateLimit("run:agent-2", t0).allowed).toBe(true);
    for (let i = 0; i < 4; i++) checkRateLimit("run:agent-1", t0);
    expect(checkRateLimit("run:agent-1", t0).allowed).toBe(false);
    expect(checkRateLimit("run:agent-2", t0).allowed).toBe(true);
    expect(peekBucket("run:agent-2")?.tokens).toBeCloseTo(3, 5);
  });
});
