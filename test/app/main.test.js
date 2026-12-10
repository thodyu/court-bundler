'use strict';

// The index renderer's Electron side (app/main/), checked in plain Node with
// stand-ins for Electron's objects: the window's settings and their read-back, the
// glyph probe's refusal, the app:// render pages, the session's filter and the
// start order with the network block first. The real run is electron.test.js,
// by hand.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { isAllowedUrl, lockDown, blockLog } = require('../../app/main/session');
const { respond, servePages, registerScheme } = require('../../app/main/protocol');
const { createIndexRenderer, WEB_PREFERENCES, READ_BACK, PRINT } = require('../../app/main/index-renderer');
const { probeSource, pageProbeSource } = require('../../app/main/glyph-probe');
const { STYLESHEET, CSP, FONT_STACK } = require('../../engine/bundle/html');
const { ELECTRON_BLOCKED } = require('./must-block');

// app's own calls the block replaces, as a stand-in app's keys, each blocked.
const APP_BLOCKED = ELECTRON_BLOCKED.app.map((f) => `${f}: function blocked() {}`).join(', ');

const root = path.join(__dirname, '..', '..');

test('outside the PDF window, the session lets through app:, devtools: and blob: only', () => {
  for (const url of ['app://render/1/page.html', 'devtools://devtools/bundled/x.html', 'blob:app://render/0f0e']) assert.equal(isAllowedUrl(url), true, url);
  for (const url of ['file:///C:/x.html', 'file://server/share/x.pdf', 'http://127.0.0.1:9/', 'https://example.invalid/', 'data:text/html,x', 'ws://127.0.0.1:9/', 'chrome-extension://x/y', 'not a url', '']) assert.equal(isAllowedUrl(url), false, url);
});

test('lockDown turns the spellchecker off, denies every permission, and cancels and logs a request it does not allow', () => {
  const calls = {};
  const session = {
    setSpellCheckerEnabled: (v) => (calls.spell = v),
    setPermissionRequestHandler: (fn) => (calls.request = fn),
    setPermissionCheckHandler: (fn) => (calls.check = fn),
    webRequest: { onBeforeRequest: (fn) => (calls.filter = fn) },
    on: () => {},
  };
  lockDown(session);
  assert.equal(calls.spell, false);
  let granted;
  calls.request(null, 'media', (v) => (granted = v));
  assert.equal(granted, false);
  assert.equal(calls.check(null, 'clipboard-read'), false);
  const before = blockLog.length;
  let answer;
  calls.filter({ url: 'https://example.invalid/font.woff' }, (a) => (answer = a));
  assert.deepEqual(answer, { cancel: true });
  assert.equal(blockLog.length, before + 1);
  assert.equal(blockLog.at(-1).url, 'https://example.invalid/font.woff');
  calls.filter({ url: 'app://render/1/bundle.css' }, (a) => (answer = a));
  assert.deepEqual(answer, {});
  assert.equal(blockLog.length, before + 1);
});

test('app:// serves a held page and its stylesheet under the page policy, and nothing else', () => {
  const pages = new Map([['7', { html: '<!doctype html><p>held</p>', policy: CSP }]]);
  const page = respond(pages, 'app://render/7/page.html');
  assert.equal(page.status, 200);
  assert.equal(page.body, '<!doctype html><p>held</p>');
  assert.equal(page.headers['content-security-policy'], CSP);
  assert.equal(page.headers['content-type'], 'text/html; charset=utf-8');
  const css = respond(pages, 'app://render/7/bundle.css');
  assert.equal(css.body, STYLESHEET);
  assert.equal(css.headers['content-type'], 'text/css; charset=utf-8');
  for (const url of ['app://render/8/page.html', 'app://other/7/page.html', 'app://render/7/other.js', 'app://render/7/page.html/x', 'file:///render/7/page.html']) assert.equal(respond(pages, url).status, 404, url);
});

