'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createJobDrainController } = require('../job-drain');

test('drain stops accepting work and waits for tracked jobs', async () => {
  const controller = createJobDrainController();
  let resolveJob;
  const job = new Promise(resolve => { resolveJob = resolve; });
  assert.equal(controller.track(job), true);
  const draining = controller.drain({ timeoutMs: 1000 });
  assert.equal(controller.isDraining, true);
  assert.equal(controller.track(Promise.resolve()), false);
  assert.equal(controller.activeCount, 1);
  resolveJob();
  assert.deepEqual(await draining, { drained: true, activeCount: 0 });
  assert.equal(controller.activeCount, 0);
});

test('drain reports remaining active jobs when timeout expires', async () => {
  const controller = createJobDrainController();
  controller.track(new Promise(() => {}));
  assert.deepEqual(await controller.drain({ timeoutMs: 5 }), {
    drained: false,
    activeCount: 1
  });
});

test('drain with no active jobs completes immediately', async () => {
  const controller = createJobDrainController();
  assert.deepEqual(await controller.drain(), { drained: true, activeCount: 0 });
});

test('rejects invalid drain timeout', async () => {
  const controller = createJobDrainController();
  await assert.rejects(controller.drain({ timeoutMs: 0 }), /timeoutMs/);
});
