const MIME_EXTENSIONS = Object.freeze({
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Build a deterministic object key for a private bucket.
 * All path components must be trusted database/auth UUIDs; callers must not
 * pass a filename or user-controlled path. The bucket must remain private.
 */
export function buildPrivateMediaObjectKey({ userId, jobId, assetId, contentType }) {
  for (const [name, value] of Object.entries({ userId, jobId, assetId })) {
    if (typeof value !== 'string' || !UUID.test(value)) {
      throw new TypeError(`Invalid ${name}`);
    }
  }

  const type = String(contentType || '').split(';', 1)[0].trim().toLowerCase();
  const extension = MIME_EXTENSIONS[type];
  if (!extension) throw new TypeError('Unsupported media content type');

  return `creatoros/${userId.toLowerCase()}/${jobId.toLowerCase()}/${assetId.toLowerCase()}.${extension}`;
}
