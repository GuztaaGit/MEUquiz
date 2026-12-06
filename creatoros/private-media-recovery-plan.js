'use strict';

const { validatePrivateMediaManifest } = require('./private-media-manifest');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JOB_STATUSES = new Set([
  'queued', 'planning', 'rendering', 'quality_check',
  'generating_audio', 'generating_visuals', 'ready', 'failed'
]);

function ownData(object, key, label) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
    throw new Error(label + ' must be an own data property');
  }
  return descriptor.value;
}

/**
 * Build a non-mutating recovery decision for a private media asset.
 * This function never deletes, uploads, dispatches, signs, or publishes.
 * A ready render is routed to human review; it is never publish approval.
 */
function buildPrivateMediaRecoveryPlan({
  manifest,
  authenticatedUserId,
  assetExists,
  videoJob = null
} = {}) {
  if (typeof authenticatedUserId !== 'string' || !UUID.test(authenticatedUserId)) {
    throw new Error('verified authenticated user id is required');
  }
  validatePrivateMediaManifest(manifest);

  const ownerId = ownData(manifest, 'ownerId', 'manifest owner');
  if (ownerId.toLowerCase() !== authenticatedUserId.toLowerCase()) {
    throw new Error('authenticated user does not own this asset');
  }
  if (typeof assetExists !== 'boolean') throw new Error('asset existence must be verified');

  const asset = ownData(manifest, 'asset', 'manifest asset');
  const assetId = ownData(asset, 'assetId', 'asset id');
  const assetHash = ownData(asset, 'sha256', 'asset hash');

  if (!assetExists) {
    return Object.freeze({
      ownerId,
      assetId,
      assetHash,
      lifecycle: 'asset_missing',
      nextAction: 'reintake_or_restore_from_authorized_source',
      videoJobId: null,
      reviewRequired: true,
      publishEligible: false
    });
  }

  if (videoJob === null) {
    return Object.freeze({
      ownerId,
      assetId,
      assetHash,
      lifecycle: 'stored_review_pending',
      nextAction: 'attach_to_video_job_after_review',
      videoJobId: null,
      reviewRequired: true,
      publishEligible: false
    });
  }

  if (!videoJob || typeof videoJob !== 'object' || Array.isArray(videoJob)) {
    throw new Error('video job reference is invalid');
  }
  const jobId = ownData(videoJob, 'id', 'video job id');
  const jobOwnerId = ownData(videoJob, 'user_id', 'video job owner');
  const status = ownData(videoJob, 'status', 'video job status');
  if (typeof jobId !== 'string' || !UUID.test(jobId) ||
      typeof jobOwnerId !== 'string' || !UUID.test(jobOwnerId) ||
      jobOwnerId.toLowerCase() !== ownerId.toLowerCase() ||
      typeof status !== 'string' || !JOB_STATUSES.has(status)) {
    throw new Error('video job reference is invalid or belongs to another owner');
  }

  let lifecycle;
  let nextAction;
  if (status === 'ready') {
    lifecycle = 'render_ready_for_human_review';
    nextAction = 'review_private_preview';
  } else if (status === 'failed') {
    lifecycle = 'render_failed';
    nextAction = 'inspect_failure_before_manual_retry';
  } else {
    lifecycle = status === 'queued' ? 'job_queued' : 'job_in_progress';
    nextAction = 'monitor_existing_job';
  }

  return Object.freeze({
    ownerId,
    assetId,
    assetHash,
    lifecycle,
    nextAction,
    videoJobId: jobId,
    reviewRequired: true,
    publishEligible: false
  });
}

module.exports = { buildPrivateMediaRecoveryPlan };
