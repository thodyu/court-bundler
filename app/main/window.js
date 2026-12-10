'use strict';

// The app's main window (spec section 4.2): the settings of every window
// (index-renderer.js's WEB_PREFERENCES, spellcheck off among them, set here as it
// is made) with the preload API, its page from app://ui/, every navigation
// prevented, every window.open denied, no webview, and a frame let load only
// Chromium's credits file for the licences screen. Its settings are read back
// with getLastWebPreferences once the page has loaded, and a window that does not
// hold them is destroyed. Electron 44 gives back no spellcheck, so the session's
// spellchecker is turned off as well (session.js), as ruled on build issue 21 (R2).
// The window carries the app's icon (icon.js, build issue 206): the file of the
// theme, and the other file when the theme changes (build issue 234).

const { WEB_PREFERENCES, unset } = require('./index-renderer');
const { CREDITS_URL } = require('./protocol');
const { iconFor, followTheme } = require('./icon');

const UI_URL = 'app://ui/index.html';

const prevent = (event) => event.preventDefault();

// BrowserWindow, nativeTheme: Electron's. preload: the preload script's full path.
// onWindow(win): told of the window before it loads, so the shell knows it.
async function createMainWindow({ BrowserWindow, nativeTheme }, { preload, onWindow = () => {} }) {
  // 1280 by 800 is the size the shell is drawn for: the rail, and the Matter screen's list beside its detail.
  const win = new BrowserWindow({ width: 1280, height: 800, title: 'Court Bundler', icon: iconFor(nativeTheme), webPreferences: { ...WEB_PREFERENCES, preload } });
  followTheme(nativeTheme, win);
  onWindow(win);
  const wc = win.webContents;
  wc.on('will-navigate', prevent);
  wc.on('will-redirect', prevent);
  wc.on('will-attach-webview', prevent);
  wc.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || event.url !== CREDITS_URL) event.preventDefault();
  });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  await win.loadURL(UI_URL);
  const notHeld = unset(wc.getLastWebPreferences());
  if (notHeld.length) {
    win.destroy();
    throw new Error(`the app window does not hold ${notHeld.join(', ')}`);
  }
  return win;
}

module.exports = { createMainWindow, UI_URL };
