'use strict';

const crypto = require('node:crypto');

const PRIVATE_BUCKET = 'creatoros-private-media';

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
 * Store an already-intaken asset in the fixed private bucket.
 * Requires a verified auth subject; never creates a public URL or approval.
 * Database manifest persistence and lifecycle integration are separate steps.
 */
async function storeIntakeAsset({ authUserId, intake, storageClient }) {
  const owner = required(authUserId, 'authenticated user id');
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
  if (!intake || typeof intake.body !== 'object' || !Buffer.isBuffer(intake.body)) {
    throw new Error('intake body is invalid');
  }
  const body = Buffer.from(intake.body);
  if (body.length !== provenance.byteLength) throw new Error('intake body length does not match provenance');
  const digest = crypto.createHash('sha256').update(body).digest('hex');
  if (digest !== provenance.sha256) throw new Error('intake body hash does not match provenance');

  if (!storageClient || typeof storageClient.from !== 'function') throw new Error('private storage client is required');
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

module.exports = { PRIVATE_BUCKET, storeIntakeAsset };
