'use strict';

// The Electron main process of T5.6, run by electron.test.js in the pinned
// Electron, by hand on the build machine. It starts the app as app/main/main.js
// does, with the app's own window, preload and page, then runs each step of T5.6
// from the main process and only reports: what each step gave goes to --result
// as JSON. %LOCALAPPDATA% is a temporary folder the test sets, so the app's own
// folders are made there. The matter of --matter is opened as the dialog would.
//
// The PDF window's steps build a bundle of --document, a PDF in the matter.
//
//   electron.exe test/app/electron-main.js --result=<json file> --matter=<folder>
//     --document=<pdf> --log-net-log=<json file>

const block = require('../../app/main/net-block');
const electron = require('electron');

block.blockElectron(electron);
electron.app.commandLine.appendSwitch(require('../../app/main/start').NO_PROXY);

const fs = require('node:fs');
const { startShell } = require('../../app/main/shell');
const { blockLog } = require('../../app/main/session');
const { WEB_PREFERENCES } = require('../../app/main/index-renderer');
const { NODE, unblocked, ELECTRON_BLOCKED } = require('./must-block');

const { app, BrowserWindow, session } = electron;
const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').slice(name.length + 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Each step's name on stderr as it starts, so a step that hangs is named.
const mark = (step) => process.stderr.write(`T5.6 step ${step}
`);

// Every page loaded in any window, with the settings it was given back.
const loaded = [];
app.on('web-contents-created', (_event, wc) => {
  wc.on('did-finish-load', () => loaded.push({ url: wc.getURL(), type: wc.getType(), prefs: wc.getLastWebPreferences() }));
});

// What a call threw, or "returned".
async function thrown(call) {
  try {
    await call();
    return 'returned';
  } catch (error) {
    return String(error && error.message);
  }
}

// Each call's message and the block log entries it added.
async function blockedCalls(calls) {
  const out = {};
  for (const [name, call] of calls) {
    const before = block.log.length;
    out[name] = { message: await thrown(call), added: block.log.slice(before) };
  }
  return out;
}

const SHARE = '\\\\127.0.0.1\\share\\x.pdf';
const ELECTRON_CALLS = [
  ['electron.net.request', () => electron.net.request('http://127.0.0.1:9/')],
  ['electron.net.fetch', () => electron.net.fetch('http://127.0.0.1:9/')],
  ['electron.net.resolveHost', () => electron.net.resolveHost('127.0.0.1')],
  ['electron.net.WebSocket', () => new electron.net.WebSocket('ws://127.0.0.1:9/')],
  ['shell.openExternal', () => electron.shell.openExternal('http://127.0.0.1:9/')],
  ['shell.openPath', () => electron.shell.openPath(SHARE)],
  ['shell.showItemInFolder', () => electron.shell.showItemInFolder(SHARE)],
  ['utilityProcess.fork', () => electron.utilityProcess.fork(SHARE)],
  ['autoUpdater.setFeedURL', () => electron.autoUpdater.setFeedURL({ url: 'http://127.0.0.1:9/' })],
  ['autoUpdater.checkForUpdates', () => electron.autoUpdater.checkForUpdates()],
  ['app.setProxy', () => electron.app.setProxy({ pacScript: 'http://127.0.0.1:9/proxy.pac' })],
  ['app.configureHostResolver', () => electron.app.configureHostResolver({ secureDnsMode: 'secure', secureDnsServers: ['https://127.0.0.1:9/dns-query'] })],
  // Each names a program for Electron or Windows to start (ruled on build issue 22, F-C).
  // They run only once the guard finds every call blocked.
  ['app.relaunch', () => electron.app.relaunch({ execPath: SHARE })],
  ['app.setLoginItemSettings', () => electron.app.setLoginItemSettings({ openAtLogin: true, path: SHARE })],
  ['app.setAsDefaultProtocolClient', () => electron.app.setAsDefaultProtocolClient('court-bundler-test', SHARE)],
  ['app.setJumpList', () => electron.app.setJumpList([{ type: 'tasks', items: [{ type: 'task', title: 'Test', program: SHARE }] }])],
  ['app.setUserTasks', () => electron.app.setUserTasks([{ program: SHARE, arguments: '', iconPath: SHARE, iconIndex: 0, title: 'Test', description: 'Test' }])],
  ['session.fetch', () => session.defaultSession.fetch('http://127.0.0.1:9/')],
  ['session.resolveHost', () => session.defaultSession.resolveHost('127.0.0.1')],
  ['session.preconnect', () => session.defaultSession.preconnect({ url: 'http://127.0.0.1:9/' })],
  ['session.downloadURL', () => session.defaultSession.downloadURL('http://127.0.0.1:9/')],
  ['session.createInterruptedDownload', () => session.defaultSession.createInterruptedDownload({ path: SHARE, urlChain: ['http://127.0.0.1:9/'], offset: 0, length: 1, startTime: 0 })],
  ['session.setProxy', () => session.defaultSession.setProxy({ pacScript: 'http://127.0.0.1:9/proxy.pac' })],
  ['webContents.downloadURL', () => BrowserWindow.getAllWindows()[0].webContents.downloadURL('http://127.0.0.1:9/')],
];

