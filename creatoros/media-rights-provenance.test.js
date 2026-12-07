'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { safeHttpsSource, validateRights, createMediaProvenanceRecord } = require('./media-rights-provenance');

const NOW = Date.parse('2026-12-06T04:00:00Z');
const baseAsset = {
  sourceUrl: 'https://cdn.example.test/clip.mp4?token=secret#fragment',
  rightsBasis: 'user-owned',
  userAttested: true,
  attestationId: 'attestation-asset-1'
};
const bytes = Buffer.from('synthetic media bytes');
const fetched = {
  url: 'https://cdn.example.test/clip.mp4?download=secret',
  contentType: 'video/mp4',
  byteLength: bytes.length,
  body: bytes
};

test('normalizes source URLs and removes secret query and fragment before provenance storage', () => {
  assert.equal(safeHttpsSource(baseAsset.sourceUrl), 'https://cdn.example.test/clip.mp4');
  assert.throws(() => safeHttpsSource('http://cdn.example.test/a'), /HTTPS/);
  assert.throws(() => safeHttpsSource('https://user:pass@cdn.example.test/a'), /HTTPS/);
  assert.throws(() => safeHttpsSource('https://cdn.example.test:8443/a'), /HTTPS/);
});

test('requires an explicit per-asset user attestation and its reference', () => {
  assert.equal(validateRights(baseAsset, { now: NOW }).rightsBasis, 'user-owned');
  assert.throws(() => validateRights({ ...baseAsset, userAttested: false }, { now: NOW }), /attestation/);
  assert.throws(() => validateRights({ ...baseAsset, attestationId: '' }, { now: NOW }), /attestation id/);
  const { attestationId, ...missingReference } = baseAsset;
  assert.throws(() => validateRights(missingReference, { now: NOW }), /attestation reference/);
});

test('requires evidence for permission, public domain, CC0 and attribution for CC BY', () => {
  assert.throws(() => validateRights({ ...baseAsset, rightsBasis: 'permission-granted' }, { now: NOW }), /permission evidence/);
  assert.equal(validateRights({ ...baseAsset, rightsBasis: 'permission-granted', evidenceRef: 'consent:asset-1' }, { now: NOW }).rightsBasis, 'permission-granted');
  assert.throws(() => validateRights({ ...baseAsset, rightsBasis: 'public-domain' }, { now: NOW }), /provenance evidence/);
  assert.throws(() => validateRights({ ...baseAsset, rightsBasis: 'cc0-1.0' }, { now: NOW }), /license evidence/);
  assert.throws(() => validateRights({ ...baseAsset, rightsBasis: 'cc-by-4.0', evidenceRef: 'license:cc-by-4.0' }, { now: NOW }), /attribution/);
  assert.equal(validateRights({ ...baseAsset, rightsBasis: 'cc-by-4.0', evidenceRef: 'license:cc-by-4.0', attribution: 'Creator Name' }, { now: NOW }).rightsBasis, 'cc-by-4.0');
});

test('rejects unknown, non-commercial, no-derivatives and share-alike licenses pending review', () => {
  for (const rightsBasis of ['unknown', 'cc-by-nc-4.0', 'cc-by-nd-4.0', 'cc-by-sa-4.0', 'all-rights-reserved']) {
    assert.throws(() => validateRights({ ...baseAsset, rightsBasis }, { now: NOW }), /not approved/);
  }
});

test('rejects expired and malformed permission expiry', () => {
  assert.throws(() => validateRights({ ...baseAsset, expiresAt: '2026-12-06T03:59:59Z' }, { now: NOW }), /expired/);
  assert.throws(() => validateRights({ ...baseAsset, expiresAt: 'not-a-date' }, { now: NOW }), /expired/);
  assert.throws(() => validateRights({ ...baseAsset, expiresAt: 1796530000000 }, { now: NOW }), /ISO date string/);
});

test('creates immutable provenance with content hash and a mandatory review hold', () => {
  const record = createMediaProvenanceRecord({
    asset: baseAsset,
    fetched,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now: NOW
  });
  assert.equal(record.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
  assert.equal(record.sourceUrl, 'https://cdn.example.test/clip.mp4');
  assert.equal(record.fetchedUrl, 'https://cdn.example.test/clip.mp4');
  assert.equal(record.permissionExpiresAt, null);
  assert.equal(record.mediaKind, 'video');
  assert.equal(record.reviewStatus, 'pending-content-and-rights-review');
  assert.equal(record.publishEligible, false);
  assert.equal(Object.isFrozen(record), true);
  assert.equal(JSON.stringify(record).includes('secret'), false);
});

test('derives provenance media kind from content type, not adapter mediaKind', () => {
  const record = createMediaProvenanceRecord({
    asset: baseAsset,
    fetched: { ...fetched, mediaKind: 'audio' },
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now: NOW
  });
  assert.equal(record.mediaKind, 'video');
});


test('rejects accessor-backed rights fields without invoking getters', () => {
  let invoked = false;
  const unsafeAsset = { ...baseAsset };
  Object.defineProperty(unsafeAsset, 'sourceUrl', {
    enumerable: true,
    get() { invoked = true; return baseAsset.sourceUrl; }
  });
  assert.throws(() => validateRights(unsafeAsset, { now: NOW }), /own data property/);
  assert.equal(invoked, false);
});

test('rejects accessor-backed fetched metadata and top-level options without invoking getters', () => {
  let invoked = false;
  const unsafeFetched = { ...fetched };
  Object.defineProperty(unsafeFetched, 'contentType', {
    enumerable: true,
    get() { invoked = true; return 'video/mp4'; }
  });
  assert.throws(() => createMediaProvenanceRecord({
    asset: baseAsset,
    fetched: unsafeFetched,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now: NOW
  }), /own data property/);
  assert.equal(invoked, false);

  const unsafeOptions = {};
  Object.defineProperty(unsafeOptions, 'asset', {
    enumerable: true,
    get() { invoked = true; return baseAsset; }
  });
  assert.throws(() => createMediaProvenanceRecord(unsafeOptions), /own data property/);
  assert.equal(invoked, false);
});

test('rejects inconsistent byte metadata, empty payload and non-media MIME', () => {
  assert.throws(() => createMediaProvenanceRecord({ asset: baseAsset, fetched: { ...fetched, byteLength: 1 }, ownerId: 'o', assetId: 'a', now: NOW }), /byte length/);
  assert.throws(() => createMediaProvenanceRecord({ asset: baseAsset, fetched: { ...fetched, body: Buffer.alloc(0), byteLength: 0 }, ownerId: 'o', assetId: 'a', now: NOW }), /byte length/);
  assert.throws(() => createMediaProvenanceRecord({ asset: baseAsset, fetched: { ...fetched, contentType: 'text/html' }, ownerId: 'o', assetId: 'a', now: NOW }), /media type/);
});
