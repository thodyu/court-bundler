'use strict';

// The app shell in plain Node, with stand-ins for Electron's objects: the pages
// on app://ui/ under the policy of spec 4.2, the window and its handlers, the
// check of who calls the API, the preload's calls, and the entry point's start
// with the network block first. The real run is electron.test.js, by hand.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { spawnSync } = require('node:child_process');
const { respond, servePages, uiFiles, UI_CSP, CREDITS_CSP } = require('../../app/main/protocol');
const { createMainWindow, UI_URL } = require('../../app/main/window');
const { callHandler, dialogs, CHANNEL } = require('../../app/main/shell');
const { CALL_NAMES } = require('../../app/main/api');
const { CREDITS_URL } = require('../../app/main/licences');
const { WEB_PREFERENCES } = require('../../app/main/index-renderer');
const { tempDir, writeFile } = require('../tools/helpers');
const { iconProblems, fakeTheme } = require('./window-icon');

const root = path.join(__dirname, '..', '..');
const RENDERER = path.join(root, 'app', 'renderer');
const PRELOAD = path.join(root, 'app', 'preload', 'preload.js');

test("the page's policy is the string of spec 4.2", () => {
  const spec = fs.readFileSync(path.join(root, 'docs', 'spec.md'), 'utf8');
  const section = spec.slice(spec.indexOf('### 4.2 Security settings'), spec.indexOf('### 4.3'));
  const m = /Content Security Policy: `([^`]+)`/.exec(section);
  assert.ok(m, 'spec 4.2 names no policy');
  assert.equal(UI_CSP, m[1]);
  assert.equal(UI_CSP, "default-src 'self'; connect-src 'none'; object-src 'none'");
});

test('app://ui/ serves the pages of app/renderer/ under that policy, and nothing else', () => {
  const ui = { files: uiFiles(RENDERER), credits: null };
  // The page, the shell's script, views and styles, the Check report screen's own script and styles (build issue 202), the Deadlines screen's own script (build issue 204) and styles (build issue 220), and the own script and styles of the Bundle, Exhibit set, Data panel and Licences screens (build issue 203).
  assert.deepEqual([...ui.files.keys()].sort(), ['app.js', 'check-report.css', 'check-report.js', 'deadlines.css', 'deadlines.js', FONT, 'index.html', 'style.css', 'tokens.css', 'views.js', 'working-screens.css', 'working-screens.js']);
  for (const [name, type] of [
    ['index.html', 'text/html'],
    ['app.js', 'text/javascript'],
    ['check-report.js', 'text/javascript'],
    ['check-report.css', 'text/css'],
    ['deadlines.js', 'text/javascript'],
    ['deadlines.css', 'text/css'],
    ['working-screens.js', 'text/javascript'],
    ['working-screens.css', 'text/css'],
    ['style.css', 'text/css'],
    ['tokens.css', 'text/css'],
  ]) {
    const r = respond(new Map(), `app://ui/${name}`, ui);
    assert.equal(r.status, 200, name);
    assert.equal(r.headers['content-security-policy'], UI_CSP);
    assert.equal(r.headers['content-type'], `${type}; charset=utf-8`);
    assert.equal(r.body, fs.readFileSync(path.join(RENDERER, name), 'utf8'));
  }
  for (const url of ['app://ui/missing.html', 'app://ui/../main/api.js', 'app://ui/%2e%2e/main/api.js', 'app://ui/..%2fmain%2fapi.js', 'app://ui/sub/index.html', 'app://ui/', 'app://ui/licences/chromium.html', 'app://other/index.html', 'app://ui/INDEX.HTML']) {
    assert.equal(respond(new Map(), url, ui).status, 404, url);
  }
  // The render pages are still served as before.
  assert.equal(respond(new Map([['1', { html: '<p>x</p>', policy: 'P' }]]), 'app://render/1/page.html', ui).status, 200);
});

// Ruling 4 of build issue 201: the interface font ships inside the app and is served on app://ui/.
const FONT = 'fonts/geist/Geist[wght].ttf';

