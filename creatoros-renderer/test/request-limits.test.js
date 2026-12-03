'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequestRateLimiter } = require('../request-limits');

function invoke(middleware, ip, forwardedFor) {
  const state = { status: 200, headers: {}, body: null, next: false };
  const req = { socket: { remoteAddress: ip }, headers: { 'x-forwarded-for': forwardedFor } };
  const res = {
    setHeader(name, value) { state.headers[name] = value; },
    status(code) { state.status = code; return this; },
    json(body) { state.body = body; return this; }
  };
  middleware(req, res, () => { state.next = true; });
  return state;
}

test('limits each socket peer and supplies Retry-After after the configured quota', () => {
  let now = 1000;
  const limit = createRequestRateLimiter({ windowMs: 60_000, maxRequests: 2, now: () => now });
  assert.equal(invoke(limit, '10.0.0.1').next, true);
  assert.equal(invoke(limit, '10.0.0.1').next, true);
  const blocked = invoke(limit, '10.0.0.1');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers['Retry-After'], '60');
  assert.equal(blocked.body.retry_after_seconds, 60);
  assert.equal(invoke(limit, '10.0.0.2').next, true);
});

test('resets a bucket at the window boundary and handles clock rollback', () => {
  let now = 5000;
  const limit = createRequestRateLimiter({ windowMs: 1000, maxRequests: 1, now: () => now });
  assert.equal(invoke(limit, 'peer').next, true);
  assert.equal(invoke(limit, 'peer').status, 429);
  now = 6000;
  assert.equal(invoke(limit, 'peer').next, true);
  now = 100;
  assert.equal(invoke(limit, 'peer').next, true);
});

test('does not trust forwarded headers to create alternate rate-limit identities', () => {
  const limit = createRequestRateLimiter({ maxRequests: 1 });
  assert.equal(invoke(limit, 'proxy-peer', '198.51.100.1').next, true);
  const second = invoke(limit, 'proxy-peer', '198.51.100.2');
  assert.equal(second.status, 429);
});

test('bounds tracked peers and rejects new identities rather than growing memory', () => {
  const limit = createRequestRateLimiter({ maxTrackedIps: 1, maxRequests: 10 });
  assert.equal(invoke(limit, 'peer-a').next, true);
  const blocked = invoke(limit, 'peer-b');
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /capacity/);
  assert.equal(blocked.headers['Retry-After'], '60');
});

test('rejects invalid limiter configuration', () => {
  assert.throws(() => createRequestRateLimiter({ maxRequests: 0 }), /maxRequests/);
  assert.throws(() => createRequestRateLimiter({ maxTrackedIps: -1 }), /maxTrackedIps/);
});
