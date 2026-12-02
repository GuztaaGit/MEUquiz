'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { runAudioMix } = require('./audio-mix-runner');

function findExecutable(name) {
  for (const directory of (process.env.PATH || '').split(path.delimiter)) {
    if (!directory) continue;
    const candidate = path.join(directory, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {}
  }
  return null;
}

function runBounded(executable, args, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('synthetic media process timed out'));
    }, timeoutMs);
    child.stdout.on('data', chunk => {
      stdout += chunk.toString('utf8');
      if (Buffer.byteLength(stdout) > 65536) child.kill('SIGKILL');
    });
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8');
      if (Buffer.byteLength(stderr) > 65536) child.kill('SIGKILL');
    });
    child.on('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error('synthetic media process exited with code ' + code + ': ' + stderr));
      else resolve({ stdout, stderr });
    });
  });
}

const ffmpegPath = process.env.FFMPEG_PATH || findExecutable('ffmpeg');
const ffprobePath = process.env.FFPROBE_PATH || findExecutable('ffprobe');

test('renders synthetic tone through the bounded audio mixer and probes AAC output', {
  skip: !ffmpegPath || !ffprobePath ? 'FFmpeg and FFprobe are required for this integration test' : false
}, async t => {
  const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-audio-mix-e2e-'));
  t.after(() => fs.rmSync(workspaceRoot, { recursive: true, force: true }));
  const inputPath = path.join(workspaceRoot, 'synthetic-tone.wav');
  const outputPath = path.join(workspaceRoot, 'normalized-tone.m4a');

  await runBounded(ffmpegPath, [
    '-nostdin', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.8',
    '-c:a', 'pcm_s16le', inputPath
  ]);

  const result = await runAudioMix({
    workspaceRoot,
    inputPath,
    outputPath,
    ffmpegPath,
    targetLufs: -16,
    truePeakDb: -1.5,
    sampleRate: 48000,
    bitrateKbps: 192,
    timeoutMs: 60000
  });

  assert.equal(result.outputPath, outputPath);
  assert.ok(result.bytes > 1000);
  assert.ok(fs.statSync(outputPath).isFile());

  const probe = await runBounded(ffprobePath, [
    '-v', 'error',
    '-show_entries', 'stream=codec_name,sample_rate,channels',
    '-select_streams', 'a:0',
    '-of', 'json',
    outputPath
  ]);
  const metadata = JSON.parse(probe.stdout);
  assert.equal(metadata.streams.length, 1);
  assert.equal(metadata.streams[0].codec_name, 'aac');
  assert.equal(metadata.streams[0].sample_rate, '48000');
  assert.equal(metadata.streams[0].channels, 1);
});
