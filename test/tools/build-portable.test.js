'use strict';

// The portable build of build issue 116 (tools/build-portable and tools/lib/portable.js), on a synthetic
// Electron zip made here with the zip writer: a few small files, a fake electron.exe, a matching
// SHASUMS256.txt and pin. The fake electron.exe is the small program test/tools/pe-helper.js makes
// by hand, since the build writes the app's icon into it (build issue 233). Most cases build from a
// synthetic repository that holds one small file for each entry of the app's list and a small icon.
// The cases at the end build from this repository itself, to check what resources/app holds, that
// every require the app makes lands inside it, and that Court Bundler.exe carries the app's icon.
// The zip holds the app, Electron and its licence files only (build issue 251): no case here hands the
// build a demo root, and the cases on the zip's list, on the old call and on Electron's own zip hold that.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { root: REPO, tempDir, writeFile, runTool, filesUnder } = require('./helpers');
const { readEntries, extract, zipEntry, zipToBuffer } = require('../../tools/lib/zip');
const { APP_FILES, DEMO, buildPortable, buildAppFolder, zipAppFolder, traceRequires } = require('../../tools/lib/portable');
const { ICON, ICON_DARK, FRAMES, readIco } = require('../../tools/lib/icon');
const { checkElectron, PIN_COMMAND } = require('../../tools/lib/electron');
const { writeExeIcon } = require('../../tools/lib/exe-icon');
const { EXE_SIZES, makeExe, solidIcon, iconOf, exeIconOf, resourcesOf } = require('./pe-helper');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const VERSION = '44.5.1';
const ZIP_NAME = `electron-v${VERSION}-win32-x64.zip`;
const BUILT = 'Court Bundler 0.1.0 Windows.zip';
const EXE = makeExe();
// The icon of the synthetic repository, and this repository's own.
const SMALL_ICON = solidIcon(EXE_SIZES, 0xa0);
const APP_ICON = fs.readFileSync(path.join(REPO, ICON));
// A pin's two fields for the exe the build makes from EXE and an icon file.
const builtPin = (icon, exe = EXE) => ({ iconSha256: sha256(icon), courtBundlerExeSha256: sha256(writeExeIcon(exe, icon)) });
// Every resource of a program but its icon, to compare two programs by.
const otherResources = (exe) => resourcesOf(exe).filter((r) => r.type !== 3 && r.type !== 14).map(({ type, name, lang, data }) => [type, name, lang, data.toString('hex')]);

const ELECTRON = [
  ['electron.exe', EXE],
  ['LICENSE', 'synthetic Electron licence\n'],
  ['LICENSES.chromium.html', '<p>synthetic credits</p>\n'],
  ['locales/'],
  ['locales/en-GB.pak', Buffer.alloc(2048, 3)],
  ['resources/'],
  ['resources/default_app.asar', Buffer.alloc(4096, 7)],
];
const electronZip = (entries = ELECTRON) => zipToBuffer(entries.map(([name, data]) => zipEntry(name, data)));

// A package keeps a file whose name starts with a dot, and the repository's own folders do not.
const PACKAGE_DOT_FILE = '.npmignore';
const isPackage = (entry) => entry.startsWith('node_modules/');

// A repository holding one file for each entry of the app's list, an entry point that requires
// another of them, and files outside the list that the build must leave out.
function makeRepo(dir, pin, { version = '0.1.0' } = {}) {
  for (const entry of APP_FILES) {
    if (entry.endsWith('/')) {
      writeFile(path.join(dir, entry, 'index.js'), "'use strict';\n");
      writeFile(path.join(dir, entry, isPackage(entry) ? PACKAGE_DOT_FILE : '.gitkeep'), '');
    } else {
      writeFile(path.join(dir, entry), `synthetic ${entry}\n`);
    }
  }
  writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'court-bundler', version }));
  writeFile(path.join(dir, 'tools', 'electron-pin.json'), JSON.stringify(pin));
  writeFile(path.join(dir, ICON), SMALL_ICON);
  writeFile(path.join(dir, 'app', 'main', 'main.js'), "require('./index');\nrequire('electron');\nrequire('node:path');\n");
  writeFile(path.join(dir, 'app', 'preload', 'preload.js'), "require('electron');\n");
  for (const stray of ['test/a.test.js', 'fixtures/a.pdf', 'docs/spec.md', '.git/HEAD', 'tools/check', 'tools/lib/zip.js', 'node_modules/dev-only/index.js']) {
    writeFile(path.join(dir, stray), 'not for the build\n');
  }
}

// An Electron download folder, a pin, a repository and an output path that does not exist yet, all in
// one temporary folder. Each option changes one part.
function setup(t, { electron = electronZip(), sums, pin = (p) => p, repo = () => {} } = {}) {
  const base = tempDir(t);
  const electronFolder = path.join(base, 'download');
  fs.mkdirSync(electronFolder);
  fs.writeFileSync(path.join(electronFolder, ZIP_NAME), electron);
  fs.writeFileSync(path.join(electronFolder, 'SHASUMS256.txt'), sums === undefined ? `${sha256(electron)}  ${ZIP_NAME}\n` : sums);
  const thePin = pin({ version: VERSION, zipName: ZIP_NAME, zipSha256: sha256(electron), electronExeSha256: sha256(EXE), ...builtPin(SMALL_ICON), verifiedOn: '2026-10-30' });
  const root = path.join(base, 'repo');
  makeRepo(root, thePin);
  repo(root);
  return { base, electronFolder, root, output: path.join(base, 'out'), pin: thePin };
}

const build = (s) => buildPortable({ electronFolder: s.electronFolder, output: s.output, root: s.root });

// A refusal: one line that matches, and no output folder left behind.
function assertRefused(s, pattern) {
  assert.throws(
    () => build(s),
    (e) => {
      assert.match(e.message, pattern);
      assert.doesNotMatch(e.message, /\n/, 'the refusal is one line');
      return true;
    },
  );
  assert.equal(fs.existsSync(s.output), false, 'the output folder was left behind');
}

