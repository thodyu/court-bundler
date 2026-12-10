'use strict';

// The README's "For a person with no developer tools" section (build issue 116, R10): the names it gives are
// the ones the build writes and the app uses, and the steps it must give are there, in order. The
// words it quotes from Windows are checked as written in the section, not against Windows, since no
// file here holds them.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, sectionUnder, publishedZipName } = require('../tools/helpers');
const { EXE, DEMO } = require('../../tools/lib/portable');
const { defaultUserData, defaultTemp } = require('../../app/main/start');
const { defaultLogsDir } = require('../../app/main/diag-log');
const { defaultCacheDir, usersDir, calendarDir } = require('../../engine/store');
const { OUTPUT } = require('../../app/main/paths');

const HEADING = 'For a person with no developer tools';
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const headings = readme.split(/\r?\n/).filter((line) => /^## /.test(line));

// The section's text, from its heading to the next "## " heading.
function section() {
  const text = sectionUnder(readme, HEADING);
  assert.ok(text !== null, `README.md has no "## ${HEADING}" heading`);
  return text;
}

// The section's subsections, in order.
const PARTS = ['Start the app', 'What Windows may show the first time', 'Open the demo', 'Reset the demo', 'Where the app keeps its data'];

// The steps the section must give, each as words it holds, in the order a person takes them.
// Deleting one of these, or putting two out of order, turns the test red.
const STEPS = [
  'choose **Extract All**',
  'Double-click `Court Bundler.exe`',
  '"Windows protected your PC"',
  'Choose **More info**, then **Run anyway**',
  'Smart App Control',
  'open **Windows Security**, choose **App & browser control**',
  'choose "Choose matter folder"',
  // The PC makes the demo root with `node tools/demo-reset <root>\matter`, as the developer route's example does (R17).
  'pick `Court Bundler demo\\matter`',
  'Close the app. Delete the `Court Bundler demo` folder.',
  'drag `Court Bundler demo` from the zip into the folder that holds `Court Bundler.exe`',
];

test('the section comes before the README\'s link to the building guide, which holds the developer route', () => {
  assert.ok(headings.indexOf(`## ${HEADING}`) >= 0);
  assert.ok(headings.indexOf(`## ${HEADING}`) < headings.indexOf('## For a developer'));
  assert.ok(!headings.includes('## Install, run and demo'), 'the developer route moved to docs/building.md');
});

test("the section names the zip as the release page lists it (build issue 207, ruling 1), the exe and the demo folder as tools/build-portable writes them, at package.json's version", () => {
  const text = section();
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const name of [publishedZipName(version), EXE, DEMO, 'SHA256SUMS.txt']) assert.ok(text.includes(`\`${name}\``), name);
});

test('the section gives its parts and each step it must, in order: extracting, starting, the two Windows warnings, opening and resetting the demo', () => {
  const text = section();
  const parts = text.split(/\r?\n/).filter((line) => /^### /.test(line));
  assert.deepEqual(parts, PARTS.map((p) => `### ${p}`));
  let from = 0;
  for (const words of STEPS) {
    const at = text.indexOf(words, from);
    assert.ok(at >= 0, `missing, or out of order: ${words}`);
    from = at + words.length;
  }
});

test("the section names each folder where the app keeps its data, as the app's code makes it", (t) => {
  const before = process.env.LOCALAPPDATA;
  t.after(() => {
    if (before === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = before;
  });
  process.env.LOCALAPPDATA = '%LOCALAPPDATA%';
  const windows = (p) => p.split(path.sep).join('\\');
  const text = section();
  for (const folder of [defaultUserData(), defaultTemp(), defaultLogsDir(), defaultCacheDir()]) assert.ok(text.includes(`\`${windows(folder)}\``), windows(folder));
  for (const folder of ['.court-bundler', OUTPUT]) assert.ok(text.includes(`\`${folder}\``), folder);
});

test("the section names the demo root's users and calendar folders as the store makes them, the calendar once a row is added", () => {
  const windows = (p) => p.split(path.sep).join('\\');
  const text = section();
  for (const folder of [usersDir(DEMO), calendarDir(DEMO)]) assert.ok(text.includes(`\`${windows(folder)}\``), windows(folder));
  // demo-reset makes no calendar row, so the folder is there only after a lawyer adds one.
  assert.ok(text.includes(`once a lawyer adds a non-court day, the calendar in \`${windows(calendarDir(DEMO))}\``));
});
