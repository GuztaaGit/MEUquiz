import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareRemoteMediaAsset } from './media-intake-prepare.js';

const ids = {
  userId: '11111111-1111-4111-8111-111111111111',
  jobId: '22222222-2222-4222-8222-222222222222',
  assetId: '33333333-3333-4333-8333-333333333333',
};
const sourceUrl = 'https://media.example.org/image.png';
const rights = {
  sourceKind: 'owner_upload',
  sourceUrl,
  rightsConfirmed: true,
};
const png = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);

test('prepares validated media with stable private key and integrity metadata', async () => {
  const calls = [];
  const prepared = await prepareRemoteMediaAsset({
    ...ids, sourceUrl, contentType: 'image/png', rights,
  }, {
    download: async url => { calls.push(url); return png; },
  });

  assert.deepEqual(calls, [sourceUrl]);
  assert.equal(prepared.objectKey,
    'creatoros/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png');
  assert.equal(prepared.byteLength, png.length);
  assert.match(prepared.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(prepared.rights, { sourceKind: 'owner_upload', sourceUrl });
  assert.equal(prepared.bytes, png);
  assert.equal(Object.isFrozen(prepared), true);
});

test('rejects missing rights or mismatched provenance before outbound download', async () => {
  let called = false;
  const download = async () => { called = true; return png; };

  await assert.rejects(prepareRemoteMediaAsset({
    ...ids, sourceUrl, contentType: 'image/png',
    rights: { sourceKind: 'owner_upload', rightsConfirmed: true },
  }, { download }), /source URL/);

  await assert.rejects(prepareRemoteMediaAsset({
    ...ids, sourceUrl, contentType: 'image/png',
    rights: { sourceKind: 'owner_upload', sourceUrl: 'https://other.example.org/x', rightsConfirmed: true },
  }, { download }), /exactly match/);

  assert.equal(called, false);
});

test('rejects invalid identity, MIME mismatch and malformed media before storage', async () => {
  await assert.rejects(prepareRemoteMediaAsset({
    ...ids, userId: '../owner', sourceUrl, contentType: 'image/png', rights,
  }, { download: async () => png }), /Invalid userId/);

  await assert.rejects(prepareRemoteMediaAsset({
    ...ids, sourceUrl, contentType: 'image/jpeg', rights,
  }, { download: async () => png }), /do not match/);
});