const fileNames = (zip) => readEntries(zip).filter((e) => !e.isDirectory).map((e) => e.name).sort();

test("a build holds exactly the listed files: Electron with electron.exe renamed and the app list in resources/app with each package's dot file and no .gitkeep", (t) => {
  const s = setup(t);
  build(s);
  assert.deepEqual(fs.readdirSync(s.output).sort(), [BUILT, 'SHA256SUMS.txt']);
  const zip = fs.readFileSync(path.join(s.output, BUILT));
  const app = APP_FILES.flatMap((entry) => (!entry.endsWith('/') ? [entry] : isPackage(entry) ? [`${entry}index.js`, `${entry}${PACKAGE_DOT_FILE}`] : [`${entry}index.js`]));
  const expected = [
    'Court Bundler.exe',
    'LICENSE',
    'LICENSES.chromium.html',
    'locales/en-GB.pak',
    'resources/default_app.asar',
    ...app.map((f) => `resources/app/${f}`),
    'resources/app/app/main/main.js',
    `resources/app/${ICON}`,
    'resources/app/app/preload/preload.js',
  ].sort();
  assert.deepEqual(fileNames(zip), expected);

  const dest = path.join(s.base, 'unpacked');
  extract(zip, dest);
  assert.equal(fs.readFileSync(path.join(dest, 'LICENSE'), 'utf8'), 'synthetic Electron licence\n');
  assert.equal(fs.readFileSync(path.join(dest, 'resources', 'app', 'tools', 'electron-pin.json'), 'utf8'), JSON.stringify(s.pin));
});

// Build issue 251: no release holds a demo. The zip is read back entry by entry, so a file or a folder under the
// demo's name fails here whatever put it there. The names come from the zip's own directory, not from the list above.
test('a zip built by buildPortable holds no file or folder named Court Bundler demo or under it in any case and no marker of a demo matter', (t) => {
  const s = setup(t);
  build(s);
  const zip = fs.readFileSync(path.join(s.output, BUILT));
  const names = readEntries(zip).map((e) => e.name);
  assert.ok(names.length > 10, 'the zip has entries to read');
  assert.equal(DEMO, 'Court Bundler demo');
  assert.deepEqual(names.filter((n) => n.toLowerCase().startsWith(`${DEMO.toLowerCase()}/`) || n.toLowerCase() === DEMO.toLowerCase()), []);
  assert.deepEqual(names.filter((n) => /(^|\/)court-bundler-demo-matter\.txt$/.test(n)), [], 'no marker of a demo matter');
  const dest = path.join(s.base, 'unpacked-demo');
  extract(zip, dest);
  assert.equal(fs.existsSync(path.join(dest, DEMO)), false);
  assert.deepEqual(fs.readdirSync(dest).sort(), ['Court Bundler.exe', 'LICENSE', 'LICENSES.chromium.html', 'locales', 'resources']);
});

// The Court Bundler.exe of a built zip, extracted beside the build.
function builtExe(s, output = s.output, dest = path.join(s.base, 'unpacked')) {
  extract(fs.readFileSync(path.join(output, BUILT)), dest);
  assert.equal(fs.existsSync(path.join(dest, 'electron.exe')), false);
  return fs.readFileSync(path.join(dest, 'Court Bundler.exe'));
}

// Build issue 233, ruling 1. The icon is read back from the exe by the helper's own reader.
test("the built Court Bundler.exe is electron.exe with the repository's icon file as its icon and its SHA-256 is the pin's courtBundlerExeSha256", (t) => {
  const s = setup(t);
  const result = build(s);
  const exe = builtExe(s);
  assert.deepEqual(iconOf(exe), SMALL_ICON);
  assert.notDeepEqual(iconOf(EXE), SMALL_ICON, 'the synthetic electron.exe starts with another icon');
  assert.deepEqual(otherResources(exe), otherResources(EXE));
  assert.equal(sha256(exe), s.pin.courtBundlerExeSha256);
  assert.equal(result.exeSha256, sha256(exe));
  assert.equal(result.electronExeSha256, s.pin.electronExeSha256);
  assert.notEqual(s.pin.courtBundlerExeSha256, s.pin.electronExeSha256);
});

// Ruling 2: Electron's published hash is still checked first, on electron.exe as it came, before the icon is written.
test("an electron.exe that is not Electron's pinned one is refused by its own hash even when the pin holds the hash of the exe the build would make from it", (t) => {
  // One byte of the program's code changed, in a zip whose hash the checksum file and the pin both give.
  const changed = Buffer.from(EXE);
  changed[600] ^= 0xff;
  const electron = electronZip(ELECTRON.map(([name, data]) => (name === 'electron.exe' ? [name, changed] : [name, data])));
  const s = setup(t, { electron, pin: (p) => ({ ...p, ...builtPin(SMALL_ICON, changed) }) });
  assertRefused(s, new RegExp(`^electron\\.exe has SHA-256 ${sha256(changed)}, and the pin in .* names ${sha256(EXE)} for Electron's own electron\\.exe$`));
});

test("an electron.exe that is not Electron's pinned one is refused by its hash before the icon write reads it", (t) => {
  // Bytes that are no program: the icon write would refuse them in its own words, were it reached.
  const electron = electronZip(ELECTRON.map(([name, data]) => (name === 'electron.exe' ? [name, Buffer.from('synthetic electron.exe bytes')] : [name, data])));
  const s = setup(t, { electron });
  assertRefused(s, /^electron\.exe has SHA-256 [0-9a-f]{64}, and the pin in .* names [0-9a-f]{64} for Electron's own electron\.exe$/);
});

// Ruling 3: the same Electron zip and the same icon file give the same exe, byte for byte.
test('two builds from the same Electron zip and icon give the same Court Bundler.exe byte for byte and the pin holds the hash both give', (t) => {
  const s = setup(t);
  build(s);
  const second = path.join(s.base, 'out-2');
  buildPortable({ electronFolder: s.electronFolder, output: second, root: s.root });
  const first = builtExe(s);
  const again = builtExe(s, second, path.join(s.base, 'unpacked-2'));
  assert.deepEqual(iconOf(first), SMALL_ICON);
  assert.deepEqual(again, first);
  assert.equal(sha256(first), s.pin.courtBundlerExeSha256);
});

// Ruling 4: the pin follows the icon. With another icon in the repository, the exe is no longer the pinned one.
test('a pin written for another icon is refused and the refusal names the command that writes the pin', (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, ICON), solidIcon(EXE_SIZES, 0xa1)) });
  assertRefused(s, new RegExp(`^Court Bundler\\.exe has SHA-256 [0-9a-f]{64} with the icon written into it, and the pin in .* names ${s.pin.courtBundlerExeSha256} for it\\. If the icon or the code that writes it changed, write the pin again with: node tools/check-electron <download folder> --dest <new folder>$`));
  assert.equal(PIN_COMMAND, 'node tools/check-electron <download folder> --dest <new folder>');
});

