'use strict';

const fs = require('node:fs');

const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;
const MAX_CONFIGURED_BYTES = 1024 * 1024 * 1024;

function assertBoundedRenderOutput(filePath, maxBytes = DEFAULT_MAX_BYTES) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_CONFIGURED_BYTES) {
    throw new RangeError('max render output bytes must be between 1 and 1 GiB');
  }
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new TypeError('render output must be a regular non-symlink file');
  }
  if (stat.size < 1) throw new RangeError('render output is empty');
  if (stat.size > maxBytes) throw new RangeError('render output exceeds configured byte limit');
  return stat.size;
}

module.exports = { assertBoundedRenderOutput, DEFAULT_MAX_BYTES, MAX_CONFIGURED_BYTES };
