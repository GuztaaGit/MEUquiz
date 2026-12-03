'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSignedUploadUrl } = require('../signed-upload-url');

const base = 'https://example.supabase.co';
const bucket = 'creatoros-video';
const object = 'user-1/job-2/storyboard-preview.mp4';
const good = base + '/storage/v1/object/upload/sign/' + bucket + '/' + object + '?token=opaque';

test('accepts a signed URL only for the exact expected object and origin', () => {
  const url = validateSignedUploadUrl({ uploadUrl: good, supabaseUrl: base, bucket, object });
  assert.equal(url.href, good);
});

test('rejects other origins, paths, objects, traversal and encoded path variants', () => {
  const invalid = [
    good.replace('example.supabase.co', 'attacker.example'),
    good.replace('/job-2/', '/job-3/'),
    good.replace('creatoros-video/', 'other-bucket/'),
    good.replace('/storyboard-preview.mp4', '/private.mp4'),
    good.replace('/user-1/', '/user-1%2F..%2Fother/'),
    good + '&redirect=https://attacker.example',
    good.replace('?token=opaque', '?token=one&token=two'),
    good.replace('?token=opaque', '?token=')
  ];
  for (const uploadUrl of invalid) {
    assert.throws(() => validateSignedUploadUrl({ uploadUrl, supabaseUrl: base, bucket, object }));
  }
});

test('rejects insecure Supabase origins and non-HTTPS signed URLs', () => {
  assert.throws(() => validateSignedUploadUrl({
    uploadUrl: good.replace('https:', 'http:'),
    supabaseUrl: base, bucket, object
  }));
  assert.throws(() => validateSignedUploadUrl({
    uploadUrl: good, supabaseUrl: 'http://example.supabase.co', bucket, object
  }));
});