// Every function-valued key of an object, own or inherited, but EventEmitter's
// and Object's, as { blocked, open }.
function functionKeys(o) {
  const stop = new Set([Object.prototype, require('node:events').prototype]);
  const keys = new Set();
  for (let p = o; p && !stop.has(p); p = Object.getPrototypeOf(p)) {
    for (const k of Object.getOwnPropertyNames(p)) if (k !== 'constructor') keys.add(k);
  }
  const fns = [...keys].filter((k) => typeof o[k] === 'function').sort();
  return { blocked: fns.filter((k) => o[k].name === 'blocked'), open: fns.filter((k) => o[k].name !== 'blocked') };
}

// The title and the length of the text of the frame at url, read through the
// DevTools protocol, since no script runs in a sandboxed frame. Such a frame has
// its own process, and so its own target, which auto-attach names.
async function readFrame(wc, url) {
  const targets = [];
  wc.debugger.on('message', (_e, method, params) => method === 'Target.attachedToTarget' && targets.push(params));
  wc.debugger.attach('1.3');
  try {
    await wc.debugger.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    await sleep(500);
    const target = targets.find((t) => t.targetInfo.url === url);
    if (!target) return { targets: targets.map((t) => t.targetInfo) };
    const { root } = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1 }, target.sessionId);
    const nodes = (n) => [n, ...(n.children || []).flatMap(nodes), ...(n.contentDocument ? nodes(n.contentDocument) : [])];
    const text = (list) => list.filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('');
    const all = nodes(root);
    const title = all.find((n) => n.nodeName === 'TITLE');
    return { title: title ? text(nodes(title)) : null, length: text(all).length };
  } finally {
    wc.debugger.detach();
  }
}

