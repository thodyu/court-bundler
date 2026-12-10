'use strict';

// The data panel's facts (app/main/panel.js, spec F5), from a test matter: where
// the matter's data lives, every file the app wrote for it with its time and
// SHA-256, the requests the filter cancelled with their addresses, the app and
// Electron versions, and the Electron checksum check against the pin: an exe
// named Court Bundler.exe against the pinned hash of the built exe, and any other
// against the pinned hash of Electron's own electron.exe (build issue 233, ruling 1).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { panelFacts, matches, differs } = require('../../app/main/panel');
const { BUILT_EXE, PINS, heldTo } = require('../../app/main/exe-pin');
const store = require('../../engine/store');
const { tempDir } = require('../tools/helpers');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// The words of the check for an exe started from a clone, Electron's own electron.exe, and for the built exe.
const MATCHES = "matches the pinned hash of Electron's electron.exe";
const DIFFERS = "does not match the pinned hash of Electron's electron.exe";
const BUILT_MATCHES = 'matches the pinned hash of Court Bundler.exe';
const BUILT_DIFFERS = 'does not match the pinned hash of Court Bundler.exe';
// The bytes of the two exes: Electron's own, and the one the portable build makes from it.
const ELECTRON_BYTES = 'synthetic electron.exe bytes';
const BUILT_BYTES = 'synthetic electron.exe bytes, with the icon written in';

// A matter with two events and one output, an electron.exe and its pin.
async function setUp(t, { pinHash } = {}) {
  const dir = tempDir(t);
  const matter = path.join(dir, 'root', 'Matter 1');
  fs.mkdirSync(matter, { recursive: true });
  const identity = { pc: 'PC-A', user: 'synthetic-user' };
  await store.writeEvent(store.eventsDir(matter), { type: 'field.set', field: 'title', value: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd' }, { ...identity, now: new Date('2026-10-01T01:00:00.000Z') });
  await store.writeEvent(store.eventsDir(matter), { type: 'field.set', field: 'court', value: 'State Courts' }, { ...identity, now: new Date('2026-10-01T01:00:01.000Z') });
  const out = path.join(matter, 'court-bundler-output');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'Agreed Bundle v1.pdf'), '%PDF-1.7 synthetic bundle');
  // A source document the firm keeps in the matter folder is not the app's.
  fs.writeFileSync(path.join(matter, 'letter.pdf'), '%PDF-1.7 synthetic letter');
  const exe = path.join(dir, 'electron', 'electron.exe');
  fs.mkdirSync(path.dirname(exe));
  fs.writeFileSync(exe, ELECTRON_BYTES);
  const pinPath = path.join(dir, 'electron-pin.json');
  fs.writeFileSync(pinPath, JSON.stringify({ version: '44.5.1', zipName: 'electron-v44.5.1-win32-x64.zip', zipSha256: 'a'.repeat(64), electronExeSha256: pinHash || sha(ELECTRON_BYTES), iconSha256: 'c'.repeat(64), courtBundlerExeSha256: sha(BUILT_BYTES), verifiedOn: '2026-10-20' }));
  const blockLog = [{ url: 'https://example.invalid/font.woff', time: '2026-10-22T01:00:00.000Z' }];
  const netLog = [
    { name: 'dns.lookup', target: 'example.invalid' },
    { name: 'fetch', target: 'http://127.0.0.1:9/' },
  ];
  const facts = (more) => panelFacts({ matter, cacheDir: path.join(dir, 'cache'), userData: path.join(dir, 'electron-data'), logsDir: path.join(dir, 'logs'), blockLog, netLog, exePath: exe, pinPath, appVersion: '0.0.0', electronVersion: '44.5.1', ...more });
  return { dir, matter, out, exe, pinPath, facts };
}

test('the panel shows where the matter data lives: the matter folder, the output folder and the local cache', async (t) => {
  const { dir, matter, out, facts } = await setUp(t);
  const f = await facts();
  assert.deepEqual(f.where, { matter, output: out, cache: path.join(dir, 'cache'), logs: path.join(dir, 'logs'), electron: path.join(dir, 'electron-data') });
});

