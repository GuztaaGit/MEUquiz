'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { buildVideoRenderArgs, renderVideoWithAudio } = require('./video-renderer');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-video-render-'));
  const videoPath = path.join(root, 'video.mp4');
  const audioPath = path.join(root, 'audio.wav');
  const outputPath = path.join(root, 'final.mp4');
  fs.writeFileSync(videoPath, 'synthetic video bytes');
  fs.writeFileSync(audioPath, 'synthetic audio bytes');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { workspaceRoot: root, videoPath, audioPath, outputPath, ffmpegPath: '/usr/bin/ffmpeg' };
}
function child() {
  const c = new EventEmitter();
  c.stdout = new PassThrough();
  c.stderr = new PassThrough();
  c.signal = null;
  c.kill = signal => { c.signal = signal; return true; };
  return c;
}

test('plans safe video plus audio mux with explicit maps and no overwrite', t => {
  const f = fixture(t);
  const plan = buildVideoRenderArgs(f);
  assert.equal(plan.executable, f.ffmpegPath);
  assert.ok(plan.args.includes('-map') && plan.args.includes('0:v:0') && plan.args.includes('1:a:0'));
  assert.ok(plan.args.includes('-n'));
  assert.equal(plan.args.at(-1), f.outputPath);
});

test('rejects remote, relative, and outside-workspace inputs', t => {
  const f = fixture(t);
  assert.throws(() => buildVideoRenderArgs({ ...f, videoPath: 'https://example.com/video.mp4' }), /absolute local path/);
  assert.throws(() => buildVideoRenderArgs({ ...f, audioPath: path.relative(process.cwd(), f.audioPath) }), /absolute local path/);
  const outside = path.join(os.tmpdir(), 'creatoros-outside-video.mp4');
  fs.writeFileSync(outside, 'not media');
  t.after(() => fs.rmSync(outside, { force: true }));
  assert.throws(() => buildVideoRenderArgs({ ...f, videoPath: outside }), /inside workspaceRoot/);
});

test('refuses overwrite and dangling output symlink', t => {
  const f = fixture(t);
  fs.writeFileSync(f.outputPath, 'existing');
  assert.throws(() => buildVideoRenderArgs(f), /already exists/);
  fs.rmSync(f.outputPath);
  try {
    fs.symlinkSync(path.join(f.workspaceRoot, 'missing-target'), f.outputPath);
  } catch (error) {
    if (error && error.code === 'EPERM') {
      t.skip('creating symlinks requires elevated Windows privileges');
      return;
    }
    throw error;
  }
  assert.throws(() => buildVideoRenderArgs(f), /already exists/);
});

test('executes without a shell and checks the produced file', async t => {
  const f = fixture(t);
  const c = child();
  let call;
  const promise = renderVideoWithAudio({ ...f, spawnImpl: (exe, args, options) => {
    call = { exe, args, options };
    process.nextTick(() => { fs.writeFileSync(f.outputPath, 'encoded synthetic mp4'); c.emit('close', 0); });
    return c;
  }});
  const result = await promise;
  assert.equal(call.exe, f.ffmpegPath);
  assert.equal(call.options.shell, false);
  assert.equal(result.bytes, Buffer.byteLength('encoded synthetic mp4'));
});

test('kills timed out render', async t => {
  const f = fixture(t);
  const c = child();
  await assert.rejects(renderVideoWithAudio({ ...f, timeoutMs: 10, spawnImpl: () => c }), /timed out/);
  assert.equal(c.signal, 'SIGKILL');
});
