'use strict';

const { fetchMediaBytes } = require('./media-fetch');
const { safeHttpsSource, validateRights, createMediaProvenanceRecord } = require('./media-rights-provenance');

function requiredId(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 500 || /[\\u0000-\\u001f\\u007f]/.test(value)) {
    throw new Error(label + ' is invalid');
  }
  return value.trim();
}

/**
 * Compose the bounded network fetch and rights/provenance gate.
 * This is deliberately non-persistent: callers receive untrusted bytes and a
 * pending-review record, never a publish authorization or storage side effect.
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
  if (!fetched || typeof fetched !== 'object') throw new Error('media fetch result is invalid');
  // Do not trust an injected fetch implementation to return a safe final URL.
  safeHttpsSource(fetched.url);

  const record = createMediaProvenanceRecord({
    asset,
    fetched,
    ownerId: owner,
    assetId: id,
    now
  });

  return Object.freeze({
    provenance: record,
    body: fetched.body,
    mediaKind: fetched.mediaKind || null,
    contentType: fetched.contentType,
    byteLength: fetched.byteLength
  });
}

module.exports = { intakeMedia };