test("app://ui/ serves the app's font byte for byte as a font, by its name written plainly or percent-encoded, and no other file of fonts/", (t) => {
  const ui = { files: uiFiles(RENDERER), credits: null };
  const bytes = fs.readFileSync(path.join(RENDERER, ...FONT.split('/')));
  for (const url of [`app://ui/${FONT}`, 'app://ui/fonts/geist/Geist%5Bwght%5D.ttf']) {
    const r = respond(new Map(), url, ui);
    assert.equal(r.status, 200, url);
    assert.equal(r.headers['content-type'], 'font/ttf');
    assert.equal(r.headers['content-security-policy'], UI_CSP);
    assert.ok(Buffer.isBuffer(r.body) && r.body.equals(bytes), url);
  }
  // The licence beside it is read by the licences screen, not served, and a name that does not decode is not found.
  for (const url of ['app://ui/fonts/geist/OFL.txt', 'app://ui/fonts/geist/', 'app://ui/fonts/geist/Geist%5Bwght%5D.ttf%', 'app://ui/fonts/geist/%E0%A4%A.ttf', 'app://ui/fonts/Geist[wght].ttf']) {
    assert.equal(respond(new Map(), url, ui).status, 404, url);
  }
  // A folder of fonts/ holds font files with plain names. Any other file, a folder below it and a font beside the folders are left out.
  const dir = tempDir(t);
  writeFile(path.join(dir, 'index.html'), '<!doctype html>');
  writeFile(path.join(dir, 'fonts', 'one', 'One[wght].ttf'), 'font one');
  writeFile(path.join(dir, 'fonts', 'one', 'OFL.txt'), 'licence');
  writeFile(path.join(dir, 'fonts', 'one', 'notes.html'), '<p>x</p>');
  writeFile(path.join(dir, 'fonts', 'one', 'deep', 'Deep.ttf'), 'deep');
  writeFile(path.join(dir, 'fonts', 'Loose.ttf'), 'loose');
  writeFile(path.join(dir, 'fonts', 'Two', 'Two.ttf'), 'capital folder');
  writeFile(path.join(dir, 'other', 'Other.ttf'), 'other');
  assert.deepEqual([...uiFiles(dir).keys()].sort(), ['fonts/one/One[wght].ttf', 'index.html']);
});

test("Chromium's credits file is served on app:// under a policy that loads nothing it names", (t) => {
  const file = path.join(tempDir(t), 'LICENSES.chromium.html');
  writeFile(file, '<!doctype html><link rel="stylesheet" href="chrome://credits/credits.css"><p>Credits</p>');
  const r = respond(new Map(), CREDITS_URL, { files: new Map(), credits: file });
  assert.equal(r.status, 200);
  assert.equal(String(r.body), fs.readFileSync(file, 'utf8'));
  assert.equal(r.headers['content-security-policy'], CREDITS_CSP);
  assert.equal(CREDITS_CSP, "default-src 'none'");
  // The licences screen names the URL protocol.js serves, from one place.
  assert.equal(CREDITS_URL, require('../../app/main/protocol').CREDITS_URL);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'app', 'main', 'licences.js'), 'utf8'), /'app:\/\//);
});

test('servePages answers app://ui/ requests through protocol.handle', async () => {
  let handler;
  servePages({ handle: (scheme, fn) => (handler = scheme === 'app' && fn) }, { files: uiFiles(RENDERER), credits: null });
  const r = await handler({ url: 'app://ui/index.html' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-security-policy'), UI_CSP);
});

test('the page runs no inline script and no inline handler, and loads only its own files', () => {
  const html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(m[1], /\bsrc="[a-z-]+\.js"/, 'a script without its own file');
    assert.equal(m[2].trim(), '', 'an inline script');
  }
  // Each script is deferred, so they run in this order: the views, the Check
  // report screen's own file (build issue 202), the Deadlines screen's (build
  // issue 204) and the file of the Bundle, Exhibit set, Data panel and Licences
  // screens (build issue 203), which use them, then the page's script, which
  // uses all four.
  const scripts = [...html.matchAll(/<script\b([^>]*)><\/script>/gi)].map((m) => m[1].trim());
  assert.deepEqual(scripts, ['src="views.js" defer', 'src="check-report.js" defer', 'src="deadlines.js" defer', 'src="working-screens.js" defer', 'src="app.js" defer']);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'an inline handler');
  assert.doesNotMatch(html, /\sstyle\s*=/i, 'an inline style');
  assert.doesNotMatch(html, /(src|href)="(?!#)[^"]*:/i, 'a link with a scheme');
  // The credits frame is sandboxed with nothing allowed, so it has no link to
  // the page's origin.
  const frames = [...html.matchAll(/<iframe\b([^>]*)>/gi)].map((m) => m[1]);
  assert.equal(frames.length, 1);
  assert.match(frames[0], /\bid="credits"/);
  assert.match(frames[0], /\ssandbox=""/);
  // The status line is outside both screens, so a refusal shows on either.
  const status = html.indexOf('id="status"');
  assert.ok(status > 0);
  for (const id of ['panel', 'licences']) {
    const open = html.indexOf(`<section id="${id}"`);
    const close = html.indexOf('</section>', open);
    assert.ok(status < open || status > close, `the status line is inside #${id}`);
  }
  const js = fs.readFileSync(path.join(RENDERER, 'app.js'), 'utf8');
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/, 'the page writes markup from text');
  assert.match(js, /^const cb = window\.courtBundler;$/m);
  for (const name of ['chooseMatter', 'panelFacts', 'licences']) assert.match(js, new RegExp(`\\bcb\\.${name}\\(`), name);
});

