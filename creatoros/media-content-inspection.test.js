'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sniffMedia, inspectMediaBytes } = require('./media-content-inspection');

test('sniffs common media signatures and accepts a compatible declared MIME type', () => {
  const mp4 = Buffer.from([0, 0, 0, 24, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  assert.deepEqual(sniffMedia(mp4), { kind: 'video', mime: 'video/mp4' });
  assert.equal(inspectMediaBytes(mp4, 'application/octet-stream').kind, 'video');
  assert.equal(inspectMediaBytes(mp4, 'video/mp4').mime, 'video/mp4');
  assert.equal(inspectMediaBytes(Buffer.from('ID3synthetic'), 'audio/mpeg').kind, 'audio');
  assert.equal(inspectMediaBytes(Buffer.from('GIF89a1234'), 'image/gif').kind, 'image');
});

test('rejects unsupported bytes, declared MIME mismatch and text masquerading as media', () => {
  assert.equal(sniffMedia(Buffer.from('<html>bad</html>')), null);
  assert.throws(() => inspectMediaBytes(Buffer.from('<html>bad</html>'), 'video/mp4'), /signature/);
  assert.throws(() => inspectMediaBytes(Buffer.from('ID3synthetic'), 'video/mp4'), /does not match/);
  assert.throws(() => inspectMediaBytes(Buffer.from('ID3synthetic'), 'text/html'), /not supported/);
});
