'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { parseAstats, runLocalAudioQa, resolveWorkspaceInput } = require('./audio-qa-runner');
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-audio-qa-'));
  const workspaceRoot = path.join(base, 'workspace'); fs.mkdirSync(workspaceRoot);
  const inputPath = path.join(workspaceRoot, 'synthetic.wav'); fs.writeFileSync(inputPath, Buffer.from('synthetic fixture placeholder'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return { base, workspaceRoot, inputPath };
}
function fakeSpawnFactory() {
  const calls = [];
  const spawnImpl = (executable, args, options) => {
    calls.push({ executable, args, options });
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    queueMicrotask(() => {
      if (args.includes('-show_streams')) {
        child.stdout.emit('data', JSON.stringify({ format: { duration: '2.0' }, streams: [{ codec_type: 'audio', codec_name: 'pcm_s16le', sample_rate: '48000', channels: 2 }] }));
        child.emit('close', 0);
      } else { child.stderr.emit('data', 'Parsed_astats_0\nPeak level dB: -3.2\nRMS level dB: -18.4\n'); child.emit('close', 0); }
    });
    return child;
  };
  return { spawnImpl, calls };
}
test('parses realistic FFmpeg astats peak and RMS summary', () => {
  assert.deepEqual(parseAstats('Parsed_astats_0\nPeak level dB: -1.25\nRMS level dB: -20.5'), { peakDbfs: -1.25, rmsDbfs: -20.5 });
  assert.deepEqual(parseAstats('Overall\nPeak level: -2.0\nRMS level: -19.0'), { peakDbfs: -2, rmsDbfs: -19 });
  assert.deepEqual(parseAstats('no astats'), { peakDbfs: null, rmsDbfs: null });
});
test('resolves a regular local audio file inside the real workspace', t => {
  const f = fixture(t); assert.equal(resolveWorkspaceInput(f.workspaceRoot, f.inputPath), fs.realpathSync(f.inputPath));
});
test('rejects missing workspace, traversal and symlink escape before spawning', async t => {
  const f = fixture(t); const outside = path.join(f.base, 'outside.wav'); fs.writeFileSync(outside, 'not audio');
  await assert.rejects(runLocalAudioQa({ inputPath: f.inputPath, ffprobePath: '/usr/bin/ffprobe', ffmpegPath: '/usr/bin/ffmpeg' }), /workspaceRoot must be an absolute local path/);
  await assert.rejects(runLocalAudioQa({ workspaceRoot: f.workspaceRoot, inputPath: outside, ffprobePath: '/usr/bin/ffprobe', ffmpegPath: '/usr/bin/ffmpeg' }), /inside workspaceRoot/);
  const link = path.join(f.workspaceRoot, 'linked.wav');
  try { fs.symlinkSync(outside, link); assert.throws(() => resolveWorkspaceInput(f.workspaceRoot, link), /inside workspaceRoot/); }
  catch (error) { if (error.code !== 'EPERM' && error.code !== 'EACCES' && error.code !== 'ENOTSUP') throw error; }
});
test('runs local ffprobe then ffmpeg with shell disabled and reports measured levels', async t => {
  const f = fixture(t); const { spawnImpl, calls } = fakeSpawnFactory();
  const report = await runLocalAudioQa({ workspaceRoot: f.workspaceRoot, inputPath: f.inputPath, ffprobePath: '/usr/bin/ffprobe', ffmpegPath: '/usr/bin/ffmpeg', spawnImpl });
  assert.equal(calls.length, 2); assert.equal(calls[0].options.shell, false); assert.equal(calls[1].options.shell, false);
  assert.equal(report.measurementSource, 'local_ffmpeg_astats'); assert.equal(report.peakDbfs, -3.2); assert.equal(report.rmsDbfs, -18.4); assert.equal(report.status, 'pass');
});
test('rejects remote and option-like input paths before spawning', async t => {
  const f = fixture(t); const { spawnImpl, calls } = fakeSpawnFactory();
  await assert.rejects(runLocalAudioQa({ workspaceRoot: f.workspaceRoot, inputPath: 'https://example.invalid/audio.wav', ffprobePath: '/usr/bin/ffprobe', ffmpegPath: '/usr/bin/ffmpeg', spawnImpl }), /absolute local path/);
  await assert.rejects(runLocalAudioQa({ workspaceRoot: f.workspaceRoot, inputPath: '-i', ffprobePath: '/usr/bin/ffprobe', ffmpegPath: '/usr/bin/ffmpeg', spawnImpl }), /absolute local path/);
  assert.equal(calls.length, 0);
});
test('rejects malformed ffprobe JSON and nonzero process exit', async t => {
  const f = fixture(t);
  const badJsonSpawn = () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {}; queueMicrotask(() => { child.stdout.emit('data', '{bad'); child.emit('close', 0); }); return child; };
  await assert.rejects(runLocalAudioQa({ workspaceRoot: f.workspaceRoot, inputPath: f.inputPath, ffprobePath: '/usr/bin/ffprobe', ffmpegPath: '/usr/bin/ffmpeg', spawnImpl: badJsonSpawn }), /invalid JSON/);
  const failedSpawn = () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {}; queueMicrotask(() => child.emit('close', 7)); return child; };
  await assert.rejects(runLocalAudioQa({ workspaceRoot: f.workspaceRoot, inputPath: f.inputPath, ffprobePath: '/usr/bin/ffprobe', ffmpegPath: '/usr/bin/ffmpeg', spawnImpl: failedSpawn }), /exited with code 7/);
});

test('captureProcess enforces stdout and stderr bounds', async () => {
  const oversizedStdout = () => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    queueMicrotask(() => { child.stdout.emit('data', '1234'); child.emit('close', 0); });
    return child;
  };
  await assert.rejects(require('./audio-qa-runner').captureProcess('/usr/bin/ffprobe', [], { spawnImpl: oversizedStdout, maxBytes: 3 }), /stdout exceeded limit/);

  const oversizedStderr = () => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    queueMicrotask(() => { child.stderr.emit('data', Buffer.alloc(256 * 1024 + 1)); child.emit('close', 0); });
    return child;
  };
  await assert.rejects(require('./audio-qa-runner').captureProcess('/usr/bin/ffmpeg', [], { spawnImpl: oversizedStderr }), /stderr exceeded limit/);
});

test('captureProcess kills a child when its timeout expires', async () => {
  let killed = false;
  const neverFinishes = () => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.kill = signal => { killed = signal === 'SIGKILL'; };
    return child;
  };
  await assert.rejects(require('./audio-qa-runner').captureProcess('/usr/bin/ffprobe', [], { spawnImpl: neverFinishes, timeoutMs: 15 }), /timed out/);
  assert.equal(killed, true);
});
