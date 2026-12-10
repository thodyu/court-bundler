'use strict';

// The release zip's one name in a document a user reads (build issue 207, ruling 1). The workflow
// .github/workflows/release.yml copies the zip tools/build-portable makes ("Court Bundler 0.1.0 Windows.zip") under
// the name GitHub keeps for a release file, each space turned into a dot, and publishes that copy. So a document that
// a user, a firm's IT contractor or a reporter reads names the zip "Court.Bundler.0.1.0.Windows.zip", never the spaced
// name. The built zip's spaced name stays in the tools and their tests, where it is the name before the copy
// (test/tools/build-portable.test.js), and in no user-facing document. This test reads the user-facing documents as
// text. It makes the published name from tools/lib/portable.js's zipName and the dot rule (publishedZipName in
// test/tools/helpers.js), and its first case holds that rule to the line of release.yml that applies it, so a change
// of the workflow's rule turns that case red. It does not run the workflow.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, publishedZipName } = require('../tools/helpers');
const { zipName } = require('../../tools/lib/portable');

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { version } = JSON.parse(read('package.json'));

// The documents a user, a firm's IT contractor or a person who reports a problem reads: the root's Markdown files, the
// building guide, each release note and each issue form and the pull request template.
function userFacing() {
  const list = fs.readdirSync(root).filter((f) => /\.md$/.test(f) && f !== 'AGENTS.md');
  list.push('docs/building.md');
  for (const f of fs.readdirSync(path.join(root, 'docs/release-notes'))) list.push(`docs/release-notes/${f}`);
  for (const f of fs.readdirSync(path.join(root, '.github/ISSUE_TEMPLATE'))) list.push(`.github/ISSUE_TEMPLATE/${f}`);
  list.push('.github/pull_request_template.md');
  return list;
}

// The zip's name written with any one word where its version goes, in any case, with a run of spaces, line breaks, dots
// and hyphens between the words. Markdown shows a line break inside a paragraph as a space, so a name that a line wraps
// reads as the spaced name. The check names what it allows, the published form, and refuses every other form of this
// shape, so a version of two figures, a placeholder, a capital ZIP, a hyphenated name or a wrapped name is refused too.
const NAME = /Court[\s.-]+Bundler[\s.-]+(\S+?)[\s.-]+Windows[\s.-]+zip/gi;

// The names in `text` that are not the published name for the version they carry.
function wrongNames(text) {
  return [...text.matchAll(NAME)].filter((m) => m[0] !== publishedZipName(m[1])).map((m) => m[0]);
}

test('release.yml publishes the zip under the name the build gives it with each space turned into a dot', () => {
  const yml = read('.github/workflows/release.yml');
  assert.ok(yml.includes('asset="${asset// /.}"'), 'the dot rule of release.yml');
  assert.ok(yml.includes('cp "${zips[0]}" "release/$asset"'), 'the copy is published under that name');
  assert.equal(publishedZipName(version), 'Court.Bundler.0.1.0.Windows.zip');
});

test('no user-facing document names the release zip other than as release.yml publishes it', () => {
  const found = [];
  for (const file of userFacing()) for (const name of wrongNames(read(file))) found.push(`${file}: ${name}`);
  assert.deepEqual(found, []);
});

test('the check finds a spaced name and a half-dotted name and a hyphenated name and a wrapped name and a name with a placeholder and lets the published name through', () => {
  const published = publishedZipName(version);
  assert.deepEqual(wrongNames(`Open \`${published}\` now.`), []);
  assert.deepEqual(wrongNames(`Open ${zipName(version)} now.`), [zipName(version)]);
  assert.deepEqual(wrongNames(`Open Court.Bundler 0.1.0.Windows.zip now.`), ['Court.Bundler 0.1.0.Windows.zip']);
  assert.deepEqual(wrongNames('Open Court.Bundler.0.1.0.Windows zip now.'), ['Court.Bundler.0.1.0.Windows zip']);
  assert.deepEqual(wrongNames('Open Court Bundler <version> Windows.zip now.'), ['Court Bundler <version> Windows.zip']);
  assert.deepEqual(wrongNames('Open Court.Bundler.<version>.Windows.zip now.'), []);
  // A shape the check was not written for: a version of two figures, and a capital ZIP.
  assert.deepEqual(wrongNames('Open Court Bundler 0.1 Windows.zip now.'), ['Court Bundler 0.1 Windows.zip']);
  assert.deepEqual(wrongNames('Open Court.Bundler.0.1.0.Windows.ZIP now.'), ['Court.Bundler.0.1.0.Windows.ZIP']);
  // A hyphenated name, whole or half, and a spaced name that a line break wraps (Markdown shows the break as a space).
  assert.deepEqual(wrongNames('Open Court-Bundler-0.1.0-Windows.zip now.'), ['Court-Bundler-0.1.0-Windows.zip']);
  assert.deepEqual(wrongNames('Open Court.Bundler-0.1.0.Windows.zip now.'), ['Court.Bundler-0.1.0.Windows.zip']);
  assert.deepEqual(wrongNames('Open Court.Bundler.0.1.0.Windows-zip now.'), ['Court.Bundler.0.1.0.Windows-zip']);
  // Each of the four gaps holds a run of more than one character in one case, so a gap of one character is not enough.
  assert.deepEqual(wrongNames('Open Court \nBundler 0.1.0 Windows.zip now.'), ['Court \nBundler 0.1.0 Windows.zip']);
  assert.deepEqual(wrongNames('Open Court Bundler 0.1.0 \nWindows.zip now.'), ['Court Bundler 0.1.0 \nWindows.zip']);
  assert.deepEqual(wrongNames('Open Court Bundler 0.1.0\nWindows.zip now.'), ['Court Bundler 0.1.0\nWindows.zip']);
  assert.deepEqual(wrongNames('Open Court Bundler\r\n0.1.0 Windows.zip now.'), ['Court Bundler\r\n0.1.0 Windows.zip']);
  assert.deepEqual(wrongNames('Open Court Bundler 0.1.0 Windows\n  zip now.'), ['Court Bundler 0.1.0 Windows\n  zip']);
  // No name at all, and an empty text, find nothing.
  assert.deepEqual(wrongNames('Open Court Bundler.exe now.'), []);
  assert.deepEqual(wrongNames(''), []);
});

test('the user-facing documents the check reads include the README and the security policy and the building guide and the release notes', () => {
  const files = userFacing();
  for (const file of ['README.md', 'SECURITY.md', 'CONTRIBUTING.md', 'docs/building.md', 'docs/release-notes/v0.1.0.md']) assert.ok(files.includes(file), file);
});
