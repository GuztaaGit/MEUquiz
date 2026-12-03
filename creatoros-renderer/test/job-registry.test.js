'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createJobRegistry } = require('../job-registry');

test('reserves a job once and rejects concurrent or completed duplicates', () => {
  const registry = createJobRegistry();
  assert.equal(registry.reserve('job-a', 'user-a').accepted, true);
  assert.equal(registry.reserve('job-a', 'user-a').reason, 'already_running');
  assert.equal(registry.finish('job-a', 'completed'), true);
  assert.equal(registry.reserve('job-a', 'user-a').reason, 'already_processed');
  assert.equal(registry.runningCount, 0);
});

test('rejects reuse of a job id by another user', () => {
  const registry = createJobRegistry();
  registry.reserve('job-a', 'user-a');
  assert.equal(registry.reserve('job-a', 'user-b').reason, 'identity_conflict');
});

test('expires terminal dedupe records but never silently expires running jobs', () => {
  let time = 100;
  const registry = createJobRegistry({ terminalTtlMs: 50, now: () => time });
  registry.reserve('job-a', 'user-a');
  time += 500;
  assert.equal(registry.reserve('job-a', 'user-a').reason, 'already_running');
  registry.finish('job-a', 'failed');
  time += 50;
  assert.equal(registry.get('job-a'), null);
  assert.equal(registry.reserve('job-a', 'user-a').accepted, true);
});

test('prunes oldest terminal entries to keep registry bounded', () => {
  let time = 1;
  const registry = createJobRegistry({ maxEntries: 2, terminalTtlMs: 1000, now: () => time });
  registry.reserve('job-a', 'user-a');
  registry.finish('job-a', 'completed');
  time++;
  registry.reserve('job-b', 'user-b');
  registry.finish('job-b', 'failed');
  time++;
  assert.equal(registry.reserve('job-c', 'user-c').accepted, true);
  assert.equal(registry.size, 2);
  assert.equal(registry.get('job-a'), null);
});

test('returns capacity instead of evicting active jobs', () => {
  const registry = createJobRegistry({ maxEntries: 1 });
  registry.reserve('job-a', 'user-a');
  assert.equal(registry.reserve('job-b', 'user-b').reason, 'capacity');
  assert.equal(registry.runningCount, 1);
});

test('rejects invalid registry limits and terminal transitions', () => {
  assert.throws(() => createJobRegistry({ maxEntries: 0 }), /maxEntries/);
  const registry = createJobRegistry();
  registry.reserve('job-a', 'user-a');
  assert.throws(() => registry.finish('job-a', 'queued'), /status/);
});
