import { createHash } from 'node:crypto';
import { validateMediaSignature } from './media-intake-signature.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const CREATOROS_PRIVATE_MEDIA_BUCKET = 'creatoros-private-media';

/**
 * Storage/database boundary for a prepared asset.
 * The bucket must be configured private. Callbacks should use a server-side
 * service with authenticated ownership checks and a narrow metadata insert.
 * This helper does not create the bucket, configure RLS, or grant access.
 */
export async function persistPreparedMediaAsset(prepared, {
  authenticatedUserId,
  ownerId,
  uploadObject,
  persistMetadata,
  deleteObject,
} = {}) {
  for (const [label, id] of Object.entries({ authenticatedUserId, ownerId })) {
    if (typeof id !== 'string' || !UUID.test(id)) {
      throw new TypeError(`Invalid ${label}`);
    }
  }
  if (authenticatedUserId.toLowerCase() !== ownerId.toLowerCase()) {
    throw new Error('Authenticated user does not own this media asset');
  }
  if (!prepared || typeof prepared !== 'object' || !Buffer.isBuffer(prepared.bytes) ||
      prepared.bytes.length === 0 || prepared.byteLength !== prepared.bytes.length ||
      !/^[a-f0-9]{64}$/.test(prepared.sha256) ||
      typeof prepared.contentType !== 'string' ||
      typeof prepared.objectKey !== 'string' ||
      !prepared.objectKey.startsWith(`creatoros/${ownerId.toLowerCase()}/`) ||
      prepared.objectKey.includes('..') ||
      !prepared.rights || typeof prepared.rights !== 'object' ||
      typeof prepared.sourceUrl !== 'string' || !prepared.sourceUrl.startsWith('https://')) {
    throw new TypeError('Invalid prepared media asset');
  }

  // Revalidate at the persistence boundary: callers must not be able to alter
  // the buffer or forge its digest after the preparation step.
  validateMediaSignature(prepared.bytes, prepared.contentType);
  const actualSha256 = createHash('sha256').update(prepared.bytes).digest('hex');
  if (actualSha256 !== prepared.sha256) {
    throw new TypeError('Prepared media integrity hash mismatch');
  }

  if (typeof uploadObject !== 'function' || typeof persistMetadata !== 'function' ||
      typeof deleteObject !== 'function') {
    throw new TypeError('Storage, metadata, and cleanup adapters are required');
  }

  const object = {
    bucket: CREATOROS_PRIVATE_MEDIA_BUCKET,
    key: prepared.objectKey,
  };

  await uploadObject({
    ...object,
    bytes: prepared.bytes,
    contentType: prepared.contentType,
    upsert: false,
  });

  const metadata = Object.freeze({
    ownerId: ownerId.toLowerCase(),
    objectKey: prepared.objectKey,
    contentType: prepared.contentType,
    byteLength: prepared.byteLength,
    sha256: actualSha256,
    sourceUrl: prepared.sourceUrl,
    rights: prepared.rights,
  });

  try {
    const record = await persistMetadata(metadata);
    return Object.freeze({ object, metadata, record });
  } catch (error) {
    try {
      await deleteObject(object);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError],
        'Metadata persistence failed and uploaded object cleanup also failed');
    }
    throw error;
  }
}
