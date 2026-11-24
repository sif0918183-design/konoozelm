/**
 * In-memory throttle for the admin login endpoint (brute-force protection).
 *
 * Serverless deployments run several instances, so this limits a single
 * instance rather than the whole fleet. It still turns an unbounded password
 * guess loop into a few attempts per window, which is the point.
 */

interface Bucket {
  failures: number;
  windowStart: number;
  blockedUntil: number;
}

const MAX_BUCKETS = 5000;

// Read at request time so tests and per-environment overrides both work.
const windowMs = () => Number(process.env.ADMIN_AUTH_WINDOW_MS || 15 * 60 * 1000);
const maxFailures = () => Number(process.env.ADMIN_AUTH_MAX_FAILURES || 5);
const blockMs = () => Number(process.env.ADMIN_AUTH_BLOCK_MS || 15 * 60 * 1000);

const buckets = new Map<string, Bucket>();

function prune(now: number): void {
  if (buckets.size <= MAX_BUCKETS) return;

  buckets.forEach((bucket, key) => {
    if (bucket.blockedUntil <= now && now - bucket.windowStart > windowMs()) {
      buckets.delete(key);
    }
  });
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkAuthRateLimit(key: string, now = Date.now()): RateLimitResult {
  const bucket = buckets.get(key);
  if (!bucket) return { allowed: true, retryAfterSeconds: 0 };

  if (bucket.blockedUntil > now) {
    return { allowed: false, retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000) };
  }

  if (now - bucket.windowStart > windowMs()) {
    buckets.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordAuthFailure(key: string, now = Date.now()): void {
  prune(now);

  const bucket = buckets.get(key);
  if (!bucket || now - bucket.windowStart > windowMs()) {
    buckets.set(key, { failures: 1, windowStart: now, blockedUntil: 0 });
    return;
  }

  bucket.failures += 1;
  if (bucket.failures >= maxFailures()) {
    bucket.blockedUntil = now + blockMs();
  }
}

export function clearAuthFailures(key: string): void {
  buckets.delete(key);
}

export function authClientKey(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown';
  return `admin-auth:${ip}`;
}
