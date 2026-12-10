'use strict';

// The index renderer: the one part of the bundle builder that needs Electron
// (spec F1, section 4.4). It is the renderer engine/bundle/ takes, and the check
// report's (engine/report/) prints with it too, as kind "report". Each render
// opens a hidden window with the settings of spec section 4.2 (those Electron
// gives back are read back with getLastWebPreferences), loads the page from
// app:// (protocol.js) under the policy the job brings, or the index page's,
// waits for its fonts, runs the glyph probe on every character the page shows,
// and prints it with printToPDF, A4 portrait. A
// character no installed font covers stops the build with a Refusal naming it,
// before anything is printed. For the check report, engine/report/ then prints
// each such character as its code point and renders again (glyphs.js there).

const { FONT_STACK } = require('../../engine/bundle/html');
const { Refusal } = require('../../engine/exhibits/refusal');
const { pageProbeSource } = require('./glyph-probe');

// devTools is off in every window, as the menu is removed (start.js), so no
// shortcut opens the developer tools (F8 of build issue 21).
const WEB_PREFERENCES = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: false };
const PRINT = { pageSize: 'A4', landscape: false, printBackground: true, preferCSSPageSize: true };

// The settings getLastWebPreferences gives back in Electron 44. It does not give
// spellcheck, which the window sets and session.js turns off for the session too.
const READ_BACK = ['sandbox', 'contextIsolation', 'nodeIntegration', 'webSecurity'];

// The read-back settings a window's preferences do not hold.
const unset = (prefs) => READ_BACK.filter((k) => !prefs || prefs[k] !== WEB_PREFERENCES[k]);

const WHAT = { cover: 'The cover', index: 'The index', report: 'The check report' };
// What a refusal stops: the bundle build, or the printing of a check report.
const STOPS = { report: 'the report' };

// The refusal for characters the probe found no font for, given as U+XXXX. The
// message names each character and its code point.
const named = (code) => `"${String.fromCodePoint(parseInt(code.slice(2), 16))}" (${code})`;

function missingGlyphs(kind, missing) {
  const one = missing.length === 1;
  return new Refusal('character', `${WHAT[kind] || 'The page'} uses ${one ? 'a character' : 'characters'} no installed font covers: ${missing.map(named).join(', ')}. Court Bundler stopped ${STOPS[kind] || 'the build'} rather than print ${one ? 'it' : 'them'} as a box.`, { characters: missing });
}

// BrowserWindow: Electron's. hold: from protocol.js servePages.
function createIndexRenderer({ BrowserWindow, hold }) {
  return {
    async render({ kind, html, policy }) {
      let page;
      let win;
      try {
        page = hold(html, { policy });
        win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { ...WEB_PREFERENCES } });
        const wc = win.webContents;
        wc.on('will-navigate', (event) => event.preventDefault());
        wc.setWindowOpenHandler(() => ({ action: 'deny' }));
        await win.loadURL(page.url);
        const notHeld = unset(wc.getLastWebPreferences());
        if (notHeld.length) throw new Error(`the render window does not hold ${notHeld.join(', ')}`);
        await wc.executeJavaScript('document.fonts.ready.then(() => true)');
        const missing = await wc.executeJavaScript(pageProbeSource(FONT_STACK));
        if (missing.length) throw missingGlyphs(kind, missing);
        return await wc.printToPDF(PRINT);
      } finally {
        if (win) win.destroy();
        if (page) page.release();
      }
    },
  };
}

module.exports = { createIndexRenderer, WEB_PREFERENCES, READ_BACK, PRINT, unset, missingGlyphs };
