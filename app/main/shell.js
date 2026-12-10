'use strict';

// The app shell (spec section 4.1 and 4.2): the main process as main.js starts it.
// Before Electron is ready, start.js's beforeReady. Once it is, the session locked
// down and app:// serving the app's page (start.js's whenReady), the preload API
// (api.js) on one IPC channel that answers only the app window's own page, the
// app's window (window.js), and the PDF window that shows a build (pdf-window.js).
//
// Everything the app keeps on this PC is under %LOCALAPPDATA%\CourtBundler\: the
// local cache in cache\, the diagnostic log in logs\, and Electron's own data in
// electron\. The Electron checksum check reads tools/electron-pin.json.

const path = require('node:path');
const { beforeReady, whenReady, defaultUserData } = require('./start');
const { uiFiles } = require('./protocol');
const { blockLog } = require('./session');
const block = require('./net-block');
const { createMainWindow, UI_URL } = require('./window');
const { createBuilt, createPdfWindow, pdfUrl } = require('./pdf-window');
const { createApi } = require('./api');
const { defaultLogsDir } = require('./diag-log');
const { panelFacts } = require('./panel');
const { licenceScreen, creditsFile } = require('./licences');
const { defaultCacheDir } = require('../../engine/store');
const { version } = require('../../package.json');

const ROOT = path.join(__dirname, '..', '..');
const RENDERER = path.join(ROOT, 'app', 'renderer');
const PRELOAD = path.join(ROOT, 'app', 'preload', 'preload.js');
const PIN = path.join(ROOT, 'tools', 'electron-pin.json');
const CHANNEL = 'court-bundler:call';

const SENDER = { name: 'Refusal', code: 'sender', message: "Only the app's own page may call Court Bundler.", ruleId: null };

// The IPC handler: a call from the app window's main frame on app://ui/ goes to
// the API, and any other is refused. mainFrame() gives that frame, or null.
function callHandler(api, mainFrame) {
  return async (event, name, arg) => {
    const main = mainFrame();
    const frame = event && event.senderFrame;
    const own = Boolean(main && frame && frame.routingId === main.routingId && frame.processId === main.processId && frame.url === UI_URL);
    return own ? api.call(name, arg) : { ok: false, error: { ...SENDER } };
  };
}

// The dialogs the API asks for, each on the app window.
function dialogs(dialog, win) {
  return {
    async chooseFolder() {
      const r = await dialog.showOpenDialog(win(), { title: 'Choose the matter folder', properties: ['openDirectory'] });
      return r.canceled ? null : r.filePaths[0] || null;
    },
    async chooseFiles() {
      const r = await dialog.showOpenDialog(win(), { title: 'Choose PDFs', properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      return r.canceled ? null : r.filePaths;
    },
  };
}

// The PDF window (ruled on build issue 22, D1): one at a time, the last build shown. When
// the person closes it, the app window takes the focus back, so the keyboard goes
// on where it left off: the PDF window is owned by the app window, which Windows
// makes active again when an owned window closes, and the app window and its
// page are given the focus on close as well, while the PDF window is still
// there. Its page takes the focus even where Windows refuses the window the
// focus, as its foreground lock does for a program it did not start in front.
// BrowserWindow, nativeTheme: Electron's, the second for the window's icon,
// which follows the theme (icon.js). mainWindow(): the app window, or null.
function pdfWindows({ BrowserWindow, nativeTheme }, mainWindow) {
  let pdfWin = null;
  const refocus = () => {
    const main = mainWindow();
    if (main && !main.isDestroyed()) {
      main.focus();
      main.webContents.focus();
    }
  };
  return {
    viewerContents: (id) => Boolean(pdfWin && !pdfWin.isDestroyed() && pdfWin.webContents.id === id),
    async showPdf(id, name) {
      if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy();
      const onWindow = (w) => {
        pdfWin = w;
        w.on('close', refocus);
      };
      const main = mainWindow();
      await createPdfWindow({ BrowserWindow, nativeTheme }, { url: pdfUrl(id, name), title: name, onWindow, ...(main && !main.isDestroyed() ? { parent: main } : {}) });
    },
  };
}

// electron: Electron's module, already given to the block's blockElectron.
// Resolves with { win, api, renderer } once the window has loaded.
async function startShell(electron, { pinPath = PIN } = {}) {
  const { app } = electron;
  beforeReady(electron);
  app.on('window-all-closed', () => app.quit());
  await app.whenReady();
  const electronDir = path.dirname(process.execPath);
  const built = createBuilt();
  let win = null;
  const { viewerContents, showPdf } = pdfWindows(electron, () => win);
  const renderer = whenReady(electron, { ui: { files: uiFiles(RENDERER), credits: creditsFile(electronDir), built }, viewerContents });
  const cacheDir = defaultCacheDir();
  const logsDir = defaultLogsDir();
  const api = createApi({
    dialog: dialogs(electron.dialog, () => win),
    renderer,
    cacheDir,
    logsDir,
    panel: ({ matter, reuseHashes }) => panelFacts({ matter, reuseHashes, cacheDir, logsDir, userData: defaultUserData(), blockLog, netLog: block.log, exePath: process.execPath, pinPath, appVersion: version, electronVersion: process.versions.electron }),
    licences: async () => licenceScreen({ root: ROOT, electronDir }),
    built,
    showPdf,
  });
  electron.ipcMain.handle(CHANNEL, callHandler(api, () => (win && !win.isDestroyed() ? win.webContents.mainFrame : null)));
  win = await createMainWindow(electron, { preload: PRELOAD, onWindow: (w) => (win = w) });
  return { win, api, renderer };
}

module.exports = { startShell, callHandler, dialogs, pdfWindows, CHANNEL };
