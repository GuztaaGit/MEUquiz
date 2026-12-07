'use strict';

const crypto = require('node:crypto');

const PRIVATE_BUCKET = 'creatoros-video';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9]{3}-[89ab][0-9]{3}-[0-9a-f]{12}$/i;

function required(value, label, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[\\u0000-\\u001f\\u007f]/.test(value)) {
    throw new Error(label + ' is invalid');
  }
  return value.trim();
}

function safeSegment(value, label) {
  const normalized = required(value, label, 128);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(normalized)) {
    throw new Error(label + ' contains unsupported path characters');
  }
  return normalized;
}

/**
 * Read bucket metadata using the configured Supabase Storage client and fail
 * closed unless the expected bucket exists and is explicitly private.
 * This is a privacy preflight only; Storage RLS must still enforce owner access.
 */
async function assertPrivateBucket(storageClient) {
  const storage = storageClient && storageClient.storage;
  if (!storage || typeof storage.getBucket !== 'function') {
    throw new Error('Storage bucket metadata preflight is required');
  }
  let result;
  try {
    result = await storage.getBucket(PRIVATE_BUCKET);
  } catch (_) {
    throw new Error('private bucket metadata could not be verified');
  }
  const data = result && result.data;
  if (!result || result.error || !data ||
      (data.id !== PRIVATE_BUCKET && data.name !== PRIVATE_BUCKET) ||
      data.public !== false) {
    throw new Error('expected CreatorOS bucket is not confirmed private');
  }
  return true;
}

/**
 * Store an already-intaken asset in the fixed private bucket.
 * Derives ownership only from Supabase auth.getUser() on the supplied
 * user-session client; never trust a caller-supplied user id.
 * The bucket must be private and enforce owner-scoped RLS.
 * This adapter does not create a public URL or approval.
 * Database manifest persistence and lifecycle integration are separate steps.
 */
async function storeIntakeAsset({ intake, storageClient }) {
  if (!storageClient || typeof storageClient.from !== 'function' ||
      !storageClient.auth || typeof storageClient.auth.getUser !== 'function') {
    throw new Error('authenticated Supabase user client is required');
  }
  const verified = await storageClient.auth.getUser();
  const authError = verified && verified.error;
  const verifiedUserId = verified && verified.data && verified.data.user && verified.data.user.id;
  if (authError || typeof verifiedUserId !== 'string' || !UUID.test(verifiedUserId)) {
    throw new Error('Supabase user identity could not be verified');
  }
  const owner = safeSegment(verifiedUserId, 'verified user id');

  if (!intake || typeof intake !== 'object' || !intake.provenance) {
    throw new Error('validated intake result is required');
  }
  const provenance = intake.provenance;
  if (provenance.ownerId !== owner) throw new Error('asset ownership does not match authenticated user');
  const assetId = safeSegment(provenance.assetId, 'asset id');
  if (provenance.publishEligible !== false || provenance.reviewStatus !== 'pending-content-and-rights-review') {
    throw new Error('asset must remain pending review');
  }
  if (!/^[a-f0-9]{64}$/.test(provenance.sha256 || '')) throw new Error('provenance hash is invalid');
  if (!Number.isSafeInteger(provenance.byteLength) || provenance.byteLength < 1 || provenance.byteLength > 20 * 1024 * 1024) {
    throw new Error('provenance byte length is invalid');
  }
  const contentType = required(provenance.contentType, 'content type', 100).toLowerCase();
  if (!/^(audio|image|video)\\/[a-z0-9.+-]+$/.test(contentType)) throw new Error('content type is invalid');
  if (!Buffer.isBuffer(intake.body)) throw new Error('intake body is invalid');

  const body = Buffer.from(intake.body);
  if (body.length !== provenance.byteLength) throw new Error('intake body length does not match provenance');
  const digest = crypto.createHash('sha256').update(body).digest('hex');
  if (digest !== provenance.sha256) throw new Error('intake body hash does not match provenance');

  await assertPrivateBucket(storageClient);
  const objectPath = owner + '/' + assetId + '/' + digest;
  const bucket = storageClient.from(PRIVATE_BUCKET);
  if (!bucket || typeof bucket.upload !== 'function') throw new Error('storage upload interface is invalid');

  const { data, error } = await bucket.upload(objectPath, body, {
    contentType,
    cacheControl: '0',
    upsert: false
  });
  if (error) throw new Error('private asset storage failed');
  if (!data || data.path !== objectPath) throw new Error('private storage returned an unexpected object path');

  return Object.freeze({
    bucket: PRIVATE_BUCKET,
    path: objectPath,
    ownerId: owner,
    assetId,
    sha256: digest,
    byteLength: body.length,
    contentType,
    reviewStatus: 'pending-content-and-rights-review',
    publishEligible: false
  });
}

module.exports = { PRIVATE_BUCKET, assertPrivateBucket, storeIntakeAsset };
