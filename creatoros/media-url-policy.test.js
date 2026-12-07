'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isPublicAddress, normalizeUrl, validateMediaUrl } = require('./media-url-policy');

test('public-address classifier rejects private, loopback, link-local and reserved IPv4', () => {
  for (const address of ['10.1.2.3', '127.0.0.1', '169.254.1.1', '172.16.0.1', '192.168.1.1', '100.64.0.1', '192.0.2.4', '198.18.0.1', '203.0.113.7', '192.88.99.1', '224.0.0.1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
});

test('public-address classifier rejects non-global IPv6, transition and NAT64 ranges', () => {
  for (const address of [
    '::1', 'fe80::1', 'fc00::1', '2001:db8::1', '2001:0db8::1',
    '2001:20::1', '2001:7ff::1', '2002::1',
    '64:ff9b::808:808', '64:ff9b::c0a8:1', '64:ff9b:1::1',
    '64:ff9b:1:0:0:0:c0a8:1'
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
  assert.equal(isPublicAddress('2001:800::1'), true);
  assert.equal(isPublicAddress('3001:4860::8888'), true);
});

test('URL normalization blocks unsafe schemes, credentials, ports, literals and local names', () => {
  for (const input of [
    'http://example.com/a', 'https://user:pass@example.com/a', 'https://example.com:8443/a',
    'https://127.0.0.1/a', 'https://[::1]/a', 'https://localhost/a',
    'https://printer.local/a', 'https://service.internal/a', 'https://mirror.onion/a', 'https://example.com/a#fragment'
  ]) assert.throws(() => normalizeUrl(input), undefined, input);
  assert.equal(normalizeUrl('https://EXAMPLE.com./media').hostname, 'example.com');
});

test('DNS validation fails closed without resolver and on any private answer', async () => {
  await assert.rejects(validateMediaUrl('https://media.example.com/a'), /resolver is required/);
  await assert.rejects(validateMediaUrl('https://media.example.com/a', {
    resolveHost: async () => ['8.8.8.8', '10.0.0.2']
  }), /non-public/);
});

test('DNS validation returns normalized URL and only validated public addresses', async () => {
  const result = await validateMediaUrl('https://media.example.com/a', {
    resolveHost: async hostname => {
      assert.equal(hostname, 'media.example.com');
      return ['8.8.8.8', '2606:4700:4700::1111', '8.8.8.8'];
    }
  });
  assert.equal(result.url, 'https://media.example.com/a');
  assert.deepEqual(result.addresses, ['8.8.8.8', '2606:4700:4700::1111']);
  assert.equal(Object.isFrozen(result), true);
});

test('DNS validation rejects empty, malformed or excessive answer sets', async () => {
  for (const addresses of [[], ['not-an-ip'], Array(33).fill('8.8.8.8')]) {
    await assert.rejects(validateMediaUrl('https://media.example.com/a', {
      resolveHost: async () => addresses
    }), /non-public/);
  }
});
