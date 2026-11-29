import { NextResponse } from "next/server";

/**
 * Fixed-window rate limiter for sensitive API endpoints (Phase 9).
 *
 * The OTP flow has its own stricter, store-backed limiter in auth.ts
 * (it must survive restarts to be meaningful). This module covers the
 * money-moving endpoints — payment initiation, credit submission,
 * wallet operations — where the goal is to blunt scripted abuse and
 * accidental retry storms, not to be a billing-grade quota system.
 *
 * Honest limitation: the counters live in process memory. On
 * serverless each instance keeps its own buckets, so the effective
 * limit is (limit × live instances) and counters reset on cold start.
 * That makes this a best-effort brake, not a guarantee — a production
 * deployment that needs hard limits should back the same interface
 * with a shared store (Redis / Upstash / a Postgres table). The call
 * sites would not change.
 */

interface Bucket {
  count: number;
  windowStart: number;
}

const buckets = new Map<string, Bucket>();

// Opportunistic cleanup so a long-lived process does not accumulate
// one entry per user forever: when the map grows past this size, one
// pass drops every expired bucket.
const SWEEP_THRESHOLD = 10_000;

export interface RateLimitVerdict {
  allowed: boolean;
  /** Requests left in the current window (0 when blocked). */
  remaining: number;
  /** Seconds until the current window resets (0 when allowed). */
  retryAfterSeconds: number;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitVerdict {
  if (buckets.size > SWEEP_THRESHOLD) {
    for (const [k, b] of buckets) {
      if (now - b.windowStart >= windowMs) buckets.delete(k);
    }
  }
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.windowStart >= windowMs) {
    buckets.set(key, { count: 1, windowStart: now });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }
  if (bucket.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.windowStart + windowMs - now) / 1000)),
    };
  }
  bucket.count += 1;
  return { allowed: true, remaining: limit - bucket.count, retryAfterSeconds: 0 };
}

/**
 * Route helper: returns a 429 response when the caller is over the
 * limit for `key`, or null when the request may proceed. The body
 * matches the API's generic error shape ({ error: "rate_limited" }),
 * the same code the OTP endpoint already returns.
 */
export function enforceRateLimit(key: string, limit: number, windowMs: number): NextResponse | null {
  const verdict = checkRateLimit(key, limit, windowMs);
  if (verdict.allowed) return null;
  return NextResponse.json(
    { error: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(verdict.retryAfterSeconds) } },
  );
}

/** Test hook: forget every bucket. */
export function resetRateLimits(): void {
  buckets.clear();
}
