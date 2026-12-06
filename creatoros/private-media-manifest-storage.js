'use strict';

const crypto = require('node:crypto');
const { PRIVATE_BUCKET } = require('./private-media-storage');
const { validatePrivateMediaManifest } = require('./private-media-manifest');

const MAX_MANIFEST_BYTES = 256 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

function snapshotJson(value, label, depth = 0, budget = { nodes: 0 }, seen = new Set()) {
  if (depth > 32 || ++budget.nodes > 20000) throw new Error(label + ' is too complex');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!value || typeof value !== 'object' || seen.has(value) ||
      Object.getOwnPropertySymbols(value).length) throw new Error(label + ' is invalid');

  const prototype = Object.getPrototypeOf(value);
  if (Array.isArray(value)) {
    if (prototype !== Array.prototype) throw new Error(label + ' array is invalid');
    seen.add(value);
    const result = [];
    const keys = Object.keys(value);
    if (keys.length !== value.length) throw new Error(label + ' array must be dense');
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new Error(label + ' accessor is not accepted');
      result.push(snapshotJson(descriptor.value, label, depth + 1, budget, seen));
    }
    seen.delete(value);
    return result;
  }
  if (prototype !== Object.prototype && prototype !== null) throw new Error(label + ' object is invalid');
  const result = Object.create(null);
  seen.add(value);
  for (const key of Object.keys(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error(label + ' contains an unsafe key');
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new Error(label + ' accessor is not accepted');
    result[key] = snapshotJson(descriptor.value, label, depth + 1, budget, seen);
  }
  seen.delete(value);
  return result;
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}

/**
 * Persist a validated manifest as a private, immutable-by-convention Storage object.
 * Requires a user-session Supabase client; ownership is derived from auth.getUser().
 * The bucket must be private and its Storage RLS must restrict the first path
 * segment to auth.uid(). This adapter does not create buckets or alter policies.
 */
async function persistPrivateMediaManifest({ manifest, storageClient } = {}) {
  if (!storageClient || typeof storageClient.from !== 'function' ||
      !storageClient.auth || typeof storageClient.auth.getUser !== 'function') {
    throw new Error('authenticated Supabase user client is required');
  }

  const safeManifest = snapshotJson(manifest, 'private media manifest');
  validatePrivateMediaManifest(safeManifest);

  const ownerId = safeManifest.ownerId;
  if (!UUID.test(ownerId) || !SEGMENT.test(ownerId)) throw new Error('manifest owner id is invalid');
  const assetId = safeManifest.asset.assetId;
  if (!SEGMENT.test(assetId)) throw new Error('manifest asset id is invalid');

  const verified = await storageClient.auth.getUser();
  const userId = verified && verified.data && verified.data.user && verified.data.user.id;
  if ((verified && verified.error) || typeof userId !== 'string' || !UUID.test(userId) ||
      userId.toLowerCase() !== ownerId.toLowerCase()) {
    throw new Error('authenticated user does not own this manifest');
  }

  const bytes = Buffer.from(canonicalJson(safeManifest), 'utf8');
  if (bytes.length < 1 || bytes.length > MAX_MANIFEST_BYTES) throw new Error('manifest exceeds storage size limit');
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const path = ownerId + '/' + assetId + '/' + safeManifest.asset.sha256 + '/manifest.json';
  const bucket = storageClient.from(PRIVATE_BUCKET);
  if (!bucket || typeof bucket.upload !== 'function') throw new Error('private manifest storage interface is invalid');

  const result = await bucket.upload(path, bytes, {
    contentType: 'application/json',
    cacheControl: '0',
    upsert: false
  });
  if (!result || result.error) throw new Error('private manifest storage failed');
  if (!result.data || result.data.path !== path) throw new Error('private storage returned an unexpected manifest path');

  return Object.freeze({
    bucket: PRIVATE_BUCKET,
    path,
    ownerId,
    assetId,
    manifestSha256: digest,
    byteLength: bytes.length,
    reviewStatus: safeManifest.reviewStatus,
    publishEligible: false
  });
}

module.exports = { MAX_MANIFEST_BYTES, persistPrivateMediaManifest };
