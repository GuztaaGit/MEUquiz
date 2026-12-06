'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { PRIVATE_BUCKET, storeIntakeAsset } = require('./private-media-storage');

function fixture() {
  const body = Buffer.from('synthetic video bytes');
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  return {
    body,
    intake: {
      body,
      provenance: {
        ownerId: 'user-42',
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

function fakeStorage() {
  const calls = [];
  return {
    calls,
    client: {
      from(bucket) {
        assert.equal(bucket, PRIVATE_BUCKET);
        return {
          async upload(path, body, options) {
            calls.push({ path, body: Buffer.from(body), options });
            return { data: { path }, error: null };
          }
        };
      }
    }
  };
}

test('stores verified bytes in fixed private bucket with immutable content-addressed path', async () => {
  const { intake, body } = fixture();
  const storage = fakeStorage();
  const stored = await storeIntakeAsset({ authUserId: 'user-42', intake, storageClient: storage.client });
  assert.equal(stored.path, 'user-42/asset_1/' + intake.provenance.sha256);
  assert.equal(stored.publishEligible, false);
  assert.equal(stored.reviewStatus, 'pending-content-and-rights-review');
  assert.equal(storage.calls.length, 1);
  assert.deepEqual(storage.calls[0].body, body);
  assert.equal(storage.calls[0].options.upsert, false);
  assert.equal(storage.calls[0].options.contentType, 'video/mp4');
});

test('rejects ownership mismatch before storage access', async () => {
  const { intake } = fixture();
  const storage = fakeStorage();
  await assert.rejects(storeIntakeAsset({ authUserId: 'other-user', intake, storageClient: storage.client }), /ownership/);
  assert.equal(storage.calls.length, 0);
});

test('rejects tampered bytes and mismatched provenance hash', async () => {
  const { intake } = fixture();
  const storage = fakeStorage();
  const tampered = { ...intake, body: Buffer.alloc(intake.body.length, 0x61) };
  await assert.rejects(storeIntakeAsset({ authUserId: 'user-42', intake: tampered, storageClient: storage.client }), /hash/);
  assert.equal(storage.calls.length, 0);
});

test('rejects path traversal and public-eligible records before upload', async () => {
  const { intake } = fixture();
  const storage = fakeStorage();
  const traversal = { ...intake, provenance: { ...intake.provenance, assetId: '../other' } };
  await assert.rejects(storeIntakeAsset({ authUserId: 'user-42', intake: traversal, storageClient: storage.client }), /path characters/);
  const approved = { ...intake, provenance: { ...intake.provenance, publishEligible: true } };
  await assert.rejects(storeIntakeAsset({ authUserId: 'user-42', intake: approved, storageClient: storage.client }), /pending review/);
  assert.equal(storage.calls.length, 0);
});

test('does not return a public URL and rejects oversized metadata', async () => {
  const { intake } = fixture();
  const storage = fakeStorage();
  const stored = await storeIntakeAsset({ authUserId: 'user-42', intake, storageClient: storage.client });
  assert.equal('publicUrl' in stored, false);
  const oversized = { ...intake, provenance: { ...intake.provenance, byteLength: 20 * 1024 * 1024 + 1 } };
  await assert.rejects(storeIntakeAsset({ authUserId: 'user-42', intake: oversized, storageClient: storage.client }), /byte length/);
});
