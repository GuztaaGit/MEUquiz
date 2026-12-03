'use strict';

function createRequestRateLimiter({
  windowMs = 60_000,
  maxRequests = 20,
  maxTrackedIps = 2_048,
  now = Date.now
} = {}) {
  if (!Number.isInteger(windowMs) || windowMs < 1) throw new TypeError('windowMs must be a positive integer');
  if (!Number.isInteger(maxRequests) || maxRequests < 1) throw new TypeError('maxRequests must be a positive integer');
  if (!Number.isInteger(maxTrackedIps) || maxTrackedIps < 1) throw new TypeError('maxTrackedIps must be a positive integer');

  const buckets = new Map();

  return function requestRateLimit(req, res, next) {
    // Use the socket peer, not user-controlled X-Forwarded-For.
    const ip = typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress
      ? req.socket.remoteAddress
      : 'unknown';
    const time = now();
    let bucket = buckets.get(ip);

    if (!bucket) {
      if (buckets.size >= maxTrackedIps) {
        res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
        return res.status(429).json({ error: 'request limiter capacity reached; retry later' });
      }
      bucket = { startedAt: time, count: 0 };
      buckets.set(ip, bucket);
    } else if (time - bucket.startedAt >= windowMs || time < bucket.startedAt) {
      bucket.startedAt = time;
      bucket.count = 0;
    }

    if (bucket.count >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((windowMs - (time - bucket.startedAt)) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'too many renderer requests', retry_after_seconds: retryAfter });
    }

    bucket.count += 1;
    return next();
  };
}

module.exports = { createRequestRateLimiter };
