import { createHash } from 'node:crypto';
import { validateMediaSignature } from './media-intake-signature.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MIME_EXTENSION = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
});
export const CREATOROS_PRIVATE_MEDIA_BUCKET = 'creatoros-private-media';

function validObjectKey(key, ownerId, contentType) {
  const extension = MIME_EXTENSION[contentType];
  if (!extension || typeof key !== 'string') return false;
  const parts = key.split('/');
  if (parts.length !== 4 || parts[0] !== 'creatoros' ||
      parts[1] !== ownerId || !UUID.test(parts[2])) return false;
  const match = /^([0-9a-f-]{36})\.([a-z0-9]+)$/i.exec(parts[3]);
  return Boolean(match && UUID.test(match[1]) && match[2] === extension);
}


function snapshotDataObject(value, label) {
  if (!value || typeof value !== 'object' ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
      Object.getOwnPropertySymbols(value).length) {
    throw new TypeError(`Invalid ${label}`);
  }
  const snapshot = Object.create(null);
  const budget = { nodes: 0 };
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      throw new TypeError(`Invalid ${label}`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new TypeError(`Invalid ${label}: accessor properties are not accepted`);
    }
    snapshot[key] = snapshotJsonValue(descriptor.value, label, new Set(), 0, budget);
  }
  return snapshot;
}

function snapshotJsonValue(value, label, seen = new Set(), depth = 0, budget = { nodes: 0 }) {
  if (depth > 32 || ++budget.nodes > 4096) throw new TypeError(`Oversized ${label}`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!value || typeof value !== 'object' || seen.has(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && !Array.isArray(value)) ||
      Object.getOwnPropertySymbols(value).length) {
    throw new TypeError(`Invalid ${label}`);
  }
  seen.add(value);
  const result = Array.isArray(value) ? [] : Object.create(null);
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      throw new TypeError(`Invalid ${label}`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new TypeError(`Invalid ${label}: accessor properties are not accepted`);
    }
    result[key] = snapshotJsonValue(descriptor.value, label, seen, depth + 1, budget);
  }
  seen.delete(value);
  return result;
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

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
  const normalizedOwnerId = ownerId.toLowerCase();
  if (authenticatedUserId.toLowerCase() !== normalizedOwnerId) {
    throw new Error('Authenticated user does not own this media asset');
  }
  if (!prepared || typeof prepared !== 'object' ||
      (Object.getPrototypeOf(prepared) !== Object.prototype && Object.getPrototypeOf(prepared) !== null) ||
      Object.getOwnPropertySymbols(prepared).length) {
    throw new TypeError('Invalid prepared media asset');
  }
  // Read only own data properties once. Accessors could return a valid object
  // key during validation and a different key when the upload is assembled.
  const preparedSnapshot = Object.create(null);
  for (const field of ['bytes', 'byteLength', 'sha256', 'contentType', 'objectKey', 'rights', 'sourceUrl']) {
    const descriptor = Object.getOwnPropertyDescriptor(prepared, field);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new TypeError('Invalid prepared media asset: accessor properties are not accepted');
    }
    preparedSnapshot[field] = descriptor.value;
  }
  prepared = preparedSnapshot;
  if (!Buffer.isBuffer(prepared.bytes) || prepared.bytes.length === 0 ||
      prepared.byteLength !== prepared.bytes.length ||
      !/^[a-f0-9]{64}$/.test(prepared.sha256) ||
      typeof prepared.contentType !== 'string' ||
      !validObjectKey(prepared.objectKey, normalizedOwnerId, prepared.contentType) ||
      !prepared.rights || typeof prepared.rights !== 'object' ||
      (Object.getPrototypeOf(prepared.rights) !== Object.prototype && Object.getPrototypeOf(prepared.rights) !== null) ||
      typeof prepared.sourceUrl !== 'string' || !prepared.sourceUrl.startsWith('https://') ||
      prepared.rights.sourceUrl !== prepared.sourceUrl) {
    throw new TypeError('Invalid prepared media asset');
  }

  // Snapshot mutable caller-owned data before the first async storage side effect.
  // This prevents rights, object paths, or bytes changing while upload is pending.
  let rightsSnapshot;
  try {
    rightsSnapshot = snapshotDataObject(prepared.rights, 'prepared media rights metadata');
  } catch {
    throw new TypeError('Invalid prepared media rights metadata');
  }
  if (!rightsSnapshot || typeof rightsSnapshot !== 'object' ||
      rightsSnapshot.sourceUrl !== prepared.sourceUrl) {
    throw new TypeError('Invalid prepared media rights metadata');
  }

  const bytesSnapshot = Buffer.from(prepared.bytes);
  const object = Object.freeze({
    bucket: CREATOROS_PRIVATE_MEDIA_BUCKET,
    key: prepared.objectKey,
  });
  const contentType = prepared.contentType;
  const byteLength = bytesSnapshot.length;
  const sourceUrl = prepared.sourceUrl;

  validateMediaSignature(bytesSnapshot, contentType);
  const actualSha256 = createHash('sha256').update(bytesSnapshot).digest('hex');
  if (actualSha256 !== prepared.sha256) {
    throw new TypeError('Prepared media integrity hash mismatch');
  }

  if (typeof uploadObject !== 'function' || typeof persistMetadata !== 'function' ||
      typeof deleteObject !== 'function') {
    throw new TypeError('Storage, metadata, and cleanup adapters are required');
  }

  const metadata = deepFreeze({
    ownerId: normalizedOwnerId,
    objectKey: object.key,
    contentType,
    byteLength,
    sha256: actualSha256,
    sourceUrl,
    rights: rightsSnapshot,
  });

  try {
    await uploadObject({
      ...object,
      bytes: bytesSnapshot,
      contentType,
      upsert: false,
    });
  } catch (error) {
    // Never delete on an ambiguous upload error: upsert:false may have rejected
    // a pre-existing object with the same key. Adapters may request cleanup
    // only when they can prove this attempt created a partial object.
    if (error?.partialWrite !== true || error?.objectCreated !== true) {
      throw error;
    }
    try {
      await deleteObject(object);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError],
        'Media upload failed and partial object cleanup also failed');
    }
    throw error;
  }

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