async function steps({ win, api, renderer }) {
  const wc = win.webContents;
  const js = (source) => wc.executeJavaScript(source, true);
  const out = {};
  // Build issue 125: what the page shows of its own startup call, read before this harness
  // makes any call of its own. The data panel's blocked count is filled only by
  // an answered panelFacts, and the status line holds the refusal if it was
  // refused.
  mark('startup');
  out.startup = await js(`new Promise((done) => {
    const read = () => ({ status: document.getElementById('status').textContent, blocked: document.getElementById('blocked-count').textContent });
    const t = setInterval(() => { if (read().blocked) { clearInterval(t); done(read()); } }, 100);
    setTimeout(() => { clearInterval(t); done({ ...read(), timedOut: true }); }, 20000);
  })`);
  api.state.matter = arg('matter');

  mark("a");
  // (a) a render window too, so every kind of window is read back.
  await renderer.render({ kind: 'index', html: '<!doctype html><html><head><title>t</title></head><body><p>1</p></body></html>' });
  out.windows = loaded.map(({ url, type, prefs }) => ({ url, type, prefs: { contextIsolation: prefs.contextIsolation, sandbox: prefs.sandbox, nodeIntegration: prefs.nodeIntegration, webSecurity: prefs.webSecurity, spellcheck: prefs.spellcheck }, devTools: prefs.devTools }));

  mark('devtools');
  // F8 of build issue 21: the app's menu as read back, and the developer tools of the app
  // window asked for by openDevTools and by the keys F12 and Ctrl+Shift+I. The
  // PDF window's are asked for the same way in pdfSteps.
  out.menu = electron.Menu.getApplicationMenu() === null ? null : 'set';
  out.devToolsOpened = await devToolsAsked(wc);
  // Nor does Ctrl+R or F5 reload the page, so a mark set in it stays.
  await wc.executeJavaScript('window.notReloaded = true');
  for (const [keyCode, modifiers] of [['R', ['control']], ['F5', []]]) {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  }
  await sleep(1000);
  out.notReloaded = await wc.executeJavaScript('window.notReloaded === true');

  mark("b");
  // (b) the scheme, and two navigations from the page.
  out.url = wc.getURL();
  // Whether will-navigate saw each one, and the app's handler prevented it.
  out.willNavigate = [];
  wc.on('will-navigate', (event) => out.willNavigate.push({ event: 'will-navigate', url: event.url, prevented: event.defaultPrevented }));
  wc.on('will-frame-navigate', (event) => out.willNavigate.push({ event: 'will-frame-navigate', url: event.url, main: event.isMainFrame, prevented: event.defaultPrevented }));
  out.navigations = [];
  for (const target of ['file:///C:/', 'https://example.invalid/']) {
    const before = blockLog.length;
    await js(`location.href = ${JSON.stringify(target)}; 'set'`).catch((e) => String(e));
    await sleep(1500);
    out.navigations.push({ target, url: wc.getURL(), filtered: blockLog.length - before });
  }

  mark("c");
  // (c) and (d): the renderer's fetch, refused by the page's policy, whose
  // violation event names the policy and the address.
  out.fetch = await js(`new Promise((done) => {
    let seen = null;
    document.addEventListener('securitypolicyviolation', (e) => { seen = { original: e.originalPolicy, blocked: e.blockedURI, directive: e.effectiveDirective }; });
    fetch('https://example.invalid/').then(() => done({ failed: false, seen }), (e) => setTimeout(() => done({ failed: true, error: String(e), seen }), 300));
  })`);
  mark("d");
  // (d) a load the main process starts in a hidden window, which the filter cancels.
  const before = blockLog.length;
  const hidden = new BrowserWindow({ show: false, webPreferences: { ...WEB_PREFERENCES } });
  out.hiddenLoad = await hidden.loadURL('https://example.invalid/').then(
    () => 'loaded',
    (e) => e.code || String(e),
  );
  hidden.destroy();
  out.filtered = blockLog.slice(before).map((e) => e.url);

  mark("e");
  // (e) the main process's own calls, behind the guard's own list, then every
  // widened function aimed at loopback.
  const s = session.defaultSession;
  const holders = { net: electron.net, shell: electron.shell, utilityProcess: electron.utilityProcess, app, session: s, webContents: wc };
  const guardOpen = Object.entries(ELECTRON_BLOCKED).flatMap(([h, fns]) => fns.filter((f) => typeof holders[h][f] !== 'function' || holders[h][f].name !== 'blocked').map((f) => `${h}.${f}`));
  // Every web contents made so far, the render window's among them.
  const contentsOpen = electron.webContents.getAllWebContents().filter((c) => ELECTRON_BLOCKED.webContents.some((f) => c[f].name !== 'blocked')).map((c) => `webContents of ${c.getURL()}`);
  out.unblocked = [...unblocked(NODE), ...block.electronUnblocked(electron), ...guardOpen, ...contentsOpen];
  // Every function of each holder, the session module too, blocked or open.
  out.keys = Object.fromEntries(Object.entries({ ...holders, sessionModule: session }).map(([h, o]) => [h, functionKeys(o)]));
  if (out.unblocked.length === 0) {
    out.main = await blockedCalls([
      ['fetch', () => fetch('https://example.invalid/')],
      ['https.get', () => require('node:https').get('https://example.invalid/')],
      ['net.connect', () => require('node:net').connect(443, 'example.invalid')],
    ]);
    out.widened = await blockedCalls([...NODE.map(([name, , call]) => [name, call]), ...ELECTRON_CALLS]);
  }

  mark("f");
  // (f) a camera request, (g) window.open, (h) the spellchecker, (k) userData.
  out.camera = await js("navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'granted', (e) => e.name)");
  const windows = BrowserWindow.getAllWindows().length;
  out.open = await js("String(window.open('app://ui/index.html'))");
  await sleep(500);
  out.windowsAfterOpen = BrowserWindow.getAllWindows().length - windows;
  out.spellChecker = s.isSpellCheckerEnabled();
  out.userData = app.getPath('userData');
  out.localAppData = process.env.LOCALAPPDATA;

  mark("page");
  // The preload's calls as the page sees them, and the panel and licences through them.
  out.page = await js("({ keys: Object.keys(window.courtBundler).sort(), frozen: Object.isFrozen(window.courtBundler), require: typeof require, process: typeof process, ipc: typeof window.ipcRenderer })");
  out.panel = await js('window.courtBundler.panelFacts()');
  // The panel as the page shows it, after a person opens it from the rail (the
  // app opens on the Matter screen, build issue 201) and presses Refresh.
  out.shown = await js(`new Promise((done) => {
    document.getElementById('show-panel').click();
    document.getElementById('files').textContent = '';
    document.getElementById('refresh').click();
    const t = setInterval(() => {
      const rows = [...document.querySelectorAll('#files button.pick')].map((b) => [...b.children].map((part) => part.textContent));
      if (!rows.length) return;
      clearInterval(t);
      const text = (id) => document.getElementById(id).innerText;
      done({ rows, where: text('where'), electron: text('electron'), blocked: text('blocked-count'), status: text('status') });
    }, 100);
    setTimeout(() => done({ rows: [] }), 20000);
  })`);
  out.licences = await js('window.courtBundler.licences().then((r) => ({ ok: r.ok, packages: r.value.packages.map((p) => p.name + "@" + p.version), licence: Boolean(r.value.electron.licence), credits: r.value.electron.credits }))');
  mark("credits");
  const beforeCredits = blockLog.length;
  // The licences screen as a person opens it, then the credits from its button.
  out.creditsBefore = await js("document.getElementById('show-credits').disabled");
  out.licencesShown = await js(`new Promise((done) => {
    document.getElementById('show-licences').click();
    const t = setInterval(() => { const n = document.getElementById('packages').children.length; if (n) { clearInterval(t); done({ entries: n, focused: document.activeElement.id, creditsOffered: !document.getElementById('licences-credits').hidden }); } }, 100);
    setTimeout(() => done({ entries: 0 }), 20000);
  })`);
  // The credits are offered in the detail of the list's last item, Chromium
  // (build issue 203), so that item is opened first. The frame is sandboxed, so the page
  // cannot reach its document, and the main process reads it through the frame
  // itself.
  out.credits = await js(`new Promise((done) => {
    const f = document.getElementById('credits');
    f.addEventListener('load', () => done({ loaded: true, sandbox: f.getAttribute('sandbox'), document: f.contentDocument === null ? null : 'reachable', opened: document.getElementById('licences-name').textContent }));
    setTimeout(() => done({ timedOut: true, src: f.src, hidden: f.hidden, disabled: document.getElementById('show-credits').disabled }), 30000);
    [...document.querySelectorAll('#runtime button.pick')].at(-1).click();
    document.getElementById('show-credits').click();
  })`);
  const creditsFrame = wc.mainFrame.framesInSubtree.find((f) => f !== wc.mainFrame);
  out.creditsFrame = creditsFrame ? { url: creditsFrame.url, origin: creditsFrame.origin } : null;
  if (creditsFrame) {
    // No script runs in the frame, not even one the main process sends. Electron
    // 44 either refuses it or gives back no value.
    out.creditsFrame.script = await creditsFrame.executeJavaScript('1 + 1').then(
      (v) => (v === 2 ? 'ran' : 'not run'),
      () => 'not run',
    );
    out.creditsFrame.read = await readFrame(wc, creditsFrame.url);
  }
  out.creditsFiltered = blockLog.length - beforeCredits;
  out.unknown = await api.call('deleteMatter', {});

  mark('demo');
  // The demo-mode notice of the Deadlines screen (build issue 204) and the top bar's switch
  // of the acting user, as a person uses them: the matter opened from its
  // button (the dialog answering with the test matter), the Deadlines screen
  // opened from the rail, then a user chosen in the list and the switch pressed.
  api.state.dialog = { chooseFolder: async () => arg('matter'), chooseFiles: async () => [] };
  // The notice's words, who it says acts, whether the page drew it, and who the
  // top bar says acts.
  const banner = `({ banner: document.getElementById('demo-banner').textContent, notice: document.getElementById('demo-acting').textContent, shown: document.getElementById('demo').getClientRects().length > 0, acting: document.getElementById('acting').textContent })`;
  const until = (test, then) => js(`new Promise((done) => {
    const t = setInterval(() => { if (${test}) { clearInterval(t); done(${then}); } }, 100);
    setTimeout(() => { clearInterval(t); done({ timedOut: true, last: ${then} }); }, 20000);
  })`);
  out.demo = {};
  // The button is on the Matter screen (build issue 201), which the licences screen above took the place of.
  await js("document.getElementById('show-matter').click(); document.getElementById('choose-matter').click(); 'clicked'");
  // The list of users is on once the matter's users and its lock are read. It
  // holds an option at all times (build issue 204, ruling 2), so its length does not say so.
  out.demo.listOn = await until("!document.getElementById('acting-user').disabled", 'true');
  await js("document.getElementById('show-deadlines').click(); 'clicked'");
  out.demo.opened = await until(
    "document.getElementById('deadlines').getAttribute('aria-busy') === 'false'",
    `({ ...${banner}, options: [...document.getElementById('acting-user').options].map((o) => o.textContent), chosen: [...document.getElementById('acting-user').selectedOptions].map((o) => o.textContent), disabled: document.getElementById('switch-user').disabled })`,
  );
  const choose = (id) => js(`document.getElementById('acting-user').value = ${JSON.stringify(id)}; document.getElementById('switch-user').click(); 'clicked'`);
  await choose('demo-staff');
  out.demo.staff = await until("document.getElementById('acting').textContent.includes('Staff')", banner);
  out.demo.madeUp = await js("window.courtBundler.switchUser({ id: 'demo-admin' })");
  out.demo.afterMadeUp = await js(banner);
  await choose('demo-lawyer');
  out.demo.lawyer = await until("document.getElementById('acting').textContent.includes('Lawyer')", banner);
  out.demo.ownUser = await js("window.courtBundler.recordProposal({ input: { trigger: 'period', from: '2026-12-10', days: 3 }, user: 'demo-staff' })");

  // The block log as the data panel's steps left it, before the PDF window's.
  out.blockLog = blockLog.slice();
  out.pdf = await pdfSteps({ js, api });
  out.netLog = block.log;
  return out;
}

