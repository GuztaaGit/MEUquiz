const SIGNATURES = Object.freeze({
  'image/jpeg': buffer => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  'image/png': buffer => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': buffer => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
  'image/avif': buffer => hasFtyp(buffer) && ['avif', 'avis'].includes(buffer.toString('ascii', 8, 12)),
  'video/mp4': buffer => hasFtyp(buffer),
  'audio/mp4': buffer => hasFtyp(buffer),
  'audio/mpeg': buffer => buffer.length >= 3 && (buffer.toString('ascii', 0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)),
  'audio/wav': buffer => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE',
  'audio/x-wav': buffer => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE',
});

function hasFtyp(buffer) {
  return buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
}

/**
 * Validate that downloaded bytes match the declared, allowlisted media type.
 * This is a format-signature check, not a full decoder or malware scan.
 */
export function validateMediaSignature(buffer, contentType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new TypeError('Media payload must be a non-empty Buffer');
  }
  const type = String(contentType || '').split(';', 1)[0].trim().toLowerCase();
  const validator = SIGNATURES[type];
  if (!validator) throw new TypeError('Unsupported media content type');
  if (!validator(buffer)) throw new TypeError('Media bytes do not match declared content type');
  return type;
}
