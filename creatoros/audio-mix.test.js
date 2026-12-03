'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildAudioMixArgs } = require('./audio-mix');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-audio-mix-'));
  const inputPath = path.join(root, 'input.wav');
  fs.writeFileSync(inputPath, 'synthetic fixture only');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, inputPath, outputPath: path.join(root, 'mixed.m4a') };
}
test('builds a no-overwrite local loudness normalization and limiter command', t => {
  const f = fixture(t);
  const plan = buildAudioMixArgs({ workspaceRoot: f.root, inputPath: f.inputPath, outputPath: f.outputPath });
  assert.equal(plan.inputPath, fs.realpathSync(f.inputPath));
  assert.equal(plan.outputPath, f.outputPath);
  assert.match(plan.filter, /loudnorm=I=-16:TP=-1.5:LRA=11/);
  assert.match(plan.filter, /alimiter=limit=0.95:level=false/);
  assert.ok(plan.args.includes('-n'));
  assert.ok(plan.args.includes('-map_metadata'));
  assert.equal(plan.args.at(-1), f.outputPath);
  assert.ok(!plan.args.some(arg => arg.includes('shell')));
});
test('allows bounded mix targets and supported sample rates', t => {
  const f = fixture(t);
  const plan = buildAudioMixArgs({ workspaceRoot: f.root, inputPath: f.inputPath, outputPath: f.outputPath, targetLufs: -14, truePeakDb: -1, loudnessRange: 9, sampleRate: 44100, bitrateKbps: 256 });
  assert.match(plan.filter, /I=-14:TP=-1:LRA=9/);
  assert.ok(plan.args.includes('44100'));
  assert.ok(plan.args.includes('256k'));
});
test('rejects invalid targets, remote paths, outside-workspace output and overwrites', t => {
  const f = fixture(t);
  assert.throws(() => buildAudioMixArgs({ workspaceRoot: f.root, inputPath: f.inputPath, outputPath: f.outputPath, targetLufs: -40 }), /targetLufs/);
  assert.throws(() => buildAudioMixArgs({ workspaceRoot: f.root, inputPath: f.inputPath, outputPath: f.outputPath, sampleRate: 96000 }), /sampleRate/);
  assert.throws(() => buildAudioMixArgs({ workspaceRoot: f.root, inputPath: f.inputPath, outputPath: path.join(os.tmpdir(), 'outside.m4a') }), /inside workspaceRoot/);
  fs.writeFileSync(f.outputPath, 'existing');
  assert.throws(() => buildAudioMixArgs({ workspaceRoot: f.root, inputPath: f.inputPath, outputPath: f.outputPath }), /refusing to overwrite/);
});
test('rejects input outside workspace before producing a command', t => {
  const f = fixture(t);
  const outside = path.join(os.tmpdir(), 'creatoros-audio-mix-outside.wav');
  fs.writeFileSync(outside, 'synthetic');
  t.after(() => fs.rmSync(outside, { force: true }));
  assert.throws(() => buildAudioMixArgs({ workspaceRoot: f.root, inputPath: outside, outputPath: f.outputPath }), /inside workspaceRoot/);
});

test('rejects dangling output symlinks inside the workspace', t => {
  const f = fixture(t);
  const target = path.join(os.tmpdir(), 'creatoros-audio-mix-dangling-target.m4a');
  try {
    fs.symlinkSync(target, f.outputPath);
  } catch (error) {
    if (error && error.code === 'EPERM') {
      t.skip('creating symlinks requires elevated Windows privileges');
      return;
    }
    throw error;
  }
  assert.throws(() => buildAudioMixArgs({ workspaceRoot: f.root, inputPath: f.inputPath, outputPath: f.outputPath }), /already exists/);
});
