'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectMediaSignature, verifyMediaSignature, MAX_MEDIA_BYTES } = require('./media-signature-validation');

const samples = [
  ['image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0])],
  ['image/gif', Buffer.from('GIF89a')],
  ['image/webp', Buffer.from('RIFF0000WEBP')],
  ['audio/wav', Buffer.from('RIFF0000WAVE')],
  ['audio/mpeg', Buffer.from([0xff, 0xfb, 0x90, 0x00])],
  ['video/mp4', Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0])]
];

for (const [mime, bytes] of samples) {
  test('detects synthetic ' + mime + ' signature', () => {
    assert.equal(detectMediaSignature(bytes), mime);
    assert.equal(verifyMediaSignature(bytes, mime), mime);
  });
}

test('normalizes only documented MIME aliases', () => {
  assert.equal(verifyMediaSignature(samples[1][1], 'image/jpg'), 'image/jpeg');
  assert.equal(verifyMediaSignature(samples[4][1], 'audio/x-wav'), 'audio/wav');
  assert.equal(verifyMediaSignature(samples[4][1], 'audio/wave'), 'audio/wav');
});

test('rejects a declared type that does not match the byte signature', () => {
  assert.throws(() => verifyMediaSignature(samples[0][1], 'image/jpeg'), /does not match/);
});

test('rejects unknown, truncated, non-byte, and over-limit input', () => {
  assert.throws(() => detectMediaSignature(Buffer.from('nope')), /unrecognized/);
  assert.throws(() => detectMediaSignature(Buffer.from([0x89, 0x50, 0x4e])), /size is invalid/);
  assert.throws(() => detectMediaSignature({ length: 10, 0: 1 }), /byte view/);
  assert.throws(() => detectMediaSignature(Buffer.alloc(MAX_MEDIA_BYTES + 1)), /size is invalid/);
});

test('rejects content-type parameters and malformed declarations', () => {
  assert.throws(() => verifyMediaSignature(samples[0][1], 'image/png; charset=binary'), /invalid/);
  assert.throws(() => verifyMediaSignature(samples[0][1], ' image/png'), /invalid/);
});
