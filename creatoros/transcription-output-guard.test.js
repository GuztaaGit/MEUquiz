'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { startOutputSizeGuard } = require('./transcription-output-guard');

test('output guard kills the writer when transcript grows beyond the byte cap', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'creatoros-output-guard-'));
  const file = path.join(dir, 'transcript.json');
  let killed = false;
  let exceeded;
  let resolveExceeded;
  const exceededPromise = new Promise(resolve => { resolveExceeded = resolve; });
  const stop = startOutputSizeGuard(file, 8, () => { killed = true; }, error => {
    exceeded = error;
    resolveExceeded();
  }, 10);
  try {
    await fs.writeFile(file, '123456789');
    await exceededPromise;
    assert.equal(killed, true);
    assert.match(exceeded.message, /exceeded size limit/);
  } finally {
    stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('output guard ignores a transcript file that has not been created yet', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'creatoros-output-guard-'));
  let killed = false;
  const stop = startOutputSizeGuard(path.join(dir, 'not-yet.json'), 8, () => { killed = true; }, () => {
    throw new Error('missing output should not trigger guard');
  }, 10);
  try {
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(killed, false);
  } finally {
    stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