test('the pin that tools/check-electron writes for the Electron zip and the icon is one the build takes', (t) => {
  const s = setup(t);
  const pin = checkElectron({ folder: s.electronFolder, version: VERSION, dest: path.join(s.base, 'checked'), pinPath: path.join(s.root, 'tools', 'electron-pin.json'), verifiedOn: '2026-12-10', icon: SMALL_ICON });
  assert.deepEqual(pin, { ...s.pin, verifiedOn: '2026-12-10' });
  build(s);
  assert.deepEqual(iconOf(builtExe(s)), SMALL_ICON);
});

test('a repository with no icon file is refused', (t) => {
  const s = setup(t, { repo: (root) => fs.rmSync(path.join(root, ICON)) });
  assertRefused(s, /^the app needs app\/main\/court-bundler\.ico, and .* holds no such file$/);
});

test('an icon file that the icon write does not read is refused in one line', (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, ICON), 'not an icon') });
  assertRefused(s, /^the icon .*court-bundler\.ico cannot be written into Court Bundler\.exe: the icon to write is not an icon file this code reads: not an icon file: its first 4 bytes are not 0 0 1 0$/);
});

// Build issue 233, ruling 9: the exe takes the icon file's frames of 16, 24, 32, 48, 64 and 256 px and leaves any other
// frame to the windows, which get the whole file. The pin here was written for the six frames alone.
test('a repository whose icon file holds a 20 px frame more gives the Court Bundler.exe of the six frames alone and the same pin holds', (t) => {
  const more = solidIcon([16, 20, 24, 32, 48, 64, 256], 0xa0);
  const s = setup(t, { repo: (root) => writeFile(path.join(root, ICON), more) });
  const result = build(s);
  const exe = builtExe(s);
  assert.deepEqual(iconOf(exe), SMALL_ICON);
  assert.deepEqual(readIco(iconOf(exe)).map((f) => f.width), [16, 24, 32, 48, 64, 256]);
  assert.equal(sha256(exe), s.pin.courtBundlerExeSha256);
  assert.equal(result.exeSha256, s.pin.courtBundlerExeSha256);
  // The windows are given the whole file, with its frame of 20 px.
  assert.deepEqual(fs.readFileSync(path.join(s.base, 'unpacked', 'resources', 'app', ICON)), more);
});

test('an icon file that lacks one of the six frames is refused by the frame it lacks', (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, ICON), solidIcon([16, 24, 32, 64, 256], 0xa0)) });
  assertRefused(s, /^the icon .*court-bundler\.ico cannot be written into Court Bundler\.exe: the icon file holds 0 frames of 48 px, where Court Bundler\.exe takes one of each of 16, 24, 32, 48, 64 and 256 px$/);
});

test("SHA256SUMS.txt holds the zip's SHA-256 and name in the form SHASUMS256.txt takes", (t) => {
  const s = setup(t);
  const result = build(s);
  const zip = fs.readFileSync(path.join(s.output, BUILT));
  assert.equal(fs.readFileSync(path.join(s.output, 'SHA256SUMS.txt'), 'utf8'), `${sha256(zip)}  ${BUILT}\n`);
  assert.equal(result.zipSha256, sha256(zip));
});

test("the zip's name carries the version in the repository's package.json", (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, 'package.json'), JSON.stringify({ version: '2.3.4' })) });
  build(s);
  assert.deepEqual(fs.readdirSync(s.output).sort(), ['Court Bundler 2.3.4 Windows.zip', 'SHA256SUMS.txt']);
});

test('a version that is not x.y.z is refused before it names a file', (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, 'package.json'), JSON.stringify({ version: '../1.0.0' })) });
  assertRefused(s, /^package\.json's version "\.\.\/1\.0\.0" is not of the form x\.y\.z$/);
});

test('a damaged Electron zip, one byte changed after SHASUMS256.txt was saved, is refused', (t) => {
  const good = electronZip();
  const damaged = Buffer.from(good);
  damaged[40] ^= 0xff;
  const s = setup(t, { electron: damaged, sums: `${sha256(good)}  ${ZIP_NAME}\n` });
  assertRefused(s, /does not match SHASUMS256\.txt/);
});

test('a damaged Electron zip that its checksum line and the pin both match is refused when it is unpacked', (t) => {
  const cut = electronZip().subarray(0, 100);
  const s = setup(t, { electron: cut });
  assertRefused(s, /not a zip file/);
});

test('a missing Electron zip is refused', (t) => {
  const s = setup(t);
  fs.rmSync(path.join(s.electronFolder, ZIP_NAME));
  assertRefused(s, /^missing electron-v44\.5\.1-win32-x64\.zip in /);
});

test('an Electron zip with no electron.exe is refused', (t) => {
  const s = setup(t, { electron: electronZip(ELECTRON.filter(([name]) => name !== 'electron.exe')) });
  assertRefused(s, /holds no electron\.exe/);
});

for (const entry of ['LICENSE', 'tools/lib/licences.js', 'node_modules/tslib/']) {
  test(`a missing file of the app list, ${entry}, is refused`, (t) => {
    const s = setup(t);
    fs.rmSync(path.join(s.root, entry), { recursive: true });
    assertRefused(s, new RegExp(`^the app needs ${entry.replace(/\./g, '\\.')}, and .* holds no such (file|folder)$`));
  });
}

