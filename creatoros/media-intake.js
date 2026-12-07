'use strict';

const { fetchMediaBytes } = require('./media-fetch');
const { safeHttpsSource, validateRights, createMediaProvenanceRecord } = require('./media-rights-provenance');
const { verifyMediaSignature } = require('./media-signature-validation');

function requiredId(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 500 || /[\\u0000-\\u001f\\u007f]/.test(value)) {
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

  // Fail rights, expiry and attestation checks before any network request.
  validateRights(asset, { now });
  if (typeof fetchImpl !== 'function') throw new Error('media fetch implementation is required');

  const fetched = await fetchImpl(inputUrl, fetchOptions);
  if (!fetched || typeof fetched !== 'object' || !Buffer.isBuffer(fetched.body)) {
    throw new Error('media fetch result is invalid');
  }
  // Snapshot the untrusted fetch result before hashing or exposing it. A fetch
  // adapter retaining its original Buffer must not be able to alter the receipt.
  const safeBody = Buffer.from(fetched.body);
  if (!Number.isSafeInteger(fetched.byteLength) || fetched.byteLength !== safeBody.length) {
    throw new Error('media fetch byte length is invalid');
  }
  // Do not trust an injected fetch implementation to return an unsafe final URL.
  safeHttpsSource(fetched.url);

  // The network fetcher's MIME header is untrusted. Bind provenance to the
  // signature actually present in the bounded bytes before creating any receipt.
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
    // Never route intake based on an untrusted adapter-supplied mediaKind.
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