test('the panel lists every file the app wrote for the matter, with its time and SHA-256, and no other file', async (t) => {
  const { matter, facts } = await setUp(t);
  const f = await facts();
  const events = fs.readdirSync(store.eventsDir(matter)).sort();
  assert.equal(events.length, 2);
  assert.deepEqual(
    f.files.map((x) => x.file),
    [...events.map((e) => `.court-bundler/events/${e}`), 'court-bundler-output/Agreed Bundle v1.pdf'],
  );
  for (const x of f.files) {
    const full = path.join(matter, ...x.file.split('/'));
    assert.equal(x.sha256, sha(fs.readFileSync(full)), x.file);
    assert.equal(x.size, fs.statSync(full).size);
    assert.equal(x.modified, fs.statSync(full).mtime.toISOString());
  }
});

test('the panel lists the same files and hashes after the local cache is deleted and the matter reopened (T5.2 at the panel)', async (t) => {
  const { dir, matter, facts } = await setUp(t);
  const cacheDir = path.join(dir, 'cache');
  await store.openMatter(matter, { cacheDir });
  const before = (await facts()).files;
  fs.rmSync(cacheDir, { recursive: true, force: true });
  await store.openMatter(matter, { cacheDir });
  assert.deepEqual((await facts()).files, before);
});

test('the panel shows the count of requests the filter cancelled with each address, and the main process calls the block stopped apart', async (t) => {
  const { facts } = await setUp(t);
  const f = await facts();
  assert.deepEqual(f.blocked, { count: 1, requests: [{ url: 'https://example.invalid/font.woff', time: '2026-10-22T01:00:00.000Z' }] });
  assert.deepEqual(f.mainBlocked, {
    count: 2,
    calls: [
      { name: 'dns.lookup', target: 'example.invalid' },
      { name: 'fetch', target: 'http://127.0.0.1:9/' },
    ],
  });
});

test('the panel shows the app version and the Electron version', async (t) => {
  const { facts } = await setUp(t);
  assert.deepEqual((await facts()).versions, { app: '0.0.0', electron: '44.5.1' });
});

// Build issue 233, ruling 1: the check says which pinned hash it holds the running exe to.
test("started from a clone with Electron's own electron.exe the check holds Electron's published hash and says so", async (t) => {
  const { exe, facts } = await setUp(t);
  const check = (await facts()).electronCheck;
  assert.deepEqual(check, { file: exe, pinned: sha(ELECTRON_BYTES), actual: sha(ELECTRON_BYTES), result: MATCHES, version: '44.5.1', verifiedOn: '2026-10-20' });
  assert.equal(matches(PINS.electron), MATCHES);
});

// The exe as the portable build ships it, with the folder's own name in any case, as Windows gives it.
for (const name of ['Court Bundler.exe', 'COURT BUNDLER.EXE']) {
  test(`run as the built ${name} the check holds the pinned hash of the built exe and says so`, async (t) => {
    const { dir, facts } = await setUp(t);
    const exe = path.join(dir, 'electron', name);
    fs.writeFileSync(exe, BUILT_BYTES);
    const check = (await facts({ exePath: exe })).electronCheck;
    assert.deepEqual(check, { file: exe, pinned: sha(BUILT_BYTES), actual: sha(BUILT_BYTES), result: BUILT_MATCHES, version: '44.5.1', verifiedOn: '2026-10-20' });
    assert.equal(matches(PINS.built), BUILT_MATCHES);
  });
}

test("a Court Bundler.exe that is Electron's own electron.exe under that name does not match and the check names the built exe's hash", async (t) => {
  const { dir, facts } = await setUp(t);
  const exe = path.join(dir, 'electron', 'Court Bundler.exe');
  fs.writeFileSync(exe, ELECTRON_BYTES);
  const check = (await facts({ exePath: exe })).electronCheck;
  assert.deepEqual(check, { file: exe, pinned: sha(BUILT_BYTES), actual: sha(ELECTRON_BYTES), result: BUILT_DIFFERS, version: '44.5.1', verifiedOn: '2026-10-20' });
  assert.equal(differs(PINS.built), BUILT_DIFFERS);
});

test("an electron.exe that holds the built exe's bytes does not match and the check names Electron's hash", async (t) => {
  const { exe, facts } = await setUp(t);
  fs.writeFileSync(exe, BUILT_BYTES);
  const check = (await facts()).electronCheck;
  assert.deepEqual(check, { file: exe, pinned: sha(ELECTRON_BYTES), actual: sha(BUILT_BYTES), result: DIFFERS, version: '44.5.1', verifiedOn: '2026-10-20' });
  assert.equal(differs(PINS.electron), DIFFERS);
});

