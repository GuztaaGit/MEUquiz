'use strict';

const crypto = require('node:crypto');
const { PRIVATE_BUCKET, MAX_ASSET_BYTES, validatePrivateMediaManifest } = require('./private-media-manifest');
const { verifyMediaSignature } = require('./media-signature-validation');
const { buildPrivateMediaRecoveryPlan } = require('./private-media-recovery-plan');

// UUID version/variant bits are restricted; remaining UUID digits are hexadecimal.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const MAX_MANIFEST_BYTES = 256 * 1024;

function ownValue(object, key) {
  const descriptor = object && Object.getOwnPropertyDescriptor(object, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
}

function assertByteSize(size, label, maxBytes) {
  if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes) {
    throw new Error(label + ' exceeds size limit');
  }
}

/**
 * Accept only inert byte containers returned by Supabase Storage. Check the
 * advertised size before copying or materializing bytes so the verification
 * copy itself cannot exceed the configured bound. Blob.arrayBuffer is invoked
 * through the built-in prototype, never through a caller-controlled getter.
 */
async function bytesOf(value, label, maxBytes) {
  let bytes;
  let expectedSize;

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    expectedSize = value.byteLength;
    assertByteSize(expectedSize, label, maxBytes);
    bytes = Buffer.from(value);
  } else if (typeof Blob !== 'undefined' && value instanceof Blob) {
    expectedSize = value.size;
    assertByteSize(expectedSize, label, maxBytes);
    bytes = Buffer.from(await Blob.prototype.arrayBuffer.call(value));
  } else {
    throw new Error(label + ' download did not return supported bytes');
  }

  if (bytes.length !== expectedSize) throw new Error(label + ' byte length changed during read');
  assertByteSize(bytes.length, label, maxBytes);
  return bytes;
}

function isConfirmedNotFound(error) {
  const status = ownValue(error, 'statusCode') ?? ownValue(error, 'status');
  const code = ownValue(error, 'code');
  return status === 404 || status === '404' || code === 'object-not-found';
}

/**
 * Read and cryptographically verify one owner's private asset and optional job.
 * Uses only the authenticated user's Supabase client and RLS; never uses service
 * role, writes, dispatches, signs URLs, deletes objects, or approves publishing.
 */
async function readAuthenticatedPrivateRecoverySnapshot({
  assetId,
  sha256,
  videoJobId = null,
  storageClient,
  maxAssetBytes = MAX_ASSET_BYTES
} = {}) {
  if (!storageClient || typeof storageClient.from !== 'function' ||
      !storageClient.auth || typeof storageClient.auth.getUser !== 'function') {
    throw new Error('authenticated Supabase user client is required');
  }
  if (!Number.isSafeInteger(maxAssetBytes) || maxAssetBytes < 1 || maxAssetBytes > MAX_ASSET_BYTES) {
    throw new Error('asset verification size limit is invalid');
  }
  if (typeof assetId !== 'string' || !SEGMENT.test(assetId) ||
      typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Error('asset id or hash is invalid');
  }
  if (videoJobId !== null && (typeof videoJobId !== 'string' || !UUID.test(videoJobId))) {
    throw new Error('video job id is invalid');
  }

  const verified = await storageClient.auth.getUser();
  const authError = verified && ownValue(verified, 'error');
  const data = verified && ownValue(verified, 'data');
  const user = data && ownValue(data, 'user');
  const ownerId = user && ownValue(user, 'id');
  if (authError || typeof ownerId !== 'string' || !UUID.test(ownerId)) {
    throw new Error('Supabase user identity could not be verified');
  }

  const manifestPath = ownerId + '/' + assetId + '/' + sha256 + '/manifest.json';
  const bucket = storageClient.from(PRIVATE_BUCKET);
  if (!bucket || typeof bucket.download !== 'function') {
    throw new Error('private storage download interface is invalid');
  }

  const manifestResult = await bucket.download(manifestPath);
  const manifestError = manifestResult && ownValue(manifestResult, 'error');
  if (manifestError) throw new Error('private manifest could not be read');
  const manifestData = manifestResult && ownValue(manifestResult, 'data');
  const manifestBytes = await bytesOf(manifestData, 'private manifest', MAX_MANIFEST_BYTES);

  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); } catch (_) {
    throw new Error('private manifest JSON is invalid');
  }
  validatePrivateMediaManifest(manifest);
  if (manifest.ownerId !== ownerId || manifest.asset.assetId !== assetId ||
      manifest.asset.sha256 !== sha256 || manifest.asset.bucket !== PRIVATE_BUCKET ||
      manifest.asset.path !== ownerId + '/' + assetId + '/' + sha256) {
    throw new Error('private manifest does not match requested owner and asset');
  }

  const assetResult = await bucket.download(manifest.asset.path);
  const assetError = assetResult && ownValue(assetResult, 'error');
  if (assetError) {
    if (!isConfirmedNotFound(assetError)) throw new Error('private asset could not be verified');
    const plan = buildPrivateMediaRecoveryPlan({
      manifest,
      authenticatedUserId: ownerId,
      assetExists: false
    });
    return Object.freeze({ ownerId, manifest, assetExists: false, videoJob: null, plan });
  }

  const assetData = assetResult && ownValue(assetResult, 'data');
  const assetBytes = await bytesOf(assetData, 'private asset', maxAssetBytes);
  if (assetBytes.length !== manifest.asset.byteLength) throw new Error('private asset byte length mismatch');
  const actualHash = crypto.createHash('sha256').update(assetBytes).digest('hex');
  if (actualHash !== sha256) throw new Error('private asset SHA-256 mismatch');
  verifyMediaSignature(assetBytes, manifest.asset.contentType);

  let videoJob = null;
  if (videoJobId !== null) {
    const query = storageClient.from('creatoros_video_jobs');
    if (!query || typeof query.select !== 'function') throw new Error('video job read interface is invalid');
    const result = await query.select('id,user_id,status')
      .eq('id', videoJobId)
      .eq('user_id', ownerId)
      .maybeSingle();
    if (!result || ownValue(result, 'error')) throw new Error('video job could not be verified');
    videoJob = ownValue(result, 'data');
    if (!videoJob) throw new Error('video job not found or not owned by authenticated user');
  }

  const plan = buildPrivateMediaRecoveryPlan({
    manifest,
    authenticatedUserId: ownerId,
    assetExists: true,
    videoJob
  });
  return Object.freeze({ ownerId, manifest, assetExists: true, videoJob, plan });
}

module.exports = { MAX_MANIFEST_BYTES, readAuthenticatedPrivateRecoverySnapshot };
