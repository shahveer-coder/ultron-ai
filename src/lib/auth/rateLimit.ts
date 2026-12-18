interface AttemptBucket {
  timestamps: number[];
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_MAX_ATTEMPTS = 5;

const buckets = new Map<string, AttemptBucket>();

export function getClientRateLimitKey(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) return `ip:${firstIp}`;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return `ip:${realIp}`;

  return "ip:local";
}

export function checkLoginRateLimit(
  key: string,
  nowMs = Date.now(),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  windowMs = DEFAULT_WINDOW_MS
): RateLimitDecision {
  const bucket = buckets.get(key);
  if (!bucket) {
    return { allowed: true, remaining: maxAttempts, retryAfterSeconds: 0 };
  }

  const cutoff = nowMs - windowMs;
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

  if (bucket.timestamps.length === 0) {
    buckets.delete(key);
    return { allowed: true, remaining: maxAttempts, retryAfterSeconds: 0 };
  }

  if (bucket.timestamps.length >= maxAttempts) {
    const oldest = bucket.timestamps[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - nowMs) / 1000)
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  return {
    allowed: true,
    remaining: maxAttempts - bucket.timestamps.length,
    retryAfterSeconds: 0,
  };
}

export function recordFailedLoginAttempt(
  key: string,
  nowMs = Date.now(),
  windowMs = DEFAULT_WINDOW_MS
): void {
  const cutoff = nowMs - windowMs;
  const existing = buckets.get(key);
  const timestamps = existing
    ? existing.timestamps.filter((ts) => ts > cutoff)
    : [];
  timestamps.push(nowMs);
  buckets.set(key, { timestamps });
}

export function clearLoginRateLimit(key: string): void {
  buckets.delete(key);
}

export function resetAllLoginRateLimits(): void {
  buckets.clear();
}
