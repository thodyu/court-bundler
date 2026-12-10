'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('the code layout of spec section 4.4 is in place', () => {
  const folders = [
    'engine/profiles',
    'engine/bundle',
    'engine/exhibits',
    'engine/check',
    'engine/time',
    'engine/store',
    'app/main',
    'app/preload',
    'app/renderer',
    'fixtures',
    'test',
    'tools',
    'docs',
  ];
  for (const folder of folders) assert.ok(fs.statSync(path.join(root, folder)).isDirectory(), folder);
  assert.ok(fs.existsSync(path.join(root, 'docs', 'spec.md')));
});

test('.npmrc turns install scripts off and saves exact versions', () => {
  const lines = read('.npmrc').split(/\r?\n/).filter(Boolean);
  assert.ok(lines.includes('ignore-scripts=true'));
  assert.ok(lines.includes('save-exact=true'));
});

test('package.json depends on pdf-lib and pdfjs-dist only, each at an exact version', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.deepEqual(Object.keys(manifest.dependencies).sort(), ['pdf-lib', 'pdfjs-dist']);
  for (const [name, range] of Object.entries(manifest.dependencies)) {
    assert.match(range, /^\d+\.\d+\.\d+$/, `${name} is not an exact version`);
  }
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.optionalDependencies, undefined);
});

test('the lockfile is committed, never holds electron or docx, and takes every package from registry.npmjs.org', () => {
  const lock = JSON.parse(read('package-lock.json'));
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (key === '') continue;
    assert.ok(!/node_modules\/(electron|docx)$/.test(key), key);
    assert.ok(entry.resolved.startsWith('https://registry.npmjs.org/'), `${key} resolves to ${entry.resolved}`);
    assert.ok(entry.integrity, `${key} has no integrity hash`);
  }
});

test('npm test runs the node:test suite', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.match(manifest.scripts.test, /node --test/);
});

test('tools/install-record.json holds a valid install day and before date', () => {
  const { parseInstallRecord } = require('../tools/lib/age');
  const record = parseInstallRecord(JSON.parse(read('tools/install-record.json')));
  assert.match(record.installDay, /^\d{4}-\d{2}-\d{2}$/);
});
