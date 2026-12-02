'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { analyzeAudioProbe } = require('./audio-qa');
const DEFAULT_TIMEOUT_MS = 30000;
const MAX_PROBE_BYTES = 1024 * 1024;
const MAX_STDERR_BYTES = 256 * 1024;
function requireLocalAbsolutePath(value, label) {
  if (typeof value !== 'string' || value.includes('\0') || !path.isAbsolute(value) || value.startsWith('-') || /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) throw new Error(label + ' must be an absolute local path');
  return value;
}
function resolveWorkspaceInput(workspaceRoot, inputPath) {
  const rootPath = requireLocalAbsolutePath(workspaceRoot, 'workspaceRoot');
  const mediaPath = requireLocalAbsolutePath(inputPath, 'inputPath');
  let rootReal; let mediaReal;
  try { rootReal = fs.realpathSync(rootPath); mediaReal = fs.realpathSync(mediaPath); }
  catch { throw new Error('workspace root and input must exist locally'); }
  if (!fs.statSync(mediaReal).isFile()) throw new Error('inputPath must be a regular file');
  const relative = path.relative(rootReal, mediaReal);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('inputPath must be inside workspaceRoot');
  return mediaReal;
}
function captureProcess(executable, args, options = {}) {
  const spawnImpl = options.spawnImpl || spawn;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes || MAX_PROBE_BYTES;
  return new Promise((resolve, reject) => {
    let child; let stdout = ''; let stderr = ''; let settled = false; let timer;
    const finish = (error, result) => {
      if (settled) return; settled = true; clearTimeout(timer);
      if (error) reject(error); else resolve(result);
    };
    timer = setTimeout(() => { try { child && child.kill('SIGKILL'); } catch {} finish(new Error('audio QA process timed out')); }, timeoutMs);
    try { child = spawnImpl(executable, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (error) { finish(new Error('unable to start audio QA process: ' + error.message)); return; }
    child.stdout.on('data', chunk => {
      stdout += chunk.toString('utf8');
      if (Buffer.byteLength(stdout, 'utf8') > maxBytes) { try { child.kill('SIGKILL'); } catch {} finish(new Error('audio QA stdout exceeded limit')); }
    });
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8');
      if (Buffer.byteLength(stderr, 'utf8') > MAX_STDERR_BYTES) { try { child.kill('SIGKILL'); } catch {} finish(new Error('audio QA stderr exceeded limit')); }
    });
    child.on('error', error => finish(new Error('audio QA process failed: ' + error.message)));
    child.on('close', code => { if (code !== 0) return finish(new Error('audio QA process exited with code ' + code)); finish(null, { stdout, stderr }); });
  });
}
function parseAstats(stderr) {
  const peak = stderr.match(/(?:Overall\s+)?Peak level(?:\s+dB)?\s*:\s*(-?(?:\d+(?:\.\d*)?|\.\d+))/i);
  const rms = stderr.match(/(?:Overall\s+)?RMS level(?:\s+dB)?\s*:\s*(-?(?:\d+(?:\.\d*)?|\.\d+))/i);
  const parse = match => match ? Number(match[1]) : null;
  return { peakDbfs: parse(peak), rmsDbfs: parse(rms) };
}
async function runLocalAudioQa(options = {}) {
  const inputPath = resolveWorkspaceInput(options.workspaceRoot, options.inputPath);
  const ffprobePath = requireLocalAbsolutePath(options.ffprobePath, 'ffprobePath');
  const ffmpegPath = requireLocalAbsolutePath(options.ffmpegPath, 'ffmpegPath');
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0 ? Math.min(options.timeoutMs, 120000) : DEFAULT_TIMEOUT_MS;
  const probeResult = await captureProcess(ffprobePath, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', inputPath], { spawnImpl: options.spawnImpl, timeoutMs, maxBytes: MAX_PROBE_BYTES });
  let probe;
  try { probe = JSON.parse(probeResult.stdout); } catch { throw new Error('ffprobe returned invalid JSON'); }
  const audioResult = await captureProcess(ffmpegPath, ['-nostdin', '-hide_banner', '-v', 'info', '-i', inputPath, '-map', '0:a:0', '-af', 'astats=metadata=0:reset=0', '-f', 'null', '-'], { spawnImpl: options.spawnImpl, timeoutMs, maxBytes: 64 * 1024 });
  const levels = parseAstats(audioResult.stderr);
  const stream = (probe.streams || []).find(item => item && item.codec_type === 'audio');
  if (stream) stream.tags = { ...(stream.tags || {}), peak_dbfs: levels.peakDbfs, rms_dbfs: levels.rmsDbfs };
  const report = analyzeAudioProbe(probe, options);
  report.measurementSource = 'local_ffmpeg_astats';
  return report;
}
module.exports = { runLocalAudioQa, parseAstats, captureProcess, resolveWorkspaceInput };