test('a pin with no hash of the built exe shows that the built exe does not match and gives the reason', async (t) => {
  const { dir, pinPath, facts } = await setUp(t);
  const exe = path.join(dir, 'electron', 'Court Bundler.exe');
  fs.writeFileSync(exe, BUILT_BYTES);
  fs.writeFileSync(pinPath, JSON.stringify({ version: '44.5.1', electronExeSha256: sha(BUILT_BYTES) }));
  const check = (await facts({ exePath: exe })).electronCheck;
  assert.equal(check.result, BUILT_DIFFERS);
  assert.equal(check.pinned, null);
  assert.match(check.reason, /^the pin .* holds no courtBundlerExeSha256, the pinned hash of Court Bundler\.exe$/);
});

test('an exe is told as the built one by its file name alone and without regard to case', () => {
  assert.equal(BUILT_EXE, 'Court Bundler.exe');
  for (const built of ['Court Bundler.exe', 'C:\\Users\\runner\\Court Bundler 0.1.0 Windows\\Court Bundler.exe', 'C:/x/court bundler.EXE', '/home/a/Court Bundler.exe']) assert.equal(heldTo(built), PINS.built, built);
  for (const other of ['C:\\CourtBundler\\electron\\electron.exe', '/opt/electron/electron', 'C:\\x\\Court Bundler.exe.bak', 'C:\\x\\My Court Bundler.exe', 'C:\\Court Bundler.exe\\electron.exe', '']) assert.equal(heldTo(other), PINS.electron, other);
  assert.deepEqual([PINS.built.field, PINS.electron.field], ['courtBundlerExeSha256', 'electronExeSha256']);
});

test('with a changed pin, the check shows that the exe does not match', async (t) => {
  const { facts } = await setUp(t, { pinHash: 'b'.repeat(64) });
  const check = (await facts()).electronCheck;
  assert.equal(check.result, DIFFERS);
  assert.equal(check.pinned, 'b'.repeat(64));
  assert.equal(check.actual, sha(ELECTRON_BYTES));
});

test('a pin whose hash is in upper case, as Get-FileHash prints it, still matches', async (t) => {
  const { facts } = await setUp(t, { pinHash: sha(ELECTRON_BYTES).toUpperCase() });
  const check = (await facts()).electronCheck;
  assert.equal(check.result, MATCHES);
  assert.equal(check.pinned, sha(ELECTRON_BYTES));
});