test('an app list folder that is a file is refused, and a file that is a folder', (t) => {
  const s = setup(t);
  fs.rmSync(path.join(s.root, 'engine'), { recursive: true });
  writeFile(path.join(s.root, 'engine'), 'a file\n');
  assertRefused(s, /^the app needs engine\/, and .* holds no such folder$/);
  const s2 = setup(t);
  fs.rmSync(path.join(s2.root, 'NOTICE'));
  fs.mkdirSync(path.join(s2.root, 'NOTICE'));
  assertRefused(s2, /^the app needs NOTICE, and .* holds no such file$/);
});

test("a pin whose zip SHA-256 is not the zip's is refused", (t) => {
  const s = setup(t, { pin: (p) => ({ ...p, zipSha256: '0'.repeat(64) }) });
  assertRefused(s, /^electron-v44\.5\.1-win32-x64\.zip has SHA-256 [0-9a-f]{64}, and the pin in .* names 0{64}$/);
});

test("a pin whose electron.exe SHA-256 is not the exe's is refused", (t) => {
  const s = setup(t, { pin: (p) => ({ ...p, electronExeSha256: 'f'.repeat(64) }) });
  assertRefused(s, /^electron\.exe has SHA-256 [0-9a-f]{64}, and the pin in .* names f{64} for Electron's own electron\.exe$/);
});

test("a pin whose Court Bundler.exe SHA-256 is not the built exe's is refused", (t) => {
  const s = setup(t, { pin: (p) => ({ ...p, courtBundlerExeSha256: 'f'.repeat(64) }) });
  assertRefused(s, /^Court Bundler\.exe has SHA-256 [0-9a-f]{64} with the icon written into it, and the pin in .* names f{64} for it\. /);
});

// A pin written before build issue 233 holds no hash of the built exe, and is refused when it is read, before anything is unpacked.
test('a pin with no SHA-256 of Court Bundler.exe is refused by the field it lacks', (t) => {
  const s = setup(t, { pin: ({ courtBundlerExeSha256, ...p }) => p });
  assertRefused(s, /^the pin .*electron-pin\.json has no courtBundlerExeSha256 of the form 64 lower-case hex digits$/);
});

test('a pin that cannot be read is refused', (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, 'tools', 'electron-pin.json'), '{ not json') });
  assertRefused(s, /^the pin .*electron-pin\.json cannot be read: /);
});

// A pin that parses, but empty, null, a list, or with a field missing or of the wrong form.
for (const [what, text, field] of [
  ['an empty object', '{}', 'version'],
  ['null', 'null', 'version'],
  ['a list', '[]', 'version'],
  ['a version not of the form x.y.z', null, 'version'],
  ['a zip SHA-256 that is not 64 hex digits', null, 'zipSha256'],
  ['an electron.exe SHA-256 that is missing', null, 'electronExeSha256'],
  ['a Court Bundler.exe SHA-256 in upper case', null, 'courtBundlerExeSha256'],
]) {
  test(`a pin holding ${what} is refused, naming the field`, (t) => {
    const s = setup(t, {
      pin: (p) => {
        if (text !== null) return p;
        const broken = { ...p, version: field === 'version' ? '44.5' : p.version, zipSha256: field === 'zipSha256' ? 'abc' : p.zipSha256 };
        if (field === 'electronExeSha256') delete broken.electronExeSha256;
        if (field === 'courtBundlerExeSha256') broken.courtBundlerExeSha256 = p.courtBundlerExeSha256.toUpperCase();
        return broken;
      },
      repo: (root) => {
        if (text !== null) writeFile(path.join(root, 'tools', 'electron-pin.json'), text);
      },
    });
    const form = field === 'version' ? 'x\\.y\\.z' : '64 lower-case hex digits';
    assertRefused(s, new RegExp(`^the pin .*electron-pin\\.json has no ${field} of the form ${form}$`));
  });
}

for (const [held, name] of [
  ['Court Bundler.exe', 'Court Bundler.exe'],
  ['resources/app/', 'resources/app'],
]) {
  test(`an Electron zip that already holds ${name} is refused, so nothing of Electron's is overwritten`, (t) => {
    const s = setup(t, { electron: electronZip([...ELECTRON, [held, held.endsWith('/') ? undefined : 'x']]) });
    assertRefused(s, new RegExp(`^the Electron zip already holds ${name}, which the build adds$`));
  });
}

// Build issue 251: the build adds no demo, and refuses an Electron zip that already holds one, so that no release
// can hold a file under the demo's name whatever the zip it was given.
for (const [what, entries] of [
  ['an empty folder', [['Court Bundler demo/']]],
  ['a folder with a file in it', [['Court Bundler demo/'], ['Court Bundler demo/matter/doc.pdf', '%PDF-1.7 synthetic\n']]],
  ['a file', [['Court Bundler demo', 'x']]],
]) {
  test(`an Electron zip that holds Court Bundler demo as ${what} is refused since no release holds a demo`, (t) => {
    const s = setup(t, { electron: electronZip([...ELECTRON, ...entries]) });
    assertRefused(s, /^the Electron zip holds Court Bundler demo, and no release holds a demo$/);
  });
}

test('a link inside an app list folder is refused, not followed', (t) => {
  const s = setup(t);
  fs.symlinkSync(s.base, path.join(s.root, 'engine', 'outside'));
  assertRefused(s, /^the app holds a link, .*outside, and the build copies only files and folders$/);
});

// The zip's names are held to what Windows writes as a file, and to no two that differ only in case, whatever folder of
// the app list they are under. (The demo's files were the first these guards read, until build issue 251.)
test('an app file name that Windows does not write as a file is refused', (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, 'engine', 'aux.txt'), 'x') });
  assertRefused(s, /^resources\/app\/engine\/aux\.txt is not a name Windows writes as a file$/);
});