test('servePages holds a page until it is released, and registerScheme makes app:// standard and secure', async () => {
  let handler;
  const hold = servePages({ handle: (scheme, fn) => (handler = scheme === 'app' && fn) });
  const page = hold('<p>one</p>');
  assert.match(page.url, /^app:\/\/render\/\d+\/page\.html$/);
  assert.equal(await (await handler({ url: page.url })).text(), '<p>one</p>');
  page.release();
  assert.equal((await handler({ url: page.url })).status, 404);
  let privileged;
  registerScheme({ registerSchemesAsPrivileged: (list) => (privileged = list) });
  assert.deepEqual(privileged, [{ scheme: 'app', privileges: { standard: true, secure: true } }]);
});

// A stand-in for BrowserWindow that records what the renderer does with it.
function fakeElectron({ missing = [], prefs = null } = {}) {
  const seen = { windows: [], scripts: [], printed: [], destroyed: 0, navigations: [], opens: [] };
  class BrowserWindow {
    constructor(options) {
      seen.windows.push(options);
      const handlers = {};
      this.webContents = {
        on: (name, fn) => (handlers[name] = fn),
        setWindowOpenHandler: (fn) => seen.opens.push(fn({ url: 'https://example.invalid/' })),
        getLastWebPreferences: () => prefs || options.webPreferences,
        executeJavaScript: async (source) => {
          seen.scripts.push(source);
          return source.includes('glyphProbe') ? missing : true;
        },
        printToPDF: async (o) => {
          seen.printed.push(o);
          return Buffer.from('%PDF-1.7 synthetic');
        },
      };
      this.loadURL = async (url) => {
        seen.loaded = url;
        const event = { preventDefault: () => seen.navigations.push('prevented') };
        handlers['will-navigate'](event, 'https://example.invalid/');
      };
    }

    destroy() {
      seen.destroyed += 1;
    }
  }
  return { BrowserWindow, seen };
}

test('the renderer opens a hidden window with the settings of spec 4.2, probes, then prints A4 portrait', async () => {
  const { BrowserWindow, seen } = fakeElectron();
  const released = [];
  const hold = (html) => ({ url: `app://render/1/page.html#${html.length}`, release: () => released.push(html) });
  const bytes = await createIndexRenderer({ BrowserWindow, hold }).render({ kind: 'index', html: '<p>x</p>' });
  assert.equal(String(bytes), '%PDF-1.7 synthetic');
  assert.equal(seen.windows[0].show, false);
  assert.deepEqual(seen.windows[0].webPreferences, { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: false });
  assert.deepEqual(WEB_PREFERENCES, seen.windows[0].webPreferences);
  assert.deepEqual(seen.printed, [{ pageSize: 'A4', landscape: false, printBackground: true, preferCSSPageSize: true }]);
  assert.deepEqual(PRINT, seen.printed[0]);
  assert.deepEqual(seen.navigations, ['prevented']);
  assert.deepEqual(seen.opens, [{ action: 'deny' }]);
  // The fonts first, then the probe on every character the page shows.
  assert.equal(seen.scripts.length, 2);
  assert.match(seen.scripts[0], /document\.fonts\.ready/);
  assert.equal(seen.scripts[1], pageProbeSource(FONT_STACK));
  assert.equal(seen.destroyed, 1);
  assert.deepEqual(released, ['<p>x</p>']);
});

test('a character no font covers stops the build before anything is printed, naming it', async () => {
  const { BrowserWindow, seen } = fakeElectron({ missing: ['U+10FFFD'] });
  const hold = () => ({ url: 'app://render/1/page.html', release: () => {} });
  await assert.rejects(createIndexRenderer({ BrowserWindow, hold }).render({ kind: 'index', html: '' }), (e) => {
    assert.equal(e.name, 'Refusal');
    assert.equal(e.code, 'character');
    assert.equal(e.message, 'The index uses a character no installed font covers: "\u{10FFFD}" (U+10FFFD). Court Bundler stopped the build rather than print it as a box.');
    assert.deepEqual(e.characters, ['U+10FFFD']);
    return true;
  });
  assert.deepEqual(seen.printed, []);
  assert.equal(seen.destroyed, 1);
  const two = fakeElectron({ missing: ['U+10FFFD', 'U+0BC8'] });
  await assert.rejects(createIndexRenderer({ BrowserWindow: two.BrowserWindow, hold }).render({ kind: 'cover', html: '' }), { message: 'The cover uses characters no installed font covers: "\u{10FFFD}" (U+10FFFD), "\u0BC8" (U+0BC8). Court Bundler stopped the build rather than print them as a box.' });
  const three = fakeElectron({ missing: ['U+10FFFD'] });
  await assert.rejects(createIndexRenderer({ BrowserWindow: three.BrowserWindow, hold }).render({ kind: 'report', html: '' }), { code: 'character', message: 'The check report uses a character no installed font covers: "\u{10FFFD}" (U+10FFFD). Court Bundler stopped the report rather than print it as a box.' });
});

