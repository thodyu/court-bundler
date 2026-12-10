'use strict';

const { electronUnblocked, sessionUnblocked } = require('./net-block');

// How the main process starts. This file loads net-block.js on its first line,
// so no module it loads comes before the block. The entry point requires the
// block before any other module of app/ or engine/, passes Electron's module to
// its blockElectron, appends Chromium's no-proxy-server switch, then calls
// beforeReady, then whenReady once Electron is ready. The app's entry point
// (main.js, through shell.js) and the hand tests' (test/bundle/electron-main.js)
// both start this way.
//
//   beforeReady  refuses to start if a module of app/ or engine/, but the one
//                that loaded the block, loaded before it, if Electron's own
//                network calls are not blocked, or if the no-proxy-server switch
//                is not set, then the app's temporary folder made and set
//                (%LOCALAPPDATA%\CourtBundler\tmp\, or the folder given), then
//                app:// registered as standard and secure, and Electron's own
//                data in %LOCALAPPDATA%\CourtBundler\electron\ (or the folder
//                given)
//   whenReady    refuses to start if the default session's own network calls
//                are not blocked, or if the app's menu, removed with its
//                developer tools shortcut, still reads back, then the session
//                locked down (session.js), the render pages served, with the
//                app's page and the PDF window's builds when they are given,
//                and the index renderer made

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerScheme, servePages } = require('./protocol');
const { lockDown } = require('./session');
const { createIndexRenderer } = require('./index-renderer');

const BLOCK = require.resolve('./net-block');
const ROOT = path.join(__dirname, '..', '..');
// Chromium's switch that turns its proxy service to direct, so it runs no WPAD
// auto-detection: no lookup of wpad through the system's resolver and no DHCP
// query for a PAC script (spec 4.2, ruled on build issue 22, F-A).
const NO_PROXY = 'no-proxy-server';

// The modules of app/ and engine/ that entered require.cache before the block,
// but this file and the one that loaded the block (the entry point), as paths
// from the repository with forward slashes. require.cache holds each module in
// the order it began to load. All of them when the block is not there.
function loadedBeforeBlock() {
  const keys = Object.keys(require.cache);
  const at = keys.indexOf(BLOCK);
  const loader = at < 0 ? null : require.cache[BLOCK].parent;
  return (at < 0 ? keys : keys.slice(0, at))
    .filter((file) => file !== __filename && !(loader && file === loader.filename))
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
    .filter((rel) => /^(app|engine)\//.test(rel));
}

const localData = (name) => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'CourtBundler', name);

function defaultUserData() {
  return localData('electron');
}

// The app's temporary folder. Chromium makes an empty <GUID>.tmp in the
// temporary folder for each window, so the app points it here, where T3.5's
// watch allows the app to write (spec 4.2, ruled on build issue 22, F-E).
function defaultTemp() {
  return localData('tmp');
}

// Makes the temporary folder and points TMP and TEMP (which child processes
// take) and Electron's temp path at it. Refuses if it cannot be made or the
// three do not read back as it.
function setTemp(app, temp) {
  try {
    fs.mkdirSync(temp, { recursive: true });
  } catch (error) {
    throw new Error(`The app's temporary folder ${temp} could not be made (${error.code || error.message}), so Chromium would write its temporary files in the user's temporary folder`);
  }
  process.env.TMP = temp;
  process.env.TEMP = temp;
  app.setPath('temp', temp);
  const read = { TMP: process.env.TMP, TEMP: process.env.TEMP, temp: app.getPath('temp') };
  if (Object.values(read).some((v) => v !== temp)) {
    throw new Error(`TMP, TEMP and Electron's temp path do not all name the app's temporary folder ${temp} (${JSON.stringify(read)}), so Chromium would write its temporary files elsewhere`);
  }
}

// electron: Electron's module, or { app, protocol }. Refuses to start if the
// network block was not loaded first, Electron's own calls are not blocked, the
// no-proxy-server switch is not set, or the temporary folder cannot be set.
function beforeReady(electron, { userData = defaultUserData(), temp = defaultTemp() } = {}) {
  const { app, protocol } = electron;
  const before = loadedBeforeBlock();
  if (before.length || !require.cache[BLOCK]) {
    throw new Error(`app/main/net-block.js must be loaded before any other module of app/ or engine/, and ${before.length ? `these were loaded before it: ${before.join(', ')}` : 'it is not loaded'}`);
  }
  const open = electronUnblocked(electron);
  if (open.length) throw new Error(`Electron's own network calls are not blocked (${open.join(', ')}): pass Electron's module to blockElectron first`);
  if (!(app.commandLine && app.commandLine.hasSwitch(NO_PROXY))) {
    throw new Error(`Chromium's ${NO_PROXY} switch is not set, so its proxy auto-detection would look up wpad on the network: append it with app.commandLine.appendSwitch before Electron is ready`);
  }
  setTemp(app, temp);
  registerScheme(protocol);
  app.setPath('userData', userData);
}

// electron: { session, protocol, BrowserWindow, Menu }. ui: the app's page and
// the builds for the PDF window, as protocol.js serves them, or none.
// viewerContents(id): whether a web contents is the PDF window's (session.js).
// Returns the index renderer.
function whenReady({ session, protocol, BrowserWindow, Menu }, { ui, viewerContents } = {}) {
  const open = sessionUnblocked(session.defaultSession);
  if (open.length) throw new Error(`The session's own network calls are not blocked (${open.join(', ')}): pass Electron's module to blockElectron before Electron is ready`);
  // No menu, so neither its developer tools shortcut nor its reload (F8 of build issue 21).
  if (!Menu) throw new Error("Electron gave no Menu module, so the app's menu cannot be removed and its developer tools shortcut would stay");
  Menu.setApplicationMenu(null);
  if (Menu.getApplicationMenu() !== null) throw new Error("The app's menu is still set after Menu.setApplicationMenu(null), so its developer tools shortcut would stay");
  lockDown(session.defaultSession, { viewerContents });
  return createIndexRenderer({ BrowserWindow, hold: servePages(protocol, ui) });
}

module.exports = { beforeReady, whenReady, defaultUserData, defaultTemp, NO_PROXY };
