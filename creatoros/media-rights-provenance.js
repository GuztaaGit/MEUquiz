'use strict';

const crypto = require('node:crypto');

const MAX_TEXT = 1000;
const MAX_REF = 500;
const ALLOWED_BASES = new Set([
  'user-owned',
  'permission-granted',
  'public-domain',
  'cc0-1.0',
  'cc-by-4.0'
]);

function requiredText(value, label, max = MAX_TEXT) {
  if (typeof value !== 'string') throw new Error(label + ' is required');
  const normalized = value.trim();
  if (!normalized || normalized.length > max || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new Error(label + ' is invalid');
  }
  return normalized;
}

function safeHttpsSource(input) {
  if (typeof input !== 'string' || input.length > 2048) throw new Error('source URL is invalid');
  let url;
  try { url = new URL(input); } catch { throw new Error('source URL is invalid'); }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname || url.port && url.port !== '443') {
    throw new Error('source URL must be HTTPS without credentials or a custom port');
  }
  // Never persist signed query parameters, fragments, or embedded credentials.
  url.search = '';
  url.hash = '';
  return url.toString();
}

function validateRights(asset, { now = Date.now() } = {}) {
  if (!asset || typeof asset !== 'object' || Array.isArray(asset)) throw new Error('asset rights declaration is required');
  if (!Number.isFinite(now)) throw new Error('rights validation time is invalid');
  const sourceUrl = safeHttpsSource(asset.sourceUrl);
  const rightsBasis = requiredText(asset.rightsBasis, 'rights basis', 64).toLowerCase();
  if (!ALLOWED_BASES.has(rightsBasis)) {
    throw new Error('rights basis is not approved; non-commercial, no-derivatives, share-alike and unknown licenses require manual review');
  }

  const evidenceRef = asset.evidenceRef == null ? null : requiredText(asset.evidenceRef, 'rights evidence reference', MAX_REF);
  const attribution = asset.attribution == null ? null : requiredText(asset.attribution, 'attribution', MAX_TEXT);
  const attestationId = asset.attestationId == null ? null : requiredText(asset.attestationId, 'user attestation id', MAX_REF);

  if (rightsBasis === 'user-owned' && (asset.userAttested !== true || !attestationId)) {
    throw new Error('user-owned media requires an explicit user attestation and attestation reference');
  }
  if (rightsBasis === 'permission-granted' && !evidenceRef) {
    throw new Error('permission-granted media requires a permission evidence reference');
  }
  if (rightsBasis === 'public-domain' && !evidenceRef) {
    throw new Error('public-domain media requires a provenance evidence reference');
  }
  if (rightsBasis === 'cc-by-4.0' && (!attribution || !evidenceRef)) {
    throw new Error('CC BY 4.0 media requires attribution and license evidence');
  }
  if (rightsBasis === 'cc0-1.0' && !evidenceRef) {
    throw new Error('CC0 media requires license evidence');
  }
  if (asset.expiresAt != null) {
    if (typeof asset.expiresAt !== 'string') throw new Error('media permission expiry must be an ISO date string');
    const expiresAt = Date.parse(asset.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= now) throw new Error('media permission has expired or has an invalid expiry');
  }

  return Object.freeze({
    sourceUrl,
    rightsBasis,
    evidenceRef,
    attribution,
    attestationId,
    expiresAt: asset.expiresAt == null ? null : new Date(asset.expiresAt).toISOString()
  });
}

function createMediaProvenanceRecord({ asset, fetched, ownerId, assetId, now = Date.now() }) {
  const rights = validateRights(asset, { now });
  const owner = requiredText(ownerId, 'asset owner id', MAX_REF);
  const id = requiredText(assetId, 'asset id', MAX_REF);
  if (!fetched || typeof fetched !== 'object' || !Buffer.isBuffer(fetched.body)) {
    throw new Error('fetched media bytes are required');
  }
  if (!Number.isSafeInteger(fetched.byteLength) || fetched.byteLength !== fetched.body.length || fetched.byteLength < 1) {
    throw new Error('fetched media byte length is invalid');
  }
  if (typeof fetched.contentType !== 'string' || !/^(audio|image|video)\/[a-z0-9][a-z0-9.+-]*$/i.test(fetched.contentType)) {
    throw new Error('fetched media type is invalid');
  }
  const mediaKind = fetched.contentType.slice(0, fetched.contentType.indexOf('/')).toLowerCase();
  const fetchedUrl = safeHttpsSource(fetched.url);
  const sha256 = crypto.createHash('sha256').update(fetched.body).digest('hex');

  return Object.freeze({
    schemaVersion: 1,
    assetId: id,
    ownerId: owner,
    sourceUrl: rights.sourceUrl,
    fetchedUrl,
    rightsBasis: rights.rightsBasis,
    evidenceRef: rights.evidenceRef,
    attribution: rights.attribution,
    attestationId: rights.attestationId,
    permissionExpiresAt: rights.expiresAt,
    contentType: fetched.contentType,
    mediaKind,
    byteLength: fetched.byteLength,
    sha256,
    receivedAt: new Date(now).toISOString(),
    reviewStatus: 'pending-content-and-rights-review',
    publishEligible: false
  });
}

module.exports = { safeHttpsSource, validateRights, createMediaProvenanceRecord };
