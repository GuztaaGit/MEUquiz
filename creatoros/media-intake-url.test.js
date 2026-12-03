import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMediaIntakeUrl } from './media-intake-url.js';

test('accepts an HTTPS public DNS URL and preserves signed query parameters', () => {
  assert.equal(
    validateMediaIntakeUrl('https://cdn.example.org/video.mp4?token=a%2Fb'),
    'https://cdn.example.org/video.mp4?token=a%2Fb'
  );
});

test('normalizes hostname case and default HTTPS port', () => {
  assert.equal(
    validateMediaIntakeUrl('https://CDN.Example.org:443/a'),
    'https://cdn.example.org/a'
  );
});

for (const value of [
  'http://media.example.org/file.mp4',
  'ftp://media.example.org/file.mp4',
  'https://user:pass@media.example.org/file.mp4',
  'https://localhost/file.mp4',
  'https://foo.localhost/file.mp4',
  'https://host.local/file.mp4',
  'https://service.internal/file.mp4',
  'https://127.0.0.1/file.mp4',
  'https://2130706433/file.mp4',
  'https://[::1]/file.mp4',
  'https://media.example.org:8443/file.mp4',
  'https://media.example.org/file.mp4#fragment',
  'not a URL',
  '',
]) {
  test(`rejects unsafe URL: ${value}`, () => {
    assert.throws(() => validateMediaIntakeUrl(value), TypeError);
  });
}

test('rejects non-string and overlong input', () => {
  assert.throws(() => validateMediaIntakeUrl(null), TypeError);
  assert.throws(() => validateMediaIntakeUrl('x'.repeat(4097)), TypeError);
});

test('normalizes a trailing DNS root dot', () => {
  assert.equal(
    validateMediaIntakeUrl('https://cdn.example.org./a'),
    'https://cdn.example.org/a'
  );
});
