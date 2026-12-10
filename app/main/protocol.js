'use strict';

// The app:// scheme of spec section 4.2. No file:// page and no remote page is
// loaded.
//
//   app://render/  each page to print is held in memory and served at
//                  app://render/<n>/page.html with the stylesheet beside it at
//                  app://render/<n>/bundle.css, under the page's content security
//                  policy: the index page's, or the one a page is held with (the
//                  check report's, which allows its own style element by its hash)
//   app://ui/      the app's own page, its scripts, its stylesheets and its
//                  font, read from app/renderer/ at start, under the policy of
//                  spec 4.2, and
//                  Chromium's credits file for the licences screen at
//                  app://ui/licences/chromium.html, under a policy that loads
//                  nothing it names (it links stylesheets on chrome://)
//   app://pdf/     a file Court Bundler built in this run, by its ID and name,
//                  read-only, for the PDF window (pdf-window.js)

const fs = require('node:fs');
const path = require('node:path');
const { STYLESHEET, CSP } = require('../../engine/bundle/html');
const { respondPdf, PDF_HOST } = require('./pdf-window');

const SCHEME = 'app';
const HOST = 'render';
const UI_HOST = 'ui';
const UI_CSP = "default-src 'self'; connect-src 'none'; object-src 'none'";
const CREDITS_CSP = "default-src 'none'";
const CREDITS_PATH = '/licences/chromium.html';
const CREDITS_URL = `${SCHEME}://${UI_HOST}${CREDITS_PATH}`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const FONTS = 'fonts';
const FONT_TYPE = 'font/ttf';

// The files of the app's page, by name: each .html, .js and .css file directly in
// dir with a plain lower-case name, as text, and the interface's fonts (build issue 201,
// ruling 4), each .ttf file directly in a folder of dir/fonts/ with a plain
// lower-case name, as bytes, named fonts/<folder>/<file>. A font's licence file
// beside it is not served: the licences screen reads it (licences.js).
function uiFiles(dir) {
  const files = new Map();
  for (const name of fs.readdirSync(dir)) {
    if (!/^[a-z][a-z0-9-]*\.(html|js|css)$/.test(name)) continue;
    files.set(name, { type: `${TYPES[path.extname(name)]}; charset=utf-8`, body: fs.readFileSync(path.join(dir, name), 'utf8') });
  }
  const entries = (folder) => (fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : []);
  for (const family of entries(path.join(dir, FONTS))) {
    if (!family.isDirectory() || !/^[a-z][a-z0-9-]*$/.test(family.name)) continue;
    for (const font of entries(path.join(dir, FONTS, family.name))) {
      if (!font.isFile() || !/^[A-Za-z0-9][A-Za-z0-9[\],-]*\.ttf$/.test(font.name)) continue;
      files.set(`${FONTS}/${family.name}/${font.name}`, { type: FONT_TYPE, body: fs.readFileSync(path.join(dir, FONTS, family.name, font.name)) });
    }
  }
  return files;
}

// The name of the file a path asks for, with its percent-encoding undone, or
// null when it does not decode.
function fileName(pathname) {
  try {
    return decodeURIComponent(pathname.slice(1));
  } catch {
    return null;
  }
}

// Before the app is ready: app:// is standard and secure.
function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);
}

// type: a response's content type whole, a text's with its charset.
const typed = (type, policy = CSP) => ({ 'content-type': type, 'content-security-policy': policy, 'cache-control': 'no-store' });
const headers = (type, policy) => typed(`${type}; charset=utf-8`, policy);

const notFound = () => ({ status: 404, body: 'not found', headers: headers('text/plain') });

// An app://ui/ request: a file of the page, the credits file, or not found.
// ui: { files: from uiFiles, credits: the credits file's path or null }.
function respondUi(ui, u) {
  if (u.pathname === CREDITS_PATH) {
    if (!ui.credits || !fs.existsSync(ui.credits)) return notFound();
    return { status: 200, body: fs.readFileSync(ui.credits), headers: headers('text/html', CREDITS_CSP) };
  }
  const file = ui.files.get(fileName(u.pathname));
  return file ? { status: 200, body: file.body, headers: typed(file.type, UI_CSP) } : notFound();
}

// The response to one app:// request: a held page ({ html, policy }) under its
// policy, its stylesheet, a file of the app's page, a build for the PDF window
// (pdf-window.js, from ui.built), or not found.
function respond(pages, url, ui = { files: new Map(), credits: null }) {
  const u = new URL(url);
  if (u.protocol === `${SCHEME}:` && u.host === UI_HOST) return respondUi(ui, u);
  if (u.protocol === `${SCHEME}:` && u.host === PDF_HOST) return respondPdf(ui.built, u) || notFound();
  const m = /^\/(\d+)\/(page\.html|bundle\.css)$/.exec(u.pathname);
  if (u.protocol !== `${SCHEME}:` || u.host !== HOST || !m || !pages.has(m[1])) return notFound();
  if (m[2] === 'bundle.css') return { status: 200, body: STYLESHEET, headers: headers('text/css') };
  const page = pages.get(m[1]);
  return { status: 200, body: page.html, headers: headers('text/html', page.policy) };
}

// After the app is ready: serves the held pages, and the app's page when ui is
// given. Returns hold(html, { policy }),
// which holds a page under its policy, the index page's when none is given, and
// gives { url, release }.
function servePages(protocol, ui) {
  const pages = new Map();
  let next = 0;
  protocol.handle(SCHEME, (request) => {
    const r = respond(pages, request.url, ui);
    return new Response(r.body, { status: r.status, headers: r.headers });
  });
  return function hold(html, { policy = CSP } = {}) {
    next += 1;
    const key = String(next);
    pages.set(key, { html, policy });
    return { url: `${SCHEME}://${HOST}/${key}/page.html`, release: () => pages.delete(key) };
  };
}

module.exports = { SCHEME, HOST, UI_HOST, UI_CSP, CREDITS_CSP, CREDITS_URL, registerScheme, servePages, respond, uiFiles };
