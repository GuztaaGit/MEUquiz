'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { intakeMedia, mediaKindForContentType } = require('./media-intake');

const mp4 = Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
const now = Date.parse('2026-12-07T00:00:00Z');
const asset = {
  sourceUrl: 'https://media.example.test/source.mp4',
  rightsBasis: 'user-owned',
  userAttested: true,
  attestationId: 'synthetic-attestation'
};

test('media kind is mapped only from a verified canonical content type', () => {
  assert.equal(mediaKindForContentType('image/png'), 'image');
  assert.equal(mediaKindForContentType('audio/mpeg'), 'audio');
  assert.equal(mediaKindForContentType('video/mp4'), 'video');
  assert.throws(() => mediaKindForContentType('application/octet-stream'), /unsupported/);
  assert.throws(() => mediaKindForContentType({ toString: () => 'video/mp4' }), /invalid/);
});

test('intake ignores forged adapter mediaKind and binds the receipt to signature-derived kind', async () => {
  const result = await intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'synthetic-owner',
    assetId: 'synthetic-asset',
    now,
    fetchImpl: async () => ({
      url: asset.sourceUrl,
      contentType: 'video/mp4',
      mediaKind: 'audio',
      byteLength: mp4.length,
      body: mp4
    })
  });

  assert.equal(result.mediaKind, 'video');
  assert.equal(result.provenance.mediaKind, 'video');
  assert.equal(result.contentType, 'video/mp4');
  assert.equal(result.provenance.publishEligible, false);
  assert.equal(result.provenance.reviewStatus, 'pending-content-and-rights-review');
});