// A stand-in BrowserWindow that records its options and handlers, and each icon it is given once it is made. As
// Electron's, it says closed when it is destroyed.
function fakeWindow({ prefs } = {}) {
  const seen = { options: null, handlers: {}, opens: null, loaded: null, destroyed: false, icons: [] };
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      seen.options = options;
      this.webContents = {
        on: (name, fn) => (seen.handlers[name] = fn),
        setWindowOpenHandler: (fn) => (seen.opens = fn),
        getLastWebPreferences: () => prefs || { ...options.webPreferences },
      };
    }

    async loadURL(url) {
      seen.loaded = url;
    }

    setIcon(icon) {
      seen.icons.push(icon);
    }

    isDestroyed() {
      return seen.destroyed;
    }

    destroy() {
      seen.destroyed = true;
      this.emit('closed');
    }
  }
  return { BrowserWindow, seen };
}

test('the window is made with the settings of spec 4.2, spellcheck off among them, and its preload, and loads app://ui/', async () => {
  const { BrowserWindow, seen } = fakeWindow();
  await createMainWindow({ BrowserWindow, nativeTheme: fakeTheme() }, { preload: PRELOAD });
  assert.deepEqual(seen.options.webPreferences, { ...WEB_PREFERENCES, preload: PRELOAD });
  assert.equal(seen.options.webPreferences.spellcheck, false);
  assert.equal(seen.options.webPreferences.devTools, false);
  for (const k of ['sandbox', 'contextIsolation', 'webSecurity']) assert.equal(seen.options.webPreferences[k], true, k);
  assert.equal(seen.options.webPreferences.nodeIntegration, false);
  assert.equal(seen.loaded, UI_URL);
  assert.equal(UI_URL, 'app://ui/index.html');
  // The size the shell of build issue 201 is drawn for.
  assert.deepEqual([seen.options.width, seen.options.height, seen.options.title], [1280, 800, 'Court Bundler']);
});

// Build issue 206, ruling 9: the window carries the app's icon, so its title bar and the taskbar show the logo. Build
// issue 234, ruling 8: it is the file of the theme, the dark file where Windows asks for dark colours, and the window is
// given the other file when the theme changes, while it is open.
test('the app window is given the icon file of the theme with each of its frames and the other file when the theme changes until it closes', async () => {
  for (const dark of [false, true]) {
    const { BrowserWindow, seen } = fakeWindow();
    const nativeTheme = fakeTheme(dark);
    const win = await createMainWindow({ BrowserWindow, nativeTheme }, { preload: PRELOAD });
    assert.deepEqual(iconProblems(seen.options.icon, { dark }), []);
    assert.deepEqual(seen.icons, []);
    nativeTheme.set(!dark);
    assert.equal(seen.icons.length, 1);
    assert.deepEqual(iconProblems(seen.icons[0], { dark: !dark }), []);
    nativeTheme.set(dark);
    assert.equal(seen.icons.length, 2);
    assert.deepEqual(iconProblems(seen.icons[1], { dark }), []);
    win.destroy();
    nativeTheme.set(!dark);
    assert.equal(seen.icons.length, 2, 'a window that has closed was given an icon');
    assert.equal(nativeTheme.listenerCount('updated'), 0);
  }
});

// A window that fails the read-back of its settings is destroyed, and the theme does not go on holding it.
test('an app window destroyed for its settings is no longer given an icon file', async () => {
  const { BrowserWindow, seen } = fakeWindow({ prefs: { ...WEB_PREFERENCES, sandbox: false } });
  const nativeTheme = fakeTheme(false);
  await assert.rejects(createMainWindow({ BrowserWindow, nativeTheme }, { preload: PRELOAD }), { message: 'the app window does not hold sandbox' });
  assert.equal(seen.destroyed, true);
  assert.equal(nativeTheme.listenerCount('updated'), 0);
  nativeTheme.set(true);
  assert.deepEqual(seen.icons, []);
});

