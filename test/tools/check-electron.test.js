'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { root, tempDir, writeFile, runTool } = require('./helpers');
const { makeZip } = require('./zip-helper');
const { parseShasums, checkElectron, ElectronCheckError, PIN_COMMAND } = require('../../tools/lib/electron');
const { ICON } = require('../../tools/lib/icon');
const { writeExeIcon } = require('../../tools/lib/exe-icon');
const { EXE_SIZES, makeExe, solidIcon, iconOf, exeIconOf } = require('./pe-helper');

const VERSION = '44.5.1';
const ZIP_NAME = `electron-v${VERSION}-win32-x64.zip`;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// The fake electron.exe is the small program test/tools/pe-helper.js makes by hand, since the pin also
// holds the hash of that exe with the app's icon written into it (build issue 233).
const EXE = makeExe();
const APP_ICON = fs.readFileSync(path.join(root, ICON));
const entries = [
  { name: 'electron.exe', data: EXE, method: 'deflate' },
  { name: 'LICENSE', data: 'synthetic licence\n' },
  { name: 'resources/', data: '' },
  { name: 'resources/default_app.asar', data: Buffer.alloc(4096, 7), method: 'deflate' },
];

// A download folder, a destination and a pin path, all inside one temporary folder.
function setup(t, { zip = makeZip(entries), line } = {}) {
  const base = tempDir(t);
  const folder = path.join(base, 'download');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, ZIP_NAME), zip);
  const sums = line === undefined ? `${sha256(zip)}  ${ZIP_NAME}\n` : line(sha256(zip));
  fs.writeFileSync(path.join(folder, 'SHASUMS256.txt'), sums);
  return { base, folder, zip, dest: path.join(base, 'unpacked'), pin: path.join(base, 'pin', 'electron-pin.json') };
}

function run(s, extra = []) {
  return runTool('check-electron', [s.folder, '--dest', s.dest, '--pin', s.pin, ...extra]);
}

function assertNothingWritten(s) {
  assert.equal(fs.existsSync(s.dest), false, 'destination folder exists');
  assert.equal(fs.existsSync(s.pin), false, 'pin file exists');
  const leftovers = fs.readdirSync(s.base).filter((n) => n !== 'download');
  assert.deepEqual(leftovers, [], 'stray files beside the destination');
}

test('a matching hash passes, unpacks the zip and writes the pin', (t) => {
  const s = setup(t);
  const r = run(s);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(fs.readFileSync(path.join(s.dest, 'electron.exe')), EXE);
  assert.equal(fs.readFileSync(path.join(s.dest, 'LICENSE'), 'utf8'), 'synthetic licence\n');
  assert.equal(fs.readFileSync(path.join(s.dest, 'resources', 'default_app.asar')).length, 4096);

  const pin = JSON.parse(fs.readFileSync(s.pin, 'utf8'));
  assert.deepEqual(Object.keys(pin), ['version', 'zipName', 'zipSha256', 'electronExeSha256', 'iconSha256', 'courtBundlerExeSha256', 'verifiedOn']);
  assert.equal(pin.version, VERSION);
  assert.equal(pin.zipName, ZIP_NAME);
  assert.equal(pin.zipSha256, sha256(s.zip));
  assert.equal(pin.electronExeSha256, sha256(EXE));
  assert.match(pin.verifiedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!fs.readFileSync(s.pin, 'utf8').includes('\r'));
});

// Build issue 233, ruling 1: beside Electron's own hash, the pin holds the hash of Court Bundler.exe as the portable
// build makes it, which is this electron.exe with the app's icon written into it, and the hash of that icon file.
test('the pin holds the hash of the icon file and of electron.exe with that icon written into it and the unpacked electron.exe is left as it came', (t) => {
  const s = setup(t);
  const r = run(s);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const pin = JSON.parse(fs.readFileSync(s.pin, 'utf8'));
  assert.equal(pin.iconSha256, sha256(APP_ICON));
  const built = writeExeIcon(EXE, APP_ICON);
  // The helper's own reader finds the app's icon, the six frames the exe takes of it, in the program whose hash the pin holds.
  assert.deepEqual(iconOf(built), exeIconOf(APP_ICON));
  assert.equal(pin.courtBundlerExeSha256, sha256(built));
  assert.notEqual(pin.courtBundlerExeSha256, pin.electronExeSha256);
  assert.deepEqual(fs.readFileSync(path.join(s.dest, 'electron.exe')), EXE);
  assert.deepEqual(r.stdout.split('\n').slice(0, 3), [
    `ok: ${ZIP_NAME} matches SHASUMS256.txt (${sha256(s.zip)})`,
    `electron.exe sha256 ${sha256(EXE)}`,
    `Court Bundler.exe sha256 ${sha256(built)}`,
  ]);
});

