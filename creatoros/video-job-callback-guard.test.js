import test from 'node:test';
import assert from 'node:assert/strict';
import { guardRendererCallback } from './video-job-callback-guard.js';

const owner = '11111111-1111-4111-8111-111111111111';
const jobId = '22222222-2222-4222-8222-222222222222';
const job = { id: jobId, user_id: owner, provider: 'local-pc', status: 'rendering' };

test('accepts a valid monotonic completion and only returns allowlisted fields', () => {
  const update = guardRendererCallback(job, {
    job_id: jobId,
    status: 'ready',
    video_path: `${owner}/${jobId}/storyboard-preview.mp4`,
    provider_job_id: 'worker-123',
    preview_url: 'https://attacker.example/signed-looking-url',
    extra: 'ignore me',
  });
  assert.equal(update.status, 'ready');
  assert.equal(update.video_path, `${owner}/${jobId}/storyboard-preview.mp4`);
  assert.equal(update.provider_job_id, 'worker-123');
  assert.equal('preview_url' in update, false);
  assert.equal('extra' in update, false);
});

test('rejects a callback for another job and invalid state regression', () => {
  assert.throws(() => guardRendererCallback(job, {
    job_id: owner, status: 'ready',
  }), /job or status/);
  assert.throws(() => guardRendererCallback({ ...job, status: 'ready' }, {
    job_id: jobId, status: 'rendering',
  }), /transition/);
});

test('rejects paths outside the owner/job private prefix and traversal', () => {
  for (const path of [
    `other/${jobId}/clip.mp4`,
    `${owner}/${jobId}/../public.mp4`,
    `/${owner}/${jobId}/clip.mp4`,
    `${owner}/${jobId}/clip.mp4?download=1`,
    `${owner}/${jobId}/\\\\evil.mp4`,
    `${owner}/${jobId}/storyboard-preview.mov`,
  ]) {
    assert.throws(() => guardRendererCallback(job, {
      job_id: jobId, status: 'ready', video_path: path,
    }), /object path|video path/);
  }
});

test('rejects accessor payload fields without invoking them', () => {
  let reads = 0;
  const body = { job_id: jobId, status: 'ready' };
  Object.defineProperty(body, 'video_path', {
    enumerable: true,
    get() { reads += 1; return `${owner}/${jobId}/storyboard-preview.mp4`; },
  });
  assert.throws(() => guardRendererCallback(job, body), /Accessor fields/);
  assert.equal(reads, 0);
});

test('normalizes quality_check and prevents terminal state rewrites', () => {
  assert.equal(guardRendererCallback(job, {
    job_id: jobId, status: 'quality_check',
  }).status, 'rendering');
  assert.throws(() => guardRendererCallback({ ...job, status: 'failed' }, {
    job_id: jobId, status: 'ready',
  }), /transition/);
});
