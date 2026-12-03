'use strict';

const fs = require('node:fs/promises');
const constants = require('node:fs').constants;
const { TextDecoder } = require('node:util');

async function readBoundedRegularFileNoFollow(filePath, maxBytes) {
  if (typeof filePath !== 'string' || !filePath ||
      !Number.isInteger(maxBytes) || maxBytes < 1) {
    throw new Error('bounded file reader options are invalid');
  }
  if (!Number.isInteger(constants.O_NOFOLLOW)) {
    throw new Error('safe no-follow file reads are unsupported on this platform');
  }

  let handle;
  try {
    handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) throw new Error('transcript output is not a regular file');
    if (before.size < 1n || before.size > BigInt(maxBytes)) {
      throw new Error('transcript output is empty or exceeds size limit');
    }

    const chunks = [];
    let total = 0;
    const chunkSize = 64 * 1024;
    while (total <= maxBytes) {
      const buffer = Buffer.alloc(Math.min(chunkSize, maxBytes + 1 - total));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      chunks.push(buffer.subarray(0, bytesRead));
      total += bytesRead;
      if (total > maxBytes) throw new Error('transcript output exceeds size limit');
    }

    const after = await handle.stat({ bigint: true });
    if (!after.isFile() || before.dev !== after.dev || before.ino !== after.ino ||
        before.size !== after.size || before.mtimeNs !== after.mtimeNs ||
        before.ctimeNs !== after.ctimeNs || BigInt(total) !== after.size) {
      throw new Error('transcript output changed while being read');
    }

    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, total));
    } catch {
      throw new Error('transcript output is not valid UTF-8');
    }
  } catch (error) {
    if (error && (error.code === 'ELOOP' || error.code === 'EMLINK')) {
      throw new Error('transcript output must not be a symbolic link');
    }
    throw error;
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

module.exports = { readBoundedRegularFileNoFollow };
