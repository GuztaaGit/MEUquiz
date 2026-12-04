import { createHash } from 'node:crypto';
import { downloadMediaSafely } from './media-intake-download.js';
import { validateMediaIntakeUrl } from './media-intake-url.js';
import { validateMediaSignature } from './media-intake-signature.js';
import { buildPrivateMediaObjectKey } from './media-storage-key.js';
import { validateMediaRightsRecord } from './media-rights-record.js';

/**
 * Prepare a remote asset for a later authenticated private-storage write.
 *
 * userId/jobId/assetId must come from the authenticated session and trusted
 * job/asset records, never request-body path values. This function performs
 * no storage writes and does not establish authorization or verify a license.
 * The caller must persist rights metadata alongside the object and enforce
 * owner/job authorization at the storage boundary.
 */
export async function prepareRemoteMediaAsset({
  sourceUrl,
  contentType,
  userId,
  jobId,
  assetId,
  rights,
}, {
  download = downloadMediaSafely,
} = {}) {
  const safeUrl = validateMediaIntakeUrl(sourceUrl);
  const normalizedRights = validateMediaRightsRecord(rights);

  if (!normalizedRights.sourceUrl || normalizedRights.sourceUrl !== safeUrl) {
    throw new TypeError('Rights source URL must exactly match the intake URL');
  }

  const objectKey = buildPrivateMediaObjectKey({
    userId,
    jobId,
    assetId,
    contentType,
  });

  // Rights and destination policy are validated before any outbound request.
  const bytes = await download(safeUrl);
  validateMediaSignature(bytes, contentType);

  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return Object.freeze({
    objectKey,
    contentType: String(contentType).split(';', 1)[0].trim().toLowerCase(),
    byteLength: bytes.length,
    sha256,
    rights: normalizedRights,
    sourceUrl: safeUrl,
    bytes,
  });
}