test('the window prevents every navigation, opens no window, attaches no webview, and lets a frame load only the credits file', async () => {
  const { BrowserWindow, seen } = fakeWindow();
  await createMainWindow({ BrowserWindow, nativeTheme: fakeTheme() }, { preload: PRELOAD });
  for (const event of ['will-navigate', 'will-redirect']) {
    for (const url of ['file:///C:/', 'https://example.invalid/', 'app://ui/index.html', 'app://ui/other.html']) {
      let prevented = false;
      seen.handlers[event]({ preventDefault: () => (prevented = true), url }, url);
      assert.equal(prevented, true, `${event} ${url}`);
    }
  }
  assert.deepEqual(seen.opens({ url: 'app://ui/index.html' }), { action: 'deny' });
  let webview = false;
  seen.handlers['will-attach-webview']({ preventDefault: () => (webview = true) });
  assert.equal(webview, true);
  const frame = (url, isMainFrame) => {
    let prevented = false;
    seen.handlers['will-frame-navigate']({ preventDefault: () => (prevented = true), url, isMainFrame });
    return prevented;
  };
  assert.equal(frame(CREDITS_URL, false), false);
  for (const [url, main] of [
    [CREDITS_URL, true],
    ['https://example.invalid/', false],
    ['app://ui/index.html', false],
    ['file:///C:/', false],
  ]) {
    assert.equal(frame(url, main), true, `${url} ${main}`);
  }
});

test('a window whose settings do not read back as set is destroyed before it is used', async () => {
  for (const key of ['sandbox', 'contextIsolation', 'nodeIntegration', 'webSecurity']) {
    const { BrowserWindow, seen } = fakeWindow({ prefs: { ...WEB_PREFERENCES, [key]: !WEB_PREFERENCES[key] } });
    await assert.rejects(createMainWindow({ BrowserWindow, nativeTheme: fakeTheme() }, { preload: PRELOAD }), { message: `the app window does not hold ${key}` });
    assert.equal(seen.destroyed, true);
  }
});

test("only the app window's own page on app://ui/ may call the API", async () => {
  const calls = [];
  const api = { call: async (name, arg) => (calls.push([name, arg]), { ok: true, value: name }) };
  const main = { url: UI_URL, routingId: 1, processId: 4 };
  const handler = callHandler(api, () => main);
  assert.deepEqual(await handler({ senderFrame: { url: UI_URL, routingId: 1, processId: 4 } }, 'panelFacts', undefined), { ok: true, value: 'panelFacts' });
  for (const senderFrame of [
    { url: CREDITS_URL, routingId: 2, processId: 4 },
    { url: 'https://example.invalid/', routingId: 1, processId: 4 },
    { url: UI_URL, routingId: 1, processId: 5 },
    // Another frame of the same process with the app page's URL: not the top frame.
    { url: UI_URL, routingId: 2, processId: 4 },
    null,
  ]) {
    const r = await handler({ senderFrame }, 'panelFacts', undefined);
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'sender');
  }
  assert.deepEqual(await callHandler(api, () => null)({ senderFrame: main }, 'panelFacts'), { ok: false, error: { name: 'Refusal', code: 'sender', message: "Only the app's own page may call Court Bundler.", ruleId: null } });
  assert.deepEqual(calls, [['panelFacts', undefined]]);
});

