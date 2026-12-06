'use strict';

const MAX_MEDIA_BYTES = 20 * 1024 * 1024;

function isByteView(value) {
  return Buffer.isBuffer(value) || (ArrayBuffer.isView(value) && value instanceof Uint8Array);
}

function hasAscii(bytes, offset, text) {
  if (offset < 0 || bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function isPrintableBrand(bytes, offset) {
  for (let i = 0; i < 4; i += 1) {
    const code = bytes[offset + i];
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

function validFtypBox(bytes) {
  if (bytes.length < 16 || !hasAscii(bytes, 4, 'ftyp')) return false;
  // Avoid Buffer-only methods: the public API also accepts Uint8Array views.
  const boxSize = bytes[0] * 0x1000000 + bytes[1] * 0x10000 + bytes[2] * 0x100 + bytes[3];
  // ftyp must contain the box header, major brand and minor version.
  if (boxSize < 16 || boxSize > bytes.length || (boxSize - 16) % 4 !== 0) return false;
  if (!isPrintableBrand(bytes, 8)) return false;
  // Compatible brands, when present, are four-byte identifiers.
  for (let offset = 16; offset < boxSize; offset += 4) {
    if (!isPrintableBrand(bytes, offset)) return false;
  }
  return true;
}

function detectMediaSignature(bytes) {
  if (!isByteView(bytes)) throw new Error('media signature input must be a byte view');
  if (bytes.byteLength < 4 || bytes.byteLength > MAX_MEDIA_BYTES) {
    throw new Error('media signature input size is invalid');
  }

  if (bytes.length >= 8 &&
      bytes[0] === 0x89 && hasAscii(bytes, 1, 'PNG') &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (hasAscii(bytes, 0, 'GIF87a') || hasAscii(bytes, 0, 'GIF89a')) return 'image/gif';
  if (bytes.length >= 12 && hasAscii(bytes, 0, 'RIFF') && hasAscii(bytes, 8, 'WEBP')) return 'image/webp';
  if (bytes.length >= 12 && hasAscii(bytes, 0, 'RIFF') && hasAscii(bytes, 8, 'WAVE')) return 'audio/wav';
  if (validFtypBox(bytes)) return 'video/mp4';
  if (hasAscii(bytes, 0, 'ID3')) return 'audio/mpeg';
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 &&
      ((bytes[1] >> 3) & 0x03) !== 0x01 && ((bytes[1] >> 1) & 0x03) !== 0) {
    return 'audio/mpeg';
  }
  throw new Error('media signature is unsupported or unrecognized');
}

function verifyMediaSignature(bytes, declaredContentType) {
  if (typeof declaredContentType !== 'string' || declaredContentType.length > 100 ||
      declaredContentType.trim() !== declaredContentType ||
      declaredContentType.includes(';')) {
    throw new Error('declared media content type is invalid');
  }
  const declared = declaredContentType.toLowerCase();
  const aliases = new Map([
    ['image/jpg', 'image/jpeg'],
    ['audio/x-wav', 'audio/wav'],
    ['audio/wave', 'audio/wav']
  ]);
  const canonicalDeclared = aliases.get(declared) || declared;
  const detected = detectMediaSignature(bytes);
  if (detected !== canonicalDeclared) {
    throw new Error('media signature does not match declared content type');
  }
  return detected;
}

module.exports = { MAX_MEDIA_BYTES, detectMediaSignature, verifyMediaSignature };
