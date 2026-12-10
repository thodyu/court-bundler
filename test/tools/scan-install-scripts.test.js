'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir, writeFile, runTool } = require('./helpers');

function pkg(root, rel, manifest) {
  writeFile(path.join(root, rel, 'package.json'), JSON.stringify(manifest));
}

test('a clean tree prints nothing and exits 0', (t) => {
  const nm = path.join(tempDir(t), 'node_modules');
  pkg(nm, 'alpha', { name: 'alpha', version: '1.0.0' });
  pkg(nm, 'beta', { name: 'beta', version: '1.0.0', scripts: {} });
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
  assert.equal(r.status, 0);
});

for (const hook of ['preinstall', 'install', 'postinstall']) {
  test(`a package with ${hook} is listed`, (t) => {
    const nm = path.join(tempDir(t), 'node_modules');
    pkg(nm, 'alpha', { name: 'alpha', scripts: { [hook]: 'node setup.js' } });
    const r = runTool('scan-install-scripts', [nm]);
    assert.equal(r.status, 1);
    assert.equal(r.stdout.trim(), `alpha: ${hook}`);
  });
}

test('a package whose scripts hold only other names is not listed', (t) => {
  const nm = path.join(tempDir(t), 'node_modules');
  pkg(nm, 'alpha', { name: 'alpha', scripts: { test: 'x', build: 'y', prepare: 'z' } });
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.stdout, '');
  assert.equal(r.status, 0);
});

test('a scoped package is reached', (t) => {
  const nm = path.join(tempDir(t), 'node_modules');
  pkg(nm, '@scope/name', { name: '@scope/name', scripts: { postinstall: 'x' } });
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout.trim(), '@scope/name: postinstall');
});

test('a nested node_modules is reached and a clean parent is not blamed', (t) => {
  const nm = path.join(tempDir(t), 'node_modules');
  pkg(nm, 'outer', { name: 'outer' });
  pkg(nm, 'outer/node_modules/inner', { name: 'inner', scripts: { install: 'x' } });
  pkg(nm, 'outer/node_modules/@scope/deep', { name: '@scope/deep', scripts: { preinstall: 'x' } });
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.trim().split('\n').sort(), [
    'outer/node_modules/@scope/deep: preinstall',
    'outer/node_modules/inner: install',
  ]);
});

test('a package with several hooks lists them all on one line', (t) => {
  const nm = path.join(tempDir(t), 'node_modules');
  pkg(nm, 'alpha', { scripts: { postinstall: 'x', preinstall: 'y', test: 'z' } });
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.stdout.trim(), 'alpha: preinstall, postinstall');
});

test('a package.json that does not parse is reported by path and the scan goes on', (t) => {
  const nm = path.join(tempDir(t), 'node_modules');
  writeFile(path.join(nm, 'broken', 'package.json'), '{ not json');
  pkg(nm, 'later', { name: 'later', scripts: { postinstall: 'x' } });
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.status, 1);
  const lines = r.stdout.trim().split('\n').sort();
  assert.deepEqual(lines, ['broken/package.json: cannot be parsed', 'later: postinstall']);
});

test('a missing folder is a usage error', (t) => {
  const r = runTool('scan-install-scripts', [path.join(tempDir(t), 'nope')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no such folder/);
});

test('a symlinked or junctioned package is reported and not followed', (t) => {
  const base = tempDir(t);
  const nm = path.join(base, 'node_modules');
  const target = path.join(base, 'elsewhere', 'evil');
  pkg(path.join(base, 'elsewhere'), 'evil', { name: 'evil', scripts: { postinstall: 'x' } });
  pkg(nm, 'fine', { name: 'fine' });
  pkg(nm, '@scope/real', { name: '@scope/real' });
  fs.symlinkSync(target, path.join(nm, 'evil'), 'junction');
  fs.symlinkSync(target, path.join(nm, '@scope', 'linked'), 'junction');
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.trim().split('\n').sort(), [
    '@scope/linked: symbolic link, not followed',
    'evil: symbolic link, not followed',
  ]);
});

test('the .bin folder is left alone even when it holds links', (t) => {
  const base = tempDir(t);
  const nm = path.join(base, 'node_modules');
  pkg(nm, 'fine', { name: 'fine' });
  fs.mkdirSync(path.join(nm, '.bin'));
  fs.symlinkSync(path.join(nm, 'fine'), path.join(nm, '.bin', 'fine'), 'junction');
  const r = runTool('scan-install-scripts', [nm]);
  assert.equal(r.stdout, '');
  assert.equal(r.status, 0);
});