test('the matter dialog chooses one folder and the files dialog PDFs, each on the app window, and a closed dialog gives null', async () => {
  const asked = [];
  let answer = { canceled: false, filePaths: ['C:\\Matters\\Matter 1'] };
  const dialog = { showOpenDialog: async (win, options) => (asked.push([win, options]), answer) };
  const win = { synthetic: 'window' };
  const d = dialogs(dialog, () => win);
  assert.equal(await d.chooseFolder(), 'C:\\Matters\\Matter 1');
  answer = { canceled: false, filePaths: ['C:\\a.pdf', 'C:\\b.pdf'] };
  assert.deepEqual(await d.chooseFiles(), ['C:\\a.pdf', 'C:\\b.pdf']);
  assert.deepEqual(asked, [
    [win, { title: 'Choose the matter folder', properties: ['openDirectory'] }],
    [win, { title: 'Choose PDFs', properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF', extensions: ['pdf'] }] }],
  ]);
  answer = { canceled: true, filePaths: [] };
  assert.equal(await d.chooseFolder(), null);
  assert.equal(await d.chooseFiles(), null);
  answer = { canceled: false, filePaths: [] };
  assert.equal(await d.chooseFolder(), null);
});

test('the preload exposes the API calls and nothing else, each a call on one channel', async () => {
  const source = fs.readFileSync(PRELOAD, 'utf8');
  const required = [...source.matchAll(/require\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]);
  assert.deepEqual(required, ['electron']);
  const exposed = [];
  const invoked = [];
  const electron = {
    contextBridge: { exposeInMainWorld: (key, value) => exposed.push([key, value]) },
    ipcRenderer: { invoke: async (...args) => (invoked.push(args), 'answer') },
  };
  vm.runInNewContext(source, { require: (name) => (name === 'electron' ? electron : assert.fail(`required ${name}`)), Object });
  assert.equal(exposed.length, 1);
  const [key, api] = exposed[0];
  assert.equal(key, 'courtBundler');
  assert.deepEqual(Object.keys(api).sort(), [...CALL_NAMES].sort());
  assert.equal(Object.isFrozen(api), true);
  for (const name of CALL_NAMES) assert.equal(await api[name]({ x: 1 }), 'answer');
  assert.deepEqual(
    invoked,
    CALL_NAMES.map((name) => [CHANNEL, name, { x: 1 }]),
  );
});

// A stand-in for Electron's module, found by require('electron') through
// NODE_PATH, which reports what the entry point did with it.
const FAKE_ELECTRON = `
const out = (s) => process.stdout.write(s + '\\n');
const fn = (name) => function original() { out('called ' + name); };
const switches = new Set();
const commandLine = { appendSwitch: (s) => { out('switch ' + s); switches.add(s); }, hasSwitch: (s) => switches.has(s) };
const paths = {};
module.exports = {
  app: { setPath: (k, v) => { paths[k] = v; out('setPath ' + k); }, getPath: (k) => paths[k], on: (n) => out('app.on ' + n), whenReady: () => new Promise(() => {}), quit: fn('quit'), setProxy: fn('app.setProxy'), configureHostResolver: fn('app.configureHostResolver'), relaunch: fn('app.relaunch'), setLoginItemSettings: fn('app.setLoginItemSettings'), setAsDefaultProtocolClient: fn('app.setAsDefaultProtocolClient'), setJumpList: fn('app.setJumpList'), setUserTasks: fn('app.setUserTasks'), commandLine },
  protocol: { registerSchemesAsPrivileged: (l) => out('scheme ' + l.map((s) => s.scheme).join()) },
  net: { request: fn('net.request'), fetch: fn('net.fetch'), resolveHost: fn('net.resolveHost'), WebSocket: fn('net.WebSocket') },
  shell: { openExternal: fn('openExternal'), openPath: fn('openPath'), showItemInFolder: fn('showItemInFolder') },
  utilityProcess: { fork: fn('utilityProcess.fork') },
  autoUpdater: { checkForUpdates: fn('checkForUpdates'), setFeedURL: fn('setFeedURL') },
};
process.on('exit', () => out('openExternal is ' + module.exports.shell.openExternal.name));
`;

function runEntry(t, code) {
  const dir = tempDir(t);
  writeFile(path.join(dir, 'electron', 'index.js'), FAKE_ELECTRON);
  return spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env: { ...process.env, NODE_PATH: dir, LOCALAPPDATA: dir } });
}

test("the entry point loads the block first, blocks Electron's own calls, turns Chromium's proxy detection off, then starts", (t) => {
  const source = fs.readFileSync(path.join(root, 'app', 'main', 'main.js'), 'utf8');
  const first = /require\(\s*'([^']+)'\s*\)/.exec(source);
  assert.equal(first[1], './net-block');
  const r = runEntry(t, `require(${JSON.stringify(path.join(root, 'app', 'main', 'main.js'))})`);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^app\.on session-created\napp\.on web-contents-created\nswitch no-proxy-server\nsetPath temp\nscheme app\nsetPath userData\n/);
  assert.match(r.stdout, /openExternal is blocked\n$/);
  assert.doesNotMatch(r.stdout, /called /);
});

test("beforeReady refuses to start when Electron's own network calls are not blocked", (t) => {
  const start = path.join(root, 'app', 'main', 'start.js');
  const r = runEntry(t, `require(${JSON.stringify(start)}).beforeReady(require('electron'))`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Electron's own network calls are not blocked \(net\.request, net\.fetch, net\.resolveHost, net\.WebSocket, shell\.openExternal, shell\.openPath, shell\.showItemInFolder, utilityProcess\.fork, autoUpdater\.setFeedURL, autoUpdater\.checkForUpdates, app\.setProxy, app\.configureHostResolver, app\.relaunch, app\.setLoginItemSettings, app\.setAsDefaultProtocolClient, app\.setJumpList, app\.setUserTasks\): pass Electron's module to blockElectron first/);
  assert.doesNotMatch(r.stdout, /scheme app/);
});

