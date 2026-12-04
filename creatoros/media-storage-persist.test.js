import test from 'node:test';
import assert from 'node:assert/strict';
import {
  persistPreparedMediaAsset,
  CREATOROS_PRIVATE_MEDIA_BUCKET,
} from './media-storage-persist.js';

const ownerId = '11111111-1111-4111-8111-111111111111';
const prepared = {
  objectKey: `creatoros/${ownerId}/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png`,
  contentType: 'image/png',
  byteLength: 9,
  sha256: 'a'.repeat(64),
  sourceUrl: 'https://media.example.org/a.png',
  rights: { sourceKind: 'owner_upload', sourceUrl: 'https://media.example.org/a.png' },
  bytes: Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]),
};

function adapters(log = []) {
  return {
    uploadObject: async args => log.push(['upload', args]),
    persistMetadata: async value => { log.push(['metadata', value]); return { id: 'asset-record' }; },
    deleteObject: async value => log.push(['delete', value]),
  };
}

test('enforces authenticated ownership before storage side effects', async () => {
  const log = [];
  await assert.rejects(persistPreparedMediaAsset(prepared, {
    authenticatedUserId: '44444444-4444-4444-8444-444444444444',
    ownerId, ...adapters(log),
  }), /does not own/);
  assert.deepEqual(log, []);
});

test('uploads to fixed private bucket then persists provenance metadata', async () => {
  const log = [];
  const result = await persistPreparedMediaAsset(prepared, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  });
  assert.equal(log[0][0], 'upload');
  assert.equal(log[0][1].bucket, CREATOROS_PRIVATE_MEDIA_BUCKET);
  assert.equal(log[0][1].upsert, false);
  assert.equal(log[1][0], 'metadata');
  assert.equal(result.record.id, 'asset-record');
  assert.equal(result.metadata.sha256, prepared.sha256);
  assert.equal(result.metadata.rights, prepared.rights);
  assert.equal(log.length, 2);
});

test('compensates by deleting uploaded object if metadata write fails', async () => {
  const log = [];
  const deps = adapters(log);
  deps.persistMetadata = async () => { log.push(['metadata-fail']); throw new Error('db unavailable'); };
  await assert.rejects(persistPreparedMediaAsset(prepared, {
    authenticatedUserId: ownerId, ownerId, ...deps,
  }), /db unavailable/);
  assert.deepEqual(log.map(x => x[0]), ['upload', 'metadata-fail', 'delete']);
});

test('reports both metadata and cleanup failures', async () => {
  const deps = adapters();
  deps.persistMetadata = async () => { throw new Error('metadata failed'); };
  deps.deleteObject = async () => { throw new Error('cleanup failed'); };
  await assert.rejects(persistPreparedMediaAsset(prepared, {
    authenticatedUserId: ownerId, ownerId, ...deps,
  }), AggregateError);
});

test('rejects malformed prepared metadata before upload', async () => {
  const log = [];
  await assert.rejects(persistPreparedMediaAsset({ ...prepared, objectKey: '../public/a.png' }, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  }), /Invalid prepared media/);
  assert.deepEqual(log, []);
});
