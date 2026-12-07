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

function ownData(object, key, label) {
  if (!object || typeof object !== 'object' || Array.isArray(object)) throw new Error(label + ' is required');
  let descriptor;
  try {
    descriptor = Object.getOwnPropertyDescriptor(object, key);
  } catch {
    throw new Error(label + ' could not be safely inspected');
  }
  if (!descriptor) return undefined;
  if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
    throw new Error(label + ' must be an own data property');
  }
  return descriptor.value;
}

function requiredText(value, label, max = MAX_TEXT) {
  if (typeof value !== 'string') throw new Error(label + ' is required');
  const normalized = value.trim();
  if (!normalized || normalized.length > max || Array.from(normalized).some((char) => {
    const code = char.codePointAt(0);
    return code <= 0x1f || code === 0x7f;
  })) {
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

function validateRights(asset, options = {}) {
  if (!asset || typeof asset !== 'object' || Array.isArray(asset)) throw new Error('asset rights declaration is required');
  const suppliedNow = ownData(options, 'now', 'rights validation options');
  const now = suppliedNow === undefined ? Date.now() : suppliedNow;
  if (!Number.isFinite(now)) throw new Error('rights validation time is invalid');
  const sourceUrl = safeHttpsSource(ownData(asset, 'sourceUrl', 'source URL'));
  const rightsBasis = requiredText(ownData(asset, 'rightsBasis', 'rights basis'), 'rights basis', 64).toLowerCase();
  if (!ALLOWED_BASES.has(rightsBasis)) {
    throw new Error('rights basis is not approved; non-commercial, no-derivatives, share-alike and unknown licenses require manual review');
  }

  const rawEvidenceRef = ownData(asset, 'evidenceRef', 'rights evidence reference');
  const rawAttribution = ownData(asset, 'attribution', 'attribution');
  const rawAttestationId = ownData(asset, 'attestationId', 'user attestation id');
  const userAttested = ownData(asset, 'userAttested', 'user attestation');
  const rawExpiresAt = ownData(asset, 'expiresAt', 'media permission expiry');

  const evidenceRef = rawEvidenceRef == null ? null : requiredText(rawEvidenceRef, 'rights evidence reference', MAX_REF);
  const attribution = rawAttribution == null ? null : requiredText(rawAttribution, 'attribution', MAX_TEXT);
  const attestationId = rawAttestationId == null ? null : requiredText(rawAttestationId, 'user attestation id', MAX_REF);

  if (rightsBasis === 'user-owned' && (userAttested !== true || !attestationId)) {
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
  if (rawExpiresAt != null) {
    if (typeof rawExpiresAt !== 'string') throw new Error('media permission expiry must be an ISO date string');
    const expiresAt = Date.parse(rawExpiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= now) throw new Error('media permission has expired or has an invalid expiry');
  }

  return Object.freeze({
    sourceUrl,
    rightsBasis,
    evidenceRef,
    attribution,
    attestationId,
    expiresAt: rawExpiresAt == null ? null : new Date(rawExpiresAt).toISOString()
  });
}

function createMediaProvenanceRecord(options) {
  const asset = ownData(options, 'asset', 'provenance options');
  const fetched = ownData(options, 'fetched', 'provenance options');
  const ownerId = ownData(options, 'ownerId', 'provenance options');
  const assetId = ownData(options, 'assetId', 'provenance options');
  const suppliedNow = ownData(options, 'now', 'provenance options');
  const now = suppliedNow === undefined ? Date.now() : suppliedNow;
  if (!Number.isFinite(now)) throw new Error('provenance time is invalid');

  const rights = validateRights(asset, { now });
  const owner = requiredText(ownerId, 'asset owner id', MAX_REF);
  const id = requiredText(assetId, 'asset id', MAX_REF);
  const body = ownData(fetched, 'body', 'fetched media bytes');
  const byteLength = ownData(fetched, 'byteLength', 'fetched media byte length');
  const contentType = ownData(fetched, 'contentType', 'fetched media type');
  const fetchedUrlInput = ownData(fetched, 'url', 'fetched media URL');
  if (!Buffer.isBuffer(body)) throw new Error('fetched media bytes are required');
  if (!Number.isSafeInteger(byteLength) || byteLength !== body.length || byteLength < 1) {
    throw new Error('fetched media byte length is invalid');
  }
  if (typeof contentType !== 'string') throw new Error('fetched media type is invalid');
  const slash = contentType.indexOf('/');
  const type = slash > 0 ? contentType.slice(0, slash) : '';
  const subtype = slash > 0 ? contentType.slice(slash + 1) : '';
  if (!/^(audio|image|video)$/i.test(type) || !/^[a-z0-9][a-z0-9.+-]*$/i.test(subtype)) {
    throw new Error('fetched media type is invalid');
  }
  const mediaKind = type.toLowerCase();
  const fetchedUrl = safeHttpsSource(fetchedUrlInput);
  const sha256 = crypto.createHash('sha256').update(Buffer.from(body)).digest('hex');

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
    contentType,
    mediaKind,
    byteLength,
    sha256,
    receivedAt: new Date(now).toISOString(),
    reviewStatus: 'pending-content-and-rights-review',
    publishEligible: false
  });
}

module.exports = { safeHttpsSource, validateRights, createMediaProvenanceRecord };
