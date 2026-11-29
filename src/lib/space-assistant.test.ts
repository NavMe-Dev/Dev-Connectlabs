import { describe, expect, it } from "vitest";
import { FixedWindowRateLimiter } from "../../supabase/functions/_shared/rate-limit";

describe("FixedWindowRateLimiter", () => {
  it("limits requests within a window and resets at the next window", () => {
    const limiter = new FixedWindowRateLimiter(2, 60_000);

    expect(limiter.hit("visitor", 1_000)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(limiter.hit("visitor", 2_000).allowed).toBe(true);
    expect(limiter.hit("visitor", 3_000)).toEqual({
      allowed: false,
      retryAfterSeconds: 58,
    });
    expect(limiter.hit("visitor", 61_000)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });
});