// Build issue 233, ruling 9: the exe takes six frames of the icon file, so a frame of another size in the file changes the pin's hash
// of the icon file and leaves its hash of Court Bundler.exe as it was.
test('the pin for an icon file with a 20 px frame more holds the hash of the whole file and of the exe with the six frames alone', (t) => {
  const s = setup(t);
  const six = solidIcon(EXE_SIZES, 0x66);
  const more = solidIcon([16, 20, 24, 32, 48, 64, 256], 0x66);
  const pin = checkElectron({ folder: s.folder, version: VERSION, dest: s.dest, pinPath: s.pin, icon: more });
  assert.equal(pin.iconSha256, sha256(more));
  const built = writeExeIcon(EXE, six);
  assert.deepEqual(iconOf(built), six);
  assert.equal(pin.courtBundlerExeSha256, sha256(built));
});

test('an icon file that lacks one of the six frames fails by the frame it lacks and writes nothing', (t) => {
  const s = setup(t);
  assert.throws(
    () => checkElectron({ folder: s.folder, version: VERSION, dest: s.dest, pinPath: s.pin, icon: solidIcon([16, 24, 32, 48, 64], 0x66) }),
    (error) => {
      assert.ok(error instanceof ElectronCheckError, error.stack);
      assert.equal(error.message, `the app's icon cannot be written into the electron.exe of ${ZIP_NAME}, so the pin cannot hold the hash of Court Bundler.exe: the icon file holds 0 frames of 256 px, where Court Bundler.exe takes one of each of 16, 24, 32, 48, 64 and 256 px`);
      return true;
    },
  );
  assertNothingWritten(s);
});

test('checkElectron given no icon writes a pin of the Electron zip and electron.exe alone', (t) => {
  const s = setup(t);
  const pin = checkElectron({ folder: s.folder, version: VERSION, dest: s.dest, pinPath: s.pin, icon: null });
  assert.deepEqual(Object.keys(pin), ['version', 'zipName', 'zipSha256', 'electronExeSha256', 'verifiedOn']);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.pin, 'utf8')), pin);
});

test('an electron.exe the icon cannot be written into fails with a plain message and writes nothing', (t) => {
  const s = setup(t, { zip: makeZip([{ name: 'electron.exe', data: Buffer.from('synthetic electron.exe bytes') }, ...entries.slice(1)]) });
  const r = run(s);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^check-electron: the app's icon cannot be written into the electron\.exe of electron-v44\.5\.1-win32-x64\.zip, so the pin cannot hold the hash of Court Bundler\.exe: not a 64-bit Windows program this code reads: its first 2 bytes are not MZ\n$/);
  assertNothingWritten(s);
});

test('a changed byte in the zip fails with a non-zero exit and writes nothing', (t) => {
  const s = setup(t);
  const zipPath = path.join(s.folder, ZIP_NAME);
  const bytes = fs.readFileSync(zipPath);
  bytes[40] ^= 0xff;
  fs.writeFileSync(zipPath, bytes);
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /does not match/);
  assertNothingWritten(s);
});

test('a zip name missing from SHASUMS256.txt fails and writes nothing', (t) => {
  const s = setup(t, { line: (h) => `${h}  electron-v44.5.1-linux-x64.zip\n` });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /no line for electron-v44\.5\.1-win32-x64\.zip/);
  assertNothingWritten(s);
});

test('a line with the * binary marker before the name is read', (t) => {
  const s = setup(t, { line: (h) => `${h} *${ZIP_NAME}\n` });
  assert.equal(run(s).status, 0);
  assert.ok(fs.existsSync(s.pin));
});

test('CRLF line endings are read, among other lines', (t) => {
  const s = setup(t, {
    line: (h) => `${'a'.repeat(64)}  electron-v44.5.1-darwin-x64.zip\r\n${h} *${ZIP_NAME}\r\n${'b'.repeat(64)}  ffmpeg.zip\r\n`,
  });
  assert.equal(run(s).status, 0);
});

test('upper-case hex in the checksum file matches, and the pin holds lower case', (t) => {
  const s = setup(t, { line: (h) => `${h.toUpperCase()}  ${ZIP_NAME}\n` });
  assert.equal(run(s).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(s.pin, 'utf8')).zipSha256, sha256(s.zip));
});

