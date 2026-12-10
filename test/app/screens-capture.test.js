'use strict';

// The capture of the app's own window in the screens' run on Windows (screens-capture.js), with a desktop's list made
// here, so CI tests what the run asks of the desktop (build issue 206, ruling 11 (a)). The run captures nothing of
// another window: it lists the windows with no picture of any, finds the app's own by its media source id, and takes
// the picture of that one source alone.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { captureWindow, captureEachTheme, themeFile, THEMES, HEARD_MS, DRAWN_MS, grabWindow, notCapturedLine } = require('./screens-capture');

const ROOT = path.join(__dirname, '..', '..');

// An image as Electron gives it, of the bytes named.
const image = (bytes) => ({ isEmpty: () => bytes.length === 0, toPNG: () => Buffer.from(bytes) });

// A desktop of three windows, the app's as the second, and a window of the app's media source id and sizes. Every
// call to getSources and to grab is kept.
function desktop({ appIcon = image([7, 7]), list = ['window:1:0', 'window:2:0', 'window:3:0'] } = {}) {
  const asked = [];
  const grabbed = [];
  const sources = list.map((id, i) => ({ id, name: i === 1 ? 'Court Bundler' : `other ${i}`, appIcon: i === 1 ? appIcon : image([9]), thumbnail: image([]) }));
  return {
    asked,
    grabbed,
    desktopCapturer: { getSources: async (options) => (asked.push(options), sources) },
    win: { getMediaSourceId: () => 'window:2:0', getSize: () => [1366, 768], getContentSize: () => [1350, 729] },
    grab: async (source) => (grabbed.push(source.id), { png: Buffer.from([1, 2, 3]), width: 1366, height: 768 }),
  };
}

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-capture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("the run lists the windows with no picture of any and takes the picture of the app's own window alone", async (t) => {
  const d = desktop();
  const file = path.join(folder(t), 'window.png');
  const c = await captureWindow({ ...d, file });
  assert.deepEqual(d.asked, [{ types: ['window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: true }]);
  assert.deepEqual(d.grabbed, ['window:2:0']);
  assert.deepEqual(c, { made: true, file, name: 'Court Bundler', size: { width: 1366, height: 768 }, window: [1366, 768], content: [1350, 729], iconFile: file.replace(/\.png$/, '-icon.png') });
  assert.deepEqual([...fs.readFileSync(file)], [1, 2, 3]);
  assert.deepEqual([...fs.readFileSync(c.iconFile)], [7, 7]);
});

test("when the desktop's list does not hold the app's window the run takes no picture and says why", async (t) => {
  const d = desktop({ list: ['window:1:0', 'window:3:0'] });
  const file = path.join(folder(t), 'window.png');
  // The run tells this result from every other by its `reason`, which is not a word of `why`.
  assert.deepEqual(await captureWindow({ ...d, file }), { made: false, reason: 'not-listed', why: "the desktop's list of 2 windows does not hold it" });
  assert.deepEqual(d.grabbed, []);
  assert.equal(fs.existsSync(file), false);
});

test('the run records not captured with its reason for a window the desktop does not list and for no other result of captureWindow',async (t) => {
  const file = path.join(folder(t), 'window.png');
  const line = notCapturedLine(await captureWindow({ ...desktop({ list: ['window:1:0'] }), file }));
  assert.equal(line, "no capture of the window was made, so its title bar and its icon as Windows lists it were not read: the desktop's list of 1 windows does not hold it. The title bar and taskbar shot is taken by hand at the release gate (build issue 206, ruling 7).");
  // A capture made, an empty picture and a result that only says so in words are held to the run's checks.
  assert.equal(notCapturedLine(await captureWindow({ ...desktop(), file })), null);
  assert.equal(notCapturedLine(await captureWindow({ ...desktop(), grab: async () => ({ png: Buffer.alloc(0), width: 1366, height: 768 }), file })), null);
  assert.equal(notCapturedLine({ made: false, why: "the desktop's list of 1 windows does not hold it" }), null);
  assert.equal(notCapturedLine({ made: true, reason: 'not-listed', why: 'x' }), null);
  // The case of the Windows run asks first, and passes with that line when there is one.
  const run = fs.readFileSync(path.join(__dirname, 'screens-electron.test.js'), 'utf8');
  const start = run.indexOf('const capturedOn = (theme) => async (t) => {');
  assert.notEqual(start, -1);
  const body = run.slice(start, run.indexOf('\n};\n', start));
  assert.ok(body.indexOf('notCapturedLine(c)') !== -1 && body.indexOf('notCapturedLine(c)') < body.indexOf('assert.equal(c.made, true'), body);
  assert.match(body, /if \(notCaptured\) \{\n {4}t\.diagnostic\(notCaptured\);\n {4}return;\n {2}\}/);
});

test('when Windows lists the window with no icon the picture is kept and no icon file is written', async (t) => {
  const d = desktop({ appIcon: image([]) });
  const file = path.join(folder(t), 'window.png');
  const c = await captureWindow({ ...d, file });
  assert.equal(c.made, true);
  assert.equal(c.iconFile, null);
  assert.equal(fs.existsSync(file.replace(/\.png$/, '-icon.png')), false);
  assert.equal((await captureWindow({ ...desktop({ appIcon: null }), file })).iconFile, null);
});

test('when the picture of the window is empty the run writes no file and says why', async (t) => {
  for (const picture of [{ png: Buffer.from([1]), width: 0, height: 768 }, { png: Buffer.from([1]), width: 1366, height: 0 }, { png: Buffer.alloc(0), width: 1366, height: 768 }]) {
    const file = path.join(folder(t), 'window.png');
    const c = await captureWindow({ ...desktop(), grab: async () => picture, file });
    assert.deepEqual(c, { made: false, reason: 'empty-picture', why: 'its picture is empty' });
    assert.equal(fs.existsSync(file), false);
  }
});

// Build issue 234, ruling 5: the run captures the window with the theme set dark and then light. A stand-in for
// Electron's nativeTheme, whose colours are dark when its themeSource is dark, or is system on a PC in dark mode
// (systemDark), with each thing the run does to it and after it kept in order. When its colours change it says updated:
// at once inside the setter, later (in a setImmediate callback), or never (says). follows: false makes an Electron
// whose colours stay light.
// wait is the run's sleep, and it sets no timer (build issue 234, ruling 11), so no stretch of time decides a case:
// the wait for the window to be drawn again ends at once, and the limit on the wait for Electron's word ends one turn
// of the event loop after the word on its way has been said, or one turn after it was set when no word is on its way.
// So a word said later is heard before the limit, and a case of a word that never comes is short.
function themed({ source = 'system', follows = true, says = 'later', systemDark = false } = {}) {
  const did = [];
  let at = source;
  // Settled once the last word that was on its way has been said.
  let said = Promise.resolve();
  const dark = () => follows && (at === 'system' ? systemDark : at === 'dark');
  const nativeTheme = new EventEmitter();
  Object.defineProperty(nativeTheme, 'shouldUseDarkColors', { get: dark });
  Object.defineProperty(nativeTheme, 'themeSource', {
    get: () => at,
    set: (to) => {
      const before = dark();
      at = to;
      did.push(`theme ${to}`);
      if (dark() === before || says === 'never') return;
      const say = () => { did.push('updated'); nativeTheme.emit('updated'); };
      if (says === 'at once') say();
      else said = new Promise((resolve) => { setImmediate(() => { say(); resolve(); }); });
    },
  });
  const turn = () => new Promise((resolve) => { setImmediate(resolve); });
  const wait = (ms) => {
    did.push(`wait ${ms}`);
    return ms === HEARD_MS ? said.then(turn) : Promise.resolve();
  };
  return { did, nativeTheme, wait };
}

test('the run sets the theme dark and then light and captures the window on each once Electron has said its colours changed and then puts the theme back', async () => {
  const m = themed();
  const out = await captureEachTheme({ nativeTheme: m.nativeTheme, wait: m.wait, file: 'C:\\tmp\\window.png', capture: async (file) => { m.did.push(`capture ${file}`); return { made: true, file }; } });
  assert.deepEqual(m.did, [
    'theme dark', 'wait 5000', 'updated', 'wait 1500', 'capture C:\\tmp\\window-dark.png',
    'theme light', 'wait 5000', 'updated', 'wait 1500', 'capture C:\\tmp\\window-light.png',
    'theme system', 'wait 1500',
  ]);
  assert.deepEqual(out, { dark: { word: 'updated', darkColours: true, made: true, file: 'C:\\tmp\\window-dark.png' }, light: { word: 'updated', darkColours: false, made: true, file: 'C:\\tmp\\window-light.png' } });
  assert.deepEqual(THEMES, ['dark', 'light']);
  assert.deepEqual([HEARD_MS, DRAWN_MS], [5000, 1500]);
  assert.equal(m.nativeTheme.listenerCount('updated'), 0);
  // A theme the app was started with is the one put back.
  const forced = themed({ source: 'light' });
  await captureEachTheme({ nativeTheme: forced.nativeTheme, wait: forced.wait, file: 'w.png', capture: async () => ({ made: false, reason: 'not-listed', why: 'x' }) });
  assert.deepEqual(forced.did.slice(-2), ['theme light', 'wait 1500']);
  assert.equal(forced.nativeTheme.themeSource, 'light');
});

// Keeps the thread for ms, by the clock that does not go back, as a busy PC keeps it from the event loop.
const hold = (ms) => {
  const until = performance.now() + ms;
  while (performance.now() < until);
};

// How long the case below keeps the thread once the stand-in's limit is set.
const HELD_MS = 40;

test("Electron's word is heard on each theme when the run starts in a setImmediate callback and the thread is held after each limit is set", async () => {
  // Build issue 234, ruling 11: the order that made a limit kept by a timer of 30 ms end before the word. A run that
  // starts in a setImmediate callback has its later word said a turn of the event loop on, past that turn's timers,
  // so a timer that ran out while the thread was held ends first.
  await new Promise((resolve) => { setImmediate(resolve); });
  const m = themed();
  const wait = (ms) => {
    const waited = m.wait(ms);
    if (ms === HEARD_MS) hold(HELD_MS);
    return waited;
  };
  const out = await captureEachTheme({ nativeTheme: m.nativeTheme, wait, file: 'w.png', capture: async () => { m.did.push('capture'); return { made: true }; } });
  assert.deepEqual([out.dark.word, out.light.word], ['updated', 'updated']);
  assert.deepEqual(m.did, ['theme dark', 'wait 5000', 'updated', 'wait 1500', 'capture', 'theme light', 'wait 5000', 'updated', 'wait 1500', 'capture', 'theme system', 'wait 1500']);
});

test('the run hears Electron say its colours changed when it says so at once', async () => {
  // The word comes inside the setter, before the run could wait for it, so the run listens before it sets the theme.
  const m = themed({ says: 'at once' });
  const out = await captureEachTheme({ nativeTheme: m.nativeTheme, wait: m.wait, file: 'w.png', capture: async () => ({ made: true }) });
  assert.deepEqual([out.dark.word, out.light.word], ['updated', 'updated']);
  assert.deepEqual(m.did.slice(0, 4), ['theme dark', 'updated', 'wait 5000', 'wait 1500']);
});

test("the run does not wait for Electron's word when its colours are the theme's already", async () => {
  // A PC in dark mode: the dark theme changes no colour, so no word is due, and the light theme does.
  const m = themed({ systemDark: true });
  const out = await captureEachTheme({ nativeTheme: m.nativeTheme, wait: m.wait, file: 'w.png', capture: async () => { m.did.push('capture'); return { made: true }; } });
  assert.deepEqual([out.dark, out.light], [{ word: 'not due', darkColours: true, made: true }, { word: 'updated', darkColours: false, made: true }]);
  assert.deepEqual(m.did, ['theme dark', 'wait 1500', 'capture', 'theme light', 'wait 5000', 'updated', 'wait 1500', 'capture', 'theme system', 'wait 1500']);
});

test('the run goes on after the limit when Electron does not say its colours changed and leaves no listener', async () => {
  const m = themed({ says: 'never' });
  const out = await captureEachTheme({ nativeTheme: m.nativeTheme, wait: m.wait, file: 'w.png', capture: async () => ({ made: true }) });
  assert.deepEqual([out.dark, out.light], [{ word: 'not heard', darkColours: true, made: true }, { word: 'not heard', darkColours: false, made: true }]);
  assert.equal(m.nativeTheme.listenerCount('updated'), 0);
});

test("each theme's capture says whether Electron's colours were dark when it was taken", async () => {
  // An Electron whose colours do not follow the theme it is set to: both captures say light, so the run's case on the
  // dark theme can fail.
  const m = themed({ follows: false });
  const out = await captureEachTheme({ nativeTheme: m.nativeTheme, wait: m.wait, file: 'w.png', capture: async () => ({ made: true }) });
  assert.deepEqual([out.dark, out.light], [{ word: 'not heard', darkColours: false, made: true }, { word: 'not due', darkColours: false, made: true }]);
  // The run's case holds each to its theme before it asks whether a capture was made.
  const run = fs.readFileSync(path.join(__dirname, 'screens-electron.test.js'), 'utf8');
  const start = run.indexOf('const capturedOn = (theme) => async (t) => {');
  const body = run.slice(start, run.indexOf('\n};\n', start));
  const held = body.indexOf("assert.equal(c.darkColours, theme === 'dark',");
  assert.ok(held !== -1 && held < body.indexOf('notCapturedLine(c)'), body);
  for (const theme of THEMES) assert.equal(run.split(`capturedOn('${theme}'));`).length - 1, 1, theme);
});

test('the theme is put back when a capture fails', async () => {
  const m = themed();
  await assert.rejects(captureEachTheme({ nativeTheme: m.nativeTheme, wait: m.wait, file: 'w.png', capture: async () => { throw new Error('no desktop'); } }), /no desktop/);
  assert.deepEqual(m.did, ['theme dark', 'wait 5000', 'updated', 'wait 1500', 'theme system', 'wait 1500']);
});

test("a theme's capture goes to a file of its own that names the theme and ends in .png", () => {
  assert.equal(themeFile('C:\\tmp\\cb-screens-window.png', 'dark'), 'C:\\tmp\\cb-screens-window-dark.png');
  assert.equal(themeFile('C:\\tmp\\cb-screens-window.png', 'light'), 'C:\\tmp\\cb-screens-window-light.png');
  // A name with no .png still gives each theme a file of its own, so one capture never writes over the other.
  assert.deepEqual(THEMES.map((theme) => themeFile('capture', theme)), ['capture-dark.png', 'capture-light.png']);
  assert.equal(themeFile('a.png.png', 'dark'), 'a.png-dark.png');
});

// Electron's parts that grabWindow uses, made here. Every handler grabWindow gives the helper's session is kept, so a
// case can ask each what it lets through.
function electronMade({ frame = { data: Buffer.from([5, 6]).toString('base64'), width: 640, height: 400 }, fails = null } = {}) {
  const kept = { loaded: [], destroyed: 0 };
  const s = {
    protocol: { isProtocolHandled: () => false, handle: (scheme) => { kept.scheme = scheme; } },
    webRequest: { onBeforeRequest: (fn) => { kept.before = fn; } },
    setPermissionRequestHandler: (fn) => { kept.request = fn; },
    setPermissionCheckHandler: (fn) => { kept.check = fn; },
    setDisplayMediaRequestHandler: (fn) => { kept.display = fn; },
  };
  class BrowserWindow {
    constructor(options) {
      kept.options = options;
      kept.helper = this;
      this.webContents = { executeJavaScript: async () => { if (fails) throw new Error(fails); return frame; } };
    }
    async loadURL(url) { kept.loaded.push(url); }
    destroy() { kept.destroyed += 1; }
  }
  return { kept, session: s, electron: { session: { fromPartition: (p) => ((kept.partition = p), s) }, BrowserWindow } };
}

test("the helper's session answers a display-media request with the app's source alone and lets nothing else through", async () => {
  const m = electronMade();
  const source = { id: 'window:2:0' };
  const got = await grabWindow(m.electron, source);
  assert.deepEqual({ ...got, png: [...got.png] }, { png: [5, 6], width: 640, height: 400 });
  const { kept } = m;
  assert.equal(kept.partition, 'screens-capture');
  assert.equal(kept.options.show, false);
  assert.equal(kept.options.webPreferences.session, m.session);
  assert.equal(kept.scheme, 'app');
  assert.deepEqual(kept.loaded, ['app://capture/']);
  const answers = [];
  kept.display({ frame: null }, (answer) => answers.push(answer));
  assert.equal(answers.length, 1);
  assert.deepEqual(Object.keys(answers[0]), ['video']);
  assert.equal(answers[0].video, source);
  const cancels = (url) => { let r; kept.before({ url }, (v) => { r = v; }); return r; };
  assert.deepEqual(cancels('app://capture/'), { cancel: false });
  for (const url of ['app://capture/other', 'app://index.html', 'https://example.com/', 'file:///C:/x.png', 'data:text/html,x']) assert.deepEqual(cancels(url), { cancel: true }, url);
  const own = kept.helper.webContents;
  const other = {};
  const requested = (wc, permission) => { let r; kept.request(wc, permission, (v) => { r = v; }); return r; };
  assert.equal(requested(own, 'media'), true);
  assert.equal(kept.check(own, 'media'), true);
  for (const [wc, permission] of [[other, 'media'], [own, 'display-capture'], [own, 'geolocation'], [own, 'notifications'], [other, 'display-capture']]) {
    assert.equal(requested(wc, permission), false, permission);
    assert.equal(kept.check(wc, permission), false, permission);
  }
  assert.equal(kept.destroyed, 1);
});

test('the helper window is closed when its page cannot read a frame', async () => {
  const m = electronMade({ fails: 'no frame' });
  await assert.rejects(grabWindow(m.electron, { id: 'window:2:0' }), /no frame/);
  assert.equal(m.kept.destroyed, 1);
});

// Every file of the tree, committed or not, that names getSources or desktopCapturer in its text is
// screens-capture.js, this test, or the run's main process, which only hands desktopCapturer to captureWindow. So the
// first case above holds every call the tree makes by name. A name built from parts at run time is not seen here.
// The tables of broken copies (.mutants) are left out: the runner reads them, nothing runs them, and this test's own
// table writes those names into its broken copies.
test('no file but screens-capture.js asks the desktop for its list of windows', () => {
  const { execFileSync } = require('node:child_process');
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  const isFile = (f) => { try { return fs.statSync(path.join(ROOT, f)).isFile(); } catch { return false; } };
  const naming = files.filter((f) => !/\.(png|ico|pdf|zip|woff2?|ttf|mutants)$/.test(f) && isFile(f) && /getSources|desktopCapturer/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(naming.sort(), ['test/app/screens-capture.js', 'test/app/screens-capture.test.js', 'test/app/screens-main.js']);
  // The run's main process names desktopCapturer on one line only, which gives it to captureWindow, and names
  // getSources nowhere.
  const main = fs.readFileSync(path.join(ROOT, 'test', 'app', 'screens-main.js'), 'utf8');
  assert.equal(/getSources/.test(main), false);
  const lines = main.split('\n').filter((l) => l.includes('desktopCapturer'));
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /^ {2}out\.windowCaptures = await captureEachTheme\(\{ nativeTheme: electron\.nativeTheme, .*, capture: \(file\) => captureWindow\(\{ desktopCapturer: electron\.desktopCapturer, win, /);
  assert.equal(lines[0].match(/desktopCapturer/g).length, 2, lines[0]);
});