test('a changed electron.exe, a pin that cannot be read and a pin with no hash each show that the exe does not match, with the reason', async (t) => {
  const { exe, pinPath, facts } = await setUp(t);
  fs.writeFileSync(exe, 'synthetic electron.exe bytes, changed');
  assert.equal((await facts()).electronCheck.result, DIFFERS);
  fs.writeFileSync(pinPath, '{ not json');
  let check = (await facts()).electronCheck;
  assert.equal(check.result, DIFFERS);
  assert.match(check.reason, /the pin .* could not be read/);
  for (const notAPin of ['null', '7', '"text"', '[]']) {
    fs.writeFileSync(pinPath, notAPin);
    check = (await facts()).electronCheck;
    assert.equal(check.result, DIFFERS, notAPin);
    assert.match(check.reason, /holds no electronExeSha256, the pinned hash of Electron's electron\.exe$/, notAPin);
  }
  fs.writeFileSync(pinPath, JSON.stringify({ version: '44.5.1' }));
  check = (await facts()).electronCheck;
  assert.equal(check.result, DIFFERS);
  assert.match(check.reason, /holds no electronExeSha256, the pinned hash of Electron's electron\.exe$/);
  fs.rmSync(exe);
  check = (await facts()).electronCheck;
  assert.equal(check.result, DIFFERS);
});

test('with no matter open the panel still shows the cache, the versions and the check, and lists no file', async (t) => {
  const { dir, exe, pinPath } = await setUp(t);
  const f = await panelFacts({ matter: null, cacheDir: path.join(dir, 'cache'), userData: 'U', logsDir: 'L', blockLog: [], netLog: [], exePath: exe, pinPath, appVersion: '0.0.0', electronVersion: '44.5.1' });
  assert.equal(f.where.matter, null);
  assert.equal(f.where.output, null);
  assert.deepEqual(f.files, []);
  assert.equal(f.electronCheck.result, MATCHES);
  assert.equal(f.blocked.count, 0);
});

// Opening the Matter screen from the rail asks for these facts each time (build issue 201),
// so there a file that has not changed is not read in full again (reuseHashes).
// A file is known by its size and its times, and one written within the last two
// seconds is read again each time, since a later write might leave the times as
// they were. The data panel's Refresh and the Electron check never reuse a hash
// (ruling 18). The clock is given, so a test does not wait.
const LATER = () => Date.now() + 60_000;
const BEFORE_EVERYTHING = () => 0;
const RAIL = { clock: LATER, reuseHashes: true };
const REFRESH = { clock: LATER };

// Each file the panel opens to read in full, as paths from the test's folder.
function readsOf(t, dir) {
  const opened = [];
  const real = fs.createReadStream;
  t.mock.method(fs, 'createReadStream', (file, ...rest) => {
    opened.push(path.relative(dir, String(file)).split(path.sep).join('/'));
    return real.call(fs, file, ...rest);
  });
  return opened;
}

test('a second read of the facts does not read an unchanged file in full again, and gives the same facts', async (t) => {
  const { dir, facts } = await setUp(t);
  const opened = readsOf(t, dir);
  const first = await facts(RAIL);
  assert.equal(opened.length, 4, opened.join(', '));
  assert.ok(opened.includes('electron/electron.exe'), 'the first read hashes electron.exe');
  assert.ok(opened.includes('root/Matter 1/court-bundler-output/Agreed Bundle v1.pdf'), 'the first read hashes the output');
  opened.length = 0;
  assert.deepEqual(await facts(RAIL), first);
  assert.deepEqual(opened, []);
});

test('a file written to since the last read is read in full again, with its new hash, and the others are not', async (t) => {
  const { dir, out, facts } = await setUp(t);
  const opened = readsOf(t, dir);
  await facts(RAIL);
  opened.length = 0;
  const bundle = path.join(out, 'Agreed Bundle v1.pdf');
  fs.appendFileSync(bundle, ' and a third page');
  const after = await facts(RAIL);
  assert.deepEqual(opened, ['root/Matter 1/court-bundler-output/Agreed Bundle v1.pdf']);
  assert.equal(after.files.find((x) => x.file.endsWith('Agreed Bundle v1.pdf')).sha256, sha(fs.readFileSync(bundle)));
});

// A file's size, modified time and changed time each decide alone: a file
// system may not move one of them on a write. The output's stat is given by the
// test, old enough to be kept, and one of the three moves each time.
test('a change of the size, of the modified time or of the changed time alone is read in full again', async (t) => {
  const { dir, out, facts } = await setUp(t);
  const bundle = path.join(out, 'Agreed Bundle v1.pdf');
  const read = ['root/Matter 1/court-bundler-output/Agreed Bundle v1.pdf'];
  const given = { size: 10, mtimeMs: 1000, ctimeMs: 1000 };
  const real = fsp.stat;
  t.mock.method(fsp, 'stat', async (file, ...rest) => {
    const stat = await real.call(fsp, file, ...rest);
    return String(file) === bundle ? Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, given) : stat;
  });
  const opened = readsOf(t, dir);
  await facts(RAIL);
  opened.length = 0;
  await facts(RAIL);
  assert.deepEqual(opened, [], 'the unchanged file');
  for (const key of ['size', 'mtimeMs', 'ctimeMs']) {
    given[key] += 1;
    await facts(RAIL);
    assert.deepEqual(opened, read, `${key} moved alone`);
    opened.length = 0;
    await facts(RAIL);
    assert.deepEqual(opened, [], `${key} moved, then the file is as it was read`);
  }
});

test('a file written within the last two seconds is read in full each time, so a rewrite that leaves its size and times as they were is not missed', async (t) => {
  const { dir, facts } = await setUp(t);
  const opened = readsOf(t, dir);
  await facts({ ...RAIL, clock: BEFORE_EVERYTHING });
  assert.equal(opened.length, 4, opened.join(', '));
  opened.length = 0;
  await facts({ ...RAIL, clock: BEFORE_EVERYTHING });
  assert.equal(opened.length, 4, opened.join(', '));
});

// Either time inside the last two seconds is enough: a write moves both, but a
// file system may give one of them back as it was.
test('a file whose modified time or whose changed time alone is within the last two seconds is read in full each time', async (t) => {
  const { dir, out, facts } = await setUp(t);
  const bundle = path.join(out, 'Agreed Bundle v1.pdf');
  const read = ['root/Matter 1/court-bundler-output/Agreed Bundle v1.pdf'];
  const given = { mtimeMs: 1000, ctimeMs: 1000 };
  const real = fsp.stat;
  t.mock.method(fsp, 'stat', async (file, ...rest) => {
    const stat = await real.call(fsp, file, ...rest);
    return String(file) === bundle ? Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, given) : stat;
  });
  const opened = readsOf(t, dir);
  const clock = () => 100_000;
  for (const [recent, old] of [['mtimeMs', 'ctimeMs'], ['ctimeMs', 'mtimeMs']]) {
    Object.assign(given, { [recent]: 99_000, [old]: 1000 });
    for (let n = 0; n < 2; n += 1) {
      opened.length = 0;
      await facts({ ...RAIL, clock });
      assert.ok(opened.includes(read[0]), `${recent} is recent, read ${n + 1}: ${opened.join(', ')}`);
    }
  }
  // Both older than two seconds: kept.
  Object.assign(given, { mtimeMs: 97_000, ctimeMs: 97_999 });
  await facts({ ...RAIL, clock });
  opened.length = 0;
  await facts({ ...RAIL, clock });
  assert.ok(!opened.includes(read[0]), opened.join(', '));
});

