import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { downloadMediaSafely } from './media-intake-download.js';

const dns = async host => [{ address: host === 'media.example.org' ? '8.8.8.8' : '1.1.1.1', family: 4 }];

function fakeTransport(responses, captured = []) {
  return (options, callback) => {
    captured.push(options);
    const req = new EventEmitter();
    req.setTimeout = () => {};
    req.destroy = error => { if (error) req.emit('error', error); };
    req.end = () => {
      const next = responses.shift();
      setImmediate(() => callback({
        statusCode: next.status,
        headers: next.headers || {},
        resume() {},
        destroy() {},
        on: Readable.from(next.body || []).on.bind(Readable.from(next.body || [])),
      }));
    };
    return req;
  };
}

function streamResponse(status, headers, chunks = []) {
  const stream = Readable.from(chunks);
  stream.statusCode = status;
  stream.headers = headers;
  stream.resume = stream.resume.bind(stream);
  return stream;
}

function transport(responses, captured = []) {
  return (options, callback) => {
    captured.push(options);
    const req = new EventEmitter();
    req.setTimeout = () => {};
    req.destroy = error => { if (error) req.emit('error', error); };
    req.end = () => setImmediate(() => callback(responses.shift()));
    return req;
  };
}

test('pins connection to validated DNS IP and preserves TLS hostname', async () => {
  const seen = [];
  const result = await downloadMediaSafely('https://media.example.org/a?sig=x', {
    lookup: dns,
    requestImpl: transport([streamResponse(200, { 'content-type': 'image/png' }, [Buffer.from('png')])], seen),
  });
  assert.equal(result.toString(), 'png');
  assert.equal(seen[0].hostname, 'media.example.org');
  assert.equal(seen[0].servername, 'media.example.org');
  assert.equal(seen[0].headers.host, 'media.example.org');
  assert.equal(seen[0].lookup('media.example.org', {}, (err, ip, family) => {
    assert.ifError(err); assert.equal(ip, '8.8.8.8'); assert.equal(family, 4);
  }), undefined);
});

test('revalidates redirect and pins the next hostname separately', async () => {
  const seen = [];
  const result = await downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    requestImpl: transport([
      streamResponse(302, { location: 'https://cdn.example.org/b' }),
      streamResponse(200, { 'content-type': 'video/mp4' }, [Buffer.from('video')]),
    ], seen),
  });
  assert.equal(result.toString(), 'video');
  assert.equal(seen.length, 2);
  assert.equal(seen[1].hostname, 'cdn.example.org');
});

test('rejects unsupported content and declared or streamed oversized bodies', async () => {
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    requestImpl: transport([streamResponse(200, { 'content-type': 'text/html' })]),
  }), /Unsupported media/);

  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    maxBytes: 2,
    requestImpl: transport([streamResponse(200, { 'content-type': 'image/png', 'content-length': '3' })]),
  }), /size limit/);

  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    maxBytes: 2,
    requestImpl: transport([streamResponse(200, { 'content-type': 'image/png' }, [Buffer.from('abc')])]),
  }), /size limit/);
});

test('rejects non-200 responses and missing redirect location', async () => {
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    requestImpl: transport([streamResponse(404, {})]),
  }), /HTTP 404/);
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    requestImpl: transport([streamResponse(302, {})]),
  }), /missing Location/);
});

test('refuses unsafe DNS and invalid size/timeout settings before transport', async () => {
  const requestImpl = () => { throw new Error('transport must not run'); };
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: async () => [{ address: '127.0.0.1', family: 4 }], requestImpl,
  }), /non-public address/);
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns, requestImpl, maxBytes: 101 * 1024 * 1024,
  }), /size limit/);
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns, requestImpl, timeoutMs: 99,
  }), /timeout/);
});