test('two app file names that differ only in case are refused since Windows holds them as one', (t) => {
  const s = setup(t, { repo: (root) => { writeFile(path.join(root, 'engine', 'A.js'), 'x'); writeFile(path.join(root, 'engine', 'a.js'), 'y'); } });
  assertRefused(s, /^resources\/app\/engine\/a\.js and resources\/app\/engine\/A\.js differ only in case, and Windows holds them as one file$/);
});

test('two app file names that Windows folds to one by upper case (the long s and s) are refused', (t) => {
  // Windows compares names by its upper-case table, where ſ (U+017F) is S. In lower case it stays ſ.
  const s = setup(t, { repo: (root) => { writeFile(path.join(root, 'engine', 's.js'), 'x'); writeFile(path.join(root, 'engine', 'ſ.js'), 'y'); } });
  assertRefused(s, /^resources\/app\/engine\/ſ\.js and resources\/app\/engine\/s\.js differ only in case, and Windows holds them as one file$/);
});

test('an output folder that already exists is refused and left as it was', (t) => {
  const s = setup(t);
  writeFile(path.join(s.output, 'keep.txt'), 'mine');
  assert.throws(() => build(s), (e) => /^the output folder .* already exists\. Name a new one\.$/.test(e.message));
  assert.deepEqual(fs.readdirSync(s.output), ['keep.txt']);
  assert.equal(fs.readFileSync(path.join(s.output, 'keep.txt'), 'utf8'), 'mine');
});

test('a refusal after the output folder is made removes the parent folders the build made for it', (t) => {
  const s = setup(t, { pin: (p) => ({ ...p, electronExeSha256: 'f'.repeat(64) }) });
  s.output = path.join(s.base, 'new-parent', 'deeper', 'out');
  assertRefused(s, /^electron\.exe has SHA-256 /);
  assert.equal(fs.existsSync(path.join(s.base, 'new-parent')), false, 'new-parent was left behind');
  assert.ok(fs.existsSync(s.base));
});

test('a refusal leaves the parent folders that were there before, an empty one among them, and what they hold', (t) => {
  const s = setup(t, { pin: (p) => ({ ...p, electronExeSha256: 'f'.repeat(64) }) });
  writeFile(path.join(s.base, 'existing', 'keep.txt'), 'mine');
  fs.mkdirSync(path.join(s.base, 'existing', 'empty'));
  s.output = path.join(s.base, 'existing', 'empty', 'deeper', 'out');
  assertRefused(s, /^electron\.exe has SHA-256 /);
  assert.deepEqual(fs.readdirSync(path.join(s.base, 'existing')).sort(), ['empty', 'keep.txt']);
  assert.deepEqual(fs.readdirSync(path.join(s.base, 'existing', 'empty')), [], 'deeper, which the build made, is gone');
  // The output's own parent was there before, and is empty.
  s.output = path.join(s.base, 'existing', 'empty', 'out');
  assertRefused(s, /^electron\.exe has SHA-256 /);
  assert.ok(fs.existsSync(path.join(s.base, 'existing', 'empty')), 'the empty parent that was there before is gone');
});

test('a zip that reaches the disk shorter than the writer wrote is refused before it is hashed', (t) => {
  // A full disk can cut the last write short. Here every write to a file descriptor drops its last byte.
  const s = setup(t);
  const writeFileSync = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (target, data, ...rest) => (typeof target === 'number' && data.length > 0 ? writeFileSync(target, data.subarray(0, -1), ...rest) : writeFileSync(target, data, ...rest)));
  assertRefused(s, /^the zip .*Court Bundler 0\.1\.0 Windows\.zip is \d+ bytes on disk, and \d+ bytes were written to it$/);
});

test('a require in the app that does not resolve inside resources/app is refused before the zip is written', (t) => {
  const s = setup(t, { repo: (root) => writeFile(path.join(root, 'app', 'main', 'main.js'), "require('./index');\nrequire('./not-there');\n") });
  assertRefused(s, /^resources\/app fails the require check at 1 place, the first app\/main\/main\.js:2 "\.\/not-there", which resolves nowhere$/);
});

// traceRequires on a folder made here, laid out as resources/app.
function appDir(t, files) {
  const base = tempDir(t);
  const dir = path.join(base, 'resources', 'app');
  for (const [name, text] of Object.entries(files)) writeFile(path.join(base, name), text);
  return dir;
}

test('traceRequires follows require and require.resolve, and passes over electron and node: modules', (t) => {
  const dir = appDir(t, {
    'resources/app/app/main/main.js': "const a = require('./a');\nrequire('electron');\nrequire('node:fs');\nrequire.resolve('pkg/x.mjs');\n",
    'resources/app/app/main/a.js': "require( \"../../engine/b\" );\n",
    'resources/app/engine/b.js': "require('pkg');\n",
    'resources/app/node_modules/pkg/package.json': '{ "main": "index.js" }',
    'resources/app/node_modules/pkg/index.js': '',
    'resources/app/node_modules/pkg/x.mjs': "import './y.mjs';\n",
    'resources/app/app/preload/preload.js': "require('electron');\n",
  });
  const { reached, problems, unread } = traceRequires(dir);
  assert.deepEqual(problems, []);
  assert.deepEqual([...reached].sort(), ['app/main/a.js', 'app/main/main.js', 'app/preload/preload.js', 'engine/b.js', 'node_modules/pkg/index.js', 'node_modules/pkg/x.mjs']);
  assert.deepEqual(unread, ['node_modules/pkg/x.mjs'], 'the ES module whose imports are not followed');
});

test('traceRequires names a require that resolves outside resources/app, through a node_modules above it', (t) => {
  const dir = appDir(t, {
    'resources/app/app/main/main.js': "require('pkg');\n",
    'resources/app/app/preload/preload.js': '',
    'resources/node_modules/pkg/index.js': '',
  });
  assert.deepEqual(traceRequires(dir).problems, ['app/main/main.js:1 "pkg", which resolves outside resources/app']);
});

test('traceRequires names a require that resolves nowhere, and a missing entry point', (t) => {
  const dir = appDir(t, { 'resources/app/app/main/main.js': "\nrequire('./gone');\n" });
  const { reached, problems } = traceRequires(dir);
  assert.deepEqual(problems, ['app/main/main.js:2 "./gone", which resolves nowhere', 'app/preload/preload.js, an entry point, is missing']);
  assert.deepEqual([...reached], ['app/main/main.js'], 'a missing entry point is not reached');
});

