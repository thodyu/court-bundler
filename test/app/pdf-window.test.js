'use strict';

// The PDF window of moment 1 (ruled on build issue 22, D1), in plain Node with stand-ins for
// Electron's objects: a file Court Bundler built in this run, from the matter's
// output folder, is given an ID, served read-only on app://pdf/ by that ID, and
// shown in a second window with the settings of spec 4.2 and no preload. A file
// it did not build, one that changed since, and one outside the output folder are
// refused. The real run is electron.test.js, by hand.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createBuilt, createPdfWindow, pdfUrl, PDF_CSP } = require('../../app/main/pdf-window');
const { respond } = require('../../app/main/protocol');
const { createApi } = require('../../app/main/api');
const { WEB_PREFERENCES } = require('../../app/main/index-renderer');
const { isAllowedUrl, lockDown, blockLog } = require('../../app/main/session');
const { tempDir, writeFile } = require('../tools/helpers');
const { iconProblems, fakeTheme } = require('./window-icon');

const PDF = '%PDF-1.7 synthetic built file';

// A matter with its output folder, a built PDF in it, and files elsewhere.
function setUp(t) {
  const dir = tempDir(t);
  const matter = path.join(dir, 'root', 'Matter 1');
  const output = path.join(matter, 'court-bundler-output');
  const built = path.join(output, 'Agreed Bundle v1.pdf');
  writeFile(built, PDF);
  return { dir, matter, output, built };
}

// A junction, or the test is skipped where none can be made.
function junction(t, target, link) {
  try {
    fs.symlinkSync(target, link, 'junction');
    return true;
  } catch (error) {
    t.skip(`cannot make a junction here: ${error.code}`);
    return false;
  }
}

test('a PDF built in the matter\'s output folder is given an ID, and its bytes are served by that ID and its name only', (t) => {
  const { matter, built } = setUp(t);
  const reg = createBuilt();
  const id = reg.add(built, matter);
  assert.match(id, /^b[1-9][0-9]*$/);
  assert.deepEqual(reg.entry(id), { name: 'Agreed Bundle v1.pdf' });
  assert.equal(String(reg.bytes(id, 'Agreed Bundle v1.pdf')), PDF);
  // Another name, another ID, or a name with a path is not that file.
  assert.equal(reg.bytes(id, 'Disputed Bundle v1.pdf'), null);
  assert.equal(reg.bytes(id, '..\\Agreed Bundle v1.pdf'), null);
  assert.equal(reg.bytes('b999', 'Agreed Bundle v1.pdf'), null);
  assert.equal(reg.entry('b999'), null);
  for (const key of ['__proto__', 'constructor', 'toString']) assert.equal(reg.entry(key), null, key);
  // Each build has its own ID.
  assert.notEqual(reg.add(built, matter), id);
});

