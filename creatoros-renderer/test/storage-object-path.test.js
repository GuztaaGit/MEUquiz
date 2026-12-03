'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateStorageBucket, getRenderObjectPath } = require('../storage-object-path');

test('derives the only allowed preview path from job owner and ID', () => {
  assert.equal(
    getRenderObjectPath({ userId: 'user_1', jobId: 'job-2' }),
    'user_1/job-2/storyboard-preview.mp4'
  );
});

test('accepts a queue path only when it exactly matches the derived path', () => {
  assert.equal(
    getRenderObjectPath({ userId: 'u', jobId: 'j', requestedPath: 'u/j/storyboard-preview.mp4' }),
    'u/j/storyboard-preview.mp4'
  );
});

test('rejects traversal, alternate files, owner/job mismatch and encoded separators', () => {
  for (const requestedPath of [
    '../other-bucket/object.mp4',
    'u/j/../../private.mp4',
    'other/j/storyboard-preview.mp4',
    'u/other/storyboard-preview.mp4',
    'u/j/%2e%2e/private.mp4',
    'u/j/preview.mp4?x=1'
  ]) {
    assert.throws(() => getRenderObjectPath({ userId: 'u', jobId: 'j', requestedPath }), /storage path/);
  }
});

test('rejects unsafe identity segments and bucket names', () => {
  assert.throws(() => getRenderObjectPath({ userId: '../u', jobId: 'j' }), /identity/);
  assert.throws(() => getRenderObjectPath({ userId: 'u', jobId: 'j/other' }), /identity/);
  assert.equal(validateStorageBucket('creatoros-video'), 'creatoros-video');
  for (const bucket of ['../private', 'bucket/name', 'bucket?x=1', '..', 'a..b']) {
    assert.throws(() => validateStorageBucket(bucket), /bucket/);
  }
});
