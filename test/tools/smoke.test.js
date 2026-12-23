'use strict';

// tools/lib/smoke.js (build issue 141), the logic of the Windows smoke test, on what runs without Windows,
// Electron or the zip: the messages over a socket, the waits, the checks of what the page shows, the
// order of the steps against a stand-in page, the PATH the app is given and net-watch's command line.
// The run itself, on the extracted zip, is the workflow's (.github/workflows/windows-smoke.yml).
// The zip holds no demo (build issue 251), so the matter the run opens is given as an argument, made outside the
// zip and outside the checkout, and the cases below hold the driver to taking it from there.
// A stand-in socket and a stand-in page take the place of the app's, so these tests prove the
// driver's own decisions and not that the app answers as the stand-in does. Where the driver and
// the app must agree on words and ids, a test reads the app's own files for them.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { root, tempDir, writeFile } = require('./helpers');
const smoke = require('../../tools/lib/smoke');
const r = require('../report/helpers');
const { reportsDir } = require('../../engine/report');
const { OUTPUT } = require('../../app/main/paths');
const views = require('../../app/renderer/views');
const { matches } = require('../../app/main/panel');
const { PINS } = require('../../app/main/exe-pin');
const { BANNER } = require('../../engine/time/rules');
const { DEMO } = require('../../tools/lib/portable');

const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

// ---- a stand-in socket ----

// A WebSocket class whose server side is `serve(message, socket)`, which answers with socket.reply.
// The last socket made is kept in FakeSocket.last.
function fakeSocketClass(serve) {
  return class FakeSocket {
    constructor(url) {
      this.url = url;
      FakeSocket.last = this;
      setImmediate(() => (url.includes('refuse') ? this.onerror({}) : this.onopen()));
    }
    send(text) {
      const message = JSON.parse(text);
      serve(message, this);
    }
    reply(message) {
      setImmediate(() => this.onmessage({ data: JSON.stringify(message) }));
    }
    close() {
      this.onclose();
    }
  };
}

test('a call gets the result that carries its ID, and a call the app refuses rejects with the app\'s words', async () => {
  const Socket = fakeSocketClass((m, s) => {
    if (m.method === 'Good') s.reply({ id: m.id, result: { n: m.params.n } });
    else s.reply({ id: m.id, error: { message: 'no such method' } });
  });
  const client = await smoke.connect('ws://x', { WebSocketClass: Socket });
  assert.deepEqual(await Promise.all([client.send('Good', { n: 1 }), client.send('Good', { n: 2 })]), [{ n: 1 }, { n: 2 }]);
  await assert.rejects(client.send('Bad'), /Bad was refused: no such method/);
});

test('a call with no answer rejects naming the limit, a closed socket rejects each call waiting, and a socket that will not open rejects', async () => {
  const Socket = fakeSocketClass(() => {});
  // The limit also bounds the socket's opening, which the stand-in does a tick later, so it keeps a margin.
  const client = await smoke.connect('ws://x', { WebSocketClass: Socket, timeoutMs: 200 });
  await assert.rejects(client.send('Quiet'), /Quiet had no answer in 200 ms/);
  const waiting = client.send('Quiet');
  Socket.last.close();
  await assert.rejects(waiting, /closed with a call unanswered/);
  await assert.rejects(smoke.connect('ws://refuse', { WebSocketClass: Socket }), /could not connect to ws:\/\/refuse/);
});

test('a reply that is not JSON, or answers no call, is ignored and does not settle another call', async () => {
  const Socket = fakeSocketClass((m, s) => {
    setImmediate(() => s.onmessage({ data: 'not json' }));
    s.reply({ id: m.id + 100, result: 'someone else' });
    setTimeout(() => s.reply({ id: m.id, result: 'mine' }), 10);
  });
  const client = await smoke.connect('ws://x', { WebSocketClass: Socket });
  assert.equal(await client.send('Call'), 'mine');
});

test('evaluate gives the value of a script and turns a script that threw into an error that says what it threw', async () => {
  const client = { send: async (method, params) => (params.expression === 'throws' ? { exceptionDetails: { text: 'Uncaught', exception: { description: 'Error: boom' } } } : { result: { value: params.expression } }) };
  assert.equal(await smoke.evaluate(client, '1 + 1'), '1 + 1');
  await assert.rejects(smoke.evaluate(client, 'throws'), /the script threw: Error: boom/);
  const asked = [];
  await smoke.evaluate({ send: async (m, p) => (asked.push([m, p]), { result: {} }) }, 'x', { awaitPromise: true });
  assert.deepEqual(asked, [['Runtime.evaluate', { expression: 'x', returnByValue: true, awaitPromise: true }]]);
});

test('listTargets reads the port\'s list, and names a port that answers with an error', async () => {
  const urls = [];
  const ok = async (url) => (urls.push(url), { ok: true, json: async () => [{ id: 'a' }] });
  assert.deepEqual(await smoke.listTargets(9333, ok), [{ id: 'a' }]);
  assert.deepEqual(urls, ['http://127.0.0.1:9333/json/list']);
  await assert.rejects(smoke.listTargets(9333, async () => ({ ok: false, status: 500 })), /port 9333 answered 500/);
});

// ---- waiting ----

// A clock that moves only when the wait does.
function clock() {
  let t = 0;
  return { now: () => t, wait: async (ms) => void (t += ms) };
}

test('waitFor gives the first value that passes, counting a read that threw as not yet', async () => {
  const c = clock();
  let n = 0;
  const value = await smoke.waitFor(
    async () => {
      n += 1;
      if (n === 1) throw new Error('not ready');
      return n;
    },
    (v) => v >= 3,
    { what: 'n', timeoutMs: 1000, everyMs: 10, ...c },
  );
  assert.equal(value, 3);
});

test('waitFor at its limit names what it waited for, the limit and the last value, or the last error', async () => {
  const c = clock();
  await assert.rejects(smoke.waitFor(async () => ({ status: 'Reading this PC and the matter.' }), () => false, { what: 'the data panel filling', timeoutMs: 100, everyMs: 10, ...c }), (e) => e instanceof smoke.SmokeError && e.message === 'the data panel filling did not come true within 100 ms, the last read gave {"status":"Reading this PC and the matter."}');
  await assert.rejects(smoke.waitFor(async () => { throw new Error('socket hung up'); }, () => true, { what: 'w', timeoutMs: 30, everyMs: 10, ...clock() }), /w did not come true within 30 ms, the last read threw socket hung up/);
});

// ---- the checks of what the page shows ----

const EXE = 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\unzipped\\Court Bundler.exe';
const PIN = JSON.parse(read('tools/electron-pin.json'));
const EXPECT = { appVersion: JSON.parse(read('package.json')).version, electronVersion: PIN.version, exe: EXE, exeSha256: PIN.courtBundlerExeSha256 };

// A first screen as the app shows it once the panel has filled, made by the app's own view.
function goodScreen() {
  const v = views.panelView({
    where: { matter: null, output: null, cache: 'C:\\c', logs: 'C:\\l', electron: 'C:\\e' },
    versions: { app: EXPECT.appVersion, electron: EXPECT.electronVersion },
    electronCheck: { file: EXE, pinned: PIN.courtBundlerExeSha256, actual: PIN.courtBundlerExeSha256, result: matches(PINS.built) },
    blocked: { count: 0, requests: [] },
    mainBlocked: { count: 0, calls: [] },
    files: [],
  });
  return {
    title: 'Court Bundler',
    heading: 'Court Bundler',
    marker: `Public preview ${EXPECT.appVersion}`,
    screens: ['matter'],
    current: ['show-matter'],
    notice: smoke.PLAIN_NOTICE,
    // The notice is the Deadlines screen's, so the Matter screen shows none, and with no matter open it
    // holds the plain notice's sentence on the proposer and the top bar names no acting user.
    demoShown: false,
    banner: 'The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.',
    bannerHidden: false,
    acting: '',
    status: '',
    where: v.where,
    electron: v.electron,
    blockedCount: v.blockedCount,
    mainBlockedCount: v.mainBlockedCount,
  };
}

test("the checks take a first screen as the app's own view makes it", () => {
  assert.deepEqual(smoke.firstScreenProblems(goodScreen(), EXPECT), []);
});

