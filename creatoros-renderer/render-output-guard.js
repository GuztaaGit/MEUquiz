'use strict';

const fs = require('node:fs');

const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;
const MAX_CONFIGURED_BYTES = 1024 * 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;

function validateLimit(maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_CONFIGURED_BYTES) {
    throw new RangeError('max render output bytes must be between 1 and 1 GiB');
  }
}

function assertBoundedRenderOutput(filePath, maxBytes = DEFAULT_MAX_BYTES) {
  validateLimit(maxBytes);
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new TypeError('render output must be a regular non-symlink file');
  }
  if (stat.size < 1) throw new RangeError('render output is empty');
  if (stat.size > maxBytes) throw new RangeError('render output exceeds configured byte limit');
  return stat.size;
}

async function readBoundedRenderOutput(filePath, maxBytes = DEFAULT_MAX_BYTES) {
  validateLimit(maxBytes);
  const pathStat = await fs.promises.lstat(filePath);
  if (!pathStat.isFile() || pathStat.isSymbolicLink()) {
    throw new TypeError('render output must be a regular non-symlink file');
  }

  const handle = await fs.promises.open(
    filePath,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)
  );
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || before.dev !== BigInt(pathStat.dev) || before.ino !== BigInt(pathStat.ino)) {
      throw new TypeError('render output changed while opening');
    }
    if (before.size < 1n) throw new RangeError('render output is empty');
    if (before.size > BigInt(maxBytes)) throw new RangeError('render output exceeds configured byte limit');

    // Allocate exactly the size observed on the opened descriptor, not the
    // configured maximum. The output file already exists on disk; this keeps
    // memory to one bounded buffer rather than chunks plus a second concat.
    const expectedSize = Number(before.size);
    const output = Buffer.allocUnsafe(expectedSize);
    let total = 0;
    while (total < expectedSize) {
      const requested = Math.min(CHUNK_BYTES, expectedSize - total);
      const { bytesRead } = await handle.read(output, total, requested, total);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    if (total !== expectedSize) throw new Error('render output changed during bounded read');

    const after = await handle.stat({ bigint: true });
    if (after.size > BigInt(maxBytes)) {
      throw new RangeError('render output exceeds configured byte limit');
    }
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
      throw new Error('render output changed during bounded read');
    }
    return output;
  } finally {
    await handle.close();
  }
}

module.exports = {
  assertBoundedRenderOutput,
  readBoundedRenderOutput,
  DEFAULT_MAX_BYTES,
  MAX_CONFIGURED_BYTES
};
