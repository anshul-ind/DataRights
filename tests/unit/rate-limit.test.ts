import { describe, expect, it } from "vitest";

import { createFixedWindowLimiter } from "../../apps/api/src/lib/rate-limit";

describe("fixed-window rate limiter", () => {
  it("allows up to the max then blocks until the window resets", () => {
    let now = 1_000;
    const hit = createFixedWindowLimiter({
      windowMs: 60_000,
      max: 2,
      now: () => now,
    });

    expect(hit("ip-1").allowed).toBe(true);
    expect(hit("ip-1").allowed).toBe(true);

    const blocked = hit("ip-1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(60_000);

    now += 60_000;
    expect(hit("ip-1").allowed).toBe(true);
  });

  it("isolates buckets per key", () => {
    const hit = createFixedWindowLimiter({ windowMs: 60_000, max: 1 });

    expect(hit("ip-a").allowed).toBe(true);
    expect(hit("ip-a").allowed).toBe(false);
    expect(hit("ip-b").allowed).toBe(true);
  });
});
