'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { equalSecret, callbackUrl, sendCallback, runVideoJob } = require('../job-runtime');

test('authenticates secrets and confines callback targets', () => {
  assert.equal(equalSecret('abc', 'abc'), true);
  assert.equal(equalSecret('abc', 'abd'), false);
  assert.equal(equalSecret('', ''), false);
  const trusted = 'https://example.test/functions/v1/creatoros-video-jobs/worker-callback';
  assert.equal(callbackUrl(trusted, trusted), trusted);
  assert.throws(() => callbackUrl('https://evil.test/', trusted), /Untrusted/);
  assert.throws(() => callbackUrl(null, 'http://evil.test/'), /HTTPS/);
  assert.throws(() => callbackUrl(null, 'https://user:pass@example.test/'), /HTTPS/);
});

test('retries callbacks without following redirects', async () => {
  let calls = 0;
  await sendCallback({ url: 'https://example.test/', secret: 'secret', gatewayToken: 'server-jwt', payload: {status: 'ready'}, fetchImpl: async (_url, options) => {
    calls++;
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['x-creatoros-worker-secret'], 'secret');
    assert.equal(options.headers.apikey, 'server-jwt');
    assert.equal(options.headers.Authorization, 'Bearer server-jwt');
    return {ok: calls === 2, status: 503};
  }});
  assert.equal(calls, 2);
});

test('render errors are logged and reported as failed', async () => {
  const callbacks = [], logs = [];
  const result = await runVideoJob({job_id: 'test'}, {
    render: async () => { throw new Error('synthetic render failure'); },
    callback: async (_job, status, extra) => callbacks.push({status, ...extra}),
    logger: {error: (...args) => logs.push(args)}
  });
  assert.deepEqual(result, {status: 'failed', callbackDelivered: true});
  assert.deepEqual(callbacks, [{status: 'failed', error_message: 'synthetic render failure'}]);
  assert.equal(logs.length, 1);
});

test('reports when a terminal failure callback cannot be delivered', async () => {
  const logs = [];
  const result = await runVideoJob({job_id: 'test'}, {
    render: async () => { throw new Error('render failed'); },
    callback: async () => { throw new Error('offline'); },
    logger: {error: (...args) => logs.push(args)}
  });
  assert.deepEqual(result, {status: 'failed', callbackDelivered: false});
  assert.equal(logs.length, 2);
});
