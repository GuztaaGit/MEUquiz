'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createPrivateMediaManifest, PRIVATE_BUCKET, MAX_ASSET_BYTES } = require('./private-media-manifest');
const { readAuthenticatedPrivateRecoverySnapshot } = require('./private-media-recovery-reader');

const ownerId = '123e4567-e89b-42d3-a456-426614174000';
const assetId = 'blob-reader-01';
const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function fixture(bytes, contentType = 'image/png') {
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const provenance = {
    ownerId, assetId, sha256, byteLength: bytes.length, contentType,
    sourceUrl: 'https://media.example/source.png',
    fetchedUrl: 'https://cdn.example/fetched.png',
    receivedAt: '2026-12-06T12:00:00.000Z',
    rightsBasis: 'user-owned',
    evidenceRef: 'synthetic-blob-evidence',
    attribution: 'synthetic test asset',
    attestationId: 'synthetic-blob-attestation',
    permissionExpiresAt: null,
    reviewStatus: 'pending-content-and-rights-review',
    publishEligible: false
  };
  const storedAsset = {
    bucket: PRIVATE_BUCKET,
    path: ownerId + '/' + assetId + '/' + sha256,
    ownerId, assetId, sha256, byteLength: bytes.length, contentType
  };
  return { sha256, manifest: createPrivateMediaManifest({ provenance, storedAsset }) };
}

function clientFor({ manifestData, assetData, owner = ownerId }) {
  const bytes = Buffer.from(JSON.stringify(manifestData.manifest));
  const manifestPath = owner + '/' + assetId + '/' + manifestData.sha256 + '/manifest.json';
  const assetPath = owner + '/' + assetId + '/' + manifestData.sha256;
  return {
    auth: { async getUser() { return { data: { user: { id: owner } }, error: null }; } },
    from(bucketName) {
      assert.equal(bucketName, PRIVATE_BUCKET);
      return {
        async download(path) {
          if (path === manifestPath) return { data: manifestData.manifestBytes || bytes, error: null };
          if (path === assetPath) return { data: assetData, error: null };
          return { data: null, error: { statusCode: 404, code: 'object-not-found' } };
        }
      };
    }
  };
}

test('rejects getter-backed arrayBuffer without executing it', async () => {
  const data = fixture(pngBytes);
  let invoked = false;
  const hostile = {};
  Object.defineProperty(hostile, 'arrayBuffer', {
    enumerable: true,
    get() { invoked = true; throw new Error('getter must not execute'); }
  });
  const storageClient = clientFor({ manifestData: { ...data, manifestBytes: hostile }, assetData: pngBytes });
  await assert.rejects(
    readAuthenticatedPrivateRecoverySnapshot({ assetId, sha256: data.sha256, storageClient }),
    /supported bytes/
  );
  assert.equal(invoked, false);
});

test('accepts genuine Blob data and verifies exact hash and media signature', async () => {
  const data = fixture(pngBytes);
  const storageClient = clientFor({
    manifestData: { ...data, manifestBytes: new Blob([JSON.stringify(data.manifest)]) },
    assetData: new Blob([pngBytes])
  });
  const result = await readAuthenticatedPrivateRecoverySnapshot({ assetId, sha256: data.sha256, storageClient });
  assert.equal(result.assetExists, true);
  assert.equal(result.plan.publishEligible, false);
});

test('rejects an oversized Blob before attempting byte materialization', async () => {
  const bytes = Buffer.from('0123456789');
  const data = fixture(bytes);
  const storageClient = clientFor({
    manifestData: { ...data, manifestBytes: new Blob([JSON.stringify(data.manifest)]) },
    assetData: new Blob([bytes])
  });
  await assert.rejects(
    readAuthenticatedPrivateRecoverySnapshot({
      assetId, sha256: data.sha256, storageClient, maxAssetBytes: 5
    }),
    /exceeds size limit/
  );
  assert.ok(MAX_ASSET_BYTES >= bytes.length);
});

test('rejects a byte-correct asset whose declared MIME disagrees with its signature', async () => {
  const data = fixture(pngBytes, 'image/jpeg');
  const storageClient = clientFor({ manifestData: data, assetData: pngBytes });
  await assert.rejects(
    readAuthenticatedPrivateRecoverySnapshot({ assetId, sha256: data.sha256, storageClient }),
    /does not match declared content type/
  );
});
