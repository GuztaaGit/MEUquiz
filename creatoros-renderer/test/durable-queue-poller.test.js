'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDurableQueuePoller, validateDurableJob } = require('../durable-queue-poller');

const base = 'https://project.supabase.co';
const validJob = {
  job_id: '123e4567-e89b-42d3-a456-426614174000',
  user_id: '123e4567-e89b-42d3-a456-426614174001',
  prompt: 'Make a short educational video',
  duration_seconds: 30,
  script: [{ narration: 'First scene', visual: 'A simple circuit' }, { narration: 'Second scene', visual: 'A safe diagram' }],
  video_path: '123e4567-e89b-42d3-a456-426614174001/123e4567-e89b-42d3-a456-426614174000/storyboard-preview.mp4',
  upload_url: base + '/storage/v1/object/upload/sign/creatoros-video/' + '123e4567-e89b-42d3-a456-426614174001/123e4567-e89b-42d3-a456-426614174000/storyboard-preview.mp4?token=one-time-token',
  callback_url: base + '/functions/v1/creatoros-video-jobs/worker-callback'
};

function poller(response, overrides = {}) {
  return createDurableQueuePoller({
    endpoint: base + '/functions/v1/creatoros-video-jobs/worker-next',
    secret: 's'.repeat(40),
    serviceRoleKey: 'j'.repeat(40),
    supabaseUrl: base,
    processJob: async () => {},
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => response }),
    ...overrides
  });
}

test('validates durable queue job identity, signed upload and callback origins', () => {
  assert.equal(validateDurableJob(validJob, { supabaseUrl: base }), validJob);
});

test('polls authenticated durable endpoint and returns a validated job without following redirects', async () => {
  let request;
  const client = poller({ job: validJob }, {
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, json: async () => ({ job: validJob }) };
    }
  });
  assert.equal(await client.pollOnce(), validJob);
  assert.equal(request.url, base + '/functions/v1/creatoros-video-jobs/worker-next');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers['x-creatoros-worker-secret'], 's'.repeat(40));
  assert.equal(request.options.headers.authorization, 'Bearer ' + 'j'.repeat(40));
  assert.equal(request.options.headers.apikey, 'j'.repeat(40));
});

test('returns null when durable queue is empty', async () => {
  assert.equal(await poller({ job: null }).pollOnce(), null);
});

test('rejects an upload URL pointing to another origin', () => {
  assert.throws(() => validateDurableJob({ ...validJob, upload_url: 'https://attacker.invalid/storage/v1/object/upload/sign/x?token=t' }, { supabaseUrl: base }), /unsafe signed upload URL/);
});

test('rejects a signed upload URL for a different object in the same bucket', () => {
  assert.throws(() => validateDurableJob({ ...validJob, upload_url: base + '/storage/v1/object/upload/sign/creatoros-video/other/object.mp4?token=t' }, { supabaseUrl: base }), /does not match the job storage path/);
});

test('rejects a path that does not bind the object to the job owner and id', () => {
  assert.throws(() => validateDurableJob({ ...validJob, video_path: 'someone-else/file.mp4' }, { supabaseUrl: base }), /unexpected storage path/);
});

test('rejects an unexpected callback endpoint', () => {
  assert.throws(() => validateDurableJob({ ...validJob, callback_url: base + '/functions/v1/other' }, { supabaseUrl: base }), /unexpected callback URL/);
});

test('requires a dedicated secret and exact poll endpoint', () => {
  assert.throws(() => poller({ job: null }, { secret: 'short' }), /at least 32 characters/);
  assert.throws(() => createDurableQueuePoller({
    endpoint: base + '/functions/v1/creatoros-video-jobs/other',
    secret: 's'.repeat(40), serviceRoleKey: 'j'.repeat(40), supabaseUrl: base, processJob: async () => {}
  }), /worker-next URL/);
});
