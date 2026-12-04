import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMediaRightsRecord } from './media-rights-record.js';

const uuid = '33333333-3333-4333-8333-333333333333';

test('requires affirmative rights confirmation for owner uploads', () => {
  assert.deepEqual(
    validateMediaRightsRecord({ sourceKind: 'owner_upload', rightsConfirmed: true }),
    { sourceKind: 'owner_upload' },
  );
  assert.throws(() => validateMediaRightsRecord({ sourceKind: 'owner_upload' }), /confirmation/);
});

test('accepts CC0 only with exact license and HTTPS source/evidence', () => {
  assert.deepEqual(
    validateMediaRightsRecord({
      sourceKind: 'cc0', licenseId: 'CC0-1.0',
      sourceUrl: 'https://media.example.org/source',
      evidenceUrl: 'https://media.example.org/license',
    }),
    {
      sourceKind: 'cc0', licenseId: 'CC0-1.0',
      sourceUrl: 'https://media.example.org/source',
      evidenceUrl: 'https://media.example.org/license',
    },
  );
  assert.throws(() => validateMediaRightsRecord({
    sourceKind: 'cc0', licenseId: 'CC0-1.0',
    sourceUrl: 'http://media.example.org/source',
    evidenceUrl: 'https://media.example.org/license',
  }), /HTTPS/);
});

test('requires attribution for CC BY and trims it', () => {
  const record = validateMediaRightsRecord({
    sourceKind: 'cc_by', licenseId: 'CC-BY-4.0',
    sourceUrl: 'https://media.example.org/source',
    evidenceUrl: 'https://media.example.org/license',
    attribution: '  Author Name / source  ',
  });
  assert.equal(record.attribution, 'Author Name / source');
  assert.throws(() => validateMediaRightsRecord({
    sourceKind: 'cc_by', licenseId: 'CC-BY-4.0',
    sourceUrl: 'https://media.example.org/source',
    evidenceUrl: 'https://media.example.org/license',
    attribution: ' ',
  }), /attribution/);
});

test('licensed media requires a license identifier and evidence UUID', () => {
  assert.equal(validateMediaRightsRecord({
    sourceKind: 'licensed', licenseId: 'Commercial license 2026',
    sourceUrl: 'https://media.example.org/source', evidenceRef: uuid,
  }).evidenceRef, uuid);
  assert.throws(() => validateMediaRightsRecord({
    sourceKind: 'licensed', licenseId: 'Commercial license',
    sourceUrl: 'https://media.example.org/source', evidenceRef: '../proof',
  }), /evidence reference/);
});

test('generated assets require a generation record UUID', () => {
  assert.deepEqual(
    validateMediaRightsRecord({ sourceKind: 'generated', generationId: uuid }),
    { sourceKind: 'generated', generationId: uuid },
  );
  assert.throws(() => validateMediaRightsRecord({ sourceKind: 'generated' }), /Generation record/);
});

test('rejects credentials, non-HTTPS URLs, unknown source kinds and non-object input', () => {
  assert.throws(() => validateMediaRightsRecord({
    sourceKind: 'owner_upload', rightsConfirmed: true,
    sourceUrl: 'https://user:pass@media.example.org/a',
  }), /HTTPS/);
  assert.throws(() => validateMediaRightsRecord({ sourceKind: 'unknown' }), /Unsupported/);
  assert.throws(() => validateMediaRightsRecord(null), /required/);
});