test('a file the panel read and that was then removed is not listed, and one that comes back is read in full', async (t) => {
  const { dir, out, facts } = await setUp(t);
  const opened = readsOf(t, dir);
  const bundle = path.join(out, 'Agreed Bundle v1.pdf');
  await facts(RAIL);
  fs.rmSync(bundle);
  assert.equal((await facts(RAIL)).files.some((x) => x.file.endsWith('.pdf')), false);
  opened.length = 0;
  fs.writeFileSync(bundle, '%PDF-1.7 another synthetic bundle');
  const back = (await facts(RAIL)).files.find((x) => x.file.endsWith('.pdf'));
  assert.equal(back.sha256, sha('%PDF-1.7 another synthetic bundle'));
  assert.deepEqual(opened, ['root/Matter 1/court-bundler-output/Agreed Bundle v1.pdf']);
});

// Ruling 18: the kept hashes serve the rail's read only. The data panel's
// Refresh is a display of what the app wrote and of whether electron.exe is the
// pinned one, so it reads every file in full each time, as on main.
test("a read without reuseHashes, the data panel's Refresh, reads every file and electron.exe in full each time, even after a read that kept them", async (t) => {
  const { dir, facts } = await setUp(t);
  const opened = readsOf(t, dir);
  await facts(RAIL);
  assert.equal(opened.length, 4, opened.join(', '));
  opened.length = 0;
  await facts(RAIL);
  assert.deepEqual(opened, [], 'the rail read keeps them');
  for (let n = 1; n <= 2; n += 1) {
    await facts(REFRESH);
    assert.equal(opened.length, 4, `Refresh ${n}: ${opened.join(', ')}`);
    assert.ok(opened.includes('electron/electron.exe'), `Refresh ${n} hashes electron.exe`);
    assert.ok(opened.includes('root/Matter 1/court-bundler-output/Agreed Bundle v1.pdf'), `Refresh ${n} hashes the output`);
    opened.length = 0;
  }
});

// A file system that moves neither size nor times on a rewrite is the case a
// kept hash would miss. Refresh must show the bytes as they are.
test('a Refresh shows the hash of a file and of electron.exe as they are now, even when their size and times are as at the last read', async (t) => {
  const { out, exe, facts } = await setUp(t);
  const bundle = path.join(out, 'Agreed Bundle v1.pdf');
  const real = fsp.stat;
  t.mock.method(fsp, 'stat', async (file, ...rest) => {
    const stat = await real.call(fsp, file, ...rest);
    return [bundle, exe].includes(String(file)) ? Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { size: 10, mtimeMs: 1000, ctimeMs: 1000 }) : stat;
  });
  const before = await facts(RAIL);
  const sameLength = (file, text) => fs.writeFileSync(file, text.padEnd(fs.statSync(file).size, '.'));
  sameLength(bundle, '%PDF-1.7 rewritten');
  sameLength(exe, 'rewritten electron.exe bytes');
  const rail = await facts(RAIL);
  assert.deepEqual(rail.files, before.files, 'the rail read keeps the hashes of a file whose key is as it was');
  const refresh = await facts(REFRESH);
  const nowBundle = refresh.files.find((x) => x.file.endsWith('.pdf'));
  assert.equal(nowBundle.sha256, sha(fs.readFileSync(bundle)));
  assert.notEqual(nowBundle.sha256, before.files.find((x) => x.file.endsWith('.pdf')).sha256);
  assert.equal(refresh.electronCheck.actual, sha(fs.readFileSync(exe)));
  assert.equal(refresh.electronCheck.result, DIFFERS);
});
