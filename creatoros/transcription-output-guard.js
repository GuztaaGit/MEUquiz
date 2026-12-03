'use strict';

const fs = require('node:fs/promises');

/**
 * Watch a child-produced transcript file and terminate its writer as soon as
 * the file crosses the configured byte ceiling. The final post-exit check is
 * still required because filesystem polling is necessarily asynchronous.
 */
function startOutputSizeGuard(filePath, maxBytes, kill, onExceeded, intervalMs = 25) {
  if (typeof filePath !== 'string' || !filePath || !Number.isInteger(maxBytes) || maxBytes < 1 ||
      typeof kill !== 'function' || typeof onExceeded !== 'function' ||
      !Number.isInteger(intervalMs) || intervalMs < 5 || intervalMs > 1000) {
    throw new Error('output size guard options are invalid');
  }
  let stopped = false;
  let checking = false;
  const timer = setInterval(async () => {
    if (stopped || checking) return;
    checking = true;
    try {
      const stat = await fs.lstat(filePath);
      if (stopped) return;
      if (!stat.isFile() || stat.isSymbolicLink()) {
        stopped = true;
        clearInterval(timer);
        kill();
        onExceeded(new Error('local Whisper transcript output is not a regular file'));
        return;
      }
      if (stat.size > maxBytes) {
        stopped = true;
        clearInterval(timer);
        kill();
        onExceeded(new Error('local Whisper transcript output exceeded size limit'));
      }
    } catch (error) {
      if (error && error.code !== 'ENOENT' && !stopped) {
        stopped = true;
        clearInterval(timer);
        kill();
        onExceeded(new Error('unable to validate local Whisper transcript output'));
      }
    } finally {
      checking = false;
    }
  }, intervalMs);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

module.exports = { startOutputSizeGuard };
