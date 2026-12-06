'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PRIVATE_BUCKET
} = require('./private-media-storage');
const {
  DEFAULT_PREVIEW_TTL_SECONDS,
  createPrivateAssetPreview
} = require('./private-media-preview');

const HASH = 'a'.repeat(64);

function storedAsset(overrides = {}) {
  return {
    bucket: PRIVATE_BUCKET,
    ownerId: 'user-42',
    assetId: 'asset_1',
    sha256: HASH,
    path: 'user-42/asset_1/' + HASH,
    publishEligible: false,
    reviewStatus: 'pending-content-and-rights-review',
    ...overrides
  };
}

function fakeStorage({ userId = 'user-42', authError = null, signedUrl = '/object/sign/creatoros-private-media/user-42/asset_1?token=fake', signError = null } = {}) {
  const calls = [];
  return {
    calls,
    client: {
      auth: {
        async getUser() {
          return { data: { user: userId ? { id: userId } : null }, error: authError };
        }
      },
      from(bucket) {
        assert.equal(bucket, PRIVATE_BUCKET);
        return {
          async createSignedUrl(path, expiresInSeconds) {
            calls.push({ path, expiresInSeconds });
            return {
              data: signedUrl ? { signedUrl } : null,
              error: signError
            };
          }
        };
      }
    }
  };
}

test('creates short-lived signed preview for the verified owner only', async () => {
  const storage = fakeStorage();
  const result = await createPrivateAssetPreview({
    storedAsset: storedAsset(),
    storageClient: storage.client
  });
  assert.equal(result.bucket, PRIVATE_BUCKET);
  assert.equal(result.path, storedAsset().path);
  assert.equal(result.expiresInSeconds, DEFAULT_PREVIEW_TTL_SECONDS);
  assert.equal(result.signedUrl, '/object/sign/creatoros-private-media/user-42/asset_1?token=fake');
  assert.equal(storage.calls.length, 1);
  assert.equal(storage.calls[0].expiresInSeconds, 120);
});

test('rejects missing or failed authentication before signing', async () => {
  const noUser = fakeStorage({ userId: null });
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset(),
    storageClient: noUser.client
  }), /identity could not be verified/);
  const failed = fakeStorage({ authError: new Error('expired session') });
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset(),
    storageClient: failed.client
  }), /identity could not be verified/);
  assert.equal(noUser.calls.length, 0);
  assert.equal(failed.calls.length, 0);
});

test('rejects another owner and forged object paths before signing', async () => {
  const otherOwner = fakeStorage({ userId: 'user-other' });
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset(),
    storageClient: otherOwner.client
  }), /ownership/);
  const forgedPath = fakeStorage();
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset({ path: 'user-42/other/' + HASH }),
    storageClient: forgedPath.client
  }), /path does not match/);
  assert.equal(otherOwner.calls.length, 0);
  assert.equal(forgedPath.calls.length, 0);
});

test('rejects public bucket metadata, malformed hashes and unsafe IDs', async () => {
  const storage = fakeStorage();
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset({ bucket: 'public-assets' }),
    storageClient: storage.client
  }), /configured private bucket/);
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset({ sha256: 'not-a-hash' }),
    storageClient: storage.client
  }), /hash is invalid/);
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset({ assetId: '../escape' }),
    storageClient: storage.client
  }), /asset id is invalid/);
  assert.equal(storage.calls.length, 0);
});

test('enforces a short TTL between 30 and 300 seconds', async () => {
  const storage = fakeStorage();
  for (const ttl of [0, 29, 301, 30.5, NaN]) {
    await assert.rejects(createPrivateAssetPreview({
      storedAsset: storedAsset(),
      storageClient: storage.client,
      expiresInSeconds: ttl
    }), /expiry must be between 30 and 300/);
  }
  assert.equal(storage.calls.length, 0);
});

test('fails closed when signing fails or SDK returns malformed URL data', async () => {
  const failed = fakeStorage({ signError: new Error('storage unavailable') });
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset(),
    storageClient: failed.client
  }), /preview URL creation failed/);
  const malformed = fakeStorage({ signedUrl: '' });
  await assert.rejects(createPrivateAssetPreview({
    storedAsset: storedAsset(),
    storageClient: malformed.client
  }), /invalid signed preview URL/);
});
