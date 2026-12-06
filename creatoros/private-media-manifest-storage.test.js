'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createPrivateMediaManifest } = require('./private-media-manifest');
const { PRIVATE_BUCKET } = require('./private-media-storage');
const { persistPrivateMediaManifest } = require('./private-media-manifest-storage');

const ownerId = '123e4567-e89b-42d3-a456-426614174000';
const assetId = '223e4567-e89b-42d3-a456-426614174000';
const sha256 = 'a'.repeat(64);
const byteLength = 4;

function fixture() {
  const provenance = {
    ownerId,
    assetId,
    sha256,
    byteLength,
    contentType: 'image/png',
    sourceUrl: 'https://media.example/source.png',
    fetchedUrl: 'https://cdn.example/fetched.png',
    receivedAt: '2026-12-06T12:00:00.000Z',
    rightsBasis: 'user-owned',
    evidenceRef: 'attestation-123',
    attribution: 'Created by owner',
    attestationId: 'asset-attestation-123',
    permissionExpiresAt: null,
    reviewStatus: 'pending-content-and-rights-review',
    publishEligible: false
  };
  const storedAsset = {
    bucket: PRIVATE_BUCKET,
    path: ownerId + '/' + assetId + '/' + sha256,
    ownerId,
    assetId,
    sha256,
    byteLength,
    contentType: 'image/png'
  };
  return createPrivateMediaManifest({ provenance, storedAsset });
}

function fakeClient({ userId = ownerId, authError = null, uploadResult = null } = {}) {
  const calls = { auth: 0, uploads: [] };
  const client = {
    auth: {
      async getUser() {
        calls.auth += 1;
        return { data: { user: userId ? { id: userId } : null }, error: authError };
      }
    },
    from(bucketName) {
      assert.equal(bucketName, PRIVATE_BUCKET);
      return {
        async upload(path, bytes, options) {
          calls.uploads.push({ path, bytes: Buffer.from(bytes), options });
          return uploadResult || { data: { path }, error: null };
        }
      };
    }
  };
  return { client, calls };
}

test('persists canonical JSON to owner-scoped private path without overwrite', async () => {
  const manifest = fixture();
  const { client, calls } = fakeClient();
  const result = await persistPrivateMediaManifest({ manifest, storageClient: client });

  const upload = calls.uploads[0];
  assert.equal(calls.auth, 1);
  assert.equal(upload.path, ownerId + '/' + assetId + '/' + sha256 + '/manifest.json');
  assert.equal(upload.options.contentType, 'application/json');
  assert.equal(upload.options.cacheControl, '0');
  assert.equal(upload.options.upsert, false);
  assert.equal(upload.bytes.toString('utf8').includes('signedUrl'), false);
  assert.equal(result.bucket, PRIVATE_BUCKET);
  assert.equal(result.publishEligible, false);
  assert.equal(result.reviewStatus, 'pending-content-and-rights-review');
  assert.equal(result.manifestSha256, crypto.createHash('sha256').update(upload.bytes).digest('hex'));
});

test('rejects an authenticated user who does not own the manifest before upload', async () => {
  const { client, calls } = fakeClient({ userId: '323e4567-e89b-42d3-a456-426614174000' });
  await assert.rejects(persistPrivateMediaManifest({ manifest: fixture(), storageClient: client }), /does not own/);
  assert.equal(calls.uploads.length, 0);
});

test('rejects missing or failed auth before upload', async () => {
  const { client, calls } = fakeClient({ userId: null });
  await assert.rejects(persistPrivateMediaManifest({ manifest: fixture(), storageClient: client }), /does not own/);
  assert.equal(calls.uploads.length, 0);

  const failed = fakeClient({ authError: new Error('auth failure') });
  await assert.rejects(persistPrivateMediaManifest({ manifest: fixture(), storageClient: failed.client }), /does not own/);
  assert.equal(failed.calls.uploads.length, 0);
});

test('rejects mutated manifest metadata before auth or upload', async () => {
  const manifest = JSON.parse(JSON.stringify(fixture()));
  manifest.asset.path = 'other-user/asset/hash';
  const { client, calls } = fakeClient();
  await assert.rejects(persistPrivateMediaManifest({ manifest, storageClient: client }));
  assert.equal(calls.auth, 0);
  assert.equal(calls.uploads.length, 0);
});

test('rejects accessor-backed manifests without executing getters', async () => {
  const manifest = JSON.parse(JSON.stringify(fixture()));
  let invoked = false;
  Object.defineProperty(manifest, 'ownerId', {
    enumerable: true,
    get() { invoked = true; return ownerId; }
  });
  const { client, calls } = fakeClient();
  await assert.rejects(persistPrivateMediaManifest({ manifest, storageClient: client }), /accessor/);
  assert.equal(invoked, false);
  assert.equal(calls.auth, 0);
  assert.equal(calls.uploads.length, 0);
});

test('does not overwrite a manifest if Storage reports an existing object', async () => {
  const { client, calls } = fakeClient({ uploadResult: { data: null, error: { message: 'already exists' } } });
  await assert.rejects(persistPrivateMediaManifest({ manifest: fixture(), storageClient: client }), /storage failed/);
  assert.equal(calls.uploads[0].options.upsert, false);
});

test('rejects unexpected storage object path and fails closed', async () => {
  const { client, calls } = fakeClient({ uploadResult: { data: { path: 'wrong/path' }, error: null } });
  await assert.rejects(persistPrivateMediaManifest({ manifest: fixture(), storageClient: client }), /unexpected manifest path/);
  assert.equal(calls.uploads.length, 1);
});