test('two lines for the zip that disagree fail', (t) => {
  const s = setup(t, { line: (h) => `${h}  ${ZIP_NAME}\n${'0'.repeat(64)}  ${ZIP_NAME}\n` });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assertNothingWritten(s);
});

test('a missing zip or checksum file is a plain failure', (t) => {
  const s = setup(t);
  fs.rmSync(path.join(s.folder, 'SHASUMS256.txt'));
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /SHASUMS256\.txt/);
  assertNothingWritten(s);
});

test('a matching zip with no electron.exe fails and writes nothing', (t) => {
  const s = setup(t, { zip: makeZip([{ name: 'LICENSE', data: 'x' }]) });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /electron\.exe/);
  assertNothingWritten(s);
});

test('a matching zip with an entry that leaves the folder fails and writes nothing', (t) => {
  const s = setup(t, { zip: makeZip([...entries, { name: '../escape.txt', data: 'x' }]) });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unsafe/);
  assertNothingWritten(s);
  assert.equal(fs.existsSync(path.join(s.base, 'escape.txt')), false);
});

test('a symbolic link entry fails and writes nothing', (t) => {
  const s = setup(t, { zip: makeZip([...entries, { name: 'link', data: 'target', mode: 0o120777 }]) });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assertNothingWritten(s);
});

test('a destination that already holds files is not touched', (t) => {
  const s = setup(t);
  writeFile(path.join(s.dest, 'keep.txt'), 'mine');
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(path.join(s.dest, 'keep.txt'), 'utf8'), 'mine');
  assert.equal(fs.existsSync(s.pin), false);
});

test('a zip with a bad entry checksum fails and writes nothing', (t) => {
  // The stored bytes of the electron.exe entry are changed after the zip is built, and the
  // checksum file is made from the changed zip, so the zip hash matches but the entry's CRC does not.
  const zip = makeZip([{ name: 'electron.exe', data: EXE }]);
  const at = zip.indexOf(EXE);
  zip[at] ^= 0x01;
  const s = setup(t, { zip });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /checksum/);
  assertNothingWritten(s);
});

test('parseShasums reads both separators, CRLF and upper case', () => {
  const h1 = 'a'.repeat(64);
  const h2 = 'B'.repeat(64);
  const map = parseShasums(`${h1}  one.zip\r\n\r\n${h2} *two.zip\n not a line\n`);
  assert.deepEqual([...map.entries()], [
    ['one.zip', [h1]],
    ['two.zip', [h2.toLowerCase()]],
  ]);
});

const noStack = (r) => assert.doesNotMatch(r.stderr, /\n\s+at .*\(|\.js:\d+/, 'a stack trace was printed');

test('a duplicate electron.exe entry fails and writes nothing', (t) => {
  const s = setup(t, { zip: makeZip([...entries, { name: 'electron.exe', data: 'another' }]) });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /same name/);
  noStack(r);
  assertNothingWritten(s);
});

test('a name that differs only in case is a duplicate too', (t) => {
  const s = setup(t, { zip: makeZip([...entries, { name: 'ELECTRON.EXE', data: 'another' }]) });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assertNothingWritten(s);
});

test('a file and a folder sharing a path fail with a plain message', (t) => {
  const s = setup(t, { zip: makeZip([...entries, { name: 'a', data: 'x' }, { name: 'a/b', data: 'y' }]) });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /conflicting/);
  noStack(r);
  assertNothingWritten(s);
});

test('a corrupt deflate stream fails with a plain message and writes nothing', (t) => {
  const bad = { name: 'bad.bin', data: Buffer.alloc(50), method: 'deflate', packed: Buffer.from('not deflate data') };
  const s = setup(t, { zip: makeZip([...entries, bad]) });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /bad\.bin/);
  noStack(r);
  assertNothingWritten(s);
});

test('bytes that are not a zip fail with a plain message when their hash matches', (t) => {
  const s = setup(t, { zip: Buffer.from('plain text, not a zip') });
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not a zip/);
  noStack(r);
  assertNothingWritten(s);
});

test('a pin that cannot be written fails with a plain message and leaves no unpacked folder', (t) => {
  const s = setup(t);
  // The pin's parent is a file, so the pin folder cannot be made.
  const blocker = path.join(s.base, 'blocker');
  fs.writeFileSync(blocker, 'a file');
  s.pin = path.join(blocker, 'electron-pin.json');
  const r = run(s);
  assert.notEqual(r.status, 0);
  noStack(r);
  assert.equal(fs.existsSync(s.dest), false, 'destination folder exists');
  assert.deepEqual(fs.readdirSync(s.base).sort(), ['blocker', 'download']);
});