test('traceRequires names a require it cannot read the name of, and a bare Node module name', (t) => {
  const dir = appDir(t, {
    'resources/app/app/main/main.js': "const name = './a';\nrequire(name);\nrequire(`./${name}`);\nrequire('fs');\n",
    'resources/app/app/preload/preload.js': '',
  });
  assert.deepEqual(traceRequires(dir).problems, [
    'app/main/main.js:2, a require whose module is not written out',
    'app/main/main.js:3, a require whose module is not written out',
    'app/main/main.js:4 "fs", which resolves outside resources/app',
  ]);
});

test('traceRequires names a bare Node module as outside resources/app even when the working folder is resources/app', (t) => {
  const dir = appDir(t, {
    'resources/app/app/main/main.js': "require('fs');\n",
    'resources/app/app/preload/preload.js': '',
    'resources/app/fs': '',
  });
  const before = process.cwd();
  t.after(() => process.chdir(before));
  process.chdir(dir);
  assert.deepEqual(traceRequires(dir).problems, ['app/main/main.js:1 "fs", which resolves outside resources/app']);
});

test('tools/build-portable refuses with exit 1 and one line on stderr and leaves no output folder', (t) => {
  // This repository's pin is the real Electron's, so the synthetic zip does not match it.
  const s = setup(t);
  const r = runTool('build-portable', [s.electronFolder, s.output]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^build-portable: electron-v44\.5\.1-win32-x64\.zip has SHA-256 [0-9a-f]{64}, and the pin in .* names [0-9a-f]{64}\n$/);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(s.output), false);
});

for (const [what, change, pattern] of [
  ['a missing Electron zip, refused by the Electron check', (s) => fs.rmSync(path.join(s.electronFolder, ZIP_NAME)), /^build-portable: missing electron-v44\.5\.1-win32-x64\.zip in .*\n$/],
  [
    'a cut Electron zip that SHASUMS256.txt matches, refused by the unzipper',
    (s) => {
      const cut = electronZip().subarray(0, 100);
      fs.writeFileSync(path.join(s.electronFolder, ZIP_NAME), cut);
      fs.writeFileSync(path.join(s.electronFolder, 'SHASUMS256.txt'), `${sha256(cut)}  ${ZIP_NAME}\n`);
    },
    /^build-portable: not a zip file: no end-of-archive record\n$/,
  ],
]) {
  test(`tools/build-portable refuses ${what} with exit 1 and one line`, (t) => {
    const s = setup(t);
    change(s);
    const r = runTool('build-portable', [s.electronFolder, s.output]);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, pattern);
    assert.equal(fs.existsSync(s.output), false);
  });
}

test('tools/build-portable lets an error that is no refusal surface as itself, with its stack, and exit 1', (t) => {
  // The output's parent is a file, so looking at the output folder fails with ENOTDIR.
  const s = setup(t);
  writeFile(path.join(s.base, 'a-file'), 'x');
  const r = runTool('build-portable', [s.electronFolder, path.join(s.base, 'a-file', 'out')]);
  assert.equal(r.status, 1, r.stderr);
  assert.doesNotMatch(r.stderr, /^build-portable: /);
  assert.match(r.stderr, /ENOTDIR/);
  assert.match(r.stderr, /\n\s+at /, 'the stack is shown');
});

const USAGE = [
  'usage: node tools/build-portable <electron folder> <output folder>',
  '       node tools/build-portable --folder-only <electron folder> <app folder>',
  '       node tools/build-portable --from-folder <app folder> <output folder>',
].join('\n');
for (const args of [[], ['a'], ['a', 'b', 'c', 'd'], ['--root', 'a'], ['--root', 'a', 'b']]) {
  test(`tools/build-portable with the arguments [${args.join(' ')}] is a usage error with exit 2`, () => {
    const r = runTool('build-portable', args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, new RegExp(`^build-portable: .*\\n${USAGE}\\n$`));
    assert.equal(r.stdout, '');
  });
}

for (const [args, option] of [
  [['a', 'b', '--from-folder'], '--from-folder'],
  [['--folder-only', '--from-folder', 'a', 'b'], '--from-folder'],
  [['a', '--folder-only', 'b'], '--folder-only'],
]) {
  test(`tools/build-portable with [${args.join(' ')}] says that ${option} is out of place`, () => {
    const r = runTool('build-portable', args);
    assert.equal(r.status, 2);
    assert.equal(r.stderr, `build-portable: ${option} goes first, and only one of --folder-only and --from-folder can be given\n${USAGE}\n`);
    assert.equal(r.stdout, '');
  });
}

// Build issue 251: the old call, <electron folder> <demo root> <output folder>, is a usage error that says the demo root is
// gone, and builds nothing, not even a zip with no demo. A script that still names a demo root learns it here.
test('tools/build-portable with the old three arguments is a usage error with exit 2 that says the demo root is gone and builds nothing', (t) => {
  const s = setup(t);
  const demoRoot = path.join(s.base, 'demo-root');
  fs.mkdirSync(demoRoot);
  const r = runTool('build-portable', [s.electronFolder, demoRoot, s.output]);
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stderr, `build-portable: was given 3 folders, and the demo root is gone: the zip holds no demo, so give the Electron folder and the output folder only\n${USAGE}\n`);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(s.output), false, 'nothing was built');
});

// Build issue 254: the folder the zip is made from can be built without zipping it, so that the Store package is made from
// the same folder, and the zip is then made from it.
const folderOf = (s, output = path.join(s.base, 'app')) => {
  const made = buildAppFolder({ electronFolder: s.electronFolder, output, root: s.root });
  return { ...made, folder: output };
};
const zipOf = (s, folder, output = s.output) => zipAppFolder({ folder, output, root: s.root });

