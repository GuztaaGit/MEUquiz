'use strict';

function startsWithBytes(buffer, signature) {
  return buffer.length >= signature.length && signature.every((byte, index) => buffer[index] === byte);
}

function sniffMedia(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
  if (startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'image', mime: 'image/png' };
  if (startsWithBytes(buffer, [0xff, 0xd8, 0xff])) return { kind: 'image', mime: 'image/jpeg' };
  if (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a') return { kind: 'image', mime: 'image/gif' };
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return { kind: 'image', mime: 'image/webp' };
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') return { kind: 'video', mime: 'video/mp4' };
  if (startsWithBytes(buffer, [0x1a, 0x45, 0xdf, 0xa3])) return { kind: 'video', mime: 'video/webm' };
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'AVI ') return { kind: 'video', mime: 'video/x-msvideo' };
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') return { kind: 'audio', mime: 'audio/wav' };
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') return { kind: 'audio', mime: 'audio/ogg' };
  if (buffer.subarray(0, 4).toString('ascii') === 'fLaC') return { kind: 'audio', mime: 'audio/flac' };
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return { kind: 'audio', mime: 'audio/mpeg' };
  return null;
}

function inspectMediaBytes(buffer, declaredType) {
  const detected = sniffMedia(buffer);
  if (!detected) throw new Error('media content signature is unsupported or invalid');
  const declared = typeof declaredType === 'string' ? declaredType.split(';', 1)[0].trim().toLowerCase() : '';
  const aliases = {
    'application/octet-stream': true,
    'video/mp4': true, 'application/mp4': true, 'audio/mp4': true,
    'video/webm': true, 'audio/webm': true, 'video/x-matroska': true,
    'video/x-msvideo': true, 'application/vnd.avi': true,
    'audio/mpeg': true, 'audio/mp3': true,
    'audio/wav': true, 'audio/x-wav': true, 'audio/wave': true,
    'audio/ogg': true, 'video/ogg': true, 'application/ogg': true,
    'audio/flac': true, 'audio/x-flac': true,
    'image/png': true, 'image/jpeg': true, 'image/jpg': true,
    'image/gif': true, 'image/webp': true
  };
  if (!aliases[declared]) throw new Error('media content type is not supported');
  const compatible = declared === 'application/octet-stream' ||
    declared === detected.mime ||
    (detected.mime === 'video/mp4' && ['application/mp4', 'audio/mp4'].includes(declared)) ||
    (detected.mime === 'video/webm' && ['audio/webm', 'video/x-matroska'].includes(declared)) ||
    (detected.mime === 'video/x-msvideo' && declared === 'application/vnd.avi') ||
    (detected.mime === 'audio/mpeg' && declared === 'audio/mp3') ||
    (detected.mime === 'audio/wav' && ['audio/x-wav', 'audio/wave'].includes(declared)) ||
    (detected.mime === 'audio/ogg' && ['video/ogg', 'application/ogg'].includes(declared)) ||
    (detected.mime === 'audio/flac' && declared === 'audio/x-flac') ||
    (detected.mime === 'image/jpeg' && declared === 'image/jpg');
  if (!compatible) throw new Error('media content signature does not match declared type');
  return Object.freeze({ ...detected, declaredType: declared });
}

module.exports = { sniffMedia, inspectMediaBytes };
