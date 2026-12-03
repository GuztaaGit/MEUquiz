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

test('rejects HTTP loopback unless the explicit local-test opt-in is supplied', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    assert.throws(() => validateSupabaseBaseUrl('http://' + host + ':54321'));
    assert.equal(
      validateSupabaseBaseUrl('http://' + host + ':54321', { allowInsecureLoopback: true }),
      'http://' + host + ':54321'
    );
  }
});

test('does not extend the local-test exception to non-loopback HTTP hosts', () => {
  assert.throws(() => validateSupabaseBaseUrl('http://localhost.attacker.test', { allowInsecureLoopback: true }));
  assert.throws(() => validateSupabaseBaseUrl('http://192.168.1.10', { allowInsecureLoopback: true }));
});
