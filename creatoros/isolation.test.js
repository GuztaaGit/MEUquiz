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
    'synthetic fixtures and local/mock adapters'
  ]) assert.ok(policy.includes(phrase), 'Missing safety contract: ' + phrase);
});

test('workspace does not declare external runtime dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});


test('mobile navigation exposes the video and social workspace and can scroll across tabs', () => {
  const html = read('index.html');
  for (const view of ['home', 'ideas', 'pipeline', 'agents', 'calendar', 'video', 'social']) {
    const matches = html.match(new RegExp('data-view="' + view + '"', 'g')) || [];
    assert.ok(matches.length >= 2, 'View must be available in desktop and mobile navigation: ' + view);
  }
  assert.match(html, /overflow-x:auto;overflow-y:hidden/);
  assert.match(html, /scroll-snap-type:x proximity/);
  assert.match(html, /n\.onkeydown=e=>\{if\(e\.key==="Enter"\|\|e\.key===" "\)/);
});
