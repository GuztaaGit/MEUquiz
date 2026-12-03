'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('renderer Docker image copies every local runtime module required by server', () => {
  const root = path.resolve(__dirname, '..');
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  const required = [
    'script-contract',
    'job-runtime',
    'request-limits',
    'job-registry',
    'job-drain',
    'durable-queue-poller',
    'render-output-guard',
    'storage-object-path',
    'signed-upload-url',
    'supabase-base-url',
    'text-normalization',
    'scene-render'
  ];
  for (const moduleName of required) {
    assert.ok(server.includes('require("./' + moduleName + '")') || server.includes("require('./" + moduleName + "')"),
      'server must require ' + moduleName);
    assert.match(dockerfile, new RegExp('creatoros-renderer/' + moduleName + '\\.js'),
      'Dockerfile must copy ' + moduleName + '.js');
  }
});
