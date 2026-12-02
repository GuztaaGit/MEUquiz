'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_TIMEOUT_MS = 180000;
const MAX_STDOUT_BYTES = 128 * 1024;
const MAX_STDERR_BYTES = 512 * 1024;

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function localInput(root, value, label) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes(String.fromCharCode(0)) || value.startsWith('-') || /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    throw new Error(label + ' must be an absolute local path');
  }
  const resolved = fs.realpathSync(value);
  const stat = fs.statSync(resolved);
  if (!inside(root, resolved) || !stat.isFile()) throw new Error(label + ' must be a regular file inside workspaceRoot');
  return resolved;
}

function outputFile(root, value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes(String.fromCharCode(0)) || value.startsWith('-') || /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    throw new Error('outputPath must be an absolute local path');
  }
  const resolved = path.resolve(value);
  const parent = fs.realpathSync(path.dirname(resolved));
  const output = path.join(parent, path.basename(resolved));
  if (!inside(root, output)) throw new Error('outputPath must be inside workspaceRoot');
  try {
    fs.lstatSync(output);
    throw new Error('outputPath already exists; refusing to overwrite');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return output;
}

function buildVideoRenderArgs(options = {}) {
  if (typeof options.workspaceRoot !== 'string' || !path.isAbsolute(options.workspaceRoot)) {
    throw new Error('workspaceRoot must be an absolute local directory');
  }
  const root = fs.realpathSync(options.workspaceRoot);
  if (!fs.statSync(root).isDirectory()) throw new Error('workspaceRoot must be a directory');
  const videoPath = localInput(root, options.videoPath, 'videoPath');
  const audioPath = localInput(root, options.audioPath, 'audioPath');
  const outputPath = outputFile(root, options.outputPath);
  if (typeof options.ffmpegPath !== 'string' || !path.isAbsolute(options.ffmpegPath) || options.ffmpegPath.includes(String.fromCharCode(0)) || options.ffmpegPath.startsWith('-') || /^[a-z][a-z0-9+.-]*:\/\//i.test(options.ffmpegPath)) {
    throw new Error('ffmpegPath must be an absolute local executable path');
  }
  const args = [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-n',
    '-i', videoPath, '-i', audioPath,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
    outputPath
  ];
  return { executable: options.ffmpegPath, args, videoPath, audioPath, outputPath };
}

function renderVideoWithAudio(options = {}) {
  const plan = buildVideoRenderArgs(options);
  const spawnImpl = options.spawnImpl || spawn;
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0
    ? Math.min(options.timeoutMs, 10 * 60 * 1000)
    : DEFAULT_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let child;
    let settled = false;
    let out = '';
    let err = '';
    let timer;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(result);
    };
    timer = setTimeout(() => {
      try { child && child.kill('SIGKILL'); } catch {}
      finish(new Error('video render process timed out'));
    }, timeoutMs);
    try {
      child = spawnImpl(plan.executable, plan.args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      finish(new Error('unable to start video render process: ' + error.message));
      return;
    }
    const collect = (name, chunk, limit) => {
      if (settled) return;
      const next = name === 'stdout' ? out + chunk.toString('utf8') : err + chunk.toString('utf8');
      if (Buffer.byteLength(next, 'utf8') > limit) {
        try { child.kill('SIGKILL'); } catch {}
        finish(new Error('video render ' + name + ' exceeded limit'));
        return;
      }
      if (name === 'stdout') out = next; else err = next;
    };
    child.stdout.on('data', chunk => collect('stdout', chunk, MAX_STDOUT_BYTES));
    child.stderr.on('data', chunk => collect('stderr', chunk, MAX_STDERR_BYTES));
    child.on('error', error => finish(new Error('video render process failed: ' + error.message)));
    child.on('close', code => {
      if (settled) return;
      if (code !== 0) { finish(new Error('video render process exited with code ' + code)); return; }
      let stat;
      try { stat = fs.lstatSync(plan.outputPath); } catch { finish(new Error('video render completed without creating output')); return; }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0) {
        finish(new Error('video render output must be a non-empty regular file'));
        return;
      }
      finish(null, { outputPath: plan.outputPath, bytes: stat.size, args: plan.args.slice(), stdout: out, stderr: err });
    });
  });
}

module.exports = { buildVideoRenderArgs, renderVideoWithAudio };
