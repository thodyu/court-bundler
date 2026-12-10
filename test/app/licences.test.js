'use strict';

// T5.3, the licences screen (app/main/licences.js): one entry for every package
// in the shipped tree (npm ls --omit=dev --all --json), each with its name,
// version, the licence expression from its package.json and the full text of its
// licence file, the MIT option stated for a package offered under a choice, no
// entry GPL or AGPL only, and Electron's LICENSE and Chromium's credits file.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { licenceScreen, CREDITS_URL } = require('../../app/main/licences');
const { collectShipped } = require('../../tools/lib/licences');
const { runNpm } = require('../../tools/lib/npm');
const { tempDir, writeFile } = require('../tools/helpers');

const root = path.join(__dirname, '..', '..');
const ELECTRON = process.env.CB_ELECTRON;

// A stand-in for Electron's folder, with its two licence files.
function electronDir(t) {
  const dir = tempDir(t);
  writeFile(path.join(dir, 'LICENSE'), 'Copyright (c) Electron contributors (synthetic)\n');
  writeFile(path.join(dir, 'LICENSES.chromium.html'), '<!doctype html><title>Credits</title>');
  return dir;
}

// The tree as npm lists it, read here and nowhere in the app.
function shippedTree() {
  let stdout;
  try {
    stdout = runNpm(['ls', '--omit=dev', '--all', '--json', '--offline'], root);
  } catch (error) {
    stdout = error.stdout;
  }
  return collectShipped(JSON.parse(stdout), root);
}

test('T5.3: one entry for each package of the shipped tree, with its name, version, licence expression and licence text', (t) => {
  const screen = licenceScreen({ root, electronDir: electronDir(t) });
  const tree = shippedTree();
  assert.ok(tree.length > 0, 'npm lists no package');
  assert.deepEqual(
    screen.packages.map((p) => `${p.name}@${p.version}`),
    tree.map((p) => `${p.name}@${p.version}`),
  );
  for (const p of screen.packages) {
    const dir = tree.find((x) => x.name === p.name).path;
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.equal(p.licence, manifest.license, p.name);
    assert.ok(p.texts.length > 0, `${p.name} shows no licence text`);
    for (const { file, text } of p.texts) assert.equal(text, fs.readFileSync(path.join(dir, file), 'utf8'), `${p.name} ${file}`);
  }
  // The set of expressions shown equals the set in the tree, and none is GPL or AGPL only.
  const inTree = new Set(tree.map((p) => JSON.parse(fs.readFileSync(path.join(p.path, 'package.json'), 'utf8')).license));
  assert.deepEqual(new Set(screen.packages.map((p) => p.licence)), inTree);
  for (const p of screen.packages) assert.doesNotMatch(p.licence, /^\(?\s*A?GPL[^ ]*\s*\)?$/i, p.name);
});

test('T5.3: an entry offered under a choice of licences states that the app takes the MIT option', (t) => {
  const dir = tempDir(t);
  writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'synthetic-app', version: '0.0.0', dependencies: { 'dual-pkg': '1.0.0', 'plain-pkg': '2.0.0' } }));
  writeFile(path.join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/dual-pkg': { version: '1.0.0', license: '(MIT OR GPL-3.0-or-later)' }, 'node_modules/plain-pkg': { version: '2.0.0', license: 'MIT' }, 'node_modules/dev-pkg': { version: '3.0.0', license: 'MIT', dev: true }, 'node_modules/left-out': { version: '4.0.0', license: 'MIT', optional: true } } }));
  writeFile(path.join(dir, 'node_modules', 'dual-pkg', 'package.json'), JSON.stringify({ name: 'dual-pkg', version: '1.0.0', license: '(MIT OR GPL-3.0-or-later)' }));
  writeFile(path.join(dir, 'node_modules', 'dual-pkg', 'LICENSE.markdown'), 'dual licence text (synthetic)');
  writeFile(path.join(dir, 'node_modules', 'plain-pkg', 'package.json'), JSON.stringify({ name: 'plain-pkg', version: '2.0.0', license: 'MIT' }));
  writeFile(path.join(dir, 'node_modules', 'dev-pkg', 'package.json'), JSON.stringify({ name: 'dev-pkg', version: '3.0.0', license: 'MIT' }));
  const screen = licenceScreen({ root: dir, electronDir: electronDir(t) });
  assert.deepEqual(
    screen.packages.map((p) => [p.name, p.licence, p.note]),
    [
      ['dual-pkg', '(MIT OR GPL-3.0-or-later)', 'Offered under a choice that includes the GPL, taken under its MIT option.'],
      ['plain-pkg', 'MIT', undefined],
    ],
  );
  assert.deepEqual(screen.packages[0].texts, [{ file: 'LICENSE.markdown', text: 'dual licence text (synthetic)' }]);
  assert.deepEqual(screen.packages[1].texts, []);
  assert.deepEqual(screen.failures, []);
});

