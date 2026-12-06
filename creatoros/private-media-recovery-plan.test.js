'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPrivateMediaManifest } = require('./private-media-manifest');
const { buildPrivateMediaRecoveryPlan } = require('./private-media-recovery-plan');
const { PRIVATE_BUCKET } = require('./private-media-manifest');

const ownerId = '123e4567-e89b-42d3-a456-426614174000';
const otherOwnerId = '323e4567-e89b-42d3-a456-426614174000';
const assetId = '223e4567-e89b-42d3-a456-426614174000';
const jobId = '423e4567-e89b-42d3-a456-426614174000';
const sha256 = 'a'.repeat(64);

function manifest() {
  const provenance = {
    ownerId,
    assetId,
    sha256,
    byteLength: 4,
    contentType: 'image/png',
    sourceUrl: 'https://media.example/source.png',
    fetchedUrl: 'https://cdn.example/fetched.png',
    receivedAt: '2026-12-06T12:00:00.000Z',
    rightsBasis: 'user-owned',
    evidenceRef: 'attestation-123',
    attribution: 'Created by owner',
    attestationId: 'asset-attestation-123',
    permissionExpiresAt: null,
    reviewStatus: 'pending-content-and-rights-review',
    publishEligible: false
  };
  const storedAsset = {
    bucket: PRIVATE_BUCKET,
    path: ownerId + '/' + assetId + '/' + sha256,
    ownerId,
    assetId,
    sha256,
    byteLength: 4,
    contentType: 'image/png'
  };
  return createPrivateMediaManifest({ provenance, storedAsset });
}

function job(status, userId = ownerId) {
  return { id: jobId, user_id: userId, status };
}

test('missing private object routes to restore and never cleanup automatically', () => {
  const plan = buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: ownerId,
    assetExists: false
  });
  assert.equal(plan.lifecycle, 'asset_missing');
  assert.equal(plan.nextAction, 'reintake_or_restore_from_authorized_source');
  assert.equal(plan.publishEligible, false);
});

test('stored asset without job stays review-pending and awaits safe job attachment', () => {
  const plan = buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: ownerId,
    assetExists: true
  });
  assert.equal(plan.lifecycle, 'stored_review_pending');
  assert.equal(plan.nextAction, 'attach_to_video_job_after_review');
  assert.equal(plan.videoJobId, null);
});

test('queued and active jobs are monitored rather than duplicated', () => {
  for (const status of ['queued', 'planning', 'rendering', 'quality_check', 'generating_audio', 'generating_visuals']) {
    const plan = buildPrivateMediaRecoveryPlan({
      manifest: manifest(),
      authenticatedUserId: ownerId,
      assetExists: true,
      videoJob: job(status)
    });
    assert.equal(plan.nextAction, status === 'queued' ? 'monitor_existing_job' : 'monitor_existing_job');
    assert.equal(plan.videoJobId, jobId);
    assert.equal(plan.publishEligible, false);
  }
});

test('ready job requires human preview review and is never publish-approved', () => {
  const plan = buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: ownerId,
    assetExists: true,
    videoJob: job('ready')
  });
  assert.equal(plan.lifecycle, 'render_ready_for_human_review');
  assert.equal(plan.nextAction, 'review_private_preview');
  assert.equal(plan.reviewRequired, true);
  assert.equal(plan.publishEligible, false);
});

test('failed job requires inspection before retry and is not auto-dispatched', () => {
  const plan = buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: ownerId,
    assetExists: true,
    videoJob: job('failed')
  });
  assert.equal(plan.lifecycle, 'render_failed');
  assert.equal(plan.nextAction, 'inspect_failure_before_manual_retry');
});

test('rejects cross-owner manifest or video job', () => {
  assert.throws(() => buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: otherOwnerId,
    assetExists: true
  }), /does not own/);
  assert.throws(() => buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: ownerId,
    assetExists: true,
    videoJob: job('queued', otherOwnerId)
  }), /invalid or belongs to another owner/);
});

test('rejects accessor-backed job references without executing getters', () => {
  const reference = job('queued');
  let invoked = false;
  Object.defineProperty(reference, 'status', {
    enumerable: true,
    get() { invoked = true; return 'ready'; }
  });
  assert.throws(() => buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: ownerId,
    assetExists: true,
    videoJob: reference
  }), /own data property/);
  assert.equal(invoked, false);
});

test('rejects unknown statuses and missing auth identity', () => {
  assert.throws(() => buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: ownerId,
    assetExists: true,
    videoJob: job('publishing')
  }), /invalid or belongs to another owner/);
  assert.throws(() => buildPrivateMediaRecoveryPlan({
    manifest: manifest(),
    authenticatedUserId: 'not-a-uuid',
    assetExists: true
  }), /verified authenticated user id/);
});
