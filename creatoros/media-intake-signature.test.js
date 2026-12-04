import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMediaSignature } from './media-intake-signature.js';

const png = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);
const jpeg = Buffer.from([0xff,0xd8,0xff,0x00]);
const webp = Buffer.from('RIFF0000WEBP');
const wav = Buffer.from('RIFF0000WAVE');
const mp4 = Buffer.from('0000ftypisom');

test('accepts supported file signatures for declared media types', () => {
  assert.equal(validateMediaSignature(png, 'image/png'), 'image/png');
  assert.equal(validateMediaSignature(jpeg, 'image/jpeg'), 'image/jpeg');
  assert.equal(validateMediaSignature(webp, 'image/webp'), 'image/webp');
  assert.equal(validateMediaSignature(wav, 'audio/wav'), 'audio/wav');
  assert.equal(validateMediaSignature(mp4, 'video/mp4'), 'video/mp4');
  assert.equal(validateMediaSignature(mp4, 'audio/mp4'), 'audio/mp4');
  assert.equal(validateMediaSignature(Buffer.from('ID3\u0004\u0000\u0000'), 'audio/mpeg'), 'audio/mpeg');
});

test('rejects header spoofing and cross-type payloads', () => {
  assert.throws(() => validateMediaSignature(Buffer.from('<html>fake png'), 'image/png'), /do not match/);
  assert.throws(() => validateMediaSignature(png, 'video/mp4'), /do not match/);
  assert.throws(() => validateMediaSignature(Buffer.from('RIFF0000WAVE'), 'image/webp'), /do not match/);
});

test('rejects empty, non-buffer, and unapproved payload types', () => {
  assert.throws(() => validateMediaSignature(Buffer.alloc(0), 'image/png'), /non-empty Buffer/);
  assert.throws(() => validateMediaSignature('not bytes', 'image/png'), /non-empty Buffer/);
  assert.throws(() => validateMediaSignature(png, 'application/octet-stream'), /Unsupported/);
});

test('accepts MIME parameters after normalization', () => {
  assert.equal(validateMediaSignature(png, 'IMAGE/PNG; charset=binary'), 'image/png');
});