test('a file outside the matter\'s output folder, or not a PDF, is refused and given no ID', (t) => {
  const { dir, matter, output } = setUp(t);
  const reg = createBuilt();
  const outside = path.join(dir, 'outside.pdf');
  writeFile(outside, PDF);
  const inMatter = path.join(matter, 'letter.pdf');
  writeFile(inMatter, PDF);
  const notPdf = path.join(output, 'Agreed Bundle v1.pdf.build.json');
  writeFile(notPdf, '{}');
  // A folder whose name ends in .pdf is not a file (review of build issue 22, thin test).
  const folder = path.join(output, 'Folder v1.pdf');
  fs.mkdirSync(folder);
  for (const file of [outside, inMatter, notPdf, output, folder, path.join(output, 'missing.pdf'), path.join(output, '..', 'letter.pdf')]) {
    assert.throws(() => reg.add(file, matter), (e) => e.code === 'not-built' && /not a PDF Court Bundler wrote in the matter's output folder/.test(e.message), file);
  }
});

test('a file in the output folder whose real place, through a junction, is outside it is refused', (t) => {
  const { dir, matter, output } = setUp(t);
  const elsewhere = path.join(dir, 'elsewhere');
  writeFile(path.join(elsewhere, 'Agreed Bundle v2.pdf'), PDF);
  if (!junction(t, elsewhere, path.join(output, 'linked'))) return;
  const reg = createBuilt();
  assert.throws(() => reg.add(path.join(output, 'linked', 'Agreed Bundle v2.pdf'), matter), { code: 'not-built' });
});

test('a built file that changed since it was built, or was swapped for a link outside, is no longer served', (t) => {
  const { dir, matter, output, built } = setUp(t);
  const reg = createBuilt();
  const id = reg.add(built, matter);
  fs.writeFileSync(built, `${PDF} changed`);
  assert.equal(reg.bytes(id, 'Agreed Bundle v1.pdf'), null);
  fs.writeFileSync(built, PDF);
  assert.equal(String(reg.bytes(id, 'Agreed Bundle v1.pdf')), PDF);
  // The folder swapped for a junction to a copy outside, the same bytes.
  const elsewhere = path.join(dir, 'elsewhere');
  writeFile(path.join(elsewhere, 'Agreed Bundle v1.pdf'), PDF);
  fs.renameSync(output, path.join(matter, 'old-output'));
  if (!junction(t, elsewhere, output)) return;
  assert.equal(reg.bytes(id, 'Agreed Bundle v1.pdf'), null);
});

test('clear forgets every build, so a build of the matter before is not served', (t) => {
  const { matter, built } = setUp(t);
  const reg = createBuilt();
  const id = reg.add(built, matter);
  reg.clear();
  assert.equal(reg.entry(id), null);
  assert.equal(reg.bytes(id, 'Agreed Bundle v1.pdf'), null);
});

test('app://pdf/ serves a build read-only as a PDF under a policy that loads nothing, and refuses anything else', (t) => {
  const { matter, built } = setUp(t);
  const reg = createBuilt();
  const id = reg.add(built, matter);
  const ui = { files: new Map(), credits: null, built: reg };
  const url = pdfUrl(id, 'Agreed Bundle v1.pdf');
  assert.equal(url, `app://pdf/${id}/Agreed%20Bundle%20v1.pdf`);
  const r = respond(new Map(), url, ui);
  assert.equal(r.status, 200);
  assert.equal(String(r.body), PDF);
  assert.equal(r.headers['content-type'], 'application/pdf');
  assert.equal(r.headers['content-security-policy'], PDF_CSP);
  assert.equal(PDF_CSP, "default-src 'none'");
  for (const u of [
    'app://pdf/b999/Agreed%20Bundle%20v1.pdf',
    `app://pdf/${id}/Disputed%20Bundle%20v1.pdf`,
    `app://pdf/${id}/`,
    `app://pdf/${id}`,
    'app://pdf/',
    `app://pdf/${id}/Agreed%20Bundle%20v1.pdf/x`,
    `app://pdf/${id}/%E0%A4%A`,
    'app://pdf/Agreed%20Bundle%20v1.pdf',
    `app://pdf/${id}/..%5CAgreed%20Bundle%20v1.pdf`,
    `app://ui/${id}/Agreed%20Bundle%20v1.pdf`,
  ]) {
    assert.equal(respond(new Map(), u, ui).status, 404, u);
  }
  // Without the registry, nothing is served on app://pdf/.
  assert.equal(respond(new Map(), url, { files: new Map(), credits: null }).status, 404);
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

// Build issue 206, ruling 9: the PDF window has a title bar of its own, so it carries the app's icon too. Build issue 234,
// ruling 8: it is the file of the theme, and the window is given the other file when the theme changes, while it is open.
test('the PDF window is given the icon file of the theme with each of its frames and the other file when the theme changes until it closes', async () => {
  for (const dark of [false, true]) {
    const { BrowserWindow, seen } = fakeWindow();
    const nativeTheme = fakeTheme(dark);
    const win = await createPdfWindow({ BrowserWindow, nativeTheme }, { url: pdfUrl('b1', 'Agreed Bundle v1.pdf'), title: 'Agreed Bundle v1.pdf' });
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
test('a PDF window destroyed for its settings is no longer given an icon file', async () => {
  const { BrowserWindow, seen } = fakeWindow({ prefs: { ...WEB_PREFERENCES, sandbox: false } });
  const nativeTheme = fakeTheme(false);
  await assert.rejects(createPdfWindow({ BrowserWindow, nativeTheme }, { url: pdfUrl('b1', 'x.pdf'), title: 'x.pdf' }), { message: 'the PDF window does not hold sandbox' });
  assert.equal(seen.destroyed, true);
  assert.equal(nativeTheme.listenerCount('updated'), 0);
  nativeTheme.set(true);
  assert.deepEqual(seen.icons, []);
});

test("the PDF window has the settings of spec 4.2 and no preload, loads the build, and prevents every navigation, window and webview but a viewer frame's load of its own stream", async () => {
  const { BrowserWindow, seen } = fakeWindow();
  const url = pdfUrl('b1', 'Agreed Bundle v1.pdf');
  await createPdfWindow({ BrowserWindow, nativeTheme: fakeTheme() }, { url, title: 'Agreed Bundle v1.pdf' });
  assert.deepEqual(seen.options.webPreferences, { ...WEB_PREFERENCES });
  assert.equal('preload' in seen.options.webPreferences, false);
  assert.equal(seen.options.webPreferences.devTools, false);
  assert.equal(seen.options.title, 'Agreed Bundle v1.pdf');
  assert.equal(seen.loaded, url);
  // A frame of the viewer may load the file's stream from the viewer's own
  // origin, and no frame anything else, nor the page itself.
  const STREAM = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/6b4c6c61-9099-47d3-a27d-184ff070a725';
  const frame = (target, isMainFrame) => {
    let prevented = false;
    seen.handlers['will-frame-navigate']({ preventDefault: () => (prevented = true), url: target, isMainFrame });
    return prevented;
  };
  assert.equal(frame(STREAM, false), false);
  for (const [target, isMainFrame] of [
    [STREAM, true],
    [url, false],
    ['chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/x', false],
    ['chrome://resources/js/assert.js', false],
    ['https://mhjfbmdgcfjbbpaeojofohoefgiehjai/x', false],
    ['not a url', false],
  ]) {
    assert.equal(frame(target, isMainFrame), true, `${target} ${isMainFrame}`);
  }
  for (const event of ['will-navigate', 'will-redirect']) {
    for (const [target, isMainFrame] of [
      ['file:///C:/', true],
      ['https://example.invalid/', true],
      ['app://ui/index.html', false],
      [url, true],
      [STREAM, false],
    ]) {
      let prevented = false;
      seen.handlers[event]({ preventDefault: () => (prevented = true), url: target, isMainFrame }, target);
      assert.equal(prevented, true, `${event} ${target}`);
    }
  }
  assert.deepEqual(seen.opens({ url }), { action: 'deny' });
  let webview = false;
  seen.handlers['will-attach-webview']({ preventDefault: () => (webview = true) });
  assert.equal(webview, true);
});

test('a PDF window whose settings do not read back as set is destroyed', async () => {
  for (const key of ['sandbox', 'contextIsolation', 'nodeIntegration', 'webSecurity']) {
    const { BrowserWindow, seen } = fakeWindow({ prefs: { ...WEB_PREFERENCES, [key]: !WEB_PREFERENCES[key] } });
    await assert.rejects(createPdfWindow({ BrowserWindow, nativeTheme: fakeTheme() }, { url: pdfUrl('b1', 'x.pdf'), title: 'x.pdf' }), { message: `the PDF window does not hold ${key}` });
    assert.equal(seen.destroyed, true);
  }
});

test("the filter lets the viewer's own origin and chrome://resources/ through only for the PDF window, and refuses any other chrome: host or extension (ruled on build issue 22, D1)", () => {
  const VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html';
  const RESOURCES = 'chrome://resources/js/assert.js';
  for (const url of [VIEWER, 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/main.js', RESOURCES, 'chrome://resources/lit/v3_0/lit.rollup.js', 'app://pdf/b1/x.pdf']) {
    assert.equal(isAllowedUrl(url, { viewer: true }), true, url);
  }
  // Each value that fails the list: another extension, another chrome: host, a
  // look-alike host or scheme, and the two allowed outside the PDF window.
  for (const url of [
    'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html',
    'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjaj/index.html',
    'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai.example.invalid/index.html',
    'chrome://settings/',
    'chrome://credits/credits.css',
    'chrome://resources.example.invalid/x.js',
    'chrome-untrusted://resources/x.js',
    'https://resources/x.js',
    'https://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html',
    'file:///C:/x.pdf',
  ]) {
    assert.equal(isAllowedUrl(url, { viewer: true }), false, url);
  }
  for (const url of [VIEWER, RESOURCES]) assert.equal(isAllowedUrl(url), false, `${url} outside the PDF window`);
});

test('lockDown asks whose request it is, lets the viewer through only for the PDF window, and refuses and logs every download', () => {
  const calls = { on: {} };
  const session = {
    setSpellCheckerEnabled: () => {},
    setPermissionRequestHandler: () => {},
    setPermissionCheckHandler: () => {},
    webRequest: { onBeforeRequest: (fn) => (calls.filter = fn) },
    on: (name, fn) => (calls.on[name] = fn),
  };
  lockDown(session, { viewerContents: (id) => id === 7 });
  const answer = (url, webContentsId) => {
    let a;
    calls.filter({ url, webContentsId }, (x) => (a = x));
    return a;
  };
  const before = blockLog.length;
  assert.deepEqual(answer('chrome://resources/js/assert.js', 7), {});
  assert.deepEqual(answer('chrome://resources/js/assert.js', 1), { cancel: true });
  assert.deepEqual(answer('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html', undefined), { cancel: true });
  assert.deepEqual(answer('chrome://settings/', 7), { cancel: true });
  assert.equal(blockLog.length, before + 3);
  let prevented = false;
  calls.on['will-download']({ preventDefault: () => (prevented = true) }, { getURL: () => 'app://pdf/b1/Agreed%20Bundle%20v1.pdf' });
  assert.equal(prevented, true);
  assert.deepEqual({ ...blockLog.at(-1), time: undefined }, { url: 'app://pdf/b1/Agreed%20Bundle%20v1.pdf', kind: 'download', time: undefined });
  assert.equal(blockLog.length, before + 4);
});

// An API with stand-in engines that write a PDF into the output folder as a
// build does, and a stand-in PDF window.
function apiSetUp(t) {
  const { dir, matter, output } = setUp(t);
  const shown = [];
  const write = (name) => {
    const file = path.join(output, name);
    writeFile(file, PDF);
    return file;
  };
  const engines = {
    buildBundle: async () => ({ files: { pdf: write('Agreed Bundle v2.pdf'), record: 'r' }, pageCount: 3, checks: [], warnings: [] }),
    buildExhibitSet: async () => ({ files: { pdf: write('Exhibits v1.pdf') }, pageCount: 3, marks: [], checks: [], warnings: [] }),
    runCheck: async () => ({ lines: [], counts: {}, outputs: { pdf: write(path.join('reports', 'Check report v1.pdf')), html: 'h' } }),
    readDeadlines: async () => ({ lock: { lifted: false } }),
    openUsers: async () => ({ state: { users: {} } }),
  };
  const dialog = { folder: matter };
  const api = createApi({
    engines,
    dialog: { chooseFolder: async () => dialog.folder, chooseFiles: async () => [] },
    renderer: { render: async () => Buffer.from('') },
    cacheDir: path.join(dir, 'cache'),
    logsDir: path.join(dir, 'logs'),
    panel: async () => ({}),
    licences: async () => [],
    showPdf: async (id, name) => shown.push([id, name]),
  });
  return { api, matter, dir, dialog, shown };
}

test('each build and check gives the page its PDF by an ID, and showBuild opens the PDF window by that ID, naming the file, never a path', async (t) => {
  const { api, matter, shown } = apiSetUp(t);
  await api.call('chooseMatter');
  const inside = path.join(matter, 'court-bundler-output', 'Agreed Bundle v1.pdf');
  const bundle = await api.call('buildBundle', { bundle: 'agreed', documents: [{ file: inside, description: 'Letter (synthetic)' }] });
  const exhibits = await api.call('buildExhibitSet', { affidavit: 'First affidavit', deponent: 'Test Alpha Kappa', oath: 'affirmed', body: { pageCount: 4 }, exhibits: [{ file: inside }] });
  const check = await api.call('runCheck', { files: [inside], check: 'bundle' });
  const ids = [bundle, exhibits, check].map((r) => r.value.build);
  for (const id of ids) assert.match(id, /^b[1-9][0-9]*$/);
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(await api.call('showBuild', { build: ids[0] }), { ok: true, value: { build: ids[0], name: 'Agreed Bundle v2.pdf' } });
  await api.call('showBuild', { build: ids[2] });
  assert.deepEqual(shown, [
    [ids[0], 'Agreed Bundle v2.pdf'],
    [ids[2], 'Check report v1.pdf'],
  ]);
});

test('showBuild refuses a build this run did not make, a malformed ID, a path, and a build of the matter open before', async (t) => {
  const { api, matter, dir, dialog, shown } = apiSetUp(t);
  await api.call('chooseMatter');
  const inside = path.join(matter, 'court-bundler-output', 'Agreed Bundle v1.pdf');
  const { build } = (await api.call('buildBundle', { bundle: 'agreed', documents: [{ file: inside, description: 'x' }] })).value;
  for (const id of ['b999', 'b0', '', 'Agreed Bundle v1.pdf', '__proto__']) {
    const r = await api.call('showBuild', { build: id });
    assert.equal(r.error.code, 'not-built', id);
    assert.match(r.error.message, /^Court Bundler built no such file in this run for this matter, so .* is not shown\. Build it again to show it\.$/);
    assert.ok(r.error.message.includes(JSON.stringify(id)), r.error.message);
  }
  for (const arg of [undefined, { build: 1 }, { build, file: inside }, { build: 'x'.repeat(41) }, { build: inside }, { path: inside }]) {
    assert.equal((await api.call('showBuild', arg)).error.code, 'argument', JSON.stringify(arg));
  }
  const other = path.join(dir, 'root', 'Matter 2');
  fs.mkdirSync(other);
  dialog.folder = other;
  await api.call('chooseMatter');
  assert.equal((await api.call('showBuild', { build })).error.code, 'not-built');
  assert.deepEqual(shown, []);
});
