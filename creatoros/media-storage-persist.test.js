import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  persistPreparedMediaAsset,
  CREATOROS_PRIVATE_MEDIA_BUCKET,
} from './media-storage-persist.js';

const ownerId = '11111111-1111-4111-8111-111111111111';
const bytes = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);
const prepared = {
  objectKey: `creatoros/${ownerId}/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png`,
  contentType: 'image/png',
  byteLength: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  sourceUrl: 'https://media.example.org/a.png',
  rights: { sourceKind: 'owner_upload', sourceUrl: 'https://media.example.org/a.png' },
  bytes,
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
  assert.deepEqual({ ...result.metadata.rights }, prepared.rights);
  assert.notEqual(result.metadata.rights, prepared.rights);
  assert.equal(log.length, 2);
});

test('snapshots bytes and immutable rights before asynchronous upload', async () => {
  const sourceBytes = Buffer.from(bytes);
  const rights = { sourceKind: 'owner_upload', sourceUrl: prepared.sourceUrl };
  const input = { ...prepared, bytes: sourceBytes, rights };
  let beginUpload;
  const uploadStarted = new Promise(resolve => { beginUpload = resolve; });
  let finishUpload;
  const uploadGate = new Promise(resolve => { finishUpload = resolve; });
  let uploaded;
  let persisted;

  const operation = persistPreparedMediaAsset(input, {
    authenticatedUserId: ownerId,
    ownerId,
    uploadObject: async args => {
      uploaded = args;
      beginUpload();
      await uploadGate;
    },
    persistMetadata: async metadata => { persisted = metadata; return { id: 'snapshot-record' }; },
    deleteObject: async () => {},
  });

  await uploadStarted;
  rights.sourceKind = 'changed-after-call';
  rights.sourceUrl = 'https://attacker.example/changed';
  sourceBytes.fill(0);
  finishUpload();
  await operation;

  assert.deepEqual(uploaded.bytes, bytes);
  assert.equal(persisted.sourceUrl, prepared.sourceUrl);
  assert.equal(persisted.rights.sourceKind, 'owner_upload');
  assert.equal(persisted.rights.sourceUrl, prepared.sourceUrl);
  assert.ok(Object.isFrozen(persisted.rights));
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

test('requires canonical owner/job/asset path and MIME-matching extension', async () => {
  const invalidKeys = [
    `creatoros/${ownerId}/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png/extra`,
    `creatoros/${ownerId}/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.jpg`,
    `creatoros/${ownerId}/not-a-job-id/33333333-3333-4333-8333-333333333333.png`,
    `creatoros/${ownerId}/22222222-2222-4222-8222-222222222222/not-an-asset.png`,
  ];
  for (const objectKey of invalidKeys) {
    const log = [];
    await assert.rejects(persistPreparedMediaAsset({ ...prepared, objectKey }, {
      authenticatedUserId: ownerId, ownerId, ...adapters(log),
    }), /Invalid prepared media/);
    assert.deepEqual(log, []);
  }
  const log = [];
  await assert.rejects(persistPreparedMediaAsset({ ...prepared, contentType: 'image/jpeg' }, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  }), /Invalid prepared media/);
  assert.deepEqual(log, []);
});

test('rejects modified bytes or forged digest before storage upload', async () => {
  const log = [];
  const changed = { ...prepared, bytes: Buffer.from('not a png') };
  await assert.rejects(persistPreparedMediaAsset(changed, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  }), /bytes do not match/);
  const forged = { ...prepared, sha256: 'b'.repeat(64) };
  await assert.rejects(persistPreparedMediaAsset(forged, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  }), /integrity hash mismatch/);
  assert.deepEqual(log, []);
});

test('does not delete a pre-existing object on an ambiguous upload error', async () => {
  const log = [];
  const deps = adapters(log);
  deps.uploadObject = async object => {
    log.push(['upload', object]);
    throw new Error('object already exists (upsert:false)');
  };
  await assert.rejects(persistPreparedMediaAsset(prepared, {
    authenticatedUserId: ownerId, ownerId, ...deps,
  }), /already exists/);
  assert.deepEqual(log.map(entry => entry[0]), ['upload']);
});

test('cleans up only when adapter proves this attempt created a partial object', async () => {
  const log = [];
  const deps = adapters(log);
  deps.uploadObject = async object => {
    log.push(['upload', object]);
    const error = new Error('transport interrupted after partial write');
    error.partialWrite = true;
    error.objectCreated = true;
    throw error;
  };
  await assert.rejects(persistPreparedMediaAsset(prepared, {
    authenticatedUserId: ownerId, ownerId, ...deps,
  }), /transport interrupted after partial write/);
  assert.deepEqual(log.map(entry => entry[0]), ['upload', 'delete']);
});

test('preserves upload and cleanup failures when proven partial upload cleanup fails', async () => {
  const deps = adapters();
  deps.uploadObject = async () => {
    const error = new Error('upload interrupted');
    error.partialWrite = true;
    error.objectCreated = true;
    throw error;
  };
  deps.deleteObject = async () => { throw new Error('partial cleanup failed'); };
  await assert.rejects(persistPreparedMediaAsset(prepared, {
    authenticatedUserId: ownerId, ownerId, ...deps,
  }), error => {
    assert.ok(error instanceof AggregateError);
    assert.match(error.message, /partial object cleanup/);
    assert.equal(error.errors.length, 2);
    return true;
  });
});


test('rejects excessively deep rights metadata before storage', async () => {
  const log = [];
  const rights = { sourceUrl: prepared.sourceUrl };
  let cursor = rights;
  for (let i = 0; i < 40; i += 1) {
    cursor.child = {};
    cursor = cursor.child;
  }
  await assert.rejects(persistPreparedMediaAsset({ ...prepared, rights }, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  }), /Invalid prepared media rights metadata/);
  assert.deepEqual(log, []);
});

test('rejects accessor-backed object keys before storage and never reads them', async () => {
  const log = [];
  let reads = 0;
  const input = { ...prepared };
  Object.defineProperty(input, 'objectKey', {
    enumerable: true,
    get() {
      reads += 1;
      return reads === 1 ? prepared.objectKey : '../public/forged.png';
    },
  });
  await assert.rejects(persistPreparedMediaAsset(input, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  }), /accessor properties are not accepted/);
  assert.equal(reads, 0);
  assert.deepEqual(log, []);
});

test('rejects accessor-backed rights metadata before storage', async () => {
  const log = [];
  const rights = { sourceKind: 'owner_upload' };
  Object.defineProperty(rights, 'sourceUrl', {
    enumerable: true,
    get() { return prepared.sourceUrl; },
  });
  await assert.rejects(persistPreparedMediaAsset({ ...prepared, rights }, {
    authenticatedUserId: ownerId, ownerId, ...adapters(log),
  }), /Invalid prepared media rights metadata/);
  assert.deepEqual(log, []);
});
