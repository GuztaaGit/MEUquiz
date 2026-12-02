'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { runAudioMix } = require('./audio-mix-runner');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-mix-runner-'));
  const inputPath = path.join(root, 'input.wav');
  const outputPath = path.join(root, 'output.m4a');
  fs.writeFileSync(inputPath, 'synthetic fixture');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { workspaceRoot: root, inputPath, outputPath, ffmpegPath: '/usr/bin/ffmpeg' };
}
function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killedWith = null;
  child.kill = signal => { child.killedWith = signal; return true; };
  return child;
}

test('runs FFmpeg without a shell and verifies a non-empty output file', async t => {
  const f = fixture(t);
  const child = fakeChild();
  let called;
  const resultPromise = runAudioMix({
    ...f,
    spawnImpl: (executable, args, options) => {
      called = { executable, args, options };
      process.nextTick(() => {
        fs.writeFileSync(f.outputPath, 'synthetic encoded bytes');
        child.emit('close', 0);
      });
      return child;
    }
  });
  const result = await resultPromise;
  assert.equal(called.executable, f.ffmpegPath);
  assert.equal(called.options.shell, false);
  assert.ok(called.args.includes('-n'));
  assert.equal(result.bytes, Buffer.byteLength('synthetic encoded bytes'));
  assert.equal(result.outputPath, f.outputPath);
});

test('rejects non-zero exit and missing output', async t => {
  const f = fixture(t);
  const child = fakeChild();
  await assert.rejects(runAudioMix({
    ...f,
    spawnImpl: () => { process.nextTick(() => child.emit('close', 1)); return child; }
  }), /exited with code 1/);
  const child2 = fakeChild();
  await assert.rejects(runAudioMix({
    ...f,
    outputPath: path.join(f.workspaceRoot, 'missing.m4a'),
    spawnImpl: () => { process.nextTick(() => child2.emit('close', 0)); return child2; }
  }), /without creating output/);
});

test('kills a timed out FFmpeg process', async t => {
  const f = fixture(t);
  const child = fakeChild();
  await assert.rejects(runAudioMix({
    ...f,
    timeoutMs: 15,
    spawnImpl: () => child
  }), /timed out/);
  assert.equal(child.killedWith, 'SIGKILL');
});

test('rejects an unsafe executable path before spawn', t => {
  const f = fixture(t);
  assert.throws(() => runAudioMix({ ...f, ffmpegPath: '-ffmpeg' }), /absolute local executable/);
});

test('kills a process when stdout exceeds its capture limit', async t => {
  const f = fixture(t);
  const child = fakeChild();
  const pending = runAudioMix({ ...f, spawnImpl: () => child });
  child.stdout.emit('data', Buffer.alloc(256 * 1024 + 1, 65));
  await assert.rejects(pending, /stdout exceeded limit/);
  assert.equal(child.killedWith, 'SIGKILL');
});

test('rejects NUL in the configured executable path', t => {
  const f = fixture(t);
  assert.throws(() => runAudioMix({ ...f, ffmpegPath: '/usr/bin/ffmpeg' + String.fromCharCode(0) }), /absolute local executable/);
});
