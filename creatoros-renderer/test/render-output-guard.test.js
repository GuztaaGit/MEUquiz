'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { assertBoundedRenderOutput, readBoundedRenderOutput, DEFAULT_MAX_BYTES } = require('../render-output-guard');

test('accepts a regular non-empty output within configured size', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-output-guard-'));
  try {
    const file = path.join(dir, 'video.mp4');
    fs.writeFileSync(file, Buffer.alloc(8));
    assert.equal(assertBoundedRenderOutput(file, 8), 8);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rejects empty and oversized outputs before buffer loading', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-output-guard-'));
  try {
    const empty = path.join(dir, 'empty.mp4');
    fs.writeFileSync(empty, '');
    assert.throws(() => assertBoundedRenderOutput(empty, 8), /empty/);
    const large = path.join(dir, 'large.mp4');
    fs.writeFileSync(large, Buffer.alloc(9));
    assert.throws(() => assertBoundedRenderOutput(large, 8), /byte limit/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rejects symlinks and non-files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-output-guard-'));
  try {
    const target = path.join(dir, 'target.mp4');
    const link = path.join(dir, 'link.mp4');
    fs.writeFileSync(target, Buffer.alloc(2));
    fs.symlinkSync(target, link);
    assert.throws(() => assertBoundedRenderOutput(link, 8), /regular non-symlink/);
    assert.throws(() => assertBoundedRenderOutput(dir, 8), /regular non-symlink/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('validates the configured upper bound and exposes safe default', () => {
  assert.equal(DEFAULT_MAX_BYTES, 256 * 1024 * 1024);
  assert.throws(() => assertBoundedRenderOutput('x', 0), /between 1 and 1 GiB/);
  assert.throws(() => assertBoundedRenderOutput('x', 1024 * 1024 * 1024 + 1), /between 1 and 1 GiB/);
});

test('reads output through a bounded no-follow file handle', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-output-read-'));
  try {
    const file = path.join(dir, 'video.mp4');
    fs.writeFileSync(file, Buffer.from('safe-data'));
    assert.equal((await readBoundedRenderOutput(file, 32)).toString(), 'safe-data');
    await assert.rejects(readBoundedRenderOutput(file, 4), /byte limit/);
    const link = path.join(dir, 'link.mp4');
    fs.symlinkSync(file, link);
    await assert.rejects(readBoundedRenderOutput(link, 32), /regular non-symlink/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rejects a file that grows beyond the limit after its initial stat', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-output-read-'));
  try {
    const file = path.join(dir, 'video.mp4');
    fs.writeFileSync(file, Buffer.alloc(12));
    await assert.rejects(readBoundedRenderOutput(file, 8), /byte limit/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
