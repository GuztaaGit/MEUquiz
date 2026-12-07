'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { intakeMedia } = require('./media-intake');

const asset = {
  sourceUrl: 'https://media.example.test/asset.mp4',
  rightsBasis: 'user-owned',
  userAttested: true,
  attestationId: 'attestation-42'
};

test('accepts ordinary hyphenated owner and asset IDs', async () => {
  const body = Buffer.from([0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0]);
  const result = await intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset-1',
    now: Date.parse('2026-12-06T05:00:00Z'),
    fetchImpl: async () => ({
      url: asset.sourceUrl,
      contentType: 'video/mp4',
      mediaKind: 'video',
      byteLength: body.length,
      body
    })
  });
  assert.equal(result.provenance.ownerId, 'owner-1');
  assert.equal(result.provenance.assetId, 'asset-1');
});

test('rejects control characters in owner and asset IDs before network access', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    throw new Error('must not fetch');
  };
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner\u0001bad',
    assetId: 'asset-1',
    fetchImpl
  }), /owner id is invalid/);
  await assert.rejects(intakeMedia({
    inputUrl: asset.sourceUrl,
    asset,
    ownerId: 'owner-1',
    assetId: 'asset\u007fbad',
    fetchImpl
  }), /asset id is invalid/);
  assert.equal(calls, 0);
});
