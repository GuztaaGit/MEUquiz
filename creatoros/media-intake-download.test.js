import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { downloadMediaSafely } from './media-intake-download.js';

const PNG = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);
const MP4 = Buffer.from('0000ftypisom');
const dns = async host => [{ address: host === 'media.example.org' ? '8.8.8.8' : '1.1.1.1', family: 4 }];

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
    requestImpl: transport([streamResponse(200, { 'content-type': 'image/png' }, [PNG])], seen),
  });
  assert.deepEqual(result, PNG);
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
      streamResponse(200, { 'content-type': 'video/mp4' }, [MP4]),
    ], seen),
  });
  assert.deepEqual(result, MP4);
  assert.equal(seen.length, 2);
  assert.equal(seen[1].hostname, 'cdn.example.org');
});

test('rejects unsupported content, MIME spoofing, and oversized bodies', async () => {
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    requestImpl: transport([streamResponse(200, { 'content-type': 'text/html' })]),
  }), /Unsupported media/);

  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    requestImpl: transport([streamResponse(200, { 'content-type': 'image/png' }, [Buffer.from('<html>fake')])]),
  }), /do not match declared content type/);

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

test('enforces an absolute body deadline when a server stalls without ending', async () => {
  const stalled = new Readable({ read() {} });
  stalled.statusCode = 200;
  stalled.headers = { 'content-type': 'image/png' };

  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    timeoutMs: 100,
    requestImpl: transport([stalled]),
  }), /Media response timed out/);
});

test('accepts a valid numeric Content-Length within the byte cap', async () => {
  const body = PNG;
  const result = await downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    maxBytes: 20,
    requestImpl: transport([streamResponse(200, {
      'content-type': 'image/png',
      'content-length': String(body.length),
    }, [body])]),
  });
  assert.deepEqual(result, body);
});

test('rejects malformed Content-Length before collecting body', async () => {
  await assert.rejects(downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    requestImpl: transport([streamResponse(200, {
      'content-type': 'image/png',
      'content-length': '3x',
    }, [PNG])]),
  }), /size limit/);
});

test('rejects a response that closes before its body completes', async () => {
  const prematurelyClosed = new Readable({ read() {} });
  prematurelyClosed.statusCode = 200;
  prematurelyClosed.headers = { 'content-type': 'image/png' };

  const started = Date.now();
  const pending = downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    timeoutMs: 5000,
    requestImpl: transport([prematurelyClosed]),
  });
  setTimeout(() => prematurelyClosed.destroy(), 25);

  await assert.rejects(pending, /closed before completion/);
  assert.ok(Date.now() - started < 1000, 'premature close should fail immediately');
});

test('rejects an explicitly aborted response before the close event', async () => {
  const aborted = new Readable({ read() {} });
  aborted.statusCode = 200;
  aborted.headers = { 'content-type': 'image/png' };

  const pending = downloadMediaSafely('https://media.example.org/a', {
    lookup: dns,
    timeoutMs: 5000,
    requestImpl: transport([aborted]),
  });
  await new Promise(resolve => setTimeout(resolve, 25));
  aborted.emit('aborted');

  await assert.rejects(pending, /Media response aborted before completion/);
});
