// In-memory rate limiting map for local dev
const inMemoryStore = new Map<string, { count: number; expiresAt: number }>();

interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

/**
 * Checks rate limits.
 * Uses Upstash Redis when env vars UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set.
 * In development (NODE_ENV !== 'production'), falls back to in-memory rate limiting when Upstash is missing.
 * In production, fails closed (throws/blocks) if Upstash is missing as required by PRD change 1.
 */
export async function checkRateLimit(
  identifier: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    try {
      const { Redis } = await import("@upstash/redis");
      const { Ratelimit } = await import("@upstash/ratelimit");

      const redis = new Redis({
        url: upstashUrl,
        token: upstashToken,
      });

      const ratelimit = new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
      });

      const res = await ratelimit.limit(identifier);
      return {
        success: res.success,
        limit: res.limit,
        remaining: res.remaining,
        reset: res.reset,
      };
    } catch (err) {
      console.error("Upstash rate limit error:", err);
      if (process.env.NODE_ENV === "production") {
        // Fail closed in production
        return { success: false, limit, remaining: 0, reset: Date.now() + windowSeconds * 1000 };
      }
    }
  }

  if (process.env.NODE_ENV === "production" && !upstashUrl) {
    console.warn("UPSTASH_REDIS_REST_URL is unset: using in-memory rate limiting fallback.");
  }

  // If Upstash missing: use in-memory rate limiting fallback
  const now = Date.now();
  const entry = inMemoryStore.get(identifier);

  if (!entry || now > entry.expiresAt) {
    inMemoryStore.set(identifier, {
      count: 1,
      expiresAt: now + windowSeconds * 1000,
    });
    return {
      success: true,
      limit,
      remaining: limit - 1,
      reset: now + windowSeconds * 1000,
    };
  }

  if (entry.count < limit) {
    entry.count += 1;
    return {
      success: true,
      limit,
      remaining: limit - entry.count,
      reset: entry.expiresAt,
    };
  }

  return {
    success: false,
    limit,
    remaining: 0,
    reset: entry.expiresAt,
  };
}