test('a pin that fails at the last step removes the unpacked folder so a rerun can go ahead', (t) => {
  const s = setup(t);
  // The pin path is a folder, so renaming the finished pin file onto it fails.
  fs.mkdirSync(s.pin, { recursive: true });
  fs.writeFileSync(path.join(s.pin, 'keep'), 'x');
  const r = run(s);
  assert.notEqual(r.status, 0);
  noStack(r);
  assert.equal(fs.existsSync(s.dest), false, 'destination folder exists');
  assert.deepEqual(fs.readdirSync(path.dirname(s.pin)).sort(), ['electron-pin.json']);
});

test('T0.1 the committed pin names v44.5.1 and the zip hash published in its SHASUMS256.txt', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'tools', 'electron-pin.json'), 'utf8'));
  assert.equal(pin.version, '44.5.1');
  assert.equal(pin.zipName, 'electron-v44.5.1-win32-x64.zip');
  // The line for the zip in the release's SHASUMS256.txt.
  assert.equal(pin.zipSha256, '9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db');
  assert.match(pin.electronExeSha256, /^[0-9a-f]{64}$/);
  assert.match(pin.courtBundlerExeSha256, /^[0-9a-f]{64}$/);
  assert.notEqual(pin.courtBundlerExeSha256, pin.electronExeSha256);
});

// Build issue 233, ruling 4: the pin follows the icon. tools/check-electron writes iconSha256 and courtBundlerExeSha256
// together, from one icon file, so a committed icon file with another hash means the pin was written for another
// icon file. Its hash of Court Bundler.exe is then of that other file's six frames, which are the committed file's
// only when the two files differ in a frame the exe does not take (build issue 233's ruling 9). The message names
// the field that is stale for certain. This case needs no Electron, so it runs wherever the tests run.
const STALE = (what, field) => `${what}, so the pin's ${field} is stale. Write the pin again with: ${PIN_COMMAND}`;
test('the committed pin was written for the committed icon file', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'electron-pin.json'), 'utf8'));
  assert.equal(pin.iconSha256, sha256(APP_ICON), STALE(`${ICON} has SHA-256 ${sha256(APP_ICON)}, and tools/electron-pin.json was written for an icon file of SHA-256 ${pin.iconSha256}`, 'iconSha256'));
  assert.equal(STALE('x', 'iconSha256'), "x, so the pin's iconSha256 is stale. Write the pin again with: node tools/check-electron <download folder> --dest <new folder>");
});

// The same ruling on the bytes themselves, where the pinned Electron is at hand: the pinned hash of Court Bundler.exe
// is the hash of what the build's own step makes from the pinned electron.exe and the committed icon file.
const ELECTRON = process.env.CB_ELECTRON;
test('the committed pin holds the hash of Court Bundler.exe as it is made from the pinned electron.exe and the committed icon file', { skip: ELECTRON ? false : 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>' }, () => {
  const pin = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'electron-pin.json'), 'utf8'));
  const exe = fs.readFileSync(ELECTRON);
  assert.equal(sha256(exe), pin.electronExeSha256, `${ELECTRON} is not the pinned electron.exe`);
  const built = sha256(writeExeIcon(exe, APP_ICON));
  assert.equal(pin.courtBundlerExeSha256, built, STALE(`Court Bundler.exe made from the pinned electron.exe and ${ICON} has SHA-256 ${built}, and tools/electron-pin.json names ${pin.courtBundlerExeSha256}`, 'courtBundlerExeSha256'));
});

test('the day of verification is the local day, not the UTC one', () => {
  // 22:00 UTC on 19 October is 06:00 on 20 October in Singapore, and 22:00 UTC on
  // 4 January is 06:00 on 5 January, a one-digit month and day.
  const r = require('node:child_process').spawnSync(
    process.execPath,
    ['-e', `const { localDay } = require(${JSON.stringify(path.join(__dirname, '..', '..', 'tools', 'lib', 'electron'))}); console.log(['2026-10-19T22:00:00Z', '2027-01-04T22:00:00Z'].map((d) => localDay(new Date(d))).join(' '))`],
    { encoding: 'utf8', env: { ...process.env, TZ: 'Asia/Singapore' } },
  );
  assert.equal(r.stdout.trim(), '2026-10-20 2027-01-05', r.stderr);
});

test('a missing zip is a plain failure that names it, and writes nothing', (t) => {
  const s = setup(t);
  fs.rmSync(path.join(s.folder, ZIP_NAME));
  const r = run(s);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, new RegExp(`missing ${ZIP_NAME.replace(/\./g, '\\.')}`));
  noStack(r);
  assertNothingWritten(s);
});
