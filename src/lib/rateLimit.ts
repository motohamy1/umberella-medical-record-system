export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

const memoryBuckets = new Map<string, number[]>();

/**
 * Sliding-window rate limiter for auth & webhook routes.
 * Uses Upstash Redis REST when UPSTASH_REDIS_REST_URL + TOKEN are configured,
 * with a clean in-memory sliding window fallback for dev/tests.
 */
export async function checkRateLimit(params: {
  key: string;
  limit: number;
  windowSec: number;
  nowMs?: number;
}): Promise<RateLimitResult> {
  const now = params.nowMs ?? Date.now();
  const windowMs = params.windowSec * 1000;

  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken && !params.nowMs) {
    try {
      const redisKey = `rl:${params.key}`;
      const res = await fetch(`${upstashUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['EXPIRE', redisKey, params.windowSec, 'NX'],
          ['TTL', redisKey],
        ]),
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result: number }>;
        const count = Number(data[0]?.result ?? 1);
        const ttl = Math.max(1, Number(data[2]?.result ?? params.windowSec));
        return {
          allowed: count <= params.limit,
          remaining: Math.max(0, params.limit - count),
          retryAfterSec: count <= params.limit ? 0 : ttl,
        };
      }
    } catch {
      // Fall through to memory bucket on transient Redis error
    }
  }

  const timestamps = (memoryBuckets.get(params.key) || []).filter((ts) => now - ts < windowMs);
  if (timestamps.length >= params.limit) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    memoryBuckets.set(params.key, timestamps);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  timestamps.push(now);
  memoryBuckets.set(params.key, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - timestamps.length),
    retryAfterSec: 0,
  };
}

export function resetMemoryRateLimits(): void {
  memoryBuckets.clear();
}
