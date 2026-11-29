import { beforeEach, describe, expect, it } from "vitest";
import { checkRateLimit, enforceRateLimit, resetRateLimits } from "./rate-limit";

/**
 * Fixed-window limiter semantics (Phase 9): the first `limit` calls in
 * a window pass, the next one is blocked with a sane Retry-After, and
 * a fresh window resets the count. Time is injected — no fake timers.
 */

const T0 = 1_700_000_000_000;
const WINDOW = 60_000;

beforeEach(() => resetRateLimits());

describe("checkRateLimit", () => {
  it("allows up to the limit and reports the remaining quota", () => {
    expect(checkRateLimit("k", 3, WINDOW, T0)).toEqual({ allowed: true, remaining: 2, retryAfterSeconds: 0 });
    expect(checkRateLimit("k", 3, WINDOW, T0 + 1)).toEqual({ allowed: true, remaining: 1, retryAfterSeconds: 0 });
    expect(checkRateLimit("k", 3, WINDOW, T0 + 2)).toEqual({ allowed: true, remaining: 0, retryAfterSeconds: 0 });
  });

  it("blocks the call past the limit with a Retry-After inside the window", () => {
    checkRateLimit("k", 2, WINDOW, T0);
    checkRateLimit("k", 2, WINDOW, T0);
    const verdict = checkRateLimit("k", 2, WINDOW, T0 + 30_000);
    expect(verdict.allowed).toBe(false);
    expect(verdict.remaining).toBe(0);
    expect(verdict.retryAfterSeconds).toBe(30);
  });

  it("opens a fresh window once the old one expires", () => {
    checkRateLimit("k", 1, WINDOW, T0);
    expect(checkRateLimit("k", 1, WINDOW, T0 + WINDOW - 1).allowed).toBe(false);
    expect(checkRateLimit("k", 1, WINDOW, T0 + WINDOW).allowed).toBe(true);
  });

  it("tracks keys independently", () => {
    checkRateLimit("user:a", 1, WINDOW, T0);
    expect(checkRateLimit("user:a", 1, WINDOW, T0).allowed).toBe(false);
    expect(checkRateLimit("user:b", 1, WINDOW, T0).allowed).toBe(true);
    expect(checkRateLimit("topup:user:a", 1, WINDOW, T0).allowed).toBe(true);
  });

  it("a blocked call does not consume quota from the next window", () => {
    checkRateLimit("k", 1, WINDOW, T0);
    checkRateLimit("k", 1, WINDOW, T0 + 1_000); // blocked
    checkRateLimit("k", 1, WINDOW, T0 + 2_000); // blocked
    expect(checkRateLimit("k", 1, WINDOW, T0 + WINDOW).allowed).toBe(true);
    expect(checkRateLimit("k", 1, WINDOW, T0 + WINDOW + 1).allowed).toBe(false);
  });
});

describe("enforceRateLimit", () => {
  it("returns null while the caller is within the limit", () => {
    expect(enforceRateLimit("route:user", 2, WINDOW)).toBeNull();
    expect(enforceRateLimit("route:user", 2, WINDOW)).toBeNull();
  });

  it("returns a 429 with the generic error shape once over the limit", async () => {
    enforceRateLimit("route:user", 1, WINDOW);
    const response = enforceRateLimit("route:user", 1, WINDOW);
    expect(response).not.toBeNull();
    expect(response!.status).toBe(429);
    expect(response!.headers.get("Retry-After")).toBeTruthy();
    await expect(response!.json()).resolves.toEqual({ error: "rate_limited" });
  });
});
