'use strict';

// The judge of a window's icon (window-icon.js, build issues 206 and 234), on icons that are wrong in each way it
// names, so that the cases on the app window and the PDF window can fail.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { iconProblems, fakeTheme } = require('./window-icon');
const { ICON, ICON_DARK } = require('../../app/main/icon');
const { writeIco } = require('../../tools/lib/icon');
const { tempDir } = require('../tools/helpers');

const MAIN = path.join(__dirname, '..', '..', 'app', 'main');

test("each of the app's two icon files passes for its own theme and is a full path to its file in app/main", () => {
  assert.deepEqual(iconProblems(ICON), []);
  assert.deepEqual(iconProblems(ICON, { dark: false }), []);
  assert.deepEqual(iconProblems(ICON_DARK, { dark: true }), []);
  assert.equal(ICON, path.join(MAIN, 'court-bundler.ico'));
  assert.equal(ICON_DARK, path.join(MAIN, 'court-bundler-dark.ico'));
});

test("the icon file of the other theme fails with both files' names", () => {
  assert.deepEqual(iconProblems(ICON, { dark: true }), [`the icon is ${ICON}, not ${ICON_DARK}`]);
  assert.deepEqual(iconProblems(ICON_DARK, { dark: false }), [`the icon is ${ICON_DARK}, not ${ICON}`]);
  assert.deepEqual(iconProblems(ICON_DARK), [`the icon is ${ICON_DARK}, not ${ICON}`]);
});

test('an icon that is not given or is not the app icon file fails with its cause', (t) => {
  const dir = tempDir(t);
  const elsewhere = path.join(dir, 'court-bundler.ico');
  fs.copyFileSync(ICON, elsewhere);
  const notIcon = path.join(dir, 'not-icon.ico');
  fs.writeFileSync(notIcon, 'not an icon');
  const fewer = path.join(dir, 'fewer.ico');
  fs.writeFileSync(fewer, writeIco([{ width: 16, height: 16, rgba: Buffer.alloc(16 * 16 * 4) }]));
  const cases = [
    [undefined, /the icon is not given/],
    [{}, /the icon is object/],
    ['https://example.invalid/court-bundler.ico', /is an address/],
    ['file:///C:/court-bundler.ico', /is an address/],
    ['court-bundler.ico', /is not a file of app\/main\//],
    [elsewhere, /is not a file of app\/main\//],
    [path.join(path.dirname(ICON), 'gone.ico'), /is not there/],
    [notIcon, /is not an icon file: not an icon file/],
    [fewer, /has frames of 16 px, where 16, 20, 24, 32, 48, 64, 256 are needed/],
  ];
  for (const [icon, pattern] of cases) {
    assert.match(iconProblems(icon).join('\n'), pattern, String(icon));
    assert.match(iconProblems(icon, { dark: true }).join('\n'), pattern, `${String(icon)} on a dark title bar`);
  }
  assert.match(iconProblems(elsewhere).join('\n'), /court-bundler\.ico, not .*app[\\/]main[\\/]court-bundler\.ico$/m);
});

test('the stand-in theme says updated after its colours change and not before', () => {
  const theme = fakeTheme(true);
  assert.equal(theme.shouldUseDarkColors, true);
  assert.equal(fakeTheme().shouldUseDarkColors, false);
  const seen = [];
  theme.on('updated', () => seen.push(theme.shouldUseDarkColors));
  theme.set(false);
  theme.set(true);
  assert.deepEqual(seen, [false, true]);
});
