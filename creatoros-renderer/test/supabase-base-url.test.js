'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSupabaseBaseUrl } = require('../supabase-base-url');

test('accepts a clean HTTPS Supabase origin and normalizes its trailing slash', () => {
  assert.equal(validateSupabaseBaseUrl('https://project.supabase.co/'), 'https://project.supabase.co');
});

test('rejects insecure origins, credentials, paths, query and fragment', () => {
  const invalid = [
    'http://project.supabase.co',
    'https://user:pass@project.supabase.co',
    'https://project.supabase.co/storage',
    'https://project.supabase.co/?override=1',
    'https://project.supabase.co/#fragment',
    ''
  ];
  for (const value of invalid) assert.throws(() => validateSupabaseBaseUrl(value));
});
