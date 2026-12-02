'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { buildAudioMixArgs } = require('./audio-mix');
const DEFAULT_TIMEOUT_MS = 120000;
const MAX_STDOUT_BYTES = 256 * 1024;
const MAX_STDERR_BYTES = 512 * 1024;

function resolveFfmpegExecutable(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.indexOf(String.fromCharCode(0)) !== -1 || value.startsWith('-') || /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    throw new Error('ffmpegPath must be an absolute local executable path');
  }
  return value;
}

function runAudioMix(options = {}) {
  const plan = buildAudioMixArgs(options);
  const executable = resolveFfmpegExecutable(options.ffmpegPath);
  const spawnImpl = options.spawnImpl || spawn;
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0
    ? Math.min(options.timeoutMs, 10 * 60 * 1000)
    : DEFAULT_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    let child;
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer;

    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };

    timer = setTimeout(() => {
      try { child && child.kill('SIGKILL'); } catch {}
      finish(new Error('audio mix process timed out'));
    }, timeoutMs);

    try {
      child = spawnImpl(executable, plan.args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (error) {
      finish(new Error('unable to start audio mix process: ' + error.message));
      return;
    }

    const collect = (target, chunk, limit, streamName) => {
      if (settled) return;
      target.value += chunk.toString('utf8');
      if (Buffer.byteLength(target.value, 'utf8') > limit) {
        try { child.kill('SIGKILL'); } catch {}
        finish(new Error('audio mix ' + streamName + ' exceeded limit'));
      }
    };
    const out = { value: '' };
    const err = { value: '' };
    child.stdout.on('data', chunk => collect(out, chunk, MAX_STDOUT_BYTES, 'stdout'));
    child.stderr.on('data', chunk => collect(err, chunk, MAX_STDERR_BYTES, 'stderr'));
    child.on('error', error => finish(new Error('audio mix process failed: ' + error.message)));
    child.on('close', code => {
      if (settled) return;
      if (code !== 0) {
        finish(new Error('audio mix process exited with code ' + code));
        return;
      }
      let stat;
      try {
        stat = fs.lstatSync(plan.outputPath);
      } catch {
        finish(new Error('audio mix completed without creating output'));
        return;
      }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0) {
        finish(new Error('audio mix output must be a non-empty regular file'));
        return;
      }
      finish(null, {
        outputPath: plan.outputPath,
        bytes: stat.size,
        args: plan.args.slice(),
        stdout: out.value,
        stderr: err.value
      });
    });
  });
}

module.exports = { runAudioMix, resolveFfmpegExecutable };
