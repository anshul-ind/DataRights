type Bucket = { count: number; resetAt: number };

/**
 * Minimal in-process fixed-window limiter. Suitable for a single API instance
 * and as defence-in-depth for auth endpoints; replace with Redis when the API
 * scales horizontally.
 */
export function createFixedWindowLimiter(options: {
  windowMs: number;
  max: number;
  now?: () => number;
}) {
  const buckets = new Map<string, Bucket>();
  const now = options.now ?? Date.now;

  return function hit(key: string): { allowed: boolean; retryAfterMs: number } {
    const current = now();
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= current) {
      buckets.set(key, { count: 1, resetAt: current + options.windowMs });
      return { allowed: true, retryAfterMs: 0 };
    }

    if (bucket.count >= options.max) {
      return { allowed: false, retryAfterMs: bucket.resetAt - current };
    }

    bucket.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  };
}