// A stand-in BrowserWindow for the shell's PDF windows, which keeps each window made and each icon a window is given
// once it is made. As Electron's: close, as Alt+F4 does, emits close before the window is gone, destroy emits no
// close, and either way the window says closed once it is gone.
function pdfStandIn() {
  const made = [];
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.icons = [];
      this.destroyed = false;
      this.webContents = { id: 100 + made.length, on: () => {}, setWindowOpenHandler: () => {}, getLastWebPreferences: () => ({ ...options.webPreferences }) };
      made.push(this);
    }

    async loadURL(url) {
      this.url = url;
    }

    setIcon(icon) {
      this.icons.push(icon);
    }

    isDestroyed() {
      return this.destroyed;
    }

    close() {
      this.emit('close');
      this.destroy();
    }

    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.emit('closed');
    }
  }
  return { made, BrowserWindow };
}

// Build issue 234, ruling 8: the PDF window the shell shows carries the icon file of the theme Electron reports, and
// when the theme changes the window on show is given the other file and a window it replaced is given nothing.
test('the PDF window the shell shows carries the icon file of the theme and follows the theme until it is replaced or closed', async () => {
  const { pdfWindows } = require('../../app/main/shell');
  const { made, BrowserWindow } = pdfStandIn();
  const nativeTheme = fakeTheme(true);
  const pdf = pdfWindows({ BrowserWindow, nativeTheme }, () => null);
  await pdf.showPdf('b1', 'Agreed Bundle v1.pdf');
  assert.deepEqual(iconProblems(made[0].options.icon, { dark: true }), []);
  assert.equal(nativeTheme.listenerCount('updated'), 1);
  await pdf.showPdf('b2', 'Disputed Bundle v1.pdf');
  assert.equal(made[0].destroyed, true);
  assert.equal(nativeTheme.listenerCount('updated'), 1);
  nativeTheme.set(false);
  assert.deepEqual(made[0].icons, []);
  assert.equal(made[1].icons.length, 1);
  assert.deepEqual(iconProblems(made[1].icons[0], { dark: false }), []);
  // A window made on the light theme is made with the light file.
  await pdf.showPdf('b3', 'Exhibits v1.pdf');
  assert.deepEqual(iconProblems(made[2].options.icon, { dark: false }), []);
  made[2].close();
  assert.equal(nativeTheme.listenerCount('updated'), 0);
  nativeTheme.set(true);
  assert.deepEqual(made.map((w) => w.icons.length), [0, 1, 0]);
});

test('the PDF window is one at a time, and when it closes the app window takes the focus back, so the keyboard goes on where it left off', async () => {
  const { pdfWindows } = require('../../app/main/shell');
  const { made, BrowserWindow } = pdfStandIn();
  let focused = 0;
  const nativeTheme = fakeTheme(true);
  // Focused counts the window's focus and its page's: both, or the page keeps
  // no focus where Windows refuses the window the focus (its foreground lock).
  const main = { focus: () => (focused += 0.5), isDestroyed: () => false, webContents: { focus: () => (focused += 0.5) } };
  const pdf = pdfWindows({ BrowserWindow, nativeTheme }, () => main);
  await pdf.showPdf('b1', 'Agreed Bundle v1.pdf');
  assert.equal(made[0].url, 'app://pdf/b1/Agreed%20Bundle%20v1.pdf');
  // Owned by the app window, which Windows makes active again when it closes.
  assert.equal(made[0].options.parent, main);
  assert.equal(pdf.viewerContents(100), true);
  assert.equal(focused, 0);
  // A second build replaces the first window, which takes no focus away.
  await pdf.showPdf('b2', 'Disputed Bundle v1.pdf');
  assert.equal(made[0].destroyed, true);
  assert.equal(focused, 0);
  assert.deepEqual([pdf.viewerContents(100), pdf.viewerContents(101)], [false, true]);
  // The person closes it: the app window is given the focus while the PDF
  // window is still there, so Windows passes the focus to no other program.
  made[1].close();
  assert.equal(focused, 1);
  assert.equal(pdf.viewerContents(101), false);
  // With the app window gone, nothing is focused.
  const gone = pdfWindows({ BrowserWindow, nativeTheme }, () => null);
  await gone.showPdf('b3', 'x.pdf');
  assert.equal('parent' in made[2].options, false);
  focused = 0;
  made[2].close();
  assert.equal(focused, 0);
  // So with the app window destroyed and still held: Electron's throws on
  // focus, and a throw from the close handler shows an error box. A PDF window
  // shown then is owned by nothing.
  const dead = { destroyed: false, isDestroyed: () => dead.destroyed, webContents: { focus: () => (focused += 0.5) } };
  dead.focus = () => {
    if (dead.destroyed) throw new TypeError('Object has been destroyed');
    focused += 0.5;
  };
  const held = pdfWindows({ BrowserWindow, nativeTheme }, () => dead);
  await held.showPdf('b4', 'y.pdf');
  assert.equal(made[3].options.parent, dead);
  dead.destroyed = true;
  made[3].close();
  assert.equal(focused, 0);
  await held.showPdf('b5', 'z.pdf');
  assert.equal('parent' in made[4].options, false);
});

