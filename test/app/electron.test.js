'use strict';

// T5.6 in the pinned Electron, named by CB_ELECTRON, by hand on the build machine
// and only when that file matches tools/electron-pin.json. One Electron process
// starts the app as main.js does (test/app/electron-main.js), runs each step and
// reports. It is watched for free memory and stopped after 120 s. Steps (a) and
// (d) are as ruled on build issue 21 (R1 and R2). (i) and (j) are searches, in
// t5-static.test.js. The data panel's facts are read through the page's own
// preload calls, from a test matter.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { watched } = require('../../tools/lib/spike/run');
const { waitingReason } = require('../../tools/lib/spike/electron');
const { CALL_NAMES } = require('../../app/main/api');
const { UI_CSP } = require('../../app/main/protocol');
const { NODE, ELECTRON_BLOCKED, ELECTRON_ALLOWED } = require('./must-block');
const store = require('../../engine/store');
const { BANNER } = require('../../engine/time');
const { DEMO_USERS } = require('../../tools/lib/demo-reset');
const { parseNetLog, checkNetLog } = require('../../tools/lib/net-log');
const { PDFDocument, StandardFonts } = require('pdf-lib');

// A one-page synthetic PDF, for the PDF window's bundle.
async function syntheticPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  doc.addPage([595, 842]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 700, size: 18, font });
  return Buffer.from(await doc.save());
}

const ELECTRON = process.env.CB_ELECTRON;
const SKIP = process.env.CI ? 'needs Electron, which CI does not have. Run by hand on the build machine' : !ELECTRON ? 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>' : false;
const HARNESS = path.join(__dirname, 'electron-main.js');
const root = path.join(__dirname, '..', '..');

