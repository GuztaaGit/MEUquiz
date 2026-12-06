'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  appendPrivateManifestEvent,
  createPrivateMediaManifest,
  validatePrivateMediaManifest
} = require('./private-media-manifest');

const ownerId = 'user-123';
const assetId = 'asset-abc';
const sha256 = 'a'.repeat(64);
const path = ownerId + '/' + assetId + '/' + sha256;
const provenance = {
  ownerId, assetId, sha256,
  sourceUrl: 'https://media.example/source.mp4',
  fetchedUrl: 'https://cdn.example/file.mp4',
  rightsBasis: 'permission-granted',
  evidenceRef: 'rights-ticket-42',
  attribution: null,
  attestationId: null,
  permissionExpiresAt: null,
  contentType: 'video/mp4',
  byteLength: 4096,
  receivedAt: '2026-12-06T12:00:00.000Z',
  reviewStatus: 'pending-content-and-rights-review',
  publishEligible: false
};
const storedAsset = {
  bucket: 'creatoros-private-media',
  path, ownerId, assetId, sha256,
  byteLength: 4096,
  contentType: 'video/mp4'
};
function manifest() {
  return createPrivateMediaManifest({ provenance, storedAsset });
}

test('creates deterministic private manifest with review hold', () => {
  const result = manifest();
  assert.equal(result.manifestId, assetId + '-' + sha256.slice(0, 16));
  assert.equal(result.asset.path, path);
  assert.equal(result.reviewStatus, 'pending-content-and-rights-review');
  assert.equal(result.publishEligible, false);
  assert.equal(validatePrivateMediaManifest(result), true);
  assert.equal(Object.isFrozen(result.events), true);
});

test('rejects storage metadata that does not match provenance', () => {
  assert.throws(() => createPrivateMediaManifest({
    provenance, storedAsset: { ...storedAsset, ownerId: 'other-user' }
  }), /does not match provenance/);
});

test('rejects signed source URLs rather than persisting bearer query tokens', () => {
  assert.throws(() => createPrivateMediaManifest({
    provenance: { ...provenance, sourceUrl: 'https://media.example/source.mp4?token=secret' },
    storedAsset
  }), /sanitized HTTPS URL/);
});

test('appends owner-scoped preview event without URL or token fields', () => {
  const next = appendPrivateManifestEvent(manifest(), {
    type: 'asset.preview_created',
    actorId: ownerId,
    at: '2026-12-06T12:00:30.000Z'
  });
  assert.equal(next.events.length, 2);
  assert.equal(next.events[1].type, 'asset.preview_created');
  assert.equal(JSON.stringify(next).includes('token'), false);
  assert.equal(next.publishEligible, false);
});

test('rejects another owner, non-allowlisted event, and backward timestamps', () => {
  const base = manifest();
  assert.throws(() => appendPrivateManifestEvent(base, {
    type: 'asset.review_requested', actorId: 'other-user', at: '2026-12-06T12:00:30.000Z'
  }), /does not own/);
  assert.throws(() => appendPrivateManifestEvent(base, {
    type: 'asset.approved', actorId: ownerId, at: '2026-12-06T12:00:30.000Z'
  }), /not allowed/);
  assert.throws(() => appendPrivateManifestEvent(base, {
    type: 'asset.review_requested', actorId: ownerId, at: '2026-12-06T11:59:59.000Z'
  }), /cannot move backwards/);
});
