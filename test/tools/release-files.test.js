'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(root, name));

// The SHA-256 of https://www.apache.org/licenses/LICENSE-2.0.txt as fetched on 30 October 2026.
const LICENSE_SHA256 = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30';

const NOTICE_LINES = [
  'Court Bundler',
  'Copyright 2026 The Court Bundler authors',
  '',
  "Parts of this product are other people's software. The licences and notices of its packages and fonts are in THIRD_PARTY_NOTICES.txt, beside this file. Electron's licence is in the file LICENSE and Chromium's credits are in the file LICENSES.chromium.html, both beside Court Bundler.exe at the top of the release zip. The file LICENSE beside this one is the Apache License 2.0 of Court Bundler.",
];

const README_LICENCE =
  'Court Bundler is licensed under the Apache License 2.0. See `LICENSE` and `NOTICE`. ' +
  "The packages and fonts that are other people's software are listed in `THIRD_PARTY_NOTICES.txt`. " +
  "Electron's licence and Chromium's credits are on the Licences screen.";

test('LICENSE exists and its SHA-256 is that of the Apache License 2.0 text', () => {
  assert.ok(fs.existsSync(path.join(root, 'LICENSE')), 'LICENSE is missing');
  const sum = crypto.createHash('sha256').update(read('LICENSE')).digest('hex');
  assert.equal(sum, LICENSE_SHA256);
});

test('NOTICE holds the four lines and nothing else', () => {
  assert.ok(fs.existsSync(path.join(root, 'NOTICE')), 'NOTICE is missing');
  const text = read('NOTICE').toString('utf8');
  assert.equal(text.replace(/\n$/, ''), NOTICE_LINES.join('\n'));
});

// NOTICE's fourth line says where each licence is, so each place it names must hold what it is said to hold (build issue
// 207, ruling 12, and build issue 209, ruling 5). The file list of a release zip built by the release workflow has LICENSE
// with Electron's licence and LICENSES.chromium.html with Chromium's credits at its top level beside Court Bundler.exe.
// This test reads NOTICE itself and the list of the zip's files that build-portable.test.js holds the built zip to,
// and checks that the Licences screen reads the same credits file. It does not open a release zip.
test("NOTICE names THIRD_PARTY_NOTICES.txt only for the packages and fonts it holds and names the zip's files for Electron and Chromium", () => {
  const line = read('NOTICE').toString('utf8').split('\n')[3];
  const notices = read('THIRD_PARTY_NOTICES.txt').toString('utf8');
  assert.match(notices, /ships the packages below, and after them the fonts/);
  assert.doesNotMatch(notices, /\bElectron\b|\bChromium\b/, 'the notices file holds an Electron or Chromium entry, so NOTICE may name it for them');
  assert.match(line, /notices of its packages and fonts are in THIRD_PARTY_NOTICES\.txt, beside this file\./);
  assert.match(line, /Electron's licence is in the file LICENSE and Chromium's credits are in the file LICENSES\.chromium\.html, both beside Court Bundler\.exe at the top of the release zip\./);
  // The LICENSE beside NOTICE (resources/app/ in the zip) is Court Bundler's own, so the line says which LICENSE is Electron's.
  assert.match(line, /The file LICENSE beside this one is the Apache License 2\.0 of Court Bundler\.$/);
  assert.match(read('LICENSE').toString('utf8'), /Apache License\s+Version 2\.0/);
  const zipList = read('test/tools/build-portable.test.js').toString('utf8').match(/const expected = \[([\s\S]*?)\]\.sort\(\)/);
  assert.ok(zipList, 'test/tools/build-portable.test.js has no list of the zip\'s files');
  for (const name of ['Court Bundler.exe', 'LICENSE', 'LICENSES.chromium.html']) assert.ok(zipList[1].includes(`'${name}',`), `the zip's file list has no ${name}`);
  assert.ok(read('app/main/licences.js').toString('utf8').includes("CREDITS = 'LICENSES.chromium.html'"), 'the credits file is the one the Licences screen shows');
});

test('package.json names Apache-2.0 and stays private', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.equal(manifest.license, 'Apache-2.0');
  assert.equal(manifest.private, true);
});

test('package.json and both version lines of package-lock.json give the app version 0.1.0, which names the portable zip', () => {
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(JSON.parse(read('package.json')).version, '0.1.0');
  assert.equal(lock.version, '0.1.0');
  assert.equal(lock.packages[''].version, '0.1.0');
});

test('package-lock.json records the same licence for the root package', () => {
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.packages[''].license, 'Apache-2.0');
});

const README_MAINTAINER = 'Court Bundler is maintained by `thodyu`.';

test('README.md ends with a Licence section after Disclaimer that holds the licence paragraph and then names the maintainer', () => {
  const lines = read('README.md').toString('utf8').split('\n');
  const headings = lines.map((line, i) => (/^## /.test(line) ? i : -1)).filter((i) => i >= 0);
  const disclaimer = lines.findIndex((line) => line === '## Disclaimer');
  assert.ok(disclaimer >= 0, 'README.md has no Disclaimer section');
  const last = headings[headings.length - 1];
  assert.equal(lines[last], '## Licence');
  assert.equal(lines.slice(last + 1).join('\n').trim(), `${README_LICENCE}\n\n${README_MAINTAINER}`);
});