let run;
// The harness's result, from one Electron process for the whole file.
function result() {
  if (!run) {
    run = (async () => {
      assert.equal(waitingReason(ELECTRON), null, 'CB_ELECTRON must be the pinned electron.exe');
      const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cb-t56-'));
      const matter = path.join(dir, 'root', 'Matter 1');
      fs.mkdirSync(matter, { recursive: true });
      await store.writeEvent(store.eventsDir(matter), { type: 'field.set', field: 'title', value: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd' }, { pc: 'PC-A', user: 'synthetic-user' });
      for (const u of DEMO_USERS) await store.recordUser(path.dirname(matter), u, { pc: 'PC-A', user: 'synthetic-user' });
      fs.mkdirSync(path.join(matter, 'court-bundler-output'));
      fs.writeFileSync(path.join(matter, 'court-bundler-output', 'Agreed Bundle v1.pdf'), '%PDF-1.7 synthetic');
      const document = path.join(matter, 'documents', 'letter.pdf');
      fs.mkdirSync(path.dirname(document));
      fs.writeFileSync(document, await syntheticPdf());
      const local = path.join(dir, 'local');
      fs.mkdirSync(local);
      const env = { ...process.env, LOCALAPPDATA: local };
      delete env.ELECTRON_RUN_AS_NODE;
      const file = path.join(dir, 'result.json');
      const netLog = path.join(dir, 'net-log.json');
      const r = await watched(ELECTRON, [HARNESS, `--result=${file}`, `--matter=${matter}`, `--document=${document}`, `--log-net-log=${netLog}`], { label: 'T5.6 in Electron', env, timeMs: 180000 });
      assert.ok(fs.existsSync(file), `no result (exit ${r.code})\n${r.stderr.slice(-2000)}`);
      const out = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(out.error, undefined, out.error);
      return { out, dir, matter, local, netLog };
    })();
  }
  return run;
}

test.after(async () => {
  if (run) {
    const { dir } = await run.catch(() => ({}));
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T5.6 (a): every window reads back contextIsolation, sandbox, nodeIntegration false and webSecurity', { skip: SKIP }, async () => {
  const { out } = await result();
  assert.ok(out.windows.some((w) => w.url === 'app://ui/index.html'), JSON.stringify(out.windows.map((w) => w.url)));
  assert.ok(out.windows.some((w) => /^app:\/\/render\//.test(w.url)), 'no render window was read back');
  for (const w of out.windows) {
    // Electron 44.5.1 gives back no spellcheck, so the compare below needs none (ruled
    // on build issue 21, R2: it is set where the window is made, and (h) shows it is off).
    assert.equal('spellcheck' in w.prefs, false, `${w.url}: getLastWebPreferences now gives back spellcheck`);
    assert.deepEqual(w.prefs, { contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true }, w.url);
  }
});

// Electron 44.5.1 gives back no devTools from getLastWebPreferences, as with
// spellcheck, so the test checks what each window does: openDevTools, F12 and
// Ctrl+Shift+I open nothing, and each key is seen to reach the window. Each
// window is made with devTools false, which the plain tests check.
test('F8 of build issue 21: the app has no menu, neither openDevTools nor F12 nor Ctrl+Shift+I opens the developer tools of the app window or the PDF window, and neither Ctrl+R nor F5 reloads the page', { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.equal(out.menu, null);
  const none = { call: false, F12: false, 'Ctrl+Shift+I': false, reached: ['F12', 'Ctrl+Shift+I'] };
  assert.deepEqual(out.devToolsOpened, none);
  assert.deepEqual(out.pdf.devToolsOpened, none);
  // Nor does Ctrl+R or F5 reload the app's page.
  assert.equal(out.notReloaded, true);
  t.diagnostic(`devTools as read back: ${JSON.stringify([...out.windows.map((w) => w.devTools), out.pdf.devTools])}`);
});

test('T5.6 (b): the page is on app:, and a navigation to file:///C:/ and to https://example.invalid/ is prevented, the URL the same', { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.equal(new URL(out.url).protocol, 'app:');
  assert.equal(out.url, 'app://ui/index.html');
  assert.deepEqual(out.navigations, [
    { target: 'file:///C:/', url: 'app://ui/index.html', filtered: 0 },
    { target: 'https://example.invalid/', url: 'app://ui/index.html', filtered: 0 },
  ]);
  // The app's own handler prevented the remote one: will-frame-navigate comes
  // first in Electron 44, and once it is prevented will-navigate is not emitted.
  // Chromium refuses an app: page's navigation to file: before either event, so
  // only the handlers' stand-in test (shell.test.js) sees that one. The credits
  // file loads in its frame, which the same handler lets through.
  assert.deepEqual(out.willNavigate, [
    { event: 'will-frame-navigate', url: 'https://example.invalid/', main: true, prevented: true },
    { event: 'will-frame-navigate', url: 'app://ui/licences/chromium.html', main: false, prevented: false },
  ]);
  t.diagnostic(`will-navigate saw: ${JSON.stringify(out.willNavigate)}`);
});

test("T5.6 (c): the page's policy is the string of spec 4.2", { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.equal(out.fetch.seen.original, UI_CSP);
});

test('T5.6 (d): the renderer fetch fails on the policy, naming the address, and a main-started load is cancelled by the filter and logged once', { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.equal(out.fetch.failed, true);
  assert.equal(out.fetch.seen.blocked, 'https://example.invalid/');
  assert.equal(out.fetch.seen.directive, 'connect-src');
  assert.notEqual(out.hiddenLoad, 'loaded');
  assert.deepEqual(out.filtered, ['https://example.invalid/']);
});

test('T5.6 (e): in the main process, fetch, https.get and net.connect to example.invalid each throw, the block log gaining one entry each', { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.deepEqual(out.unblocked, []);
  for (const name of ['fetch', 'https.get', 'net.connect']) {
    assert.equal(out.main[name].message, `network blocked: ${name}`);
    assert.equal(out.main[name].added.length, 1, name);
    assert.match(out.main[name].added[0].target, /example\.invalid/);
  }
});

test("the widened block holds in Electron: each of Node's and Electron's own calls, aimed at loopback, throws and is logged once", { skip: SKIP }, async (t) => {
  const { out } = await result();
  const names = [...NODE.map(([n]) => n), 'electron.net.request', 'electron.net.fetch', 'electron.net.resolveHost', 'electron.net.WebSocket', 'shell.openExternal', 'shell.openPath', 'shell.showItemInFolder', 'utilityProcess.fork', 'autoUpdater.setFeedURL', 'autoUpdater.checkForUpdates', 'app.setProxy', 'app.configureHostResolver', 'app.relaunch', 'app.setLoginItemSettings', 'app.setAsDefaultProtocolClient', 'app.setJumpList', 'app.setUserTasks', 'session.fetch', 'session.resolveHost', 'session.preconnect', 'session.downloadURL', 'session.createInterruptedDownload', 'session.setProxy', 'webContents.downloadURL'];
  assert.deepEqual(out.unblocked, []);
  assert.deepEqual(Object.keys(out.widened), names);
  for (const name of names) {
    assert.equal(out.widened[name].message, `network blocked: ${name}`, name);
    assert.deepEqual(out.widened[name].added.map((e) => e.name), [name]);
  }
});

test("every function of Electron's net, app, a session, the session module, shell, utilityProcess and a web contents is blocked or left open by name, so an Electron update that adds one fails here", { skip: SKIP }, async (t) => {
  const { out } = await result();
  for (const [holder, { blocked, open }] of Object.entries(out.keys)) {
    assert.deepEqual(blocked, [...(ELECTRON_BLOCKED[holder] || [])].sort(), `${holder} blocked`);
    assert.deepEqual(
      open.filter((k) => !ELECTRON_ALLOWED[holder].includes(k)),
      [],
      `${holder}: a function neither blocked nor left open by name`,
    );
  }
  assert.deepEqual(Object.keys(out.keys).sort(), Object.keys(ELECTRON_ALLOWED).sort());
});

test('T5.6 (f) to (h) and (k): the camera is denied, window.open opens nothing, the spellchecker is off, and userData is under %LOCALAPPDATA%\\CourtBundler\\electron\\', { skip: SKIP }, async (t) => {
  const { out, local } = await result();
  assert.equal(out.camera, 'NotAllowedError');
  assert.equal(out.open, 'null');
  assert.equal(out.windowsAfterOpen, 0);
  assert.equal(out.spellChecker, false);
  assert.equal(out.localAppData, local);
  assert.equal(out.userData, path.join(local, 'CourtBundler', 'electron'));
});

test('the page sees the preload calls and nothing of Node, and an unknown call is refused', { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.deepEqual(out.page, { keys: [...CALL_NAMES].sort(), frozen: true, require: 'undefined', process: 'undefined', ipc: 'undefined' });
  assert.equal(out.unknown.error.code, 'call');
});

test("the page's own startup call is answered: its status line is not the sender refusal and the data panel's blocked count is filled before the test makes a call (build issue 125)", { skip: SKIP }, async (t) => {
  const { out } = await result();
  t.diagnostic(`startup: ${JSON.stringify(out.startup)}`);
  assert.equal(out.startup.timedOut, undefined, `the blocked count was not filled: ${JSON.stringify(out.startup)}`);
  assert.notEqual(out.startup.status, "Only the app's own page may call Court Bundler.");
  assert.match(out.startup.blocked, /^\d+ requests? blocked by the session's filter\.$/);
});

test('the data panel, through the page, shows the test matter, its files and hashes, the block counts and that the exe matches the pinned hash of Electron\'s electron.exe', { skip: SKIP }, async (t) => {
  const { out, matter, local } = await result();
  assert.equal(out.panel.ok, true, JSON.stringify(out.panel.error));
  const f = out.panel.value;
  assert.deepEqual(f.where, { matter, output: path.join(matter, 'court-bundler-output'), cache: path.join(local, 'CourtBundler', 'cache'), logs: path.join(local, 'CourtBundler', 'logs'), electron: path.join(local, 'CourtBundler', 'electron') });
  const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  assert.equal(f.files.length, 2);
  for (const x of f.files) assert.equal(x.sha256, sha(path.join(matter, ...x.file.split('/'))), x.file);
  assert.equal(f.electronCheck.result, "matches the pinned hash of Electron's electron.exe");
  assert.equal(f.electronCheck.actual, JSON.parse(fs.readFileSync(path.join(root, 'tools', 'electron-pin.json'), 'utf8')).electronExeSha256);
  assert.equal(f.versions.electron, '44.5.1');
  // The panel counts what the filter cancelled: the hidden load of (d) only, and
  // nothing the app or Chromium asked for on its own.
  assert.deepEqual(
    out.blockLog.map((e) => e.url),
    ['https://example.invalid/'],
  );
  assert.equal(f.blocked.count, 1);
  assert.deepEqual(f.blocked.requests, out.blockLog);
  // The page shows each fact: the folders, the check, the count, and an item of
  // the list per file, with its size, its time and its hash (build issue 203).
  const s = out.shown;
  assert.equal(s.status, '');
  for (const v of [matter, path.join(matter, 'court-bundler-output'), path.join(local, 'CourtBundler', 'cache'), '0.1.0', '44.5.1', "matches the pinned hash of Electron's electron.exe", f.electronCheck.actual]) assert.ok(`${s.where}\n${s.electron}`.includes(v), v);
  assert.equal(s.blocked, "1 request blocked by the session's filter.");
  assert.deepEqual(
    s.rows,
    f.files.map((x) => [x.file, `${x.size.toLocaleString('en-US')} ${x.size === 1 ? 'byte' : 'bytes'}`, x.modified, x.sha256]),
  );
});

test("the licences screen, through the page, lists the shipped packages, Electron's LICENSE and Chromium's credits, which load with no request filtered", { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.equal(out.licences.ok, true);
  assert.ok(out.licences.packages.includes('pdf-lib@1.17.1'), out.licences.packages.join());
  assert.equal(out.licences.licence, true);
  assert.equal(out.licences.credits.url, 'app://ui/licences/chromium.html');
  // The button opens the screen, which lists every package with the first one
  // opened, and the credits are offered only once Chromium's item is opened
  // (build issue 203).
  assert.equal(out.creditsBefore, true);
  assert.deepEqual(out.licencesShown, { entries: out.licences.packages.length, focused: 'licences-title', creditsOffered: false });
  // The frame is sandboxed with nothing allowed: the page cannot reach its
  // document, its origin is opaque, and no script runs in it.
  assert.deepEqual(out.credits, { loaded: true, sandbox: '', document: null, opened: 'Chromium' });
  assert.equal(out.creditsFrame.url, 'app://ui/licences/chromium.html');
  assert.equal(out.creditsFrame.origin, 'null');
  assert.equal(out.creditsFrame.script, 'not run');
  assert.equal(out.creditsFrame.read.title, 'Credits');
  assert.ok(out.creditsFrame.read.length > 100000, String(out.creditsFrame.read.length));
  assert.equal(out.creditsFiltered, 0);
});

test('the diagnostic log holds a line for each page call, and none of the matter', { skip: SKIP }, async (t) => {
  const { local, matter } = await result();
  const text = fs.readFileSync(path.join(local, 'CourtBundler', 'logs', 'diagnostic.log'), 'utf8');
  const lines = text.trim().split('\n').map((l) => JSON.parse(l));
  const calls = lines.map((l) => l.call);
  for (const c of ['panelFacts', 'licences', 'unknown', 'switchUser']) assert.ok(calls.includes(c), `${c} in ${calls.join()}`);
  // The acting user's role, and never a name or an account (ruled on build issue 22, D2).
  assert.deepEqual(lines.filter((l) => l.call === 'switchUser').map((l) => [l.ok, l.role, l.code]), [
    [true, 'staff', undefined],
    [false, 'staff', 'unknown-user'],
    [true, 'lawyer', undefined],
  ]);
  for (const s of [matter, 'Matter 1', 'Alpha', 'Agreed Bundle', 'Synthetic', 'demo-staff', 'demo-lawyer']) assert.ok(!text.includes(s), s);
});

test("the demo-mode notice of the Deadlines screen, through the page, names the acting user and role before and after each switch, as the top bar does, the top bar's list shows the acting user as its choice, and the switch takes only a user of the list (ruled on build issue 22, D2, and build issue 204, ruling 2)", { skip: SKIP }, async (t) => {
  const { out } = await result();
  const d = out.demo;
  assert.equal(d.listOn, true, `the list of users never came on: ${JSON.stringify(d.listOn)}`);
  // The notice on the open Deadlines screen and the top bar, which say the same user.
  const says = (acting) => ({ banner: BANNER, notice: acting, shown: true, acting });
  // Before a switch, the notice and the demo's staff user (ruled on build issue 22, G2).
  assert.deepEqual(d.opened, { ...says('Acting as Synthetic Staff One (staff).'), options: ['Synthetic Lawyer One (lawyer)', 'Synthetic Staff One (staff)'], chosen: ['Synthetic Staff One (staff)'], disabled: false });
  assert.deepEqual(d.staff, says('Acting as Synthetic Staff One (staff).'));
  // A user ID the page makes up is refused, and the notice still names the user.
  assert.equal(d.madeUp.error.code, 'unknown-user');
  assert.deepEqual(d.afterMadeUp, says('Acting as Synthetic Staff One (staff).'));
  assert.deepEqual(d.lawyer, says('Acting as Synthetic Lawyer One (lawyer).'));
  // A call that brings its own user is refused.
  assert.equal(d.ownUser.error.code, 'argument');
  assert.match(d.ownUser.error.message, /has a part "user"/);
});

test('the PDF window (ruled on build issue 22, D1): a bundle built from the page shows by its ID in the built-in viewer, with the settings of spec 4.2 and no preload, its page count read back', { skip: SKIP }, async (t) => {
  const { out, matter } = await result();
  const p = out.pdf;
  t.diagnostic(JSON.stringify(p));
  assert.equal(p.built.ok, true, JSON.stringify(p.built.error));
  assert.match(p.built.build, /^b[1-9][0-9]*$/);
  // The hand-made file in the output folder holds v1, so the build is v2.
  assert.equal(p.built.file, path.join(matter, 'court-bundler-output', 'Agreed Bundle v2.pdf'));
  assert.deepEqual(p.shown, { ok: true, value: { build: p.built.build, name: 'Agreed Bundle v2.pdf' } });
  assert.equal(p.url, `app://pdf/${p.built.build}/Agreed%20Bundle%20v2.pdf`);
  assert.equal(p.title, 'Agreed Bundle v2.pdf');
  assert.deepEqual(p.prefs, { contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, preload: null });
  assert.equal(p.pageCount, p.built.pageCount);
  assert.ok(p.pageCount >= 2, String(p.pageCount));
  // The viewer loaded with nothing filtered.
  assert.deepEqual(p.filteredWhileShown, []);
});

test('the PDF window refuses a navigation, a download, any other origin, and a file this run did not build, and the two origins the viewer needs only load in it', { skip: SKIP }, async (t) => {
  const { out } = await result();
  const p = out.pdf;
  t.diagnostic(`navigation: ${p.navigation}`);
  assert.equal(p.urlAfterNavigation, p.url);
  // The viewer's download button: refused, and in the block log.
  assert.equal(p.download, 'clicked');
  assert.equal(p.downloadLogged.length, 1, JSON.stringify(p.downloadLogged));
  assert.equal(p.downloadLogged[0].kind, 'download');
  // From the PDF window, every other origin is refused. Another chrome: host and
  // a remote address are filtered and logged once. Chromium itself refuses an
  // extension it does not hold, before the filter sees the request, so that one
  // is refused without a log entry, and the plain test (pdf-window.test.js) pins
  // the filter's own refusal of it.
  const EXT = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html';
  assert.deepEqual(Object.keys(p.otherOrigins), ['chrome://settings/', EXT, 'https://example.invalid/pdf']);
  for (const [url, r] of Object.entries(p.otherOrigins)) assert.notEqual(r.result, 'loaded', url);
  for (const url of ['chrome://settings/', 'https://example.invalid/pdf']) assert.deepEqual(p.otherOrigins[url].logged, [url], url);
  t.diagnostic(`${EXT}: ${p.otherOrigins[EXT].result}, logged ${JSON.stringify(p.otherOrigins[EXT].logged)}`);
  // From any other window, the viewer's origin and chrome://resources/ are too.
  for (const [url, r] of Object.entries(p.outsideThePdfWindow)) {
    assert.notEqual(r.result, 'loaded', url);
    assert.deepEqual(r.logged, [url], url);
  }
  // A build this run did not make: by ID, by address, and the file put in the
  // output folder by hand under its own name. A path outside the output folder.
  assert.equal(p.notBuilt.error.code, 'not-built');
  for (const [url, r] of Object.entries(p.served)) assert.equal(r.status, 404, `${url}: ${JSON.stringify(r)}`);
  assert.equal(p.outside, 'not-built');
});

test('the net log of the whole run holds no URL request, no name lookup and no connect to a remote host (ruled on build issue 22, D1)', { skip: SKIP }, async (t) => {
  const { netLog } = await result();
  const text = fs.existsSync(netLog) ? fs.readFileSync(netLog, 'utf8') : '';
  t.diagnostic(`net log: ${text.length} characters, starting ${JSON.stringify(text.slice(0, 80))}`);
  const { log, truncated } = parseNetLog(text);
  assert.equal(truncated, false, 'the net log was cut off');
  const check = checkNetLog(log);
  t.diagnostic(`net log: ${check.events} events`);
  assert.deepEqual(check.problems, []);
  assert.ok(check.events > 0);
});
