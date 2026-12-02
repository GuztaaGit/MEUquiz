'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { runWhisperCpp } = require('./transcription-runner');

async function fixture(t, behavior = 'success') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'creatoros-whisper-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const modelPath = path.join(root, 'tiny-model.bin');
  const audioPath = path.join(root, 'synthetic.wav');
  const outputDir = path.join(root, 'out');
  const binaryPath = path.join(root, 'fake-whisper');
  await fs.mkdir(outputDir);
  await fs.writeFile(modelPath, 'synthetic model placeholder');
  await fs.writeFile(audioPath, 'synthetic audio placeholder');
  const script = behavior === 'failure'
    ? '#!/usr/bin/env node\nprocess.exit(7);\n'
    : '#!/usr/bin/env node\nconst fs=require("node:fs");const a=process.argv.slice(2);const i=a.indexOf("-of");if(i<0)process.exit(2);fs.writeFileSync(a[i+1]+".json",JSON.stringify({transcription:[{offsets:{from:0,to:900},text:"Synthetic local transcript."}]}));\n';
  await fs.writeFile(binaryPath, script, { mode: 0o755 });
  await fs.chmod(binaryPath, 0o755);
  return { root, modelPath, audioPath, outputDir, binaryPath };
}

test('runs local whisper.cpp without a shell and returns normalized cues', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  const result = await runWhisperCpp({ ...f, allowedRoot: f.root });
  assert.equal(result.cueCount, 1);
  assert.equal(result.cues[0].text, 'Synthetic local transcript.');
  assert.equal(result.transcriptPath, null);
  assert.deepEqual(await fs.readdir(f.outputDir), []);
});

test('rejects input paths outside the explicitly allowed local workspace', async t => {
  const f = await fixture(t);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'creatoros-outside-'));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  const externalAudio = path.join(outside, 'audio.wav');
  await fs.writeFile(externalAudio, 'not authorized');
  await assert.rejects(runWhisperCpp({ ...f, audioPath: externalAudio, allowedRoot: f.root }), /outside the allowed local workspace/);
});

test('reports nonzero local process exit and cleans transcript output', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t, 'failure');
  await assert.rejects(runWhisperCpp({ ...f, allowedRoot: f.root }), /exited with code 7/);
  assert.deepEqual(await fs.readdir(f.outputDir), []);
});

test('keeps transcript JSON only when explicitly requested', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  const result = await runWhisperCpp({ ...f, allowedRoot: f.root, keepTranscript: true });
  assert.ok(result.transcriptPath);
  assert.match(path.basename(result.transcriptPath), /^creatoros-whisper-/);
  assert.equal((await fs.stat(result.transcriptPath)).isFile(), true);
});