test('the app folder is built without a zip and holds the files the zip of one build holds with Court Bundler.exe at the pinned hash', (t) => {
  const s = setup(t);
  build(s);
  const made = folderOf(s);
  assert.deepEqual(filesUnder(made.folder), fileNames(fs.readFileSync(path.join(s.output, BUILT))));
  assert.equal(sha256(fs.readFileSync(path.join(made.folder, 'Court Bundler.exe'))), s.pin.courtBundlerExeSha256);
  assert.equal(made.exeSha256, s.pin.courtBundlerExeSha256);
  assert.equal(made.electronExeSha256, s.pin.electronExeSha256);
  assert.deepEqual(fs.readdirSync(s.base).sort(), ['app', 'download', 'out', 'repo'], 'no staging folder is left');
});

test('the zip made from a folder built first is byte for byte the zip one build makes and its SHA256SUMS.txt is the same', (t) => {
  const s = setup(t);
  build(s);
  const output = path.join(s.base, 'out-2');
  const result = zipOf(s, folderOf(s).folder, output);
  assert.deepEqual(fs.readdirSync(output).sort(), [BUILT, 'SHA256SUMS.txt']);
  for (const name of [BUILT, 'SHA256SUMS.txt']) assert.ok(fs.readFileSync(path.join(output, name)).equals(fs.readFileSync(path.join(s.output, name))), name);
  assert.equal(result.exeSha256, s.pin.courtBundlerExeSha256);
});

test('a folder whose Court Bundler.exe is not at the pinned hash is not zipped', (t) => {
  const s = setup(t);
  const { folder } = folderOf(s);
  fs.appendFileSync(path.join(folder, 'Court Bundler.exe'), 'x');
  assert.throws(() => zipOf(s, folder), /^Error: Court Bundler\.exe has SHA-256 [0-9a-f]{64}, and the pin in .* names [0-9a-f]{64} for it$/);
  assert.equal(fs.existsSync(s.output), false);
});

test('a folder that holds the demo or lacks the app is not zipped', (t) => {
  const s = setup(t);
  const { folder } = folderOf(s);
  fs.mkdirSync(path.join(folder, DEMO));
  assert.throws(() => zipOf(s, folder), /^Error: the app folder .* holds Court Bundler demo, and no release holds a demo$/);
  fs.rmdirSync(path.join(folder, DEMO));
  fs.rmSync(path.join(folder, 'resources', 'app', 'app', 'preload', 'preload.js'));
  assert.throws(() => zipOf(s, folder), /^Error: resources\/app fails the require check at 1 place/);
  assert.equal(fs.existsSync(s.output), false);
});

test('a zip is not written inside the folder it is made from', (t) => {
  const s = setup(t);
  const { folder } = folderOf(s);
  assert.throws(() => zipOf(s, folder, path.join(folder, 'out')), /^Error: the output folder .* lies inside the app folder$/);
  assert.equal(fs.existsSync(path.join(folder, 'out')), false);
  // Windows holds names that differ only in case as one, so APP/out lies inside app there.
  const otherCase = path.join(path.dirname(folder), path.basename(folder).toUpperCase(), 'out');
  assert.throws(() => zipOf(s, folder, otherCase), /^Error: the output folder .* lies inside the app folder$/);
  assert.equal(fs.existsSync(otherCase), false);
});

test('an app folder that exists is refused and a refused folder build leaves nothing behind', (t) => {
  const s = setup(t);
  const output = path.join(s.base, 'app');
  writeFile(path.join(output, 'keep.txt'), 'mine');
  assert.throws(() => folderOf(s, output), /^Error: the output folder .* already exists\. Name a new one\.$/);
  assert.deepEqual(fs.readdirSync(output), ['keep.txt']);
  const bad = setup(t, { pin: (p) => ({ ...p, electronExeSha256: 'f'.repeat(64) }) });
  assert.throws(() => folderOf(bad, path.join(bad.base, 'new-parent', 'app')), /^Error: electron\.exe has SHA-256 /);
  assert.deepEqual(fs.readdirSync(bad.base).sort(), ['download', 'repo']);
});

for (const [mode, args, message] of [
  ['--folder-only', ['a'], 'needs 2 folders, and was given 1'],
  ['--folder-only', ['a', 'b', 'c'], 'needs 2 folders, and was given 3'],
  ['--from-folder', ['a'], 'needs 2 folders, and was given 1'],
]) {
  test(`tools/build-portable ${mode} with ${args.length} folders is a usage error that says how many it was given`, () => {
    const r = runTool('build-portable', [mode, ...args]);
    assert.equal(r.status, 2);
    assert.equal(r.stderr, `build-portable: ${message}\n${USAGE}\n`);
    assert.equal(r.stdout, '');
  });
}

test('tools/build-portable --folder-only reads the Electron folder first and refuses with one line', (t) => {
  const s = setup(t);
  const r = runTool('build-portable', ['--folder-only', s.electronFolder, s.output]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^build-portable: electron-v44\.5\.1-win32-x64\.zip has SHA-256 [0-9a-f]{64}, and the pin in .* names [0-9a-f]{64}\n$/);
  assert.equal(fs.existsSync(s.output), false);
});

test('tools/build-portable --from-folder reads the app folder first and refuses with one line', (t) => {
  const s = setup(t);
  const { folder } = folderOf(s);
  const r = runTool('build-portable', ['--from-folder', folder, s.output]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^build-portable: Court Bundler\.exe has SHA-256 [0-9a-f]{64}, and the pin in .* names [0-9a-f]{64} for it\n$/);
  assert.equal(fs.existsSync(s.output), false);
});

// The cases below build from this repository, with the synthetic Electron zip and a pin for it.
let repoBuild;
let repoPin;
function buildFromRepo(t) {
  if (!repoBuild) {
    // The pin is for the exe the build makes with this repository's icon, not the synthetic repository's.
    const s = setup(t, { pin: (p) => ({ ...p, ...builtPin(APP_ICON) }) });
    const base = fs.mkdtempSync(path.join(path.dirname(s.base), 'cb-portable-'));
    process.on('exit', () => fs.rmSync(base, { recursive: true, force: true }));
    const pinPath = path.join(s.base, 'repo', 'tools', 'electron-pin.json');
    const output = path.join(base, 'out');
    buildPortable({ electronFolder: s.electronFolder, output, root: REPO, pinPath });
    const dest = path.join(base, 'unpacked');
    extract(fs.readFileSync(path.join(output, fs.readdirSync(output).find((n) => n.endsWith('.zip')))), dest);
    repoBuild = path.join(dest, 'resources', 'app');
    repoPin = s.pin;
  }
  return repoBuild;
}

