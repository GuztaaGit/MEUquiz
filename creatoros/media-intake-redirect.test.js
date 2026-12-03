import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMediaRedirect } from './media-intake-redirect.js';

const publicLookup = async () => [{ address: '8.8.8.8', family: 4 }];

test('validates relative redirect, resolves DNS, and returns pinned addresses', async () => {
  const result = await validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: '../b?sig=x',
    lookup: publicLookup,
  });
  assert.equal(result.url, 'https://media.example.org/b?sig=x');
  assert.deepEqual(result.addresses, [{ address: '8.8.8.8', family: 4 }]);
  assert.equal(result.redirectCount, 1);
});

test('rejects downgrade, unsafe host and redirect loops before network use', async () => {
  await assert.rejects(validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: 'http://media.example.org/b',
    lookup: publicLookup,
  }), /HTTPS is required/);
  await assert.rejects(validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: 'https://127.0.0.1/b',
    lookup: publicLookup,
  }), /IP-literal/);
  await assert.rejects(validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: '/a',
    lookup: publicLookup,
  }), /loop detected/);
});

test('rejects DNS answers containing any private address', async () => {
  await assert.rejects(validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: 'https://redirect.example.net/b',
    lookup: async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '169.254.169.254', family: 4 },
    ],
  }), /non-public address/);
});

test('enforces bounded redirect count and invalid limit settings', async () => {
  await assert.rejects(validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: '/b',
    redirectCount: 5,
    maxRedirects: 5,
    lookup: publicLookup,
  }), /limit exceeded/);
  await assert.rejects(validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: '/b',
    maxRedirects: 6,
    lookup: publicLookup,
  }), /Invalid media redirect limit/);
});

test('rejects previously visited targets', async () => {
  await assert.rejects(validateMediaRedirect({
    currentUrl: 'https://media.example.org/a',
    location: '/b',
    visited: ['https://media.example.org/b'],
    lookup: publicLookup,
  }), /loop detected/);
});
