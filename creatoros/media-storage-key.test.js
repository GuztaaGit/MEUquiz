import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrivateMediaObjectKey } from './media-storage-key.js';

const userId = '11111111-1111-4111-8111-111111111111';
const jobId = '22222222-2222-4222-8222-222222222222';
const assetId = '33333333-3333-4333-8333-333333333333';

test('creates private object keys only from validated UUIDs and allowlisted MIME', () => {
  assert.equal(
    buildPrivateMediaObjectKey({ userId, jobId, assetId, contentType: 'IMAGE/PNG; charset=binary' }),
    `creatoros/${userId}/${jobId}/${assetId}.png`,
  );
});

test('does not accept user filenames or path traversal as identifiers', () => {
  assert.throws(() => buildPrivateMediaObjectKey({
    userId, jobId, assetId: '../private/secret.png', contentType: 'image/png',
  }), /Invalid assetId/);
  assert.throws(() => buildPrivateMediaObjectKey({
    userId: 'me', jobId, assetId, contentType: 'image/png',
  }), /Invalid userId/);
});

test('rejects unapproved MIME types rather than deriving an extension from input', () => {
  assert.throws(() => buildPrivateMediaObjectKey({
    userId, jobId, assetId, contentType: 'application/octet-stream',
  }), /Unsupported media content type/);
});