test('T5.3: a package that is GPL or AGPL only is listed as a failure, not as an entry', (t) => {
  const dir = tempDir(t);
  writeFile(path.join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/gpl-pkg': { version: '1.0.0' } } }));
  writeFile(path.join(dir, 'node_modules', 'gpl-pkg', 'package.json'), JSON.stringify({ name: 'gpl-pkg', version: '1.0.0', license: 'GPL-3.0-only' }));
  const screen = licenceScreen({ root: dir, electronDir: electronDir(t) });
  assert.deepEqual(screen.packages, []);
  assert.deepEqual(screen.failures, [{ name: 'gpl-pkg', version: '1.0.0', reason: 'GPL-3.0-only is GPL or AGPL only' }]);
});

// Build issue 201, ruling 4: the font the app ships is on the licences screen with its licence.
test('the licences screen lists Geist with the Open Font Licence and the full text of its OFL.txt', (t) => {
  const screen = licenceScreen({ root, electronDir: electronDir(t) });
  const text = fs.readFileSync(path.join(root, 'app', 'renderer', 'fonts', 'geist', 'OFL.txt'), 'utf8');
  assert.deepEqual(screen.fonts, [{ name: 'Geist', licence: 'OFL-1.1', files: ['app/renderer/fonts/geist/Geist[wght].ttf'], texts: [{ file: 'OFL.txt', text }] }]);
  assert.match(text, /^Copyright 2024 The Geist Project Authors/);
  assert.deepEqual(screen.fontFailures, []);
});

test('a font folder with no licence beside it is a failure on the licences screen, not an entry, and a tree with no font lists none', (t) => {
  const dir = tempDir(t);
  writeFile(path.join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {} } }));
  const none = licenceScreen({ root: dir, electronDir: electronDir(t) });
  assert.deepEqual([none.fonts, none.fontFailures], [[], []]);
  writeFile(path.join(dir, 'app', 'renderer', 'fonts', 'bare', 'Bare.ttf'), 'b');
  const bare = licenceScreen({ root: dir, electronDir: electronDir(t) });
  assert.deepEqual([bare.fonts, bare.fontFailures], [[], [{ name: 'app/renderer/fonts/bare', reason: 'holds no OFL.txt' }]]);
});

test("T5.3: Electron's LICENSE is shown in full and Chromium's credits file is served on app://", (t) => {
  const dir = electronDir(t);
  const screen = licenceScreen({ root, electronDir: dir });
  assert.deepEqual(screen.electron, { licence: { file: 'LICENSE', text: 'Copyright (c) Electron contributors (synthetic)\n' }, credits: { file: 'LICENSES.chromium.html', url: CREDITS_URL, size: fs.statSync(path.join(dir, 'LICENSES.chromium.html')).size } });
  assert.equal(CREDITS_URL, 'app://ui/licences/chromium.html');
  fs.rmSync(path.join(dir, 'LICENSE'));
  fs.rmSync(path.join(dir, 'LICENSES.chromium.html'));
  const missing = licenceScreen({ root, electronDir: dir }).electron;
  assert.deepEqual(missing, { licence: null, credits: null });
});

test("T5.3: the pinned Electron's folder holds both files", { skip: process.env.CI ? 'needs Electron, which CI does not have. Run by hand on the build machine' : !ELECTRON ? 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>' : false }, () => {
  const screen = licenceScreen({ root, electronDir: path.dirname(ELECTRON) });
  assert.match(screen.electron.licence.text, /Copyright/);
  assert.ok(screen.electron.credits.size > 1000000);
});
