'use strict';

// The PDF window of moment 1 (ruled on build issue 22, D1): a second window that shows, in
// Electron's built-in PDF viewer, a file Court Bundler built in this run, and
// nothing else.
//
//   createBuilt      the files built in this run, each by an ID. Only a PDF in
//                    the open matter's output folder, by its real place, is
//                    taken, and its SHA-256 kept, so a file that changed since,
//                    or whose folder now leads elsewhere, is not served
//   pdfUrl           the build's address on app://pdf/, which names the build and
//                    the file's name, never a path
//   createPdfWindow  the window: the settings of spec 4.2 and no preload, every
//                    navigation, redirect, window and webview refused but a
//                    viewer frame's load of the file's stream from the viewer's
//                    own origin, and its settings read back. It has a title
//                    bar of its own, so it carries the app's icon (icon.js,
//                    build issue 206): the file of the theme, and the other
//                    file when the theme changes (build issue 234)
//
// protocol.js serves app://pdf/ from createBuilt, read-only, under a policy that
// loads nothing. session.js lets the viewer's own origin and Chromium's
// chrome://resources/ through for this window only, and refuses every download.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Refusal } = require('../../engine/exhibits/refusal');
const { WEB_PREFERENCES, unset } = require('./index-renderer');
const { VIEWER_ID } = require('./session');
const { insideOf, OUTPUT } = require('./paths');
const { iconFor, followTheme } = require('./icon');

const PDF_HOST = 'pdf';
const PDF_CSP = "default-src 'none'";

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// The real path of p, or null when it is not there.
function real(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
}

// Whether file is a file whose real place is inside realFolder, a real path.
function fileInside(realFolder, file) {
  const p = real(file);
  return Boolean(realFolder && p && insideOf(realFolder, p) && fs.statSync(p).isFile());
}

function createBuilt() {
  const entries = new Map();
  let next = 0;
  const get = (id) => (typeof id === 'string' && entries.has(id) ? entries.get(id) : null);
  return {
    // file: a PDF a build wrote. matter: the open matter. Returns its ID, or
    // throws a Refusal.
    add(file, matter) {
      const outputDir = path.join(matter, OUTPUT);
      const realOutput = real(outputDir);
      if (typeof file !== 'string' || path.extname(file).toLowerCase() !== '.pdf' || !fileInside(realOutput, file)) {
        throw new Refusal('not-built', `${typeof file === 'string' ? path.basename(file) : 'The file'} is not a PDF Court Bundler wrote in the matter's output folder, so it is not shown.`);
      }
      next += 1;
      const id = `b${next}`;
      entries.set(id, { file, outputDir, realOutput, name: path.basename(file), sha256: sha256(fs.readFileSync(file)) });
      return id;
    },
    // What the page may know of a build: its file's name.
    entry(id) {
      const e = get(id);
      return e ? { name: e.name } : null;
    },
    // The build's bytes, if name is its file's name and the file is still in the
    // output folder as it was built, the folder in the same real place. null
    // otherwise.
    bytes(id, name) {
      const e = get(id);
      if (!e || name !== e.name || real(e.outputDir) !== e.realOutput || !fileInside(e.realOutput, e.file)) return null;
      const bytes = fs.readFileSync(e.file);
      return sha256(bytes) === e.sha256 ? bytes : null;
    },
    clear() {
      entries.clear();
    },
  };
}

const pdfUrl = (id, name) => `app://${PDF_HOST}/${id}/${encodeURIComponent(name)}`;

// The response to an app://pdf/ request, u a URL. built: from createBuilt.
function respondPdf(built, u) {
  const m = /^\/(b[1-9][0-9]*)\/([^/]+)$/.exec(u.pathname);
  let name = null;
  try {
    name = m && decodeURIComponent(m[2]);
  } catch {
    name = null;
  }
  const bytes = built && name ? built.bytes(m[1], name) : null;
  if (!bytes) return null;
  return { status: 200, body: bytes, headers: { 'content-type': 'application/pdf', 'content-security-policy': PDF_CSP, 'cache-control': 'no-store' } };
}

const prevent = (event) => event.preventDefault();

// Whether url is on the built-in viewer's own origin.
function inViewer(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'chrome-extension:' && u.host === VIEWER_ID;
  } catch {
    return false;
  }
}

// BrowserWindow, nativeTheme: Electron's. url: from pdfUrl. title: the file's
// name. onWindow(win): told of the window before it loads, so the session's
// filter knows it. parent: the window that owns it, or none.
async function createPdfWindow({ BrowserWindow, nativeTheme }, { url, title, onWindow = () => {}, parent }) {
  const win = new BrowserWindow({ width: 1000, height: 900, title, icon: iconFor(nativeTheme), ...(parent ? { parent } : {}), webPreferences: { ...WEB_PREFERENCES } });
  followTheme(nativeTheme, win);
  onWindow(win);
  const wc = win.webContents;
  for (const event of ['will-navigate', 'will-redirect', 'will-attach-webview']) wc.on(event, prevent);
  // The viewer shows the file in a frame of its own, which loads the file's
  // stream from the viewer's own origin. Every other frame navigation, and every
  // navigation of the window's page, is prevented.
  wc.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || !inViewer(event.url)) event.preventDefault();
  });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  await win.loadURL(url);
  const notHeld = unset(wc.getLastWebPreferences());
  if (notHeld.length) {
    win.destroy();
    throw new Error(`the PDF window does not hold ${notHeld.join(', ')}`);
  }
  return win;
}

module.exports = { createBuilt, createPdfWindow, respondPdf, pdfUrl, PDF_HOST, PDF_CSP };