test('createMainWindow tells onWindow of the window it made before it loads the page and before any handler is set', async () => {
  const order = [];
  let made = null;
  let handlers = 0;
  class BrowserWindow {
    constructor(options) {
      made = this;
      this.webContents = {
        on: () => (handlers += 1),
        setWindowOpenHandler: () => (handlers += 1),
        getLastWebPreferences: () => ({ ...options.webPreferences }),
      };
    }

    once() {}

    async loadURL(url) {
      order.push(`loadURL ${url}`);
    }
  }
  const told = [];
  await createMainWindow({ BrowserWindow, nativeTheme: fakeTheme() }, {
    preload: PRELOAD,
    onWindow: (w) => {
      order.push('onWindow');
      told.push([w, handlers]);
    },
  });
  assert.deepEqual(order, ['onWindow', `loadURL ${UI_URL}`]);
  assert.equal(told.length, 1);
  assert.equal(told[0][0], made);
  assert.equal(told[0][1], 0);
});

test('createMainWindow, given no onWindow, still makes and loads the window', async () => {
  const { BrowserWindow, seen } = fakeWindow();
  const win = await createMainWindow({ BrowserWindow, nativeTheme: fakeTheme() }, { preload: PRELOAD });
  assert.equal(seen.loaded, UI_URL);
  assert.ok(win instanceof BrowserWindow);
});

// startShell run in a child process against a stand-in Electron, since beforeReady
// refuses to start in this process (modules of app/ loaded before the block). The
// stand-in window's loadURL stays pending until the driver lets it finish, so the
// driver can make calls as the page does while the window is still loading.
const SHELL_ELECTRON = `
const noop = () => {};
const fns = (...names) => Object.fromEntries(names.map((n) => [n, noop]));
const switches = new Set();
const paths = {};
const handlers = {};
class BrowserWindow {
  constructor(options) {
    BrowserWindow.last = this;
    this.options = options;
    this.destroyed = false;
    this.loading = new Promise((resolve) => (this.finishLoad = resolve));
    this.webContents = {
      on: noop,
      setWindowOpenHandler: noop,
      getLastWebPreferences: () => ({ ...options.webPreferences, ...(process.env.CB_SCENARIO === 'unheld' ? { sandbox: false } : {}) }),
      mainFrame: { url: 'app://ui/index.html', routingId: 1, processId: 4 },
    };
  }

  loadURL() {
    return this.loading;
  }

  once() {}

  isDestroyed() {
    return this.destroyed;
  }

  destroy() {
    this.destroyed = true;
  }
}
module.exports = {
  app: { on: noop, whenReady: async () => {}, setPath: (k, v) => (paths[k] = v), getPath: (k) => paths[k], quit: noop, commandLine: { appendSwitch: (s) => switches.add(s), hasSwitch: (s) => switches.has(s) }, ...fns('setProxy', 'configureHostResolver', 'relaunch', 'setLoginItemSettings', 'setAsDefaultProtocolClient', 'setJumpList', 'setUserTasks') },
  protocol: { registerSchemesAsPrivileged: noop, handle: noop },
  net: fns('request', 'fetch', 'resolveHost', 'WebSocket'),
  shell: fns('openExternal', 'openPath', 'showItemInFolder'),
  utilityProcess: fns('fork'),
  autoUpdater: fns('setFeedURL', 'checkForUpdates'),
  session: { defaultSession: { ...fns('fetch', 'resolveHost', 'preconnect', 'downloadURL', 'createInterruptedDownload', 'setProxy', 'setSpellCheckerEnabled', 'setPermissionRequestHandler', 'setPermissionCheckHandler', 'on'), webRequest: { onBeforeRequest: noop } } },
  Menu: { setApplicationMenu: noop, getApplicationMenu: () => null },
  ipcMain: { handle: (channel, fn) => (handlers[channel] = fn) },
  dialog: {},
  nativeTheme: { shouldUseDarkColors: process.env.CB_SCENARIO === 'dark', on: noop, removeListener: noop },
  BrowserWindow,
  handlers,
};
`;