// F8 of build issue 21: whether a window's developer tools are open after openDevTools,
// then after each of the keys F12 and Ctrl+Shift+I, and the keys the window's
// contents took, so a key that never reached it cannot read as one that opened
// nothing.
async function devToolsAsked(wc) {
  const reached = [];
  const took = (e, input) => {
    if (input.type === 'keyDown') reached.push([input.control && 'Ctrl', input.shift && 'Shift', input.key.length === 1 ? input.key.toUpperCase() : input.key].filter(Boolean).join('+'));
  };
  wc.on('before-input-event', took);
  wc.openDevTools({ mode: 'detach' });
  await sleep(500);
  const opened = { call: wc.isDevToolsOpened() };
  for (const [name, keyCode, modifiers] of [['F12', 'F12', []], ['Ctrl+Shift+I', 'I', ['control', 'shift']]]) {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(500);
    opened[name] = wc.isDevToolsOpened();
  }
  wc.off('before-input-event', took);
  return { ...opened, reached };
}

// The PDF window (ruled on build issue 22, D1): a bundle built from the page, shown by its
// ID, read back, and then each thing it must refuse.
async function pdfSteps({ js, api }) {
  mark('pdf');
  const pdf = {};
  const before = blockLog.length;
  const input = {
    bundle: 'agreed',
    settings: { cover: false },
    bundleDate: '2026-09-01',
    scope: 'Agreed as to authenticity only (synthetic)',
    documents: [{ file: arg('document'), description: 'Letter from Alpha Synthetic Pte Ltd dated 2 March 2026', date: '2026-03-02', originalCopy: 'Copy' }],
  };
  const built = await js(`window.courtBundler.buildBundle(${JSON.stringify(input)})`);
  pdf.built = { ok: built.ok, error: built.error, build: built.ok ? built.value.build : null, pageCount: built.ok ? built.value.pageCount : null, file: built.ok ? built.value.files.pdf : null };
  if (!built.ok) return pdf;
  pdf.shown = await js(`window.courtBundler.showBuild({ build: ${JSON.stringify(pdf.built.build)} })`);
  const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('app://pdf/'));
  if (!win) return pdf;
  const wc = win.webContents;
  pdf.url = wc.getURL();
  pdf.title = win.getTitle();
  const p = wc.getLastWebPreferences();
  pdf.prefs = { contextIsolation: p.contextIsolation, sandbox: p.sandbox, nodeIntegration: p.nodeIntegration, webSecurity: p.webSecurity, preload: p.preload || null };
  pdf.devTools = p.devTools;
  pdf.devToolsOpened = await devToolsAsked(wc);
  // The viewer renders: its page count, read back from its toolbar.
  const viewerFrame = () => wc.mainFrame.framesInSubtree.find((f) => f.origin === 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai');
  const toolbar = "document.querySelector('pdf-viewer').shadowRoot.querySelector('viewer-toolbar').shadowRoot";
  for (let i = 0; i < 100 && !pdf.pageCount; i += 1) {
    const f = viewerFrame();
    if (f) {
      pdf.pageCountRead = await f.executeJavaScript(`(() => { try { return ${toolbar}.querySelector('viewer-page-selector').shadowRoot.querySelector('#pagelength').textContent; } catch (e) { return 'error ' + e.message; } })()`).catch((e) => `not run: ${e.message}`);
      const n = parseInt(String(pdf.pageCountRead).split('/').join('').trim(), 10);
      if (n > 0) pdf.pageCount = n;
    }
    if (!pdf.pageCount) await sleep(200);
  }
  pdf.filteredWhileShown = blockLog.slice(before).map((e) => e.url);
  pdf.frames = wc.mainFrame.framesInSubtree.map((f) => `${f.origin} ${f.url}`);
  // A navigation from the window's page is refused, and its URL stays.
  pdf.navigation = await wc.executeJavaScript("location.href = 'https://example.invalid/'; 'set'").catch((e) => `not run: ${e.message}`);
  await sleep(1500);
  pdf.urlAfterNavigation = wc.getURL();
  // The viewer's download button: the download is refused and logged.
  const beforeDownload = blockLog.length;
  const beforeMain = block.log.length;
  pdf.download = await viewerFrame().executeJavaScript(`(() => { const b = ${toolbar}.querySelector('viewer-download-controls').shadowRoot.querySelector('#save'); if (!b) return 'no button'; b.click(); return 'clicked'; })()`, true).catch((e) => `not run: ${e.message}`);
  await sleep(3000);
  pdf.downloadLogged = blockLog.slice(beforeDownload);
  pdf.downloadMainBlocked = block.log.slice(beforeMain);
  // Requests from the PDF window to any other origin are filtered, and the two
  // it may load are filtered for any other window.
  const loads = {};
  for (const url of ['chrome://settings/', 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html', 'https://example.invalid/pdf']) {
    const n = blockLog.length;
    loads[url] = { result: await wc.loadURL(url).then(() => 'loaded', (e) => e.code || String(e)), logged: blockLog.slice(n).map((e) => e.url) };
  }
  pdf.otherOrigins = loads;
  const other = new BrowserWindow({ show: false, webPreferences: { ...WEB_PREFERENCES } });
  const elsewhere = {};
  for (const url of ['chrome://resources/js/assert.js', 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html']) {
    const n = blockLog.length;
    elsewhere[url] = { result: await other.loadURL(url).then(() => 'loaded', (e) => e.code || String(e)), logged: blockLog.slice(n).map((e) => e.url) };
  }
  other.destroy();
  pdf.outsideThePdfWindow = elsewhere;
  // A build this run did not make, by an ID and by an address, and a file the
  // test put in the output folder by hand.
  pdf.notBuilt = await js("window.courtBundler.showBuild({ build: 'b999' })");
  // Each address is loaded in a hidden window, since the page's policy lets it
  // fetch nothing.
  const probe = new BrowserWindow({ show: false, webPreferences: { ...WEB_PREFERENCES } });
  pdf.served = {};
  for (const url of ['app://pdf/b999/x.pdf', `app://pdf/${pdf.built.build}/Agreed%20Bundle%20v1.pdf`, 'app://pdf/Agreed%20Bundle%20v1.pdf']) {
    let status = null;
    probe.webContents.once('did-navigate', (_e, _url, code) => (status = code));
    pdf.served[url] = { result: await probe.loadURL(url).then(() => 'loaded', (e) => e.code || String(e)), status };
  }
  probe.destroy();
  // A path outside the matter's output folder is refused by the registry.
  pdf.outside = (() => {
    try {
      api.state.built.add(arg('document'), api.state.matter);
      return 'taken';
    } catch (error) {
      return error.code;
    }
  })();
  win.destroy();
  return pdf;
}

mark('start');
startShell(electron)
  .then(steps)
  .then(
    (out) => out,
    (error) => ({ error: String(error && error.stack) }),
  )
  .then((out) => {
    fs.writeFileSync(arg('result'), JSON.stringify(out));
    // quit, not exit, so Chromium writes the net log out as it closes.
    app.quit();
  });

process.on('uncaughtException', (error) => {
  fs.writeFileSync(arg('result'), JSON.stringify({ error: String(error && error.stack) }));
  app.exit(1);
});
