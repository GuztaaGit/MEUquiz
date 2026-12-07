'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { PRIVATE_BUCKET, storeIntakeAsset } = require('./private-media-storage');

assert.equal(PRIVATE_BUCKET, 'creatoros-video', 'must match the configured private Supabase bucket');

function fixture() {
  const body = Buffer.from('synthetic video bytes');
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  return {
    body,
    intake: {
      body,
      provenance: {
        ownerId: 'a1b2c3d4-1234-4abc-8def-1234567890ab',
        assetId: 'asset_1',
        sha256,
        byteLength: body.length,
        contentType: 'video/mp4',
        reviewStatus: 'pending-content-and-rights-review',
        publishEligible: false
      }
    }
  };
}

function fakeStorage({
  userId = 'a1b2c3d4-1234-4abc-8def-1234567890ab',
  authError = null,
  bucketPublic = false,
  bucketId = PRIVATE_BUCKET,
  metadataError = null,
  omitMetadataReader = false
} = {}) {
  const calls = [];
  const client = {
    auth: {
      async getUser() {
        return { data: { user: userId ? { id: userId } : null }, error: authError };
      }
    },
    from(bucket) {
      assert.equal(bucket, PRIVATE_BUCKET);
      return {
        async upload(path, body, options) {
          calls.push({ path, body: Buffer.from(body), options });
          return { data: { path }, error: null };
        }
      };
    }
  };
  if (!omitMetadataReader) {
    client.storage = {
      async getBucket(name) {
        assert.equal(name, PRIVATE_BUCKET);
        return {
          data: { id: bucketId, name: bucketId, public: bucketPublic },
          error: metadataError
        };
      }
    };
  }
  return { calls, client };
}

test('stores verified bytes only after confirming the fixed bucket is private', async () => {
  const { intake, body } = fixture();
  const storage = fakeStorage();
  const stored = await storeIntakeAsset({ intake, storageClient: storage.client });
  assert.equal(stored.path, 'a1b2c3d4-1234-4abc-8def-1234567890ab/asset_1/' + intake.provenance.sha256);
  assert.equal(stored.publishEligible, false);
  assert.equal(stored.reviewStatus, 'pending-content-and-rights-review');
  assert.equal(storage.calls.length, 1);
  assert.deepEqual(storage.calls[0].body, body);
  assert.equal(storage.calls[0].options.upsert, false);
  assert.equal(storage.calls[0].options.contentType, 'video/mp4');
});

test('rejects a public bucket before uploading any asset bytes', async () => {
  const { intake } = fixture();
  const storage = fakeStorage({ bucketPublic: true });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: storage.client }), /confirmed private/);
  assert.equal(storage.calls.length, 0);
});

test('rejects bucket metadata for a different bucket before upload', async () => {
  const { intake } = fixture();
  const storage = fakeStorage({ bucketId: 'other-bucket' });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: storage.client }), /confirmed private/);
  assert.equal(storage.calls.length, 0);
});

test('fails closed when bucket metadata cannot be read or the reader is missing', async () => {
  const { intake } = fixture();
  const errored = fakeStorage({ metadataError: new Error('metadata unavailable') });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: errored.client }), /confirmed private/);
  const missing = fakeStorage({ omitMetadataReader: true });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: missing.client }), /metadata preflight/);
  assert.equal(errored.calls.length, 0);
  assert.equal(missing.calls.length, 0);
});

test('derives owner from verified Supabase user rather than caller input', async () => {
  const { intake } = fixture();
  const storage = fakeStorage({ userId: 'a1b2c3d4-1234-4abc-8def-1234567890ac' });
  await assert.rejects(storeIntakeAsset({ authUserId: 'a1b2c3d4-1234-4abc-8def-1234567890ab', intake, storageClient: storage.client }), /ownership/);
  assert.equal(storage.calls.length, 0);
});

test('rejects missing or failed verified auth identity before storage access', async () => {
  const { intake } = fixture();
  const noUser = fakeStorage({ userId: null });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: noUser.client }), /identity could not be verified/);
  const failed = fakeStorage({ authError: new Error('invalid session') });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: failed.client }), /identity could not be verified/);
  assert.equal(noUser.calls.length, 0);
  assert.equal(failed.calls.length, 0);
});

test('rejects a non-UUID authenticated subject before storage access', async () => {
  const { intake } = fixture();
  const storage = fakeStorage({ userId: 'not-a-uuid' });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: storage.client }), /identity could not be verified/);
  assert.equal(storage.calls.length, 0);
});

test('rejects malformed verified owner before path construction or storage access', async () => {
  const { intake } = fixture();
  const storage = fakeStorage({ userId: '../other' });
  await assert.rejects(storeIntakeAsset({ intake, storageClient: storage.client }), /identity could not be verified/);
  assert.equal(storage.calls.length, 0);
});

test('rejects tampered bytes and mismatched provenance hash', async () => {
  const { intake } = fixture();
  const storage = fakeStorage();
  const tampered = { ...intake, body: Buffer.alloc(intake.body.length, 0x61) };
  await assert.rejects(storeIntakeAsset({ intake: tampered, storageClient: storage.client }), /hash/);
  assert.equal(storage.calls.length, 0);
});

test('rejects path traversal and public-eligible records before upload', async () => {
  const { intake } = fixture();
  const storage = fakeStorage();
  const traversal = { ...intake, provenance: { ...intake.provenance, assetId: '../other' } };
  await assert.rejects(storeIntakeAsset({ intake: traversal, storageClient: storage.client }), /path characters/);
  const approved = { ...intake, provenance: { ...intake.provenance, publishEligible: true } };
  await assert.rejects(storeIntakeAsset({ intake: approved, storageClient: storage.client }), /pending review/);
  assert.equal(storage.calls.length, 0);
});

test('does not return a public URL and rejects oversized metadata', async () => {
  const { intake } = fixture();
  const storage = fakeStorage();
  const stored = await storeIntakeAsset({ intake, storageClient: storage.client });
  assert.equal('publicUrl' in stored, false);
  const oversized = { ...intake, provenance: { ...intake.provenance, byteLength: 20 * 1024 * 1024 + 1 } };
  await assert.rejects(storeIntakeAsset({ intake: oversized, storageClient: storage.client }), /byte length/);
});