test('built from this repository, every require from main.js and the preload lands inside resources/app (R5)', (t) => {
  const app = buildFromRepo(t);
  const { problems, unread } = traceRequires(app);
  assert.deepEqual(problems, []);
  assert.deepEqual(unread, ['node_modules/pdfjs-dist/legacy/build/pdf.mjs'], 'the one ES module the app reaches lies in a package copied whole');
});

// A package keeps what it was installed with, so a package's own folders, such as tslib's test/,
// are in node_modules as the lockfile installs them. The checks below are on the repository's files.
test("built from this repository, resources/app holds none of the repository's test, fixture, doc or git files and no dev tool", (t) => {
  const files = filesUnder(buildFromRepo(t));
  const tops = new Set(files.map((f) => f.split('/')[0]));
  assert.deepEqual([...tops].sort(), ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.txt', 'app', 'engine', 'node_modules', 'package-lock.json', 'package.json', 'tools']);
  assert.deepEqual(files.filter((f) => /(^|\/)\.git(keep|ignore|attributes)?$/.test(f)), []);
  assert.deepEqual(files.filter((f) => f.startsWith('tools/')).sort(), ['tools/electron-pin.json', 'tools/lib/licences.js']);
  const packages = APP_FILES.filter((e) => e.startsWith('node_modules/'));
  assert.deepEqual(files.filter((f) => f.startsWith('node_modules/') && !packages.some((p) => f.startsWith(p))), [], 'a file under node_modules outside the six packages');
});

test("built from this repository, every file of app/ and engine/ is the renderer's page or a module a require reaches", (t) => {
  const app = buildFromRepo(t);
  const { reached } = traceRequires(app);
  const code = filesUnder(app).filter((f) => /^(app|engine)\//.test(f));
  const page = code.filter((f) => f.startsWith('app/renderer/'));
  // The page, its tokens and stylesheet, the Check report screen's own script and stylesheet (build issue 202), the Deadlines screen's own script (build issue 204) and stylesheet (build issue 220), the own script and stylesheet of the Bundle, Exhibit set, Data panel and Licences screens (build issue 203), and the one font it ships with the licence beside it (build issue 201, ruling 4).
  const FONT = ['app/renderer/fonts/geist/Geist[wght].ttf', 'app/renderer/fonts/geist/OFL.txt'];
  assert.deepEqual(page.sort(), ['app/renderer/app.js', 'app/renderer/check-report.css', 'app/renderer/check-report.js', 'app/renderer/deadlines.css', 'app/renderer/deadlines.js', ...FONT, 'app/renderer/index.html', 'app/renderer/style.css', 'app/renderer/tokens.css', 'app/renderer/views.js', 'app/renderer/working-screens.css', 'app/renderer/working-screens.js']);
  // The app's two icon files (build issues 206 and 234), which the windows are given at run time, are the only files of app/main/ that no require reaches.
  assert.deepEqual(code.filter((f) => !f.startsWith('app/renderer/') && !reached.has(f)).sort(), [ICON_DARK, ICON]);
  const repoCode = ['app', 'engine'].flatMap((top) => filesUnder(path.join(REPO, top)).map((f) => `${top}/${f}`)).filter((f) => /\.(js|html|css)$/.test(f) || FONT.includes(f) || [ICON, ICON_DARK].includes(f));
  assert.deepEqual(code.sort(), repoCode.sort(), 'every code file of the repository is in the build');
});

// Build issue 206: the windows' icon is shipped inside the app's files.
// Build issue 234, ruling 8: so is the icon file for a dark title bar. The build from this repository carries both in
// resources/app, byte for byte, each with each of its frames, at the place the windows are given them (tools/lib/icon.js's
// ICON and ICON_DARK are app/main/icon.js's).
// Build issue 233, ruling 1, which replaced build issue 206's ruling 9: frames of the first file, the one for a light
// title bar, are written into Court Bundler.exe, so File Explorer shows the icon on the file. By build issue 233's own
// ruling 9 the exe takes the six frames of 16, 24, 32, 48, 64 and 256 px, and not the frame of 20 px. The exe's icon,
// read back by the helper's own reader, is those six frames of the committed icon file, each byte for byte, and the
// exe's SHA-256 is the pin's hash of the built exe.
test("a build from this repository holds the windows' two icon files byte for byte in resources/app and the six frames of the exe inside Court Bundler.exe", (t) => {
  const app = buildFromRepo(t);
  for (const file of [ICON, ICON_DARK]) {
    const built = fs.readFileSync(path.join(app, file));
    assert.deepEqual(built, fs.readFileSync(path.join(REPO, file)), file);
    assert.deepEqual(readIco(built).map((f) => f.width), FRAMES.map((f) => f.size), file);
  }
  const exe = fs.readFileSync(path.join(app, '..', '..', 'Court Bundler.exe'));
  assert.deepEqual(iconOf(exe), exeIconOf(APP_ICON));
  assert.deepEqual(readIco(iconOf(exe)).map((f) => [f.width, f.format]), EXE_SIZES.map((size) => [size, size < 256 ? 'bitmap' : 'png']));
  assert.deepEqual(otherResources(exe), otherResources(EXE));
  assert.equal(sha256(exe), repoPin.courtBundlerExeSha256);
});

test('the node_modules entries of the app list are the packages package-lock.json installs for run time', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(REPO, 'package-lock.json'), 'utf8'));
  const runtime = Object.entries(lock.packages)
    .filter(([key, entry]) => key && !entry.dev && !entry.optional)
    .map(([key]) => `${key}/`);
  assert.deepEqual(APP_FILES.filter((e) => e.startsWith('node_modules/')).sort(), runtime.sort());
});
