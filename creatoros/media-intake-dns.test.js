import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress, resolvePublicMediaAddresses } from './media-intake-dns.js';

test('allows representative public IPv4 and global IPv6 addresses', () => {
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});

test('rejects private, loopback, link-local, documentation and multicast IPv4', () => {
  for (const address of [
    '10.0.0.1', '127.0.0.1', '169.254.169.254', '172.20.1.2',
    '192.168.1.1', '192.0.2.4', '198.18.0.1', '203.0.113.9',
    '224.0.0.1', '255.255.255.255',
  ]) assert.equal(isPublicAddress(address), false, address);
});

test('rejects non-global, documentation and IPv4-mapped IPv6 private addresses', () => {
  for (const address of [
    '::1', 'fc00::1', 'fe80::1', 'ff02::1', '2001:db8::1',
    '2002::1', '::ffff:192.168.0.1',
  ]) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress('::ffff:8.8.8.8'), true);
});

test('resolves injected public DNS answers without making network requests', async () => {
  const result = await resolvePublicMediaAddresses('media.example.org', async (host, options) => {
    assert.equal(host, 'media.example.org');
    assert.deepEqual(options, { all: true, verbatim: true });
    return [{ address: '8.8.8.8', family: 4 }];
  });
  assert.deepEqual(result, [{ address: '8.8.8.8', family: 4 }]);
});

test('rejects mixed public and private DNS answers to prevent rebinding', async () => {
  await assert.rejects(
    resolvePublicMediaAddresses('media.example.org', async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]),
    /non-public address/
  );
});

test('rejects empty DNS results and IP-literal input', async () => {
  await assert.rejects(resolvePublicMediaAddresses('media.example.org', async () => []), /no DNS addresses/);
  await assert.rejects(resolvePublicMediaAddresses('127.0.0.1', async () => []), /DNS hostname/);
});
