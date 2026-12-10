'use strict';

// The app's icon (build issue 206, ruling 9, and build issue 234, ruling 8): the full paths of the two icon files
// beside this file, which tools/build-icon writes from the logo, and which of the two a window carries.
// court-bundler.ico is ink lines on white paper, for a light title bar. court-bundler-dark.ico holds the same frames
// with white and ink exchanged, for a dark one, where the white paper of the first reads as a white square. Each
// window with a title bar of its own (window.js, pdf-window.js) is made with the file of the theme and is given the
// file of the theme again when the theme changes, so the title bar and the taskbar show the logo. The portable build
// writes six of court-bundler.ico's frames into Court Bundler.exe, so File Explorer shows the logo on the file too
// (build issue 233, tools/lib/exe-icon.js, which names the six). The exe takes no frame of court-bundler-dark.ico.
// Each is a file of the app, read from the disk by Electron, never an address.
//
//   iconFor      the file for the colours Windows asks its apps for now
//   followTheme  gives a window the file of the theme each time the theme changes, until the window has closed

const path = require('node:path');

const ICON = path.join(__dirname, 'court-bundler.ico');
const ICON_DARK = path.join(__dirname, 'court-bundler-dark.ico');

// nativeTheme: Electron's, whose shouldUseDarkColors is true when Windows asks its apps for dark colours.
const iconFor = (nativeTheme) => (nativeTheme.shouldUseDarkColors ? ICON_DARK : ICON);

// win: a window made with iconFor(nativeTheme) as its icon. The window is given the file of the theme each time
// nativeTheme says updated. It stops following once it says closed, so the theme holds no window that is gone, and a
// window that is destroyed and has not yet said so is given nothing.
function followTheme(nativeTheme, win) {
  const give = () => {
    if (!win.isDestroyed()) win.setIcon(iconFor(nativeTheme));
  };
  nativeTheme.on('updated', give);
  win.once('closed', () => nativeTheme.removeListener('updated', give));
}

module.exports = { ICON, ICON_DARK, iconFor, followTheme };
