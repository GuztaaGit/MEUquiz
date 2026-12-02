const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('CreatorOS package is private and isolated from root app scripts', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.private, true);
  assert.equal(pkg.name, 'creatoros-isolated-guard');
  assert.equal(pkg.scripts.test, 'node --test');
});

test('workspace policy explicitly forbids unsafe production-side actions', () => {
  const policy = read('README.md');
  for (const phrase of [
    'No production deployment or promotion',
    'No Supabase migrations',
    'paid provider calls',
    'Human approval is required before any publish action',
    'synthetic fixtures and local/mock adapters',
  ]) assert.ok(policy.includes(phrase), `Missing safety contract: ${phrase}`);
});

test('CreatorOS deployment serves its entry point and manifest under its own prefix', () => {
  const config = JSON.parse(read('vercel.json'));
  const manifest = JSON.parse(read('manifest.json'));
  const html = read('index.html');

  assert.deepEqual(config.builds, [
    { src: 'index.html', use: '@vercel/static' },
    { src: 'manifest.json', use: '@vercel/static' },
  ]);
  assert.equal(config.trailingSlash, true);
  assert.ok(config.redirects.some(({ source, destination }) => source === '/' && destination === '/creatoros/'));
  assert.ok(config.rewrites.some(({ source, destination }) => source === '/creatoros/' && destination === '/index.html'));
  assert.ok(config.rewrites.some(({ source, destination }) => source === '/creatoros/manifest.json' && destination === '/manifest.json'));
  assert.equal(manifest.start_url, '/creatoros/');
  assert.ok(html.includes('href="/creatoros/manifest.json"'));
});

test('workspace does not declare external runtime dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
