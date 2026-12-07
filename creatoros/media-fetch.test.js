'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { fetchMediaBytes } = require('./media-fetch');

function mockRequest(responses, inspect) {
  return (options, callback) => {
    inspect?.(options);
    const request = new EventEmitter();
    request.setTimeout = () => {};
    request.destroy = error => { if (error) request.emit('error', error); };
    request.end = () => {
      const next = responses.shift();
      if (!next) {
        request.emit('error', new Error('unexpected request'));
        return;
      }
      process.nextTick(() => {
        if (next.error) {
          request.emit('error', next.error);
          return;
        }
        const response = Readable.from(next.body || []);
        response.statusCode = next.status || 200;
        response.headers = next.headers || { 'content-type': 'video/mp4' };
        if (next.headersDistinct) response.headersDistinct = next.headersDistinct;
        callback(response);
      });
    };
    return request;
  };
}

test('pins HTTPS socket lookup to validated address and bounds returned bytes', async () => {
  let lookupCalled = false;
  const mp4 = Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  const result = await fetchMediaBytes('https://cdn.example.com/file.mp4', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{ body: [mp4] }], options => {
      assert.equal(options.hostname, 'cdn.example.com');
      assert.equal(options.servername, 'cdn.example.com');
      options.lookup(options.hostname, {}, (error, address, family) => {
        assert.ifError(error);
        assert.equal(address, '8.8.8.8');
        assert.equal(family, 4);
        lookupCalled = true;
      });
    }),
    maxBytes: 32
  });
  assert.equal(lookupCalled, true);
  assert.equal(result.byteLength, mp4.length);
  assert.deepEqual(result.body, mp4);
  assert.equal(result.contentType, 'video/mp4');
  assert.equal(result.mediaKind, 'video');
});

test('revalidates every redirect and refuses a private redirect target before request', async () => {
  const resolved = [];
  const requests = mockRequest([{ status: 302, headers: { location: 'https://127.0.0.1/private' } }]);
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/start.mp4', {
    resolveHost: async hostname => {
      resolved.push(hostname);
      return hostname === 'cdn.example.com' ? ['8.8.8.8'] : ['127.0.0.1'];
    },
    requestImpl: requests
  }), /IP literal|non-public/);
  assert.deepEqual(resolved, ['cdn.example.com']);
});

test('rejects response content type and streamed byte overflow', async () => {
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/a', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{ headers: { 'content-type': 'text/html' }, body: ['<html>'] }])
  }), /content type/);

  await assert.rejects(fetchMediaBytes('https://cdn.example.com/a', {
    resolveHost: async () => ['8.8.8.8'],
    maxBytes: 4,
    requestImpl: mockRequest([{ headers: { 'content-type': 'video/mp4' }, body: [Buffer.from('12345')] }])
  }), /byte limit/);
});

test('refuses too many redirects and resolver failure without making unsafe follow-up request', async () => {
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/a', {
    resolveHost: async () => ['8.8.8.8'],
    maxRedirects: 0,
    requestImpl: mockRequest([{ status: 302, headers: { location: '/b' } }])
  }), /redirect limit/);

  await assert.rejects(fetchMediaBytes('https://cdn.example.com/a', {
    resolveHost: async () => { throw new Error('DNS unavailable'); },
    requestImpl: mockRequest([])
  }), /could not be resolved/);
});

test('rejects a body whose streamed byte count disagrees with Content-Length', async () => {
  const mp4 = Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/file.mp4', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{
      headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length + 1) },
      body: [mp4]
    }])
  }), /content length mismatch/);
});

test('rejects bytes beyond declared Content-Length even when under the overall limit', async () => {
  const mp4 = Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/file.mp4', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{
      headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length - 1) },
      body: [mp4]
    }])
  }), /content length mismatch/);
});


test('rejects ambiguous duplicate Content-Length header values', async () => {
  const mp4 = Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/file.mp4', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{
      headers: { 'content-type': 'video/mp4', 'content-length': [String(mp4.length), String(mp4.length)] },
      body: [mp4]
    }])
  }), /content-length header is ambiguous/);
});


test('rejects duplicate Content-Type headers even when normalized value appears usable', async () => {
  const mp4 = Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/file.mp4', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{
      headers: { 'content-type': 'video/mp4' },
      headersDistinct: { 'content-type': ['video/mp4', 'text/html'] },
      body: [mp4]
    }])
  }), /content-type header is ambiguous/);
});

test('rejects duplicate Location headers before following a redirect', async () => {
  let requests = 0;
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/start.mp4', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{
      status: 302,
      headers: { location: 'https://cdn.example.com/safe.mp4' },
      headersDistinct: { location: ['https://cdn.example.com/safe.mp4', 'https://127.0.0.1/private'] }
    }], () => { requests += 1; })
  }), /location header is ambiguous/);
  assert.equal(requests, 1);
});


test('rejects duplicate distinct Content-Length values from the raw HTTP header view', async () => {
  const mp4 = Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  await assert.rejects(fetchMediaBytes('https://cdn.example.com/file.mp4', {
    resolveHost: async () => ['8.8.8.8'],
    requestImpl: mockRequest([{
      headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) },
      headersDistinct: { 'content-type': ['video/mp4'], 'content-length': [String(mp4.length), String(mp4.length)] },
      body: [mp4]
    }])
  }), /content-length header is ambiguous/);
});