// Starts the shell, waits for the window to exist with its page still loading,
// calls the handler from the main frame, from another frame and from another URL,
// answers each as { ok, code }, then lets the page load and calls once more from
// the main frame.
const SHELL_DRIVER = `
const path = require('node:path');
const root = process.env.CB_ROOT;
const block = require(path.join(root, 'app', 'main', 'net-block'));
const electron = require('electron');
block.blockElectron(electron);
block.blockSession(electron.session.defaultSession);
electron.app.commandLine.appendSwitch('no-proxy-server');
// The 'facts' scenario puts a recorder in place of the panel's panelFacts before the
// shell takes it, so the driver can read what the shell's adapter handed the panel.
const asked = [];
if (process.env.CB_SCENARIO === 'facts') {
  const panel = require(path.join(root, 'app', 'main', 'panel'));
  panel.panelFacts = async (args) => (asked.push({ matter: args.matter, reuseHashes: args.reuseHashes }), { recorded: true });
}
const { startShell, CHANNEL } = require(path.join(root, 'app', 'main', 'shell'));
const answer = (r) => ({ ok: r.ok, code: r.ok ? null : r.error.code });
(async () => {
  let failure = null;
  const started = startShell(electron).then((r) => r, (e) => ((failure = e), null));
  const until = Date.now() + 10000;
  while (!electron.BrowserWindow.last && !failure && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
  const win = electron.BrowserWindow.last;
  const handler = electron.handlers[CHANNEL];
  if (!win || !handler) throw new Error('no window or no handler: ' + (failure && failure.message));
  const main = win.webContents.mainFrame;
  const call = async (senderFrame) => answer(await handler({ senderFrame }, 'panelFacts', undefined));
  const out = { during: {} };
  out.during.main = await call(main);
  out.during.otherFrame = await call({ ...main, routingId: 2 });
  out.during.otherUrl = await call({ ...main, url: 'https://example.invalid/' });
  win.finishLoad();
  await started;
  out.failure = failure && failure.message;
  out.destroyed = win.destroyed;
  out.icon = path.relative(root, win.options.icon).split(path.sep).join('/');
  out.after = await call(main);
  if (process.env.CB_SCENARIO === 'facts') {
    asked.length = 0;
    for (const arg of [undefined, null, {}, { reuseHashes: false }, { reuseHashes: true }]) await handler({ senderFrame: main }, 'panelFacts', arg);
    out.asked = asked.slice();
  }
  process.stdout.write(JSON.stringify(out) + '\\n');
})().catch((error) => {
  process.stderr.write(String(error && error.stack) + '\\n');
  process.exit(1);
});
`;

function driveShell(t, scenario) {
  const dir = tempDir(t);
  writeFile(path.join(dir, 'electron', 'index.js'), SHELL_ELECTRON);
  writeFile(path.join(dir, 'driver.js'), SHELL_DRIVER);
  const r = spawnSync(process.execPath, [path.join(dir, 'driver.js')], { encoding: 'utf8', env: { ...process.env, NODE_PATH: dir, LOCALAPPDATA: dir, CB_ROOT: root, CB_SCENARIO: scenario } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

test("a call from the app window's main frame on app://ui/ while the page is still loading is answered, not refused with sender", (t) => {
  const out = driveShell(t, 'held');
  assert.deepEqual(out.during.main, { ok: true, code: null });
  assert.equal(out.failure, null);
  assert.deepEqual(out.after, { ok: true, code: null });
});

test('a call while the page is still loading from another frame, or from another URL, is still refused with sender', (t) => {
  const out = driveShell(t, 'held');
  assert.deepEqual(out.during.otherFrame, { ok: false, code: 'sender' });
  assert.deepEqual(out.during.otherUrl, { ok: false, code: 'sender' });
});

// Build issue 234: the shell hands Electron's own nativeTheme to the app window, which is made with the file of its theme.
test('the shell gives the app window the icon file of the theme Electron reports', (t) => {
  assert.equal(driveShell(t, 'held').icon, 'app/main/court-bundler.ico');
  const dark = driveShell(t, 'dark');
  assert.equal(dark.failure, null);
  assert.equal(dark.icon, 'app/main/court-bundler-dark.ico');
});

test("the shell's panel adapter passes reuseHashes: true to the panel only when the page asks for it (ruling 18), never on a Refresh", (t) => {
  const out = driveShell(t, 'facts');
  // The page's Refresh asks with no argument, and the rail's open with { reuseHashes: true }.
  assert.deepEqual(out.asked.map((a) => a.reuseHashes), [false, false, false, false, true]);
});

test('a call after the window failed the settings read-back and was destroyed is refused with sender', (t) => {
  const out = driveShell(t, 'unheld');
  assert.equal(out.failure, 'the app window does not hold sandbox');
  assert.equal(out.destroyed, true);
  assert.deepEqual(out.after, { ok: false, code: 'sender' });
});
