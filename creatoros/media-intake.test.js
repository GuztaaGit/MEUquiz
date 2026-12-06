'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { intakeMedia } = require('./media-intake');
const { verifyMediaSignature } = require('./media-signature-validation');

const now = Date.parse('2026-12-06T05:00:00Z');
// Minimal synthetic MP4 ftyp signature accepted by the byte-signature gate.
const bytes = Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
const asset = {
  sourceUrl: 'https://media.example.test/asset.mp4?token=secret',
  rightsBasis: 'user-owned',
  userAttested: true,
  attestationId: 'attestation-42'
};
const fetched = {
  url: 'https://media.example.test/asset.mp4?temporary=secret',
  contentType: 'video/mp4',
  mediaKind: 'video',
  byteLength: bytes.length,
  body: bytes
};

test('validates rights and actual media signature before creating pending-review provenance', async () => {
  let calls = 0;
  const result = await intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => { calls++; return fetched; }
  });
  assert.equal(calls, 1);
  assert.equal(result.provenance.sourceUrl, 'https://media.example.test/asset.mp4');
  assert.equal(result.provenance.fetchedUrl, 'https://media.example.test/asset.mp4');
  assert.equal(result.provenance.publishEligible, false);
  assert.equal(result.provenance.reviewStatus, 'pending-content-and-rights-review');
  assert.equal(result.byteLength, bytes.length);
  assert.deepEqual(result.body, bytes);
  assert.equal(result.contentType, 'video/mp4');
  assert.equal(result.provenance.contentType, 'video/mp4');
  assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('snapshots fetch bytes and returns a fresh body copy so the receipt hash cannot drift', async () => {
  const adapterBytes = Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  const adapterResult = { ...fetched, body: adapterBytes, byteLength: adapterBytes.length };
  const result = await intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => adapterResult
  });
  const expectedHash = crypto.createHash('sha256').update(adapterBytes).digest('hex');
  adapterBytes.fill(0);
  const callerCopy = result.body;
  callerCopy.fill(0);
  assert.equal(result.provenance.sha256, expectedHash);
  assert.equal(crypto.createHash('sha256').update(result.body).digest('hex'), expectedHash);
  assert.notEqual(result.body, callerCopy);
});

test('rejects a fetch adapter with inconsistent byte length', async () => {
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => ({ ...fetched, byteLength: fetched.byteLength + 1 })
  }), /byte length/);
});

test('rejects a source mismatch before network access', async () => {
  let calls = 0;
  await assert.rejects(intakeMedia({
    inputUrl: 'https://attacker.example.test/asset.mp4',
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => { calls++; return fetched; }
  }), /does not match/);
  assert.equal(calls, 0);
});

test('rejects missing user attestation before network access', async () => {
  let calls = 0;
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset: { ...asset, userAttested: false },
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => { calls++; return fetched; }
  }), /attestation/);
  assert.equal(calls, 0);
});

test('rejects a fetch result with an unsafe final URL', async () => {
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => ({ ...fetched, url: 'http://127.0.0.1/private' })
  }), /HTTPS/);
});

test('rejects invalid owner or asset ids before fetch', async () => {
  let calls = 0;
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: ' ',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => { calls++; return fetched; }
  }), /owner id/);
  assert.equal(calls, 0);
});

test('rejects control characters in owner and asset ids before fetch', async () => {
  let calls = 0;
  for (const [ownerId, assetId] of [
    ['owner\n1', 'asset-1'],
    ['owner-1', 'asset\u0000-1'],
    ['owner\u007f1', 'asset-1']
  ]) {
    await assert.rejects(intakeMedia({
      inputUrl: asset.sourceUrl,
      asset,
      ownerId,
      assetId,
      now,
      fetchImpl: async () => { calls++; return fetched; }
    }), /id is invalid/);
  }
  assert.equal(calls, 0);
});

test('rejects a forged MIME type that disagrees with the actual bytes', async () => {
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => ({ ...fetched, contentType: 'image/png' })
  }), /does not match declared content type/);
});

test('rejects unsupported bytes before creating a provenance receipt', async () => {
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now,
    fetchImpl: async () => {
      const body = Buffer.from('<html>not media</html>');
      return { ...fetched, body, byteLength: body.length };
    }
  }), /unsupported or unrecognized/);
});

test('rejects malformed MP4 ftyp boxes with undersized or oversized box lengths', () => {
  const undersized = Buffer.from([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  const oversized = Buffer.from([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  assert.throws(() => verifyMediaSignature(undersized, 'video/mp4'), /unsupported or unrecognized/);
  assert.throws(() => verifyMediaSignature(oversized, 'video/mp4'), /unsupported or unrecognized/);
});

test('rejects malformed MP4 ftyp compatible-brand alignment', () => {
  const malformed = Buffer.from([0, 0, 0, 18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 0x61, 0x62]);
  assert.throws(() => verifyMediaSignature(malformed, 'video/mp4'), /unsupported or unrecognized/);
});

test('accepts a valid MP4 ftyp signature in a Uint8Array view', () => {
  const typed = new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  assert.equal(verifyMediaSignature(typed, 'video/mp4'), 'video/mp4');
});
