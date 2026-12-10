'use strict';

// Which icon file a window carries (app/main/icon.js, build issue 234, ruling 8), in plain Node with stand-ins for
// Electron's nativeTheme and a window: the dark file when Windows asks for dark colours and the light file otherwise,
// the file of the theme given to a window again each time the theme changes, and nothing given to a window that has
// closed or been destroyed. The cases on the app window and the PDF window are in shell.test.js and pdf-window.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { ICON, ICON_DARK, iconFor, followTheme } = require('../../app/main/icon');
const { fakeTheme } = require('./window-icon');

// A stand-in window: what setIcon was given, in order. Its setIcon throws once it is destroyed, so a case fails when a
// destroyed window is given an icon.
function fakeWin() {
  const win = new EventEmitter();
  win.icons = [];
  win.destroyed = false;
  win.isDestroyed = () => win.destroyed;
  win.setIcon = (icon) => {
    if (win.destroyed) throw new TypeError('Object has been destroyed');
    win.icons.push(icon);
  };
  return win;
}

test('the icon is the dark file when Windows asks for dark colours and the light file otherwise', () => {
  assert.equal(iconFor({ shouldUseDarkColors: true }), ICON_DARK);
  assert.equal(iconFor({ shouldUseDarkColors: false }), ICON);
  // A theme that says nothing of its colours is not dark.
  assert.equal(iconFor({}), ICON);
  assert.deepEqual([ICON, ICON_DARK].map((file) => path.relative(path.join(__dirname, '..', '..'), file).split(path.sep).join('/')), ['app/main/court-bundler.ico', 'app/main/court-bundler-dark.ico']);
  for (const file of [ICON, ICON_DARK]) assert.ok(fs.statSync(file).isFile(), file);
  assert.notDeepEqual(fs.readFileSync(ICON), fs.readFileSync(ICON_DARK));
});

test('a window is given the icon file of the theme each time the theme changes', () => {
  const theme = fakeTheme(false);
  const [first, second] = [fakeWin(), fakeWin()];
  followTheme(theme, first);
  // Following gives no file by itself: the window is made with its first.
  assert.deepEqual(first.icons, []);
  theme.set(true);
  assert.deepEqual(first.icons, [ICON_DARK]);
  followTheme(theme, second);
  theme.set(false);
  theme.set(true);
  assert.deepEqual(first.icons, [ICON_DARK, ICON, ICON_DARK]);
  assert.deepEqual(second.icons, [ICON, ICON_DARK]);
});

test('a window that has closed is given no icon file and the theme no longer holds it', () => {
  const theme = fakeTheme(false);
  const [closing, open] = [fakeWin(), fakeWin()];
  followTheme(theme, closing);
  followTheme(theme, open);
  assert.equal(theme.listenerCount('updated'), 2);
  // The window says closed once it is gone, after which the stand-in's setIcon throws.
  closing.destroyed = true;
  closing.emit('closed');
  assert.equal(theme.listenerCount('updated'), 1);
  theme.set(true);
  assert.deepEqual(closing.icons, []);
  assert.deepEqual(open.icons, [ICON_DARK]);
  assert.equal(closing.listenerCount('closed'), 0);
});

test('a window that is destroyed and has not yet said so is given no icon file', () => {
  const theme = fakeTheme(false);
  const win = fakeWin();
  followTheme(theme, win);
  win.destroyed = true;
  assert.doesNotThrow(() => theme.set(true));
  assert.deepEqual(win.icons, []);
});
