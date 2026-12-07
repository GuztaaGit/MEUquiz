'use strict';

const { fetchMediaBytes } = require('./media-fetch');
const { safeHttpsSource, validateRights, createMediaProvenanceRecord } = require('./media-rights-provenance');
const { verifyMediaSignature } = require('./media-signature-validation');

function requiredId(value, label) {
  const hasControl = typeof value === 'string' && Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 500 || hasControl) {
    throw new Error(label + ' is invalid');
  }
  return value.trim();
}

function mediaKindForContentType(contentType) {
  if (typeof contentType !== 'string') throw new Error('verified media content type is invalid');
  if (contentType.startsWith('image/')) return 'image';
  if (contentType.startsWith('audio/')) return 'audio';
  if (contentType.startsWith('video/')) return 'video';
  throw new Error('verified media content type is unsupported');
}

/**
 * Compose the bounded network fetch and rights/provenance gate.
 * This is deliberately non-persistent: callers receive untrusted bytes and a
 * pending-review record, never a publish authorization or storage side effect.
 * The body accessor returns a fresh copy so callers cannot mutate the bytes
 * underlying the provenance hash or another consumer's view.
 */
async function intakeMedia({ inputUrl, asset, ownerId, assetId, fetchOptions = {}, fetchImpl = fetchMediaBytes, now = Date.now() }) {
  const owner = requiredId(ownerId, 'asset owner id');
  const id = requiredId(assetId, 'asset id');
  if (!asset || typeof asset !== 'object' || Array.isArray(asset)) throw new Error('asset rights declaration is required');

  const requestedCanonical = safeHttpsSource(inputUrl);
  const declaredCanonical = safeHttpsSource(asset.sourceUrl);
  if (requestedCanonical !== declaredCanonical) {
    throw new Error('media input URL does not match the rights declaration source');
  }

  validateRights(asset, { now });
  if (typeof fetchImpl !== 'function') throw new Error('media fetch implementation is required');

  const fetched = await fetchImpl(inputUrl, fetchOptions);
  if (!fetched || typeof fetched !== 'object' || !Buffer.isBuffer(fetched.body)) {
    throw new Error('media fetch result is invalid');
  }
  const safeBody = Buffer.from(fetched.body);
  if (!Number.isSafeInteger(fetched.byteLength) || fetched.byteLength !== safeBody.length) {
    throw new Error('media fetch byte length is invalid');
  }
  safeHttpsSource(fetched.url);

  // MIME and media kind are derived from the bytes, not trusted adapter labels.
  const verifiedContentType = verifyMediaSignature(safeBody, fetched.contentType);
  const verifiedMediaKind = mediaKindForContentType(verifiedContentType);
  const safeFetched = {
    ...fetched,
    body: safeBody,
    byteLength: safeBody.length,
    contentType: verifiedContentType,
    mediaKind: verifiedMediaKind
  };

  const record = createMediaProvenanceRecord({
    asset,
    fetched: safeFetched,
    ownerId: owner,
    assetId: id,
    now
  });

  const result = {
    provenance: record,
    mediaKind: verifiedMediaKind,
    contentType: verifiedContentType,
    byteLength: safeBody.length
  };
  Object.defineProperty(result, 'body', {
    enumerable: true,
    get: () => Buffer.from(safeBody)
  });
  return Object.freeze(result);
}

module.exports = { intakeMedia, mediaKindForContentType };
