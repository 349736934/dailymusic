import { gatewayError } from './errors.js';

export function createRateLimiter(options = {}) {
  const limit = Math.max(1, Math.floor(Number(options.limit) || 60));
  const windowMs = Math.max(100, Math.floor(Number(options.windowMs) || 60_000));
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const buckets = new Map();

  function consume(key) {
    const bucketKey = String(key || 'anonymous');
    const now = clock();
    let bucket = buckets.get(bucketKey);
    if (!bucket || now >= bucket.resetAt) bucket = { count: 0, resetAt: now + windowMs };
    if (bucket.count >= limit) {
      throw gatewayError('RATE_LIMITED', 429, 'Too many requests', true);
    }
    bucket.count += 1;
    buckets.set(bucketKey, bucket);
    return Object.freeze({ remaining: limit - bucket.count, resetAt: bucket.resetAt });
  }

  return Object.freeze({ consume });
}
