import { gatewayError } from './errors.js';

export function createRateLimiter(options = {}) {
  const limit = Math.max(1, Math.floor(Number(options.limit) || 60));
  const windowMs = Math.max(100, Math.floor(Number(options.windowMs) || 60_000));
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const buckets = new Map();
  return Object.freeze({
    consume(key) {
      const now = clock();
      const id = String(key || 'anonymous');
      let bucket = buckets.get(id);
      if (!bucket || now >= bucket.resetAt) bucket = { count: 0, resetAt: now + windowMs };
      if (bucket.count >= limit) throw gatewayError('RATE_LIMITED', 429, 'Too many requests', true);
      bucket.count += 1;
      buckets.set(id, bucket);
      return Object.freeze({ remaining: limit - bucket.count, resetAt: bucket.resetAt });
    },
  });
}