test('a held page may bring its own policy, which its response carries, and no other stylesheet is served', async () => {
  let handler;
  const hold = servePages({ handle: (scheme, fn) => (handler = scheme === 'app' && fn) });
  const plain = hold('<p>index</p>');
  const own = hold('<p>report</p>', { policy: "default-src 'none'; style-src 'sha256-c3ludGhldGlj'" });
  assert.equal((await handler({ url: plain.url })).headers.get('content-security-policy'), CSP);
  assert.equal((await handler({ url: own.url })).headers.get('content-security-policy'), "default-src 'none'; style-src 'sha256-c3ludGhldGlj'");
  assert.equal((await handler({ url: own.url.replace('page.html', 'bundle.css') })).headers.get('content-security-policy'), CSP);
  for (const name of ['report.css', 'other.css']) assert.equal((await handler({ url: own.url.replace('page.html', name) })).status, 404, name);
});

test("the renderer holds the page under the policy its job brings, or the index page's", async () => {
  const held = [];
  const hold = (html, options) => {
    held.push([html, options]);
    return { url: 'app://render/1/page.html', release: () => {} };
  };
  await createIndexRenderer({ BrowserWindow: fakeElectron().BrowserWindow, hold }).render({ kind: 'report', html: '<p>r</p>', policy: 'P (synthetic)' });
  await createIndexRenderer({ BrowserWindow: fakeElectron().BrowserWindow, hold }).render({ kind: 'index', html: '<p>i</p>' });
  assert.deepEqual(held, [
    ['<p>r</p>', { policy: 'P (synthetic)' }],
    ['<p>i</p>', { policy: undefined }],
  ]);
});

test('a window whose settings do not read back as set is not printed from', async () => {
  assert.deepEqual(READ_BACK, ['sandbox', 'contextIsolation', 'nodeIntegration', 'webSecurity']);
  for (const key of READ_BACK) {
    const prefs = { ...WEB_PREFERENCES, [key]: !WEB_PREFERENCES[key] };
    const { BrowserWindow, seen } = fakeElectron({ prefs });
    const hold = () => ({ url: 'app://render/1/page.html', release: () => {} });
    await assert.rejects(createIndexRenderer({ BrowserWindow, hold }).render({ kind: 'index', html: '' }), { message: `the render window does not hold ${key}` });
    assert.deepEqual(seen.printed, []);
  }
});

test('the probe runs on the text given, the page probe on every character the page shows', () => {
  assert.match(probeSource('a"b', FONT_STACK), /\)\("a\\"b", "\\"Times New Roman\\", \\"Nirmala UI\\", \\"Microsoft YaHei\\", serif"\)$/);
  assert.match(pageProbeSource(FONT_STACK), /\)\(document\.body\.innerText, /);
  // The missing-glyph box it compares with is U+0378, which is unassigned.
  assert.match(pageProbeSource(FONT_STACK), /draw\('(͸|\\u0378)'\)/);
});

test('beforeReady refuses to start when a module of app/ or engine/ loaded before the network block', (t) => {
  const start = path.join(root, 'app', 'main', 'start.js');
  const block = path.join(root, 'app', 'main', 'net-block.js');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-temp-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  // Electron's module with app's own network calls blocked and the switch set.
  const fake = `{ app: { setPath: (k, v) => { paths[k] = v; console.log('setPath ' + k + ' ' + v); }, getPath: (k) => paths[k], ${APP_BLOCKED}, commandLine: { hasSwitch: (s) => s === 'no-proxy-server' } }, protocol: { registerSchemesAsPrivileged: (l) => console.log('scheme ' + l[0].scheme) } }`;
  // Requires each file of before, then start.js, then calls beforeReady.
  const run = (...before) => spawnSync(process.execPath, ['-e', 'const paths = {}; ' + [...before, start].map((f) => `require(${JSON.stringify(f)});`).join(' ') + ` require(${JSON.stringify(start)}).beforeReady(${fake}, { userData: 'X', temp: ${JSON.stringify(temp)} })`], { encoding: 'utf8' });
  // start.js loads the block on its first line, so it may come first, or after the block.
  for (const before of [[], [block]]) {
    const ok = run(...before);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, `setPath temp ${temp}\nscheme app\nsetPath userData X\n`);
  }
  for (const [before, named] of [
    [[path.join(root, 'app', 'main', 'protocol.js')], 'app/main/protocol.js'],
    [[path.join(root, 'app', 'main', 'protocol.js'), block], 'app/main/protocol.js'],
    [[path.join(root, 'engine', 'bundle', 'order.js'), block], 'engine/bundle/order.js'],
  ]) {
    const refused = run(...before);
    assert.notEqual(refused.status, 0, before.join(', '));
    assert.match(refused.stderr, /app\/main\/net-block\.js must be loaded before any other module of app\/ or engine\/, and these were loaded before it: /);
    assert.ok(refused.stderr.includes(named), refused.stderr);
    assert.equal(refused.stdout, '');
  }
});

