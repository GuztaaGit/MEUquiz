'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { resolveWorkspaceInput } = require('./audio-qa-runner');

function finiteInRange(value, label, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(label + ' must be between ' + min + ' and ' + max);
  }
  return value;
}
function localOutputPath(workspaceRoot, outputPath) {
  if (typeof outputPath !== 'string' || outputPath.includes('\0') || !path.isAbsolute(outputPath) || /^[a-z][a-z0-9+.-]*:\/\//i.test(outputPath)) {
    throw new Error('outputPath must be an absolute local path');
  }
  const root = fs.realpathSync(workspaceRoot);
  const parent = fs.realpathSync(path.dirname(outputPath));
  const resolved = path.join(parent, path.basename(outputPath));
  const relative = path.relative(root, resolved);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('outputPath must be inside workspaceRoot');
  }
  try { fs.lstatSync(outputPath); throw new Error('outputPath already exists; refusing to overwrite'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return resolved;
}
function buildAudioMixArgs(options = {}) {
  const inputPath = resolveWorkspaceInput(options.workspaceRoot, options.inputPath);
  const outputPath = localOutputPath(options.workspaceRoot, options.outputPath);
  if (path.resolve(inputPath) === path.resolve(outputPath)) throw new Error('input and output paths must differ');
  const targetLufs = finiteInRange(options.targetLufs ?? -16, 'targetLufs', -24, -8);
  const truePeakDb = finiteInRange(options.truePeakDb ?? -1.5, 'truePeakDb', -3, 0);
  const loudnessRange = finiteInRange(options.loudnessRange ?? 11, 'loudnessRange', 5, 20);
  const sampleRate = options.sampleRate ?? 48000;
  if (![44100, 48000].includes(sampleRate)) throw new Error('sampleRate must be 44100 or 48000');
  const bitrateKbps = options.bitrateKbps ?? 192;
  if (!Number.isInteger(bitrateKbps) || bitrateKbps < 128 || bitrateKbps > 320 || bitrateKbps % 32 !== 0) {
    throw new Error('bitrateKbps must be a 32-kbps step between 128 and 320');
  }
  const filter = 'loudnorm=I=' + targetLufs + ':TP=' + truePeakDb + ':LRA=' + loudnessRange + ':linear=true:print_format=summary,alimiter=limit=0.95:level=false';
  return {
    inputPath,
    outputPath,
    filter,
    args: ['-nostdin', '-hide_banner', '-n', '-i', inputPath, '-map', '0:a:0', '-vn', '-af', filter, '-ar', String(sampleRate), '-c:a', 'aac', '-b:a', bitrateKbps + 'k', '-map_metadata', '-1', outputPath]
  };
}
module.exports = { buildAudioMixArgs, localOutputPath };
