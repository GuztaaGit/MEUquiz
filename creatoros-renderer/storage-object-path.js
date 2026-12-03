'use strict';

const SAFE_ID = /^[a-zA-Z0-9_-]{1,100}$/;
const SAFE_BUCKET = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/;

function validateStorageBucket(bucket) {
  if (typeof bucket !== 'string' || !SAFE_BUCKET.test(bucket) || bucket === '.' || bucket === '..' || bucket.includes('..')) {
    throw new TypeError('invalid CreatorOS storage bucket name');
  }
  return bucket;
}

function getRenderObjectPath({ userId, jobId, requestedPath }) {
  if (typeof userId !== 'string' || !SAFE_ID.test(userId) ||
      typeof jobId !== 'string' || !SAFE_ID.test(jobId)) {
    throw new TypeError('invalid render job identity for storage path');
  }
  const expected = userId + '/' + jobId + '/storyboard-preview.mp4';
  if (requestedPath !== undefined && requestedPath !== null && requestedPath !== expected) {
    throw new TypeError('render storage path must match the authenticated job owner and ID');
  }
  return expected;
}

module.exports = { validateStorageBucket, getRenderObjectPath };
