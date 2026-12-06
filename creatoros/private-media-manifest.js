'use strict';

const crypto = require('node:crypto');

const { PRIVATE_BUCKET } = require('./private-media-storage');
const MAX_ASSET_BYTES = 20 * 1024 * 1024;
const MAX_EVENTS = 1000;
const EVENT_TYPES = new Set(['asset.stored', 'asset.preview_created', 'asset.review_requested']);
const RIGHTS_BASES = new Set(['user-owned', 'permission-granted', 'public-domain', 'cc0-1.0', 'cc-by-4.0']);

function hasControl(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function required(value, label, max = 256) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || hasControl(value)) {
    throw new Error(label + ' is invalid');
  }
  return value.trim();
}

function segment(value, label) {
  const normalized = required(value, label, 128);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(normalized)) {
    throw new Error(label + ' contains unsupported path characters');
  }
  return normalized;
}

function iso(value, label) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value) {
    throw new Error(label + ' must be a canonical ISO timestamp');
  }
  return value;
}

function safeSource(value, label) {
  let url;
  try { url = new URL(required(value, label, 2048)); } catch (_) {
    throw new Error(label + ' is invalid');
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password ||
      (url.port && url.port !== '443') || url.search || url.hash) {
    throw new Error(label + ' must be a sanitized HTTPS URL without query or fragment');
  }
  return url.toString();
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function assertOnlyKeys(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + ' is invalid');
  const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unexpected.length) throw new Error(label + ' contains unsupported fields');
}

function createPrivateMediaManifest({ provenance, storedAsset }) {
  if (!provenance || typeof provenance !== 'object' || !storedAsset || typeof storedAsset !== 'object') {
    throw new Error('provenance and stored asset are required');
  }

  const ownerId = segment(provenance.ownerId, 'provenance owner');
  const assetId = segment(provenance.assetId, 'asset id');
  const sha256 = required(provenance.sha256, 'asset hash', 64);
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('asset hash is invalid');
  const expectedPath = ownerId + '/' + assetId + '/' + sha256;
  if (storedAsset.bucket !== PRIVATE_BUCKET || storedAsset.ownerId !== ownerId ||
      storedAsset.assetId !== assetId || storedAsset.sha256 !== sha256 ||
      storedAsset.path !== expectedPath) {
    throw new Error('stored asset does not match provenance');
  }
  if (provenance.reviewStatus !== 'pending-content-and-rights-review' ||
      provenance.publishEligible !== false) {
    throw new Error('asset must remain pending review and publish-ineligible');
  }
  if (!RIGHTS_BASES.has(provenance.rightsBasis)) throw new Error('rights basis is unsupported');
  if (!Number.isSafeInteger(provenance.byteLength) || provenance.byteLength < 1 ||
      provenance.byteLength > MAX_ASSET_BYTES || provenance.byteLength !== storedAsset.byteLength) {
    throw new Error('asset byte length is invalid');
  }
  const contentType = required(provenance.contentType, 'content type', 100).toLowerCase();
  const [type, subtype] = contentType.split('/');
  if (!['audio', 'image', 'video'].includes(type) || !subtype ||
      !/^[a-z0-9.+-]+$/.test(subtype) || contentType !== storedAsset.contentType) {
    throw new Error('asset content type is invalid');
  }
  const sourceUrl = safeSource(provenance.sourceUrl, 'source URL');
  const fetchedUrl = safeSource(provenance.fetchedUrl, 'fetched URL');
  const createdAt = iso(provenance.receivedAt, 'receivedAt');

  const evidenceRef = provenance.evidenceRef == null ? null : required(provenance.evidenceRef, 'evidence reference', 500);
  const attribution = provenance.attribution == null ? null : required(provenance.attribution, 'attribution', 1000);
  const attestationId = provenance.attestationId == null ? null : required(provenance.attestationId, 'attestation id', 500);
  const permissionExpiresAt = provenance.permissionExpiresAt == null ? null : iso(provenance.permissionExpiresAt, 'permission expiry');

  return deepFreeze({
    schemaVersion: 1,
    manifestId: assetId + '-' + sha256.slice(0, 16),
    ownerId,
    asset: {
      bucket: PRIVATE_BUCKET,
      path: expectedPath,
      assetId,
      sha256,
      byteLength: provenance.byteLength,
      contentType
    },
    provenance: {
      sourceUrl,
      fetchedUrl,
      rightsBasis: provenance.rightsBasis,
      evidenceRef,
      attribution,
      attestationId,
      permissionExpiresAt
    },
    reviewStatus: 'pending-content-and-rights-review',
    publishEligible: false,
    createdAt,
    updatedAt: createdAt,
    events: [{
      eventId: 'stored-' + sha256.slice(0, 16),
      type: 'asset.stored',
      actorId: ownerId,
      at: createdAt
    }]
  });
}

function validatePrivateMediaManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) ||
      manifest.schemaVersion !== 1 || typeof manifest.manifestId !== 'string' ||
      !manifest.asset || !manifest.provenance || !Array.isArray(manifest.events)) {
    throw new Error('private media manifest schema is invalid');
  }
  assertOnlyKeys(manifest, ['schemaVersion', 'manifestId', 'ownerId', 'asset', 'provenance', 'reviewStatus', 'publishEligible', 'createdAt', 'updatedAt', 'events'], 'manifest');
  assertOnlyKeys(manifest.asset, ['bucket', 'path', 'assetId', 'sha256', 'byteLength', 'contentType'], 'manifest asset');
  assertOnlyKeys(manifest.provenance, ['sourceUrl', 'fetchedUrl', 'rightsBasis', 'evidenceRef', 'attribution', 'attestationId', 'permissionExpiresAt'], 'manifest provenance');
  if (manifest.reviewStatus !== 'pending-content-and-rights-review' ||
      manifest.publishEligible !== false) {
    throw new Error('manifest review hold is invalid');
  }
  if (manifest.events.length < 1 || manifest.events.length > MAX_EVENTS) {
    throw new Error('manifest event history size is invalid');
  }
  const owner = segment(manifest.ownerId, 'manifest owner');
  const assetId = segment(manifest.asset.assetId, 'manifest asset id');
  const sha256 = required(manifest.asset.sha256, 'manifest asset hash', 64);
  if (!/^[a-f0-9]{64}$/.test(sha256) ||
      manifest.manifestId !== assetId + '-' + sha256.slice(0, 16) ||
      manifest.asset.bucket !== PRIVATE_BUCKET ||
      manifest.asset.path !== owner + '/' + assetId + '/' + sha256 ||
      !Number.isSafeInteger(manifest.asset.byteLength) || manifest.asset.byteLength < 1 ||
      manifest.asset.byteLength > MAX_ASSET_BYTES ||
      !RIGHTS_BASES.has(manifest.provenance.rightsBasis)) {
    throw new Error('manifest asset metadata is invalid');
  }
  const contentType = required(manifest.asset.contentType, 'manifest content type', 100).toLowerCase();
  const [type, subtype] = contentType.split('/');
  if (!['audio', 'image', 'video'].includes(type) || !subtype || !/^[a-z0-9.+-]+$/.test(subtype)) {
    throw new Error('manifest content type is invalid');
  }
  safeSource(manifest.provenance.sourceUrl, 'manifest source URL');
  safeSource(manifest.provenance.fetchedUrl, 'manifest fetched URL');

  let lastAt = '';
  for (const event of manifest.events) {
    if (!event || typeof event !== 'object' || !/^[a-z0-9-]{8,80}$/.test(event.eventId || '') ||
        !EVENT_TYPES.has(event.type) || event.actorId !== owner) {
      throw new Error('manifest event is invalid');
    }
    const at = iso(event.at, 'event timestamp');
    if (at < lastAt) throw new Error('manifest events must be chronological');
    lastAt = at;
  }
  const createdAt = iso(manifest.createdAt, 'manifest createdAt');
  const updatedAt = iso(manifest.updatedAt, 'manifest updatedAt');
  if (updatedAt < createdAt || lastAt > updatedAt) throw new Error('manifest timestamps are inconsistent');
  return true;
}

function appendPrivateManifestEvent(manifest, { type, actorId, at = new Date().toISOString() }) {
  validatePrivateMediaManifest(manifest);
  if (!['asset.preview_created', 'asset.review_requested'].includes(type)) {
    throw new Error('manifest event type is not allowed');
  }
  if (segment(actorId, 'event actor') !== manifest.ownerId) throw new Error('event actor does not own manifest');
  const timestamp = iso(at, 'event timestamp');
  if (timestamp < manifest.updatedAt) throw new Error('event timestamp cannot move backwards');
  if (manifest.events.length >= MAX_EVENTS) throw new Error('manifest event history is full');

  const next = {
    ...manifest,
    updatedAt: timestamp,
    events: manifest.events.concat([{
      eventId: crypto.randomUUID(),
      type,
      actorId: manifest.ownerId,
      at: timestamp
    }])
  };
  validatePrivateMediaManifest(next);
  return deepFreeze(next);
}

module.exports = {
  MAX_ASSET_BYTES,
  MAX_EVENTS,
  PRIVATE_BUCKET,
  appendPrivateManifestEvent,
  createPrivateMediaManifest,
  validatePrivateMediaManifest
};
