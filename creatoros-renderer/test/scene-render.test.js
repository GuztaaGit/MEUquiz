'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { buildSceneCardArgs, wrapText } = require('../scene-render');

function find(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const candidate = path.resolve(dir || '.', name);
    try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch {}
  }
  return null;
}
const ffmpeg = find('ffmpeg'), ffprobe = find('ffprobe');

test('wraps long scene text to bounded lines', () => {
  assert.equal(wrapText('one two three four five', 8, 3), 'one two\\nthree\\nfour');
  assert.equal(wrapText('supercalifragilistic hello', 8, 2), 'supercal\\nhello');
});

test('rejects output escapes, invalid duration and existing output', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-scene-guard-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const options = { workspaceRoot: root, scene: { visual: 'title', caption: 'caption' }, index: 0, total: 2, durationSeconds: 2, outputPath: path.join(root, 'scene.mp4') };
  assert.throws(() => buildSceneCardArgs({ ...options, outputPath: path.join(os.tmpdir(), 'outside.mp4') }), /inside workspaceRoot/);
  assert.throws(() => buildSceneCardArgs({ ...options, durationSeconds: 0.5 }), /durationSeconds/);
  fs.writeFileSync(options.outputPath, 'existing');
  assert.throws(() => buildSceneCardArgs(options), /already exists/);
});

test('renders moving storyboard card with real FFmpeg and validates MP4 streams', { timeout: 60000, skip: !ffmpeg || !ffprobe ? 'FFmpeg and FFprobe required' : false }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-scene-render-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const output = path.join(root, 'scene.mp4');
  const args = buildSceneCardArgs({
    workspaceRoot: root,
    scene: { visual: 'Energia: 100% (teste) [movimento]', caption: 'Atenção: segurança elétrica!' },
    index: 0,
    total: 2,
    durationSeconds: 1.5,
    outputPath: output
  });
  execFileSync(ffmpeg, args, { timeout: 45000, stdio: 'pipe' });
  const probe = JSON.parse(execFileSync(ffprobe, ['-v','error','-show_entries','format=format_name,duration:stream=codec_type,codec_name,width,height,r_frame_rate','-of','json',output], { encoding: 'utf8', timeout: 15000 }));
  assert.match(probe.format.format_name, /mp4/);
  assert.ok(Number(probe.format.duration) >= 1.4);
  const video = probe.streams.find(stream => stream.codec_type === 'video');
  const audio = probe.streams.find(stream => stream.codec_type === 'audio');
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.width, 1080);
  assert.equal(video.height, 1920);
  assert.equal(video.r_frame_rate, '30/1');
  assert.equal(audio.codec_name, 'aac');
});