test('each fault of the first screen is named by its own problem and by no other', () => {
  const faults = [
    ['the window title', (s) => (s.title = 'Electron'), /the window's title reads "Electron"/],
    ['the heading', (s) => (s.heading = 'Court'), /the page's heading reads "Court"/],
    ['the release marker', (s) => (s.marker = 'Demo build. Not ready for live use.'), /the release marker reads "Demo build\. Not ready for live use\.", not "Public preview \d+\.\d+\.\d+"/],
    ['a marker of another version', (s) => (s.marker = 'Public preview 9.9.9'), /the release marker reads "Public preview 9\.9\.9"/],
    ['the data panel as the first screen', (s) => (s.screens = ['panel']), /the screens on show are \["panel"\], and the app opens on the Matter screen alone/],
    ['two screens on show', (s) => (s.screens = ['matter', 'panel']), /the screens on show are \["matter","panel"\]/],
    ['no screen on show', (s) => (s.screens = []), /the screens on show are \[\]/],
    ["another item of the rail as the current one", (s) => (s.current = ['show-panel']), /the rail's current item is \["show-panel"\], not the Matter screen's/],
    ['no current item in the rail', (s) => (s.current = []), /the rail's current item is \[\]/],
    ['the plain notice cut short', (s) => (s.notice = 'Court Bundler is a free tool, not legal advice.'), /the plain notice reads "Court Bundler is a free tool, not legal advice\."/],
    ['the demo-mode notice on show on the first screen', (s) => (s.demoShown = true), /the demo-mode notice is on show on the Matter screen, and it is the Deadlines screen's own/],
    ['an error in the status line', (s) => (s.status = 'The data panel could not be read.'), /the status line reads "The data panel could not be read\."/],
    ['a "where" list that is short', (s) => s.where.pop(), /the data panel's "where" list holds/],
    ['a "where" row that is empty', (s) => (s.where[2][1] = ''), /the data panel's "where" list holds/],
    ['an Electron list that is empty', (s) => (s.electron = []), /the data panel's Electron list holds \[\]/],
    ['the app version', (s) => (s.electron[0][1] = '9.9.9'), /the panel's app version is "9\.9\.9"/],
    ['the Electron version', (s) => (s.electron[1][1] = '1.0.0'), /the panel's Electron version is "1\.0\.0"/],
    ['the checksum check', (s) => (s.electron[3][1] = 'does not match'), /the panel's checksum check reads "does not match"/],
    ['an exe somewhere else', (s) => (s.electron[2][1] = 'C:\\repo\\node_modules\\electron\\dist\\electron.exe'), /the panel's Court Bundler\.exe is "C:\\\\repo/],
    ["a row labelled with the name of another exe (build issue 237)", (s) => (s.electron[2][0] = 'electron.exe'), /the panel's Court Bundler\.exe is undefined, and the driver started/],
    ['a hash that is not the pin', (s) => (s.electron[5][1] = '0'.repeat(64)), /the panel's SHA-256 of the running exe is/],
    ['a blocked request', (s) => (s.blockedCount = "1 request blocked by the session's filter."), /the panel's count of blocked requests reads/],
    ['a stopped call', (s) => (s.mainBlockedCount = '2 calls stopped in the main process.'), /the panel's count of stopped calls reads/],
  ];
  for (const [what, break_, expected] of faults) {
    const screen = goodScreen();
    break_(screen);
    const problems = smoke.firstScreenProblems(screen, EXPECT);
    assert.equal(problems.length, 1, `${what}: ${JSON.stringify(problems)}`);
    assert.match(problems[0], expected, what);
  }
});

test('an exe path that differs from the reference only in case or in slashes is the same file', () => {
  const screen = goodScreen();
  screen.electron[2][1] = EXE.toUpperCase().replace(/\\/g, '/');
  assert.deepEqual(smoke.firstScreenProblems(screen, EXPECT), []);
  // The row's label, the exe's name as the running process gave it, may differ from the driver's in case too.
  screen.electron[2][0] = 'COURT BUNDLER.EXE';
  assert.deepEqual(smoke.firstScreenProblems(screen, EXPECT), []);
});

test('an empty reading, no reading and a reading of the wrong kind are problems, not passes', () => {
  assert.ok(smoke.firstScreenProblems({}, EXPECT).length > 3);
  for (const bad of [undefined, null, 'text', 5]) assert.deepEqual(smoke.firstScreenProblems(bad, EXPECT), ['the page gave no reading of its first screen']);
  assert.ok(smoke.blockedProblems({}).length === 2);
});

test("the words the driver expects are in the app's own files: the panel's pass words, the plain notice, the status lines, the banner's declaration and the two windows' addresses", () => {
  // The smoke test starts the built Court Bundler.exe, so the pass words are those of the built exe's pinned hash (build issue 233).
  assert.equal(smoke.CHECKSUM_PASSES, 'matches the pinned hash of Court Bundler.exe');
  assert.ok(read('app/renderer/index.html').includes(`<p id="plain-notice">${smoke.PLAIN_NOTICE}</p>`));
  assert.ok(read('docs/spec.md').includes(`"${smoke.PLAIN_NOTICE}"`), 'the plain notice of spec section 12');
  const app = read('app/renderer/app.js');
  for (const words of ['status(`Built ${', 'status(`Wrote ${', 'is shown in the PDF window.`', '`Opened the matter ${views.matterView(state).title}.`']) assert.ok(app.includes(words), words);
  assert.ok(read('engine/time/rules.js').includes('const BANNER ='));
  assert.equal(smoke.UI_URL, require('../../app/main/window').UI_URL);
  assert.ok(require('../../app/main/pdf-window').pdfUrl(7, 'Check report.pdf').startsWith(smoke.PDF_PREFIX));
});

// The page holds the release marker's words alone, and its script adds the version the data panel's facts give.
test("the release marker the driver expects is the page's words with the version its script adds", () => {
  assert.ok(read('app/renderer/index.html').includes('<p id="release-marker">Public preview</p>'));
  assert.ok(read('app/renderer/app.js').includes(`\`${smoke.releaseMarker('${r.value.versions.app}')}\``));
  assert.equal(smoke.releaseMarker('0.1.0'), 'Public preview 0.1.0');
});

// Build issue 219: the folder dialog's step waits for the words that say the matter is open. A page that has named who acts
// but has not yet begun to read this PC still has the empty line of the start, which is not those words.
test('the folder dialog step waits past an empty status line for the words that say the matter is open', async (t) => {
  const { steps } = standIn(t, { emptyFirst: true });
  const lines = await smoke.runSteps(steps);
  assert.ok(lines.every((l) => l.endsWith(': pass')), lines.join('\n'));
});

test('the folder dialog step is red for each status line that is not the words that say the matter is open and says what it read against them', async (t) => {
  for (const [what, openedStatus] of [['empty', ''], ['another line', 'The users could not be read.'], ['another matter', 'Opened the matter Other.']]) {
    const { steps } = standIn(t, { openedStatus });
    const failed = await smoke.runSteps(steps).then(() => null, (e) => e);
    assert.ok(failed, `${what}: the drive passed`);
    assert.ok(failed.message.startsWith('step "the folder dialog answered with the matter given" failed'), `${what}: ${failed.message}`);
    assert.ok(failed.message.endsWith(`the status line reads ${JSON.stringify(openedStatus)} after the matter was opened, and not "Opened the matter matter."`), `${what}: ${failed.message}`);
  }
});

// The words the status line holds once the matter is open, and the line the drive gives when it reads others.
test('openedWords names the folder of the matter as the Matter screen does and openedProblems names a status line that is not those words', () => {
  assert.equal(smoke.openedWords('C:\\smoke-root\\matter'), 'Opened the matter matter.');
  assert.equal(smoke.openedWords('C:\\smoke-root\\Demo Matter\\'), 'Opened the matter Demo Matter.');
  assert.equal(smoke.openedWords('C:/unzipped/Demo Matter'), 'Opened the matter Demo Matter.');
  const matter = 'C:\\unzipped\\Demo Matter';
  assert.deepEqual(smoke.openedProblems({ status: 'Opened the matter Demo Matter.' }, matter), []);
  for (const [what, status] of [['empty', ''], ['another matter', 'Opened the matter Other.'], ['without the full stop', 'Opened the matter Demo Matter'], ['the whole path', 'Opened the matter C:\\unzipped\\Demo Matter.'], ['a refusal', 'The facts could not be read.'], ['reading', 'Reading this PC and the matter.'], ['none read', undefined]]) {
    assert.deepEqual(smoke.openedProblems({ status }, matter), [`the status line reads ${JSON.stringify(status)} after the matter was opened, and not "Opened the matter Demo Matter."`], what);
  }
});

test('the banner check names a banner that is hidden and one that reads otherwise', () => {
  assert.deepEqual(smoke.bannerProblems({ banner: BANNER, bannerHidden: false }, BANNER), []);
  assert.match(smoke.bannerProblems({ banner: BANNER, bannerHidden: true }, BANNER)[0], /is hidden/);
  assert.match(smoke.bannerProblems({ banner: '', bannerHidden: false }, BANNER)[0], /reads ""/);
  assert.equal(smoke.bannerProblems({}, BANNER).length, 2);
});

test('pdfNameIn reads the name a build\'s status line gives, and nothing from another line', () => {
  assert.equal(smoke.pdfNameIn('Built Agreed bundle.pdf.', 'Built'), 'Agreed bundle.pdf');
  assert.equal(smoke.pdfNameIn('Wrote check-report.pdf.', 'Wrote'), 'check-report.pdf');
  // The check's status line goes on to say what the counts come to (build issue 202).
  assert.equal(smoke.pdfNameIn('Wrote Check report agreed v1.pdf. 5 lines fail. 7 lines need a lawyer.', 'Wrote'), 'Check report agreed v1.pdf');
  for (const status of ['', 'Building the bundle.', 'Built nothing', 'Wrote x.pdf.', undefined]) assert.equal(smoke.pdfNameIn(status, 'Built'), null, String(status));
});

test("shownProblems takes the status line and the window address that name the report, and names each that does not, for the spellings tried", () => {
  const { pdfUrl } = require('../../app/main/pdf-window');
  const file = 'C:\\m\\court-bundler-output\\reports\\Check report 100% p-001 v1.pdf';
  const name = 'Check report 100% p-001 v1.pdf';
  const good = { status: `${name} is shown in the PDF window.`, pdfUrl: pdfUrl('b3', name) };
  assert.deepEqual(smoke.shownProblems(good, file), []);
  assert.deepEqual(smoke.shownProblems(good, file.replace(/\\/g, '/')), []);
  const faults = [
    ['another file in the status line', { status: 'Agreed bundle.pdf is shown in the PDF window.' }, /the status line reads "Agreed bundle\.pdf is shown in the PDF window\.", and the report is Check report 100% p-001 v1\.pdf/],
    ['a status line that only starts with the name', { status: `${name}.bak is shown in the PDF window.` }, /the status line reads/],
    ['an empty status line', { status: '' }, /the status line reads ""/],
    ['another file in the address', { pdfUrl: pdfUrl('b3', 'Agreed bundle.pdf') }, /the PDF window's address is "app:\/\/pdf\/b3\/Agreed%20bundle\.pdf"/],
    ['an address that only starts with the name', { pdfUrl: pdfUrl('b3', `${name}.bak`) }, /the PDF window's address is/],
    ['an address with no name', { pdfUrl: 'app://pdf/b3/' }, /the PDF window's address is "app:\/\/pdf\/b3\/"/],
    ['an address on another scheme', { pdfUrl: `https://example.com/b3/${encodeURIComponent(name)}` }, /the PDF window's address is "https:/],
    ['an address that is not a URL',{ pdfUrl: 'nonsense' }, /the PDF window's address is "nonsense"/],
    ['an address whose escapes are broken', { pdfUrl: 'app://pdf/b3/%E0%A4%A' }, /the PDF window's address is/],
    ['no address', { pdfUrl: undefined }, /the PDF window's address is undefined/],
  ];
  for (const [what, change, expected] of faults) {
    const problems = smoke.shownProblems({ ...good, ...change }, file);
    assert.equal(problems.length, 1, `${what}: ${JSON.stringify(problems)}`);
    assert.match(problems[0], expected, what);
  }
});

test('outputPdf gives a PDF that is on disk and refuses a missing file, an empty one and one that is not a PDF', (t) => {
  const dir = tempDir(t);
  writeFile(path.join(dir, 'good.pdf'), '%PDF-1.7\n');
  writeFile(path.join(dir, 'empty.pdf'), '');
  writeFile(path.join(dir, 'html.pdf'), '<html>');
  assert.equal(smoke.outputPdf(dir, 'good.pdf'), path.join(dir, 'good.pdf'));
  assert.throws(() => smoke.outputPdf(dir, 'missing.pdf'), /missing\.pdf cannot be read: ENOENT/);
  assert.throws(() => smoke.outputPdf(dir, 'empty.pdf'), /does not start with %PDF-, it starts with ""/);
  assert.throws(() => smoke.outputPdf(dir, 'html.pdf'), /it starts with "<html"/);
});

test("the check report is read from the folder engine/report writes it to, under the name the app's status line gives", async (t) => {
  // The real engine, with the report tests' own renderer, writes the report. The driver's folder is
  // then held to where it was written, and not to where a stand-in would put it.
  const matter = r.newMatter(t);
  const done = await r.run({ matter, files: await r.onePagers(r.tempDir(t), 1), check: 'bundle', filingDate: '2026-11-30' });
  const outputDir = path.join(matter, OUTPUT);
  assert.equal(path.dirname(done.outputs.pdf), reportsDir(matter));
  assert.equal(smoke.reportPdf(outputDir, smoke.pdfNameIn(`Wrote ${path.basename(done.outputs.pdf)}.`, 'Wrote')), done.outputs.pdf);
  // The report is not in the output folder itself, where the bundle is.
  assert.throws(() => smoke.outputPdf(outputDir, path.basename(done.outputs.pdf)), /cannot be read: ENOENT/);
});

// ---- the PATH, the command line and the ports ----

test('pathWithoutNode drops each folder that holds node, npm, npx or corepack, whatever the spelling, and keeps the rest in order', () => {
  const has = new Set(['C:\\Program Files\\nodejs\\node.exe', 'C:\\npm\\npm.cmd', 'C:\\a\\npx', 'C:\\b\\corepack.cmd', 'C:\\c\\npm', 'C:\\d\\node']);
  const exists = (file) => has.has(file);
  const value = 'C:\\Windows\\System32;C:\\Program Files\\nodejs;C:\\npm;C:\\a;C:\\b;C:\\c;C:\\d;;C:\\Windows';
  assert.equal(smoke.pathWithoutNode(value, exists), 'C:\\Windows\\System32;C:\\Windows');
  assert.equal(smoke.pathWithoutNode(undefined, exists), '');
  assert.equal(smoke.pathWithoutNode('C:\\Windows', () => false), 'C:\\Windows');
});

test('pathWithoutNode drops a folder for each of the files it names, and a folder written in quotes', () => {
  for (const name of ['node.exe', 'node', 'npm', 'npm.cmd', 'npx', 'npx.cmd', 'corepack', 'corepack.cmd']) {
    assert.equal(smoke.pathWithoutNode('C:\\keep;C:\\tools', (file) => file === `C:\\tools\\${name}`), 'C:\\keep', name);
  }
  assert.equal(smoke.pathWithoutNode('C:\\keep;"C:\\Program Files\\nodejs"', (file) => file === 'C:\\Program Files\\nodejs\\node.exe'), 'C:\\keep');
  assert.equal(smoke.pathWithoutNode('C:\\keep;"C:\\Program Files\\git"', (file) => file === 'C:\\Program Files\\nodejs\\node.exe'), 'C:\\keep;"C:\\Program Files\\git"');
});

test('isOutside is true for a folder beside or above the repository or on another drive, and false for the repository and any folder under it, a folder named ..x included', () => {
  const repo = path.resolve('/work/repo');
  assert.equal(smoke.isOutside(repo, path.resolve('/work/other')), true);
  assert.equal(smoke.isOutside(repo, path.resolve('/work')), true);
  assert.equal(smoke.isOutside(repo, repo), false);
  assert.equal(smoke.isOutside(repo, path.join(repo, 'sub')), false);
  assert.equal(smoke.isOutside(repo, path.join(repo, '..x')), false);
  assert.equal(smoke.isOutside(repo, path.join(repo, '..x', 'a')), false);
});

test("isOutside is true for a folder on another drive, which Windows's path.relative gives as an absolute path, and false for a folder of the repository's own drive under it", () => {
  const win = path.win32;
  assert.equal(smoke.isOutside('C:\\work\\repo', 'D:\\work\\repo', win), true);
  assert.equal(smoke.isOutside('C:\\work\\repo', 'D:\\other', win), true);
  assert.equal(smoke.isOutside('C:\\work\\repo', 'C:\\work\\other', win), true);
  assert.equal(smoke.isOutside('C:\\work\\repo', 'C:\\work\\repo\\unzipped', win), false);
  assert.equal(smoke.isOutside('C:\\work\\repo', 'C:\\work\\repo', win), false);
  assert.equal(smoke.isOutside('C:\\work\\repo', 'C:\\work\\repo\\..x', win), false);
});

test('the driver refuses to start for each of its reasons, one at a time, and for none on a good extraction', () => {
  const repo = path.resolve('/work/repo');
  const folder = path.resolve('/work/unzipped');
  const exe = path.join(folder, 'Court Bundler.exe');
  const out = path.resolve('/work/smoke');
  // The matter is made outside the zip and outside the checkout (build issue 251), so it lies beside both.
  const matter = path.resolve('/work/smoke-root/matter');
  const held = new Map([[exe, 'file'], [path.join(folder, 'resources', 'app'), 'folder'], [matter, 'folder']]);
  const base = { platform: 'win32', exe, out, matter, repo, stat: (p) => held.get(p) || null };
  assert.equal(smoke.refusalFor(base), null);
  assert.match(smoke.refusalFor({ ...base, platform: 'linux' }), /runs on Windows only/);
  // An exe of another name that is a file, so that only its name is wrong.
  const other = path.join(folder, 'electron.exe');
  assert.match(smoke.refusalFor({ ...base, exe: other, stat: (p) => (p === other ? 'file' : held.get(p) || null) }), /is not a Court Bundler\.exe/);
  assert.match(smoke.refusalFor({ ...base, exe: other }), /is not a Court Bundler\.exe/);
  assert.match(smoke.refusalFor({ ...base, stat: (p) => (p === exe ? null : held.get(p) || null) }), /is not a Court Bundler\.exe/);
  assert.match(smoke.refusalFor({ ...base, stat: (p) => (p === exe ? 'folder' : held.get(p) || null) }), /is not a Court Bundler\.exe/);
  const inside = path.join(repo, 'unzipped', 'Court Bundler.exe');
  assert.match(smoke.refusalFor({ ...base, exe: inside, stat: () => 'file' }), /lies inside the checkout/);
  assert.match(smoke.refusalFor({ ...base, stat: (p) => (p.endsWith('app') ? null : held.get(p) || null) }), /resources.app is not a folder/);
  assert.match(smoke.refusalFor({ ...base, stat: (p) => (p === out ? 'folder' : held.get(p) || null) }), /already exists/);
});

// Build issue 251: the matter is a folder that tools/demo-reset made before the app starts, so a path that is not one is refused.
test('the driver refuses a matter that is not a folder whether it is missing or a file', () => {
  const repo = path.resolve('/work/repo');
  const folder = path.resolve('/work/unzipped');
  const exe = path.join(folder, 'Court Bundler.exe');
  const matter = path.resolve('/work/smoke-root/matter');
  const base = { platform: 'win32', exe, out: path.resolve('/work/smoke'), matter, repo };
  const held = (kind) => (p) => (p === exe ? 'file' : p === path.join(folder, 'resources', 'app') ? 'folder' : p === matter ? kind : null);
  assert.equal(smoke.refusalFor({ ...base, stat: held('folder') }), null);
  for (const kind of [null, 'file', 'other']) {
    assert.equal(smoke.refusalFor({ ...base, stat: held(kind) }), `the matter folder ${matter} is not a folder, and the smoke test opens the matter it is given`, String(kind));
  }
});

// Build issue 251: the matter is made outside the zip, by tools/demo-reset, and outside the checkout.
test('the driver refuses a matter inside the extracted zip or inside the checkout and names which', () => {
  const repo = path.resolve('/work/repo');
  const folder = path.resolve('/work/unzipped');
  const exe = path.join(folder, 'Court Bundler.exe');
  const out = path.resolve('/work/smoke');
  const base = (matter) => ({ platform: 'win32', exe, out, matter, repo, stat: (p) => (p === exe ? 'file' : p === path.join(folder, 'resources', 'app') || p === matter ? 'folder' : null) });
  assert.equal(smoke.refusalFor(base(path.resolve('/work/smoke-root/matter'))), null);
  for (const [what, matter] of [['inside the zip', path.join(folder, 'matter')], ['deep inside the zip', path.join(folder, 'Court Bundler demo', 'matter')], ['the extracted folder itself', folder]]) {
    assert.match(smoke.refusalFor(base(matter)) || '', /^the matter folder .* lies inside the extracted zip .*, and the matter is made outside the zip$/, what);
  }
  for (const [what, matter] of [['inside the checkout', path.join(repo, 'matter')], ['the checkout itself', repo]]) {
    assert.match(smoke.refusalFor(base(matter)) || '', /^the matter folder .* lies inside the checkout .*, so the run would write its output there$/, what);
  }
  // A folder whose name only starts with two dots is not above the zip's folder.
  assert.match(smoke.refusalFor(base(path.join(folder, '..x'))) || '', /lies inside the extracted zip/);
  // A matter beside the zip, with the zip's name for a prefix, is not inside it.
  assert.equal(smoke.refusalFor(base(path.resolve('/work/unzipped-matter'))), null);
});

// Build issue 251: no release holds a demo, so an extracted zip that does is refused, whatever it is called and wherever the matter is.
test('the driver refuses an extracted zip that holds Court Bundler demo as a file or as a folder and says no release holds one', () => {
  const repo = path.resolve('/work/repo');
  const folder = path.resolve('/work/unzipped');
  const exe = path.join(folder, 'Court Bundler.exe');
  const out = path.resolve('/work/smoke');
  const matter = path.resolve('/work/smoke-root/matter');
  const held = (extra) => (p) => (p === exe ? 'file' : p === path.join(folder, 'resources', 'app') || p === matter ? 'folder' : p === path.join(folder, DEMO) ? extra : null);
  const base = { platform: 'win32', exe, out, matter, repo };
  assert.equal(smoke.refusalFor({ ...base, stat: held(null) }), null);
  for (const kind of ['folder', 'file', 'other']) {
    assert.equal(smoke.refusalFor({ ...base, stat: held(kind) }), `${path.join(folder, DEMO)} is in the extracted zip, and no release holds a demo`, kind);
  }
});

test('run on a PC that is not Windows, the command refuses at once with exit 2, and with no argument or a wrong one it prints its usage', { skip: process.platform === 'win32' && 'the command starts the app on Windows, so only a PC that is not Windows can see it refuse' }, () => {
  const run = (args) => spawnSync(process.execPath, [path.join(root, 'tools', 'smoke-windows'), ...args], { encoding: 'utf8' });
  let r = run(['--exe', '/x/Court Bundler.exe', '--out', '/x/out', '--matter', '/y/matter']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /smoke-windows: this runs on Windows only/);
  // The old call, with no matter, is a usage error that says so, so a script from before build issue 251 learns it here.
  for (const args of [[], ['--exe', 'a'], ['--bad'], ['--exe', '--out', 'b'], ['--exe', 'a', '--out', 'b'], ['--exe', 'a', '--out', 'b', '--matter']]) {
    r = run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /usage: node tools\/smoke-windows --exe <extracted folder>\\Court Bundler\.exe --out <new folder> --matter <matter folder>/);
  }
});

test('withPath sets the PATH under the spelling the environment already has, and never adds a second one', () => {
  assert.deepEqual(smoke.withPath({ Path: 'a', Other: 'x' }, 'b'), { Path: 'b', Other: 'x' });
  assert.deepEqual(smoke.withPath({ PATH: 'a' }, 'b'), { PATH: 'b' });
  assert.deepEqual(smoke.withPath({ Other: 'x' }, 'b'), { Other: 'x', PATH: 'b' });
});

test('the net-watch command names the exe, the app folder, a new output folder, the full Node path and both ports', () => {
  const c = smoke.netWatchCommand({ repo: 'D:\\a\\repo', exe: EXE, app: 'C:\\u\\resources\\app', out: 'C:\\o\\net-watch', nodeExe: 'C:\\node\\node.exe', remoteDebuggingPort: 9333, inspectPort: 9334 });
  assert.deepEqual(c.slice(0, 6), ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File']);
  assert.equal(c[6], 'D:\\a\\repo\\tools\\net-watch.ps1');
  const pairs = Object.fromEntries(c.slice(7).reduce((acc, x, i, all) => (i % 2 === 0 ? [...acc, [x, all[i + 1]]] : acc), []));
  assert.deepEqual(pairs, { '-Electron': EXE, '-App': 'C:\\u\\resources\\app', '-Out': 'C:\\o\\net-watch', '-Node': 'C:\\node\\node.exe', '-RemoteDebuggingPort': '9333', '-InspectPort': '9334' });
});

// The likely cause of the first run on GitHub (run 44728332091): the step's shell is PowerShell 7,
// whose PSModulePath holds its own module folders, and Node passed that on to Windows PowerShell 5.1,
// which then resolved Microsoft.PowerShell.Utility to PowerShell 7's copy and found no Get-FileHash.
// Microsoft's about_PSModulePath says a Windows PowerShell started through an intermediate process
// inherits that value, and that removing the variable lets it build its own. So net-watch's child has
// none. These tests show the environment the child is given, and not that 5.1 then finds Get-FileHash.
const PS7_MODULES = 'C:\\Users\\runner\\Documents\\PowerShell\\Modules;C:\\Program Files\\PowerShell\\Modules;c:\\program files\\powershell\\7\\Modules;C:\\Windows\\system32\\WindowsPowerShell\\v1.0\\Modules';

test('withoutPSModulePath drops the variable under any spelling of its name, keeps every other variable, and does not change the environment it is given', () => {
  for (const name of ['PSModulePath', 'PSMODULEPATH', 'psmodulepath', 'PsModulePath']) {
    const env = { Path: 'C:\\Windows', [name]: PS7_MODULES, Other: 'x' };
    assert.deepEqual(smoke.withoutPSModulePath(env), { Path: 'C:\\Windows', Other: 'x' }, name);
    assert.equal(env[name], PS7_MODULES, `${name}: the given environment was changed`);
  }
  assert.deepEqual(smoke.withoutPSModulePath({ PSModulePath: 'a', PSMODULEPATH: 'b', Other: 'x' }), { Other: 'x' });
  assert.deepEqual(smoke.withoutPSModulePath({ Path: 'a', PSModulePathX: 'x', MyPSModulePath: 'y' }), { Path: 'a', PSModulePathX: 'x', MyPSModulePath: 'y' });
  assert.deepEqual(smoke.withoutPSModulePath({}), {});
});

test("net-watch's environment has no PSModulePath, no folder that holds Node on the PATH, and every other variable as it was", () => {
  const exists = (file) => file === 'C:\\Program Files\\nodejs\\node.exe';
  const given = { Path: 'C:\\Windows;C:\\Program Files\\nodejs;C:\\Windows\\System32', PSModulePath: PS7_MODULES, SystemRoot: 'C:\\Windows' };
  assert.deepEqual(smoke.netWatchEnvironment(given, exists), { Path: 'C:\\Windows;C:\\Windows\\System32', SystemRoot: 'C:\\Windows' });
  // The PATH is found under any spelling, and an environment with none gives an empty one.
  assert.deepEqual(smoke.netWatchEnvironment({ PATH: 'C:\\a;C:\\Program Files\\nodejs', pSmOdUlEpAtH: 'x' }, exists), { PATH: 'C:\\a' });
  assert.deepEqual(smoke.netWatchEnvironment({ PSModulePath: 'x' }, exists), { PATH: '' });
});

test('net-watch is started under the given Windows PowerShell, in the extracted folder, with its output kept, and with an environment that has no PSModulePath', () => {
  const calls = [];
  const child = { pid: 1234 };
  const input = { repo: 'D:\\a\\repo', exe: EXE, app: 'C:\\u\\resources\\app', out: 'C:\\o\\net-watch', nodeExe: 'C:\\node\\node.exe', remoteDebuggingPort: 9333, inspectPort: 9334, powershell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' };
  const env = { Path: 'C:\\Windows;C:\\node', PSModulePath: PS7_MODULES, RUNNER_TEMP: 'D:\\a\\_temp' };
  const started = smoke.startNetWatch({ ...input, spawn: (...call) => (calls.push(call), child), env, exists: (file) => file === 'C:\\node\\node.exe', cwd: 'C:\\u', logFile: 7 });
  assert.equal(started, child, 'the child that spawn made is given back');
  assert.equal(calls.length, 1);
  const [file, args, options] = calls[0];
  assert.deepEqual([file, ...args], smoke.netWatchCommand(input));
  assert.equal(file, input.powershell);
  assert.deepEqual(options, { cwd: 'C:\\u', env: { Path: 'C:\\Windows', RUNNER_TEMP: 'D:\\a\\_temp' }, stdio: ['ignore', 7, 7] });
  assert.equal(Object.keys(options.env).some((key) => key.toUpperCase() === 'PSMODULEPATH'), false);
});

test('the driver starts net-watch through smoke.startNetWatch, with the process environment and Windows PowerShell 5.1, hands it spawn unwrapped, and has no spawn call of its own for it', () => {
  const driver = read('tools/smoke-windows');
  assert.match(driver, /\bsmoke\.startNetWatch\(/);
  assert.match(driver, /^ {4}env: process\.env,$/m);
  // Windows PowerShell 5.1 is the one under System32\WindowsPowerShell\v1.0, not PowerShell 7 (pwsh).
  assert.match(driver, /^ {4}powershell: system32\('WindowsPowerShell', 'v1\.0', 'powershell\.exe'\),$/m);
  // spawnSync (for taskkill) stays. A call spawn( does not.
  assert.doesNotMatch(driver, /\bspawn\(/);
  // The child_process spawn is handed to startNetWatch as it is, the first property of its argument, and
  // not wrapped in a function or called through Reflect.apply that could give the child another environment.
  assert.match(driver, /\bsmoke\.startNetWatch\(\{\n {4}spawn,\n/);
  assert.doesNotMatch(driver, /netWatchCommand\(|withPath\(|pathWithoutNode\(/);
});

// Build issue 233: the exe the driver starts is the built Court Bundler.exe, so the hash it expects the panel to show is the pin's hash of that exe.
test("the driver holds the running exe's hash to the pin's hash of the built Court Bundler.exe", () => {
  const driver = read('tools/smoke-windows');
  assert.equal(PINS.built.field, 'courtBundlerExeSha256');
  assert.ok(driver.includes("const { PINS } = require('../app/main/exe-pin');"));
  assert.match(driver, / exeSha256: pin\[PINS\.built\.field\] \};$/m);
  assert.deepEqual(driver.match(/pin\.\w*Sha256|PINS\.electron/g), null, 'no other hash of the pin is read');
});

// Build issue 251: the matter comes from the argument. The driver names no folder of the zip for it.
test('the driver takes the matter from its argument outside the zip and names no demo folder of the zip', () => {
  // The driver's comments say the zip holds no demo, so its code alone is read for the folder's name.
  const driver = read('tools/smoke-windows').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.match(driver, /^ {2}const matter = path\.resolve\(given\.matter\);$/m);
  assert.match(driver, /smoke\.refusalFor\(\{ platform: process\.platform, exe, out, matter, repo: REPO, stat \}\)/);
  assert.match(driver, /smoke\.driveSteps\(\{ \.\.\.driver, matter, outputDir: path\.join\(matter, OUTPUT\)/);
  assert.doesNotMatch(driver, /Court Bundler demo/);
  assert.doesNotMatch(driver, /path\.join\(folder, '[^']*', 'matter'\)/, 'no matter is read from a folder of the zip');
  assert.ok(!read('tools/lib/smoke.js').includes("'Court Bundler demo'"), 'tools/lib/smoke.js does not spell out the old demo folder name, and takes it from tools/lib/portable.js');
});

test("the driver gives the closing its own call for the inspector's client and none of it in the call for the page's client", () => {
  const driver = read('tools/smoke-windows');
  assert.match(driver, /^ {4}closeInspector: \(\) => inspector && inspector\.close\(\),$/m);
  assert.match(driver, /^ {4}closeClients: \(\) => cdp && cdp\.close\(\),$/m);
  const clients = driver.slice(driver.indexOf('closeClients:'), driver.indexOf('stopApp:'));
  assert.doesNotMatch(clients, /inspector/);
});

test('freePorts gives two different positive whole ports', async () => {
  const [a, b] = await smoke.freePorts();
  assert.ok(Number.isInteger(a) && Number.isInteger(b) && a > 0 && b > 0 && a !== b);
});

test('tools/smoke-windows with no matter is a usage error that names --matter', { skip: process.platform === 'win32' && 'the command starts the app on Windows, so only a PC that is not Windows can see it refuse' }, () => {
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'smoke-windows'), '--exe', '/x/Court Bundler.exe', '--out', '/x/out'], { encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stderr, 'smoke-windows: name --exe, --out and --matter\nusage: node tools/smoke-windows --exe <extracted folder>\\Court Bundler.exe --out <new folder> --matter <matter folder>\n');
  assert.equal(r.stdout, '');
});

// ---- the arguments, the closing of the run and the exit code ----

test('parseArgs gives --exe and --out and --matter in any order and refuses an unknown name or a missing value or a value that is a flag or a name given twice or a missing flag', () => {
  assert.deepEqual(smoke.parseArgs(['--exe', 'a', '--out', 'b', '--matter', 'c']), { exe: 'a', out: 'b', matter: 'c' });
  assert.deepEqual(smoke.parseArgs(['--out', 'b', '--exe', 'a', '--matter', 'c']), { exe: 'a', out: 'b', matter: 'c' });
  assert.deepEqual(smoke.parseArgs(['--matter', 'c', '--out', 'b', '--exe', 'a']), { exe: 'a', out: 'b', matter: 'c' });
  const refused = [
    [['--bad', 'x'], /unknown argument --bad/],
    [['--exe', 'a', '--bad'], /unknown argument --bad/],
    [['--exe'], /--exe needs a value/],
    [['--exe', 'a', '--out'], /--out needs a value/],
    [['--exe', 'a', '--out', 'b', '--matter'], /--matter needs a value/],
    [['--exe', '', '--out', 'b', '--matter', 'c'], /--exe needs a value/],
    [['--exe', 'a', '--out', 'b', '--matter', ''], /--matter needs a value/],
    [['--exe', '--out', 'b', '--matter', 'c'], /--exe needs a value/],
    [['--exe', 'a', '--out', '--exe', '--matter', 'c'], /--out needs a value/],
    [['--exe', 'a', '--out', 'b', '--matter', '--exe'], /--matter needs a value/],
    [['--exe', 'a', '--exe', 'b', '--out', 'c', '--matter', 'd'], /--exe is given twice/],
    [['--out', 'a', '--exe', 'b', '--out', 'c', '--matter', 'd'], /--out is given twice/],
    [['--exe', 'a', '--out', 'b', '--matter', 'c', '--matter', 'd'], /--matter is given twice/],
    [['--exe', 'a', '--out', 'b'], /name --exe, --out and --matter/],
    [['--exe', 'a', '--matter', 'c'], /name --exe, --out and --matter/],
    [['--out', 'b', '--matter', 'c'], /name --exe, --out and --matter/],
    [['--exe', 'a'], /name --exe, --out and --matter/],
    [[], /name --exe, --out and --matter/],
  ];
  for (const [args, message] of refused) assert.throws(() => smoke.parseArgs(args), (e) => e instanceof smoke.SmokeError && message.test(e.message), args.join(' '));
});

// What the closing needs, as stand-ins that note each call. netWatchEnds says when net-watch ends: at
// 'start', when the app is 'quit', when the inspector's client is 'inspector let go' (as Node's wait at
// exit ends when its debugger client goes), when its page is 'closed', when the app is 'stopped', or
// never. quitFails and pageFails make the call to quit or to close the page reject, quitSilent and
// pageSilent leave it unanswered, and noInspector and noPage leave out what a run that never reached
// them has not got. watchWaits notes 'waiting on net-watch' each time the closing starts to wait on it.
function closing(netWatchEnds, { code = 0, quitFails = false, noInspector = false, noPage = false, quitSilent = false, pageSilent = false, pageFails = false, watchWaits = false } = {}) {
  const calls = [];
  let end;
  const ended = new Promise((resolve) => (end = resolve));
  const netWatchExit = watchWaits ? { then: (done, fail) => (calls.push('waiting on net-watch'), ended.then(done, fail)) } : ended;
  const happen = (what) => {
    calls.push(what);
    if (what === netWatchEnds) end(code);
  };
  if (netWatchEnds === 'start') end(code);
  const spec = {
    netWatchExit,
    quit: noInspector ? undefined : () => (happen('quit'), quitSilent ? new Promise(() => {}) : quitFails ? Promise.reject(new Error('socket closed')) : Promise.resolve()),
    closePage: noPage ? undefined : () => (happen('closed'), pageSilent ? new Promise(() => {}) : pageFails ? Promise.reject(new Error('the page is gone')) : Promise.resolve()),
    closeInspector: () => happen('inspector let go'),
    closeClients: () => calls.push('clients closed'),
    stopApp: () => happen('stopped'),
    stopNetWatch: () => calls.push('net-watch stopped'),
    say: (line) => calls.push(`said: ${line}`),
    // Each limit has its own value, so a line that names the wrong one shows.
    limits: { quitMs: 15, netWatchMs: 16, pageCloseMs: 15, afterCloseMs: 17, afterStopMs: 19 },
  };
  return { calls, spec };
}

test('the closing asks the app to quit, and a net-watch that ends then gives its own exit code and forces nothing', async () => {
  for (const code of [0, 1, 2]) {
    const { calls, spec } = closing('quit', { code });
    assert.deepEqual(await smoke.closeDown(spec), { code, forced: [], exit: code === 0 ? 0 : 1 });
    assert.deepEqual(calls, ['quit', 'inspector let go', 'clients closed']);
  }
});

// Node holds a process that was started with --inspect at its exit while a debugger client is still
// connected ("Waiting for the debugger to disconnect..."), so net-watch cannot end until the
// driver's client on the inspector goes (run 44744793298). These stand-ins end net-watch only when the
// inspector's client is let go, so a closing that lets it go after its wait on net-watch is red.
test('the closing lets the inspector go after the quit and before it waits on net-watch', async () => {
  const { calls, spec } = closing('inspector let go', { watchWaits: true });
  assert.deepEqual(await smoke.closeDown(spec), { code: 0, forced: [], exit: 0 });
  assert.deepEqual(calls, ['quit', 'inspector let go', 'waiting on net-watch', 'clients closed']);
});

test('the closing lets the inspector go after a quit that was refused or never answered and before the wait on net-watch', async () => {
  for (const [what, options, said] of [
    ['a quit that is refused', { quitFails: true }, 'said: asking the app to quit failed: socket closed'],
    ['a quit that is never answered', { quitSilent: true }, 'said: asking the app to quit had no answer within 15 ms'],
  ]) {
    const { calls, spec } = closing('inspector let go', { watchWaits: true, ...options });
    assert.deepEqual(await smoke.closeDown(spec), { code: 0, forced: [], exit: 0 }, what);
    assert.deepEqual(calls, ['quit', said, 'inspector let go', 'waiting on net-watch', 'clients closed'], what);
  }
});

test('the closing lets the inspector go when the run never reached its page and when a step failed', async () => {
  const noPage = closing('inspector let go', { watchWaits: true, noPage: true });
  assert.deepEqual(await smoke.closeDown(noPage.spec), { code: 0, forced: [], exit: 0 });
  assert.deepEqual(noPage.calls, ['quit', 'inspector let go', 'waiting on net-watch', 'clients closed']);
  const failed = closing('inspector let go', { watchWaits: true });
  assert.deepEqual(await smoke.closeDown({ ...failed.spec, failure: new smoke.SmokeError('a step failed') }), { code: 0, forced: [], exit: 1 });
  assert.deepEqual(failed.calls, ['quit', 'inspector let go', 'waiting on net-watch', 'clients closed']);
});

test('a closing given no call to let the inspector go still closes the page client after the page close', async () => {
  const { calls, spec } = closing('closed');
  assert.deepEqual(await smoke.closeDown({ ...spec, closeInspector: undefined }), { code: 0, forced: [], exit: 0 });
  assert.deepEqual(calls, ['quit', "said: net-watch did not end within 16 ms of the quit, so the app's page is closed", 'closed', 'clients closed']);
});

test('the closing lets the inspector go when the run never reached its inspector so there was no quit to ask', async () => {
  const { calls, spec } = closing('inspector let go', { watchWaits: true, noInspector: true });
  assert.deepEqual(await smoke.closeDown(spec), { code: 0, forced: [], exit: 0 });
  assert.deepEqual(calls, ['inspector let go', 'waiting on net-watch', 'clients closed']);
});

test('the closing closes the page of an app that did not quit when asked, and that is no force', async () => {
  const { calls, spec } = closing('closed');
  assert.deepEqual(await smoke.closeDown(spec), { code: 0, forced: [], exit: 0 });
  assert.deepEqual(calls, ['quit', 'inspector let go', "said: net-watch did not end within 16 ms of the quit, so the app's page is closed", 'closed', 'clients closed']);
});

test('an app that has to be stopped by its process ID is a forced stop, even when net-watch then ends with exit 0', async () => {
  const { calls, spec } = closing('stopped');
  assert.deepEqual(await smoke.closeDown(spec), { code: 0, forced: ['the app'], exit: 1 });
  assert.deepEqual(calls, ['quit', 'inspector let go', "said: net-watch did not end within 16 ms of the quit, so the app's page is closed", 'closed', 'clients closed', 'said: net-watch did not end within 17 ms of the page close, so the app is stopped by its process ID', 'stopped']);
});

test('a net-watch that does not end after the app is stopped is stopped with its tree, and the code is stopped', async () => {
  const { calls, spec } = closing('never');
  assert.deepEqual(await smoke.closeDown(spec), { code: 'stopped', forced: ['the app', 'net-watch'], exit: 1 });
  assert.deepEqual(calls, [
    'quit',
    'inspector let go',
    "said: net-watch did not end within 16 ms of the quit, so the app's page is closed",
    'closed',
    'clients closed',
    'said: net-watch did not end within 17 ms of the page close, so the app is stopped by its process ID',
    'stopped',
    "said: net-watch did not end within 19 ms of the app's stop, so it is stopped with its tree",
    'net-watch stopped',
  ]);
});

test('the closing runs with no inspector, no page, a quit that is refused or never answered and a page close that is never answered', async () => {
  for (const [what, options, ends, said] of [
    ['no inspector', { noInspector: true }, 'closed', null],
    ['no inspector and no page', { noInspector: true, noPage: true }, 'stopped', null],
    ['a quit that is refused', { quitFails: true }, 'quit', 'said: asking the app to quit failed: socket closed'],
    ['a quit that is never answered', { quitSilent: true }, 'closed', 'said: asking the app to quit had no answer within 15 ms'],
    ['a page close that is never answered', { pageSilent: true }, 'stopped', "said: closing the app's page had no answer within 15 ms"],
    ['a page close that is refused', { pageFails: true }, 'stopped', "said: closing the app's page failed: the page is gone"],
  ]) {
    const { calls, spec } = closing(ends, options);
    const done = await smoke.closeDown(spec);
    assert.equal(calls.filter((c) => /^said: (asking|closing)/.test(c)).join('|'), said || '', `${what}: what was said of the failed call`);
    assert.equal(done.code, 0, what);
    assert.equal(done.exit, ends === 'stopped' ? 1 : 0, what);
    assert.deepEqual(done.forced, ends === 'stopped' ? ['the app'] : [], what);
    assert.equal(calls.includes('quit'), !options.noInspector, what);
    assert.equal(calls.includes('closed'), !options.noPage && ends !== 'quit', what);
  }
});

test('the clients are closed before the app is stopped, and a stop with no process ID to stop is still a forced stop', async () => {
  const { calls, spec } = closing('never');
  await smoke.closeDown({ ...spec, stopApp: undefined });
  assert.ok(calls.indexOf('clients closed') >= 0 && calls.indexOf('clients closed') < calls.indexOf('said: net-watch did not end within 17 ms of the page close, so the app is left running, since its process ID was never read'));
  assert.ok(!calls.includes('stopped'));
  assert.ok(calls.includes('said: net-watch did not end within 17 ms of the page close, so the app is left running, since its process ID was never read'));
  assert.ok(!calls.some((c) => c.includes('stopped by its process ID')));
  assert.deepEqual(await smoke.closeDown({ ...closing('never').spec, stopApp: undefined }), { code: 'stopped', forced: ['the app', 'net-watch'], exit: 1 });
});

test('a step that failed gives exit 1 from the closing, whatever net-watch and the app then do', async () => {
  const failure = new smoke.SmokeError('a step failed');
  for (const ends of ['quit', 'closed', 'stopped', 'never']) {
    const { spec } = closing(ends);
    assert.equal((await smoke.closeDown({ ...spec, failure })).exit, 1, ends);
  }
  assert.equal((await smoke.closeDown({ ...closing('quit').spec, failure: null })).exit, 0);
  assert.equal((await smoke.closeDown(closing('quit').spec)).exit, 0, 'no failure given');
});

test('the exit code is 0 only when no step failed, net-watch ended with exit 0 and nothing was forced', () => {
  assert.equal(smoke.exitCode({ failure: null, code: 0, forced: [] }), 0);
  assert.equal(smoke.exitCode({ failure: new Error('a step'), code: 0, forced: [] }), 1);
  assert.equal(smoke.exitCode({ failure: null, code: 1, forced: [] }), 1, 'a network call, which net-watch reports with exit 1');
  assert.equal(smoke.exitCode({ failure: null, code: 'stopped', forced: [] }), 1, 'a timeout');
  assert.equal(smoke.exitCode({ failure: null, code: 0, forced: ['the app'] }), 1, 'an app that was stopped by force');
  assert.equal(smoke.exitCode({ failure: null, code: 0, forced: ['net-watch'] }), 1);
  for (const code of [undefined, null, '0', false]) assert.equal(smoke.exitCode({ failure: null, code, forced: [] }), 1, `a code of ${String(code)}`);
  assert.equal(smoke.exitCode({ failure: null, code: 0 }), 1, 'no list of forced stops');
});

test("net-watch's line in the steps says pass for exit 0, and fail with the exit code or the stop for anything else", () => {
  assert.equal(smoke.netWatchLine(0), 'net-watch: pass, its summary in net-watch/summary.txt');
  assert.equal(smoke.netWatchLine(1), 'net-watch: FAIL, exit 1, its summary in net-watch/summary.txt');
  assert.equal(smoke.netWatchLine('stopped'), 'net-watch: FAIL, it did not end in time and was stopped, its summary in net-watch/summary.txt');
});

test('a net-watch that ends before the run is over is a failure that names its exit, and one that ends while the run is closing is not', async () => {
  await assert.rejects(smoke.netWatchEndedEarly(Promise.resolve(3), () => false), (e) => e instanceof smoke.SmokeError && /net-watch ended with exit 3 before the run was done, see net-watch-console\.txt/.test(e.message));
  assert.equal(await smoke.netWatchEndedEarly(Promise.resolve(3), () => true), undefined);
  let quitting = false;
  const ended = smoke.netWatchEndedEarly(new Promise((resolve) => setImmediate(() => resolve(0))), () => quitting);
  quitting = true;
  assert.equal(await ended, undefined, 'the flag is read when net-watch ends, and not when the call is made');
});

test("a failure that is not a step's is said as a line of its own, and a step's failure, which runSteps has said, is not said again", () => {
  assert.equal(smoke.failureLine(new Error('socket hung up')), 'step the app opened and was read: FAIL, socket hung up');
  assert.equal(smoke.failureLine(new smoke.SmokeError('no window')), 'step the app opened and was read: FAIL, no window');
  assert.equal(smoke.failureLine('a thrown string'), 'step the app opened and was read: FAIL, a thrown string');
  const stepFailure = new smoke.SmokeError('step "x" failed: y');
  stepFailure.lines = ['step x: FAIL, y'];
  assert.equal(smoke.failureLine(stepFailure), null);
});

// ---- the targets and the screenshots ----

test('the PDF window is the first page target on app://pdf/, and no other target', () => {
  const ui = { type: 'page', url: smoke.UI_URL };
  const pdf = { type: 'page', url: 'app://pdf/b1/Check%20report.pdf', id: 1 };
  assert.equal(smoke.pdfTarget([ui, pdf, { ...pdf, id: 2 }]), pdf);
  for (const list of [[], [ui], [{ type: 'other', url: pdf.url }], [{ type: 'page', url: 'app://pdfx/b1/x.pdf' }], [{ type: 'page', url: 'https://example.com/app://pdf/' }]]) assert.equal(smoke.pdfTarget(list), undefined);
});

test('the wait for the PDF window gives its URL, and names the limit when none opens', async () => {
  let reads = 0;
  const list = async () => (reads += 1) < 3 ? [{ type: 'page', url: smoke.UI_URL }] : [{ type: 'page', url: smoke.UI_URL }, { type: 'page', url: 'app://pdf/b1/x.pdf' }];
  assert.equal(await smoke.pdfWindowUrl(list, { timeoutMs: 1000, everyMs: 1, ...clock() }), 'app://pdf/b1/x.pdf');
  assert.equal(reads, 3);
  await assert.rejects(smoke.pdfWindowUrl(async () => [], { timeoutMs: 50, everyMs: 10, ...clock() }), /the PDF window on the debugging port did not come true within 50 ms/);
});

// A stand-in for the window's debugging client, the listing of targets and the saving of a shot.
function shooting({ targets = [], shotFails = false, openFails = false } = {}) {
  const calls = [];
  const page = { id: 'page' };
  const client = { id: 'pdf client', close: () => calls.push('pdf client closed') };
  return {
    calls,
    screenshot: smoke.screenshotter({
      page,
      list: async () => (calls.push('listed'), targets),
      open: async (url) => (calls.push(`opened ${url}`), openFails ? Promise.reject(new smoke.SmokeError(`could not connect to ${url}`)) : client),
      shoot: async (who, name) => {
        calls.push(`shot ${name} of ${who.id}`);
        if (shotFails) throw new smoke.SmokeError('the shot was refused');
      },
      say: (line, options) => calls.push(`said ${JSON.stringify(options)}: ${line}`),
    }),
  };
}

test('a screenshot of the main window is taken of the page, and a window that is not there is not looked for', async () => {
  const s = shooting();
  await s.screenshot('01-first-screen');
  assert.deepEqual(s.calls, ['shot 01-first-screen of page']);
});

test("a screenshot of the PDF window is taken through a client of its own, which is closed when the shot is taken and when it fails", async () => {
  const targets = [{ type: 'page', url: smoke.UI_URL }, { type: 'page', url: 'app://pdf/b1/x.pdf', webSocketDebuggerUrl: 'ws://127.0.0.1:1/p' }];
  let s = shooting({ targets });
  await s.screenshot('04-pdf-window', { pdfWindow: true });
  assert.deepEqual(s.calls, ['listed', 'opened ws://127.0.0.1:1/p', 'shot 04-pdf-window of pdf client', 'pdf client closed']);
  s = shooting({ targets, shotFails: true });
  await assert.rejects(s.screenshot('04-pdf-window', { pdfWindow: true }), /the shot was refused/);
  assert.equal(s.calls.at(-1), 'pdf client closed');
});

test('a screenshot that cannot be taken throws, unless it is optional, and then it is said through say with the stderr option, with its name and a reason', async () => {
  for (const [what, make] of [
    ['no PDF window listed', () => shooting({ targets: [{ type: 'page', url: smoke.UI_URL }] })],
    ['a window that will not open', () => shooting({ targets: [{ type: 'page', url: 'app://pdf/b1/x.pdf', webSocketDebuggerUrl: 'ws://x' }], openFails: true })],
    ['a shot that is refused', () => shooting({ targets: [{ type: 'page', url: 'app://pdf/b1/x.pdf', webSocketDebuggerUrl: 'ws://x' }], shotFails: true })],
  ]) {
    await assert.rejects(make().screenshot('04-pdf-window', { pdfWindow: true }), smoke.SmokeError, `${what}: not optional`);
    const s = make();
    assert.equal(await s.screenshot('04-pdf-window', { pdfWindow: true, optional: true }), undefined, what);
    const said = s.calls.filter((c) => c.startsWith('said'));
    assert.equal(said.length, 1, what);
    assert.match(said[0], /^said \{"stderr":true\}: note: skipped the screenshot 04-pdf-window, which is optional: .+/, what);
  }
  const s = shooting({ targets: [{ type: 'page', url: smoke.UI_URL }] });
  await assert.rejects(s.screenshot('04-pdf-window', { pdfWindow: true }), /no PDF window is listed/);
  const shot = shooting({ shotFails: true });
  await assert.rejects(shot.screenshot('02-bundle-built', { optional: false }), /the shot was refused/);
  assert.equal(await shooting({ shotFails: true }).screenshot('02-bundle-built', { optional: true }), undefined);
});

// ---- the order of the steps ----

test('runSteps runs the steps in order, says each, and stops at the first that throws, naming it', async () => {
  const ran = [];
  const said = [];
  const lines = await smoke.runSteps([{ name: 'one', run: async () => ran.push(1) }, { name: 'two', run: async () => ran.push(2) }], { log: (l) => said.push(l) });
  assert.deepEqual(lines, ['step one: pass', 'step two: pass']);
  assert.deepEqual(said, lines);
  ran.length = 0;
  await assert.rejects(
    smoke.runSteps([{ name: 'one', run: async () => ran.push(1) }, { name: 'two', run: async () => { throw new Error('the page is blank'); } }, { name: 'three', run: async () => ran.push(3) }]),
    (e) => e.message === 'step "two" failed: the page is blank' && e.lines.join('|') === 'step one: pass|step two: FAIL, the page is blank',
  );
  assert.deepEqual(ran, [1]);
});

// A stand-in page and main process for driveSteps. what holds the faults to put in: noPdfOnDisk,
// noPdfWindow, panelEmpty, banner, blocked, filesLack, dialogNotReplaced, shownStatus (the status
// line after the report is shown), windowUrl (the PDF window's URL), savedInputs (the saved inputs
// the bundle screen lists, by name), noPress (the press of state-agreed finds no such item), rows
// (the row count of a table by its id), bundleStatus,
// bundleTables and bundleShow (what the page reads after the bundle's build, as the wait for it
// reads them), checkStatus, checkTables and checkShow (the same for the check run), panelStatus
// (the status line after the panel is read again) and panelFiles (the files its list holds). openedStatus
// is the status line once the matter is chosen and read, which is "Opened the matter matter." when the page is
// good (the folder of the matter given to driveSteps is named matter).
function standIn(t, what = {}) {
  const matter = tempDir(t);
  const outputDir = path.join(matter, OUTPUT);
  const state = { status: '', clicked: [], expressions: [], mainExpressions: [], screenshots: [], matterOpen: false, refreshed: false };
  // The bundle goes in the output folder, and the check report where engine/report puts it.
  const pdf = (name, folder = outputDir) => !what.noPdfOnDisk && writeFile(path.join(folder, name), '%PDF-1.7\n');
  // With slowMatter, the page reads the users and the panel after it lists the saved inputs: for
  // three readings the top bar names no acting user, the notice has no banner of the lock, and the
  // status line says it is reading. With lateLock the status line is empty for those readings, as
  // it is while the page reads the users and the lock, before it reads the panel.
  // With emptyFirst, the first reading once the matter is open names who acts and has the status line it had
  // before the page began to read this PC (empty), which is the line of every reading until the words come.
  // With actingLate, the first reading once the matter is open has the words and no acting user yet, and the
  // notice still holds the plain notice's sentence and not the lock's banner, as the page's top bar does until
  // the Deadlines screen has read the lock and drawn it (build issue 219, review N1).
  const screen = () => {
    if (state.matterOpen && what.actingLate && !state.acted) return (state.acted = true), { ...settled(), acting: '', banner: goodScreen().banner };
    if (state.matterOpen && what.emptyFirst && !state.emptied) return (state.emptied = true), { ...settled(), status: '' };
    return state.matterOpen && (what.slowMatter || what.lateLock) && (state.slow = (state.slow ?? 3) - 1) >= 0 ? { ...goodScreen(), status: what.lateLock ? '' : 'Reading this PC and the matter.' } : settled();
  };
  // what.screen changes the first screen's reading.
  const settled = () => ({ ...goodScreen(), electron: what.panelEmpty ? [] : goodScreen().electron, banner: state.matterOpen ? what.banner ?? BANNER : goodScreen().banner, acting: state.matterOpen ? 'Acting as Synthetic Staff One (staff).' : '', blockedCount: what.blocked && state.refreshed ? '3 requests blocked by the session\'s filter.' : goodScreen().blockedCount, status: state.status, ...what.screen });
  const page = {
    async eval(expression) {
      state.expressions.push(expression);
      const click = /^document\.getElementById\("([^"]+)"\)\.click\(\)$/.exec(expression);
      if (click) {
        const id = click[1];
        state.clicked.push(id);
        if (id === 'choose-matter') (state.matterOpen = true), (state.status = what.openedStatus ?? 'Opened the matter matter.');
        if (id === 'bundle-build') (state.status = what.bundleStatus ?? 'Built Agreed bundle.pdf.'), pdf('Agreed bundle.pdf');
        if (id === 'check-run') (state.status = what.checkStatus ?? 'Wrote Check report.pdf.'), pdf('Check report.pdf', reportsDir(matter));
        if (id === 'check-show') state.status = what.shownStatus ?? 'Check report.pdf is shown in the PDF window.';
        if (id === 'refresh') (state.status = what.panelStatus ?? ''), (state.refreshed = true);
        return undefined;
      }
      if (expression === smoke.SCREEN) return screen();
      if (expression.startsWith('(() => ({ ...')) return { ...screen(), files: what.panelFiles ?? (what.filesLack ? ['.court-bundler/x.json'] : ['court-bundler-output/Agreed bundle.pdf', 'court-bundler-output/reports/Check report.pdf']) };
      if (expression.includes('#bundle-built table')) return { status: state.status, tables: what.bundleTables ?? 1, show: what.bundleShow ?? true };
      if (expression.includes('#check-result table')) return { status: state.status, tables: what.checkTables ?? 1, show: what.checkShow ?? true };
      // The saved inputs are buttons of a list (build issue 203): their names are read, and
      // the one named state-agreed is pressed, by its name, in one expression.
      const saved = what.savedInputs ?? ['state-agreed', 'state-disputed'];
      const pressed = /^\(\(\) => \{ const b = \[\.\.\.document\.querySelectorAll\('#bundle-saved button\.pick'\)\]\.find\(\(x\) => x\.firstElementChild\.textContent === "([^"]+)"\); if \(!b\) return false; b\.click\(\); return true; \}\)\(\)$/.exec(expression);
      if (pressed) {
        if (what.noPress || !saved.includes(pressed[1])) return false;
        state.clicked.push(`the saved input ${pressed[1]}`);
        return true;
      }
      if (expression === "[...document.querySelectorAll('#bundle-saved button.pick')].map((b) => b.firstElementChild.textContent)") return saved;
      const rowsOf = /getElementById\("([^"]+)"\)\.rows\.length$/.exec(expression);
      if (rowsOf) return what.rows?.[rowsOf[1]] ?? 25;
      if (expression === "document.getElementById('status').textContent") return state.status;
      throw new Error(`the stand-in page has no answer for ${expression}`);
    },
    async screenshot(name, options) {
      state.screenshots.push([name, options]);
    },
    async pdfWindow() {
      if (what.noPdfWindow) throw new smoke.SmokeError('the PDF window on the debugging port did not come true within 60000 ms');
      return what.windowUrl ?? 'app://pdf/b1/Check%20report.pdf';
    },
  };
  const main = {
    async eval(expression) {
      state.mainExpressions.push(expression);
      return what.dialogNotReplaced ? 'undefined' : 'function';
    },
  };
  // Each wait has a clock of its own that moves only as it waits, so a wait that never comes true ends at once.
  const wait = (read, test, options) => smoke.waitFor(read, test, { ...options, ...clock(), timeoutMs: 300, everyMs: 1 });
  return { state, steps: smoke.driveSteps({ page, main, matter: 'C:\\smoke-root\\matter', outputDir, expect: EXPECT, expectBanner: BANNER, wait }) };
}

test('the drive goes from the first screen to the data panel in its five steps, pressing what a person presses and nothing it need not', async (t) => {
  const { state, steps } = standIn(t);
  const lines = await smoke.runSteps(steps);
  assert.equal(lines.length, 5);
  assert.ok(lines.every((l) => l.endsWith(': pass')), lines.join('\n'));
  // Moment 1's presses, as docs/building.md words them: state-agreed chosen in
  // "Saved inputs", then "Fill the form", then "Build the bundle".
  assert.deepEqual(state.clicked, ['choose-matter', 'show-bundle', 'the saved input state-agreed', 'bundle-fill', 'bundle-build', 'show-check', 'check-built', 'check-run', 'check-show', 'show-panel', 'refresh']);
  assert.deepEqual(state.screenshots, [['01-first-screen', undefined], ['02-bundle-built', undefined], ['03-check-report', undefined], ['04-pdf-window', { pdfWindow: true, optional: true }]]);
  // The first screen is read before any press: the panel filled with no press (the issue's step 4).
  const firstPress = state.expressions.findIndex((e) => e.includes('.click()'));
  assert.ok(firstPress > 0, 'the first screen was read before the first press');
  assert.ok(state.expressions.slice(0, firstPress).every((e) => e === smoke.SCREEN), 'the first screen was read with nothing pressed');
});

test('every id the drive reads or presses, written as getElementById, pairs or text, is in the app\'s page, and the folder dialog is answered with the matter', async (t) => {
  const { state, steps } = standIn(t);
  await smoke.runSteps(steps);
  const html = read('app/renderer/index.html');
  const ids = new Set();
  for (const e of [...state.expressions, smoke.SCREEN]) {
    for (const [, id] of e.matchAll(/(?:getElementById|pairs|text)\((?:"|')([^"']+)(?:"|')\)/g)) ids.add(id);
    // The result tables are read by selector.
    for (const [, id] of e.matchAll(/querySelectorAll\('#([^ ']+)/g)) ids.add(id);
  }
  for (const id of ['bundle-built', 'check-result', 'bundle-saved', 'files']) assert.ok(ids.has(id), `the scan of ids missed ${id}`);
  for (const id of ['where', 'electron', 'status', 'blocked-count', 'main-blocked-count', 'demo-banner', 'demo', 'release-marker', 'plain-notice']) assert.ok(ids.has(id), `the scan of ids missed ${id}`);
  // The screens and the rail's current item are read by selector, which the page holds.
  assert.ok(smoke.SCREEN.includes("querySelectorAll('main > section')") && smoke.SCREEN.includes(`querySelectorAll('#rail [aria-current="page"]')`));
  assert.ok(html.includes('<nav id="rail"') && /<main>\s*<section id="matter"/.test(html));
  assert.ok(ids.size > 15);
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `index.html has no id ${id}`);
  const dialog = state.mainExpressions.find((e) => e.includes('showOpenDialog'));
  assert.ok(dialog.includes('"C:\\\\smoke-root\\\\matter"') && dialog.includes(smoke.MAIN_ELECTRON));
  assert.ok(smoke.QUIT.endsWith('.app.quit()'));
});

test('a page that names who acts and empties its status line a little after the saved inputs are listed still passes, and is read at its end state', async (t) => {
  const { steps } = standIn(t, { slowMatter: true });
  const lines = await smoke.runSteps(steps);
  assert.ok(lines.every((l) => l.endsWith(': pass')), lines.join('\n'));
});

// Build issue 204: the notice holds the plain notice's sentence until the lock is read, and the status line
// is empty while the page reads the users and the lock. A banner read then is not the lock's.
test('a page whose status line is empty while it still reads the lock is not read until the words say the matter is open', async (t) => {
  const { steps } = standIn(t, { lateLock: true });
  const lines = await smoke.runSteps(steps);
  assert.ok(lines.every((l) => l.endsWith(': pass')), lines.join('\n'));
});

// The wait holds two things, the words and the top bar naming who acts (build issue 219, review N1). A reading that
// has the words and no acting user, with the plain notice still in the notice, is waited past, and the step passes
// on the reading after it. Without the second half the first reading is the one read, and its banner is not the lock's.
test('a page that has the words while its top bar names no acting user is not read until the top bar names who acts', async (t) => {
  const { steps, state } = standIn(t, { actingLate: true });
  const lines = await smoke.runSteps(steps);
  assert.ok(lines.every((l) => l.endsWith(': pass')), lines.join('\n'));
  assert.equal(state.acted, true, 'the page gave the reading that has the words and no acting user');
});

test('a socket that never opens rejects naming the limit', async () => {
  const Socket = class {
    constructor() {}
  };
  await assert.rejects(smoke.connect('ws://silent', { WebSocketClass: Socket, timeoutMs: 20 }), /ws:\/\/silent did not open in 20 ms/);
});

test('each fault of the drive turns the step that meets it red, and the run stops there', async (t) => {
  const faults = [
    ['the data panel never fills', { panelEmpty: true }, 'first screen', /the data panel filling did not come true within 300 ms/],
    ['the first screen reads otherwise once the panel has filled', { screen: { title: 'Electron' } }, 'first screen', /the window's title reads "Electron"/],
    ['the status line is empty once the matter is open', { openedStatus: '' }, 'the folder dialog', /the status line reads "" after the matter was opened, and not "Opened the matter matter\."/],
    ['the status line holds another line once the matter is open', { openedStatus: 'The users could not be read.' }, 'the folder dialog', /the status line reads "The users could not be read\." after the matter was opened, and not "Opened the matter matter\."/],
    ['the status line names another matter once it is open', { openedStatus: 'Opened the matter Other.' }, 'the folder dialog', /the status line reads "Opened the matter Other\." after the matter was opened/],
    ['the folder dialog is not replaced', { dialogNotReplaced: true }, 'the folder dialog', /gave "undefined" after the dialog was replaced/],
    ['the banner reads otherwise once the matter is open', { banner: 'Demo' }, 'the folder dialog', /the demo-mode banner reads "Demo"/],
    ['the bundle is not on disk', { noPdfOnDisk: true }, 'a bundle built', /Agreed bundle\.pdf cannot be read: ENOENT/],
    ['the PDF window does not open', { noPdfWindow: true }, 'the check report', /the PDF window on the debugging port did not come true/],
    ['the status line says another file is shown in the PDF window', { shownStatus: 'Agreed bundle.pdf is shown in the PDF window.' }, 'the check report', /the status line reads "Agreed bundle\.pdf is shown in the PDF window\.", and the report is Check report\.pdf/],
    ['the PDF window shows another file than the report', { windowUrl: 'app://pdf/b1/Agreed%20bundle.pdf' }, 'the check report', /the PDF window's address is "app:\/\/pdf\/b1\/Agreed%20bundle\.pdf", and the report is Check report\.pdf/],
    ['the saved inputs never list state-agreed', { savedInputs: ['state-disputed'] }, 'the folder dialog', /the saved inputs of the matter's bundle screen did not come true within 300 ms/],
    ['the list of saved inputs holds no state-agreed when it is pressed', { noPress: true }, 'a bundle built', /the list of saved inputs of the bundle screen holds no state-agreed to press/],
    ['the bundle screen lists no documents', { rows: { 'bundle-documents': 0 } }, 'a bundle built', /the bundle's documents filling did not come true within 300 ms/],
    ['the status line never says the bundle is built', { bundleStatus: 'Building the bundle.' }, 'a bundle built', /the bundle built did not come true within 300 ms/],
    ['the bundle shows no result table', { bundleTables: 0 }, 'a bundle built', /the bundle built did not come true within 300 ms/],
    ['the button to show the bundle stays disabled', { bundleShow: false }, 'a bundle built', /the bundle built did not come true within 300 ms/],
    ['the check form lists no file', { rows: { 'check-files': 0 } }, 'the check report', /the built bundle in the check form did not come true within 300 ms/],
    ['the status line never says the report was written', { checkStatus: 'Checking the bundle.' }, 'the check report', /the check run did not come true within 300 ms/],
    ['the check shows no result table', { checkTables: 0 }, 'the check report', /the check run did not come true within 300 ms/],
    ['the button to show the report stays disabled', { checkShow: false }, 'the check report', /the check run did not come true within 300 ms/],
    ['the status line never says a PDF is shown', { shownStatus: 'Wrote Check report.pdf.' }, 'the check report', /the status line saying a PDF is shown did not come true within 300 ms/],
    ['the status line of the panel never empties', { panelStatus: 'The data panel could not be read.' }, 'the data panel read again', /the panel read again did not come true within 300 ms/],
    ['the panel lists no file', { panelFiles: [] }, 'the data panel read again', /the panel read again did not come true within 300 ms/],
    ['something was blocked by the end', { blocked: true }, 'the data panel read again', /count of blocked requests reads/],
    ['the panel does not list the files the builds wrote', { filesLack: true }, 'the data panel read again', /do not list Agreed bundle\.pdf/],
  ];
  for (const [what, fault, step, message] of faults) {
    const { steps } = standIn(t, fault);
    const failed = await smoke.runSteps(steps).then(() => null, (e) => e);
    assert.ok(failed, `${what}: the drive passed`);
    assert.ok(failed.message.startsWith(`step "${steps.map((s) => s.name).find((n) => n.startsWith(step))}" failed`), `${what}: ${failed.message}`);
    assert.match(failed.message, message, what);
    const last = failed.lines[failed.lines.length - 1];
    assert.ok(last.includes(': FAIL, '), last);
  }
});
