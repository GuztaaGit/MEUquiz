'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readBoundedRegularFileNoFollow } = require('./transcription-safe-reader');

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'creatoros-safe-reader-'));
  try { await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

test('safe reader returns bounded regular-file contents', async () => {
  await withTempDir(async dir => {
    const file = path.join(dir, 'transcript.json');
    await fs.writeFile(file, '{"segments":[]}');
    assert.equal(await readBoundedRegularFileNoFollow(file, 100), '{"segments":[]}');
  });
});

test('safe reader rejects symbolic links without reading their targets', async () => {
  await withTempDir(async dir => {
    const target = path.join(dir, 'private.json');
    const link = path.join(dir, 'transcript.json');
    await fs.writeFile(target, '{"private":true}');
    await fs.symlink(target, link);
    await assert.rejects(readBoundedRegularFileNoFollow(link, 100), /symbolic link|ELOOP|too many levels/i);
  });
});

test('safe reader rejects non-regular files', async () => {
  await withTempDir(async dir => {
    const folder = path.join(dir, 'transcript.json');
    await fs.mkdir(folder);
    await assert.rejects(readBoundedRegularFileNoFollow(folder, 100), /regular file|directory/i);
  });
});

test('safe reader refuses oversized output before reading it', async () => {
  await withTempDir(async dir => {
    const file = path.join(dir, 'transcript.json');
    await fs.writeFile(file, '123456789');
    await assert.rejects(readBoundedRegularFileNoFollow(file, 8), /size limit/i);
  });
});

test('safe reader rejects empty output', async () => {
  await withTempDir(async dir => {
    const file = path.join(dir, 'transcript.json');
    await fs.writeFile(file, '');
    await assert.rejects(readBoundedRegularFileNoFollow(file, 8), /empty/i);
  });
});

test('safe reader rejects invalid UTF-8 instead of silently replacing bytes', async () => {
  await withTempDir(async dir => {
    const file = path.join(dir, 'transcript.json');
    await fs.writeFile(file, Buffer.from([0x7b, 0xff, 0x7d]));
    await assert.rejects(
      readBoundedRegularFileNoFollow(file, 100),
      /not valid UTF-8/i
    );
  });
});
