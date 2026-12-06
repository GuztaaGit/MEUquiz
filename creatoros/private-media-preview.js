'use strict';

const { PRIVATE_BUCKET } = require('./private-media-storage');

const DEFAULT_PREVIEW_TTL_SECONDS = 120;
const MAX_PREVIEW_TTL_SECONDS = 300;
const MIN_PREVIEW_TTL_SECONDS = 30;

function safeSegment(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128 ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value)) {
    throw new Error(label + ' is invalid');
  }
  return value;
}

function validateSignedPreviewUrl(signedUrl, storageClient, expectedPath) {
  if (typeof signedUrl !== 'string' || !signedUrl.trim() ||
      /[\u0000-\u001f\u007f]/.test(signedUrl)) {
    throw new Error('private storage returned an invalid signed preview URL');
  }

  const configuredUrl = storageClient.supabaseUrl;
  if (typeof configuredUrl !== 'string' || !configuredUrl.trim()) {
    throw new Error('Supabase project URL is required to validate preview origin');
  }

  let projectUrl;
  let previewUrl;
  try {
    projectUrl = new URL(configuredUrl);
    previewUrl = new URL(signedUrl);
  } catch (_) {
    throw new Error('private storage returned an invalid absolute preview URL');
  }

  const localHttp = projectUrl.protocol === 'http:' &&
    (projectUrl.hostname === 'localhost' || projectUrl.hostname === '127.0.0.1' ||
      projectUrl.hostname === '[::1]');
  if ((projectUrl.protocol !== 'https:' && !localHttp) ||
      previewUrl.protocol !== projectUrl.protocol ||
      previewUrl.origin !== projectUrl.origin ||
      previewUrl.username || previewUrl.password || previewUrl.hash) {
    throw new Error('private storage returned a preview URL with an untrusted origin');
  }

  const basePath = projectUrl.pathname.replace(/\/$/, '');
  const expectedEndpoint = basePath + '/storage/v1/object/sign/' +
    PRIVATE_BUCKET + '/' + expectedPath.split('/').map(encodeURIComponent).join('/');
  if (previewUrl.pathname !== expectedEndpoint ||
      !previewUrl.searchParams.get('token') ||
      previewUrl.searchParams.getAll('token').length !== 1) {
    throw new Error('private storage returned a preview URL for an unexpected object');
  }
  return previewUrl.toString();
}

/**
 * Create a short-lived preview URL for an already stored private asset.
 * Ownership is derived from Supabase auth.getUser(), never caller input.
 * The returned URL is a bearer secret: return it only to the authenticated
 * owner, do not persist it, and do not log it.
 */
async function createPrivateAssetPreview({
  storedAsset,
  storageClient,
  expiresInSeconds = DEFAULT_PREVIEW_TTL_SECONDS
}) {
  if (!storageClient || typeof storageClient.from !== 'function' ||
      !storageClient.auth || typeof storageClient.auth.getUser !== 'function') {
    throw new Error('authenticated Supabase user client is required');
  }

  if (!Number.isInteger(expiresInSeconds) ||
      expiresInSeconds < MIN_PREVIEW_TTL_SECONDS ||
      expiresInSeconds > MAX_PREVIEW_TTL_SECONDS) {
    throw new Error('preview expiry must be between 30 and 300 seconds');
  }

  const verified = await storageClient.auth.getUser();
  const userId = verified && verified.data && verified.data.user && verified.data.user.id;
  if ((verified && verified.error) || typeof userId !== 'string' || !userId.trim()) {
    throw new Error('Supabase user identity could not be verified');
  }
  const owner = safeSegment(userId, 'verified user id');

  if (!storedAsset || typeof storedAsset !== 'object') {
    throw new Error('stored asset metadata is required');
  }
  if (storedAsset.bucket !== PRIVATE_BUCKET) {
    throw new Error('asset is not in the configured private bucket');
  }
  if (storedAsset.ownerId !== owner) {
    throw new Error('asset ownership does not match authenticated user');
  }

  const assetId = safeSegment(storedAsset.assetId, 'asset id');
  if (!/^[a-f0-9]{64}$/.test(storedAsset.sha256 || '')) {
    throw new Error('asset hash is invalid');
  }
  const expectedPath = owner + '/' + assetId + '/' + storedAsset.sha256;
  if (storedAsset.path !== expectedPath) {
    throw new Error('stored asset path does not match verified metadata');
  }

  const bucket = storageClient.from(PRIVATE_BUCKET);
  if (!bucket || typeof bucket.createSignedUrl !== 'function') {
    throw new Error('private storage signed-preview interface is invalid');
  }

  const result = await bucket.createSignedUrl(expectedPath, expiresInSeconds);
  if (!result || result.error) throw new Error('private preview URL creation failed');
  const signedUrl = result.data && result.data.signedUrl;
  const validatedUrl = validateSignedPreviewUrl(signedUrl, storageClient, expectedPath);

  return Object.freeze({
    bucket: PRIVATE_BUCKET,
    path: expectedPath,
    expiresInSeconds,
    signedUrl: validatedUrl
  });
}

module.exports = {
  DEFAULT_PREVIEW_TTL_SECONDS,
  MAX_PREVIEW_TTL_SECONDS,
  MIN_PREVIEW_TTL_SECONDS,
  createPrivateAssetPreview,
  validateSignedPreviewUrl
};
