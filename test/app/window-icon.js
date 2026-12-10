'use strict';

// What is wrong with the icon a window was given (build issue 206, ruling 9, and build issue 234, ruling 8), for the
// cases on the app window (shell.test.js) and the PDF window (pdf-window.test.js), which each pass the options their
// stand-in BrowserWindow was made with, and what its setIcon was given later. The icon must be the file app/main/icon.js
// gives for the theme: ICON_DARK where Windows asks for dark colours and ICON otherwise. It is a full path, a file of
// app/main/ that is there, not an address, and an icon file whose frames are those of tools/lib/icon.js's FRAMES, each
// the size it is listed at. test/tools/icon.test.js holds each frame of both files to its SVG.
//
// fakeTheme is the cases' stand-in for Electron's nativeTheme.

const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { ICON, ICON_DARK } = require('../../app/main/icon');
const { FRAMES, readIco } = require('../../tools/lib/icon');

const MAIN = path.join(__dirname, '..', '..', 'app', 'main');

// icon: what the window was given. dark: whether Windows asks for dark colours.
function iconProblems(icon, { dark = false } = {}) {
  if (typeof icon !== 'string') return [`the icon is ${icon === undefined ? 'not given' : typeof icon}, where the path of an icon file of the app is needed`];
  const wanted = dark ? ICON_DARK : ICON;
  const problems = [];
  if (icon !== wanted) problems.push(`the icon is ${icon}, not ${wanted}`);
  if (/^[a-z][a-z0-9+.-]+:/i.test(icon) && !/^[A-Za-z]:[\\/]/.test(icon)) problems.push(`the icon ${icon} is an address`);
  if (!path.isAbsolute(icon) || path.dirname(icon) !== MAIN) problems.push(`the icon ${icon} is not a file of app/main/`);
  if (!fs.existsSync(icon) || !fs.statSync(icon).isFile()) return [...problems, `the icon ${icon} is not there`];
  let sizes;
  try {
    sizes = readIco(fs.readFileSync(icon)).map((f) => f.width);
  } catch (error) {
    return [...problems, `the icon ${icon} is not an icon file: ${error.message}`];
  }
  const needed = FRAMES.map((f) => f.size);
  if (sizes.join(' ') !== needed.join(' ')) problems.push(`the icon ${icon} has frames of ${sizes.join(', ')} px, where ${needed.join(', ')} are needed`);
  return problems;
}

// A stand-in for Electron's nativeTheme: shouldUseDarkColors as given, and set(dark), which changes it and then says
// updated, as Electron does when Windows changes its colours.
function fakeTheme(dark = false) {
  const theme = new EventEmitter();
  theme.shouldUseDarkColors = dark;
  theme.set = (to) => {
    theme.shouldUseDarkColors = to;
    theme.emit('updated');
  };
  return theme;
}

module.exports = { iconProblems, fakeTheme };
