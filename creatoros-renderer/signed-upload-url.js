'use strict';

function validateSignedUploadUrl({ uploadUrl, supabaseUrl, bucket, object }) {
  const base = new URL(supabaseUrl);
  const signed = new URL(uploadUrl);
  if (base.protocol !== 'https:' || signed.protocol !== 'https:' ||
      signed.origin !== base.origin || signed.username || signed.password || signed.hash) {
    throw new TypeError('signed upload URL must use the configured HTTPS Supabase origin');
  }
  if (typeof bucket !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(bucket) ||
      bucket.includes('..') || typeof object !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}\/[a-zA-Z0-9_-]{1,100}\/storyboard-preview\.mp4$/.test(object)) {
    throw new TypeError('invalid signed upload object identity');
  }
  const expectedPath = '/storage/v1/object/upload/sign/' + bucket + '/' + object;
  if (signed.pathname !== expectedPath) {
    throw new TypeError('signed upload URL does not match the expected render object');
  }
  const tokens = signed.searchParams.getAll('token');
  if (tokens.length !== 1 || !tokens[0] || [...signed.searchParams.keys()].length !== 1) {
    throw new TypeError('signed upload URL must contain exactly one token parameter');
  }
  return signed;
}

module.exports = { validateSignedUploadUrl };