test("beforeReady refuses to start without Chromium's no-proxy-server switch, before anything is registered", (t) => {
  const start = path.join(root, 'app', 'main', 'start.js');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-temp-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  // Calls beforeReady in a new process, on Electron's module with these switches
  // (its own calls already blocked), or with no commandLine at all.
  const run = (switches) => {
    const commandLine = switches ? `, commandLine: { hasSwitch: (s) => ${JSON.stringify(switches)}.includes(s) }` : '';
    const fake = `{ app: { setPath: (k, v) => { paths[k] = v; console.log('setPath ' + k); }, getPath: (k) => paths[k], ${APP_BLOCKED}${commandLine} }, protocol: { registerSchemesAsPrivileged: (l) => console.log('scheme ' + l[0].scheme) } }`;
    return spawnSync(process.execPath, ['-e', `const paths = {}; require(${JSON.stringify(start)}).beforeReady(${fake}, { userData: 'X', temp: ${JSON.stringify(temp)} })`], { encoding: 'utf8' });
  };
  // With proxy detection left on, Chromium looks up wpad on the network at start.
  for (const switches of [[], ['proxy-server'], ['no-proxy-servers'], null]) {
    const r = run(switches);
    assert.notEqual(r.status, 0, JSON.stringify(switches));
    assert.match(r.stderr, /Chromium's no-proxy-server switch is not set, so its proxy auto-detection would look up wpad on the network: append it with app\.commandLine\.appendSwitch before Electron is ready/);
    assert.equal(r.stdout, '');
  }
  const ok = run(['no-proxy-server']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'setPath temp\nscheme app\nsetPath userData\n');
});

test("beforeReady points TMP, TEMP and Electron's temp path at the app's temporary folder, made if missing, before anything is registered, and refuses to start when it cannot be made or they do not name it (ruled on build issue 22, F-E)", (t) => {
  const start = path.join(root, 'app', 'main', 'start.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-temp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Calls beforeReady in a new process, on Electron's module with its own calls
  // blocked and the switch set. Its getPath gives back what setPath set, or
  // `other` for temp. The scheme's registration prints TMP and TEMP as they are then.
  const run = (temp, { other } = {}) => {
    const getPath = other ? `() => ${JSON.stringify(other)}` : '(k) => paths[k]';
    const fake = `{ app: { setPath: (k, v) => { paths[k] = v; console.log('setPath ' + k + ' ' + v); }, getPath: ${getPath}, ${APP_BLOCKED}, commandLine: { hasSwitch: (s) => s === 'no-proxy-server' } }, protocol: { registerSchemesAsPrivileged: (l) => console.log('scheme ' + l[0].scheme + ' TMP ' + process.env.TMP + ' TEMP ' + process.env.TEMP) } }`;
    return spawnSync(process.execPath, ['-e', `const paths = {}; require(${JSON.stringify(start)}).beforeReady(${fake}, { userData: 'X', temp: ${JSON.stringify(temp)} })`], { encoding: 'utf8' });
  };
  // Chromium writes an empty <GUID>.tmp in the temporary folder for each window.
  const temp = path.join(dir, 'Local', 'CourtBundler', 'tmp');
  const ok = run(temp);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, `setPath temp ${temp}\nscheme app TMP ${temp} TEMP ${temp}\nsetPath userData X\n`);
  assert.ok(fs.statSync(temp).isDirectory());
  // A folder that cannot be made: its parent is a file.
  fs.writeFileSync(path.join(dir, 'file'), '');
  const bad = path.join(dir, 'file', 'tmp');
  const unmade = run(bad);
  assert.notEqual(unmade.status, 0);
  assert.ok(unmade.stderr.includes(`The app's temporary folder ${bad} could not be made (`), unmade.stderr);
  assert.match(unmade.stderr, /so Chromium would write its temporary files in the user's temporary folder/);
  assert.equal(unmade.stdout, '');
  // Electron's temp path read back as another folder.
  const other = path.join(dir, 'elsewhere');
  const unnamed = run(temp, { other });
  assert.notEqual(unnamed.status, 0);
  assert.ok(unnamed.stderr.includes(`TMP, TEMP and Electron's temp path do not all name the app's temporary folder ${temp}`), unnamed.stderr);
  assert.ok(!unnamed.stdout.includes('scheme'), unnamed.stdout);
});

// A stand-in for Electron's Menu, its default menu set. sticks: false makes one
// whose setApplicationMenu changes nothing.
function fakeMenu({ sticks = true } = {}) {
  let menu = { items: ['File', 'Edit', 'View', 'Window'] };
  const set = [];
  return {
    set,
    setApplicationMenu(m) {
      set.push(m);
      if (sticks) menu = m;
    },
    getApplicationMenu: () => menu,
  };
}

test('whenReady removes the default menu, so no menu or its developer tools shortcut is left (F8 of build issue 21)', () => {
  const { whenReady } = require('../../app/main/start');
  const defaultSession = { setSpellCheckerEnabled: () => {}, setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {}, webRequest: { onBeforeRequest: () => {} }, on: () => {} };
  require('../../app/main/net-block').blockSession(defaultSession);
  const Menu = fakeMenu();
  whenReady({ session: { defaultSession }, protocol: { handle: () => {} }, BrowserWindow: fakeElectron().BrowserWindow, Menu });
  assert.deepEqual(Menu.set, [null]);
  assert.equal(Menu.getApplicationMenu(), null);
});

test('whenReady refuses to start when the menu still reads back after it is removed, before anything is served', () => {
  const { whenReady } = require('../../app/main/start');
  const defaultSession = { setSpellCheckerEnabled: () => {}, setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {}, webRequest: { onBeforeRequest: () => {} }, on: () => {} };
  require('../../app/main/net-block').blockSession(defaultSession);
  const served = [];
  const run = (Menu) => whenReady({ session: { defaultSession }, protocol: { handle: (s) => served.push(s) }, BrowserWindow: fakeElectron().BrowserWindow, Menu });
  assert.throws(() => run(fakeMenu({ sticks: false })), { message: "The app's menu is still set after Menu.setApplicationMenu(null), so its developer tools shortcut would stay" });
  assert.throws(() => run(undefined), { message: "Electron gave no Menu module, so the app's menu cannot be removed and its developer tools shortcut would stay" });
  assert.deepEqual(served, []);
});

test('every window is made with the developer tools off (F8 of build issue 21)', () => {
  assert.equal(WEB_PREFERENCES.devTools, false);
});

test('whenReady locks the session down, serves the render pages on app://, and gives the index renderer', () => {
  const { whenReady } = require('../../app/main/start');
  const calls = {};
  const defaultSession = {
    setSpellCheckerEnabled: (v) => (calls.spell = v),
    setPermissionRequestHandler: (fn) => (calls.request = fn),
    setPermissionCheckHandler: (fn) => (calls.check = fn),
    webRequest: { onBeforeRequest: (fn) => (calls.filter = fn) },
    on: () => {},
  };
  // As Electron's session-created gives it to the block.
  require('../../app/main/net-block').blockSession(defaultSession);
  const protocol = { handle: (scheme) => (calls.served = scheme) };
  const renderer = whenReady({ session: { defaultSession }, protocol, BrowserWindow: fakeElectron().BrowserWindow, Menu: fakeMenu() });
  assert.equal(calls.spell, false);
  assert.equal(calls.check(null, 'media'), false);
  let answer;
  calls.filter({ url: 'https://example.invalid/' }, (a) => (answer = a));
  assert.deepEqual(answer, { cancel: true });
  assert.equal(calls.served, 'app');
  assert.equal(typeof renderer.render, 'function');
});

test("whenReady refuses to start when the default session's own network calls are not blocked, before anything is served", () => {
  const { whenReady } = require('../../app/main/start');
  const served = [];
  const defaultSession = { fetch: () => 'fetched', resolveHost: () => 'resolved', preconnect: () => 'connected', downloadURL: () => 'downloaded', createInterruptedDownload: () => 'resumable', setProxy: () => 'set' };
  const run = () => whenReady({ session: { defaultSession }, protocol: { handle: (s) => served.push(s) }, BrowserWindow: fakeElectron().BrowserWindow, Menu: fakeMenu() });
  assert.throws(run, { message: "The session's own network calls are not blocked (session.fetch, session.resolveHost, session.preconnect, session.downloadURL, session.createInterruptedDownload, session.setProxy): pass Electron's module to blockElectron before Electron is ready" });
  defaultSession.fetch = function blocked() {};
  assert.throws(run, /\(session\.resolveHost, session\.preconnect, session\.downloadURL, session\.createInterruptedDownload, session\.setProxy\)/);
  assert.deepEqual(served, []);
});

test('the render page is released when the window cannot be made', async () => {
  const released = [];
  const hold = (html) => ({ url: 'app://render/1/page.html', release: () => released.push(html) });
  class BrowserWindow {
    constructor() {
      throw new Error('no window (synthetic)');
    }
  }
  await assert.rejects(createIndexRenderer({ BrowserWindow, hold }).render({ kind: 'index', html: '<p>x</p>' }), { message: 'no window (synthetic)' });
  assert.deepEqual(released, ['<p>x</p>']);
});

test("Electron's own data goes to %LOCALAPPDATA%\\CourtBundler\\electron\\ by default", () => {
  const { defaultUserData } = require('../../app/main/start');
  const saved = process.env.LOCALAPPDATA;
  try {
    process.env.LOCALAPPDATA = path.join('C:', 'Users', 'synthetic', 'AppData', 'Local');
    assert.equal(defaultUserData(), path.join('C:', 'Users', 'synthetic', 'AppData', 'Local', 'CourtBundler', 'electron'));
  } finally {
    if (saved === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = saved;
  }
});

test("the app's temporary folder is %LOCALAPPDATA%\\CourtBundler\\tmp\\ by default (ruled on build issue 22, F-E)", () => {
  const { defaultTemp } = require('../../app/main/start');
  const saved = process.env.LOCALAPPDATA;
  try {
    process.env.LOCALAPPDATA = path.join('C:', 'Users', 'synthetic', 'AppData', 'Local');
    assert.equal(defaultTemp(), path.join('C:', 'Users', 'synthetic', 'AppData', 'Local', 'CourtBundler', 'tmp'));
  } finally {
    if (saved === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = saved;
  }
});

// Every .js file under a folder of the repository, as [relative path, source].
function sources(dir) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(child);
      else if (e.name.endsWith('.js')) out.push([child, fs.readFileSync(path.join(root, child), 'utf8')]);
    }
  };
  walk(dir);
  return out;
}

test('the engine has no Electron import, and neither the engine nor the app reaches the test renderer or the fixtures', () => {
  for (const [file, text] of sources('engine')) assert.doesNotMatch(text, /require\(\s*['"]electron['"]\s*\)/, file);
  for (const [file, text] of [...sources('engine'), ...sources('app')]) {
    assert.doesNotMatch(text, /require\(\s*['"][^'"]*(\/test\/|\/fixtures\/|renderer\.js)/, file);
  }
  // Only the entry point and the preload require Electron. The rest of app/
  // takes Electron's objects from its caller.
  const requiring = sources('app').filter(([, text]) => /require\(\s*['"]electron['"]\s*\)/.test(text)).map(([file]) => file);
  assert.deepEqual(requiring.sort(), ['app/main/main.js', 'app/preload/preload.js']);
});
