'use strict';

// What the Bundle, Exhibit set, Data panel and Licences screens show (build issue 203), as
// the plain data app/renderer/working-screens.js makes from what the main
// process gave: the list of each screen, and the detail of each item. Each
// expected value here is written out, or read from the file the app ships, and
// none is made the way the code makes it. What the page does with this data is
// in working-page.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const working = require('../../app/renderer/working-screens');
const { licenceScreen } = require('../../app/main/licences');
const { tempDir, writeFile } = require('../tools/helpers');

const root = path.join(__dirname, '..', '..');

// A file name in each of Malay, Tamil and Chinese (edge case 8), synthetic.
const NAMES = ['Surat perjanjian (synthetic).pdf', 'ஒப்பந்தம் (synthetic).pdf', '合同副本 (synthetic).pdf'];

const FIELDS = {
  'input.bundle.state-disputed': { value: { bundle: 'disputed', documents: [{ file: 'state-disputed/doc-01.pdf' }] } },
  'input.bundle.state-agreed': { value: { bundle: 'agreed', documents: Array.from({ length: 25 }, (_, i) => ({ file: `state-agreed/doc-${i}.pdf` })) } },
  'input.exhibits.aff-state-11': { value: { affidavit: 'aff-state-11', deponent: 'Test Alpha Kappa', exhibits: Array.from({ length: 11 }, (_, i) => ({ file: `aff-state-11/exhibit-${i}.pdf` })) } },
  'input.exhibits.aff-bare': { value: {} },
  'input.check.bundle': { value: {} },
  'user.one': { value: {} },
};

test('edge 1 and 2: the list of a Bundle or Exhibit set screen is the saved inputs of its kind, by name, each with what it holds', () => {
  assert.deepEqual(working.savedList({ matter: 'C:\\Demo Matter', fields: FIELDS }, 'bundle'), {
    items: [
      { field: 'input.bundle.state-agreed', name: 'state-agreed', line: 'Agreed bundle, 25 documents' },
      { field: 'input.bundle.state-disputed', name: 'state-disputed', line: 'Disputed bundle, 1 document' },
    ],
    count: '2',
    note: '',
  });
  assert.deepEqual(working.savedList({ matter: 'C:\\Demo Matter', fields: FIELDS }, 'exhibits'), {
    items: [
      // A saved input that names no deponent and no exhibit still says how many it holds.
      { field: 'input.exhibits.aff-bare', name: 'aff-bare', line: '0 exhibits' },
      { field: 'input.exhibits.aff-state-11', name: 'aff-state-11', line: 'Test Alpha Kappa, 11 exhibits' },
    ],
    count: '2',
    note: '',
  });
});

test('edge 5: a list with no saved input says why, for a matter that holds none and for no matter open', () => {
  assert.deepEqual(working.savedList({ matter: 'C:\\Demo Matter', fields: {} }, 'bundle'), { items: [], count: '0', note: 'This matter holds no saved inputs. Fill the form by hand.' });
  // With no matter open the fields of the matter before are not listed, and no count is shown.
  assert.deepEqual(working.savedList({ matter: null, fields: FIELDS }, 'exhibits'), {
    items: [],
    count: '',
    note: 'No matter is open. Choose a matter folder on the Matter screen, and its saved inputs are listed here.',
  });
});

test('edge 8: a saved input named in Malay, Tamil or Chinese is listed by that name', () => {
  const fields = Object.fromEntries(NAMES.map((n) => [`input.bundle.${n}`, { value: { bundle: 'agreed', documents: [] } }]));
  assert.deepEqual(working.savedList({ matter: '/m', fields }, 'bundle').items.map((i) => i.name).sort(), [...NAMES].sort());
});

test('edge 5: the words of a build that is running count what it reads, in the singular for one', () => {
  assert.equal(working.BUILD.bundle.working(25), 'Court Bundler is reading 25 documents and writing the bundle. Its index and its checks show here when it is done.');
  assert.equal(working.BUILD.bundle.working(1), 'Court Bundler is reading 1 document and writing the bundle. Its index and its checks show here when it is done.');
  assert.equal(working.BUILD.exhibits.working(11), 'Court Bundler is reading 11 exhibits and writing the set. Its marks and its checks show here when it is done.');
  assert.equal(working.BUILD.exhibits.working(0), 'Court Bundler is reading 0 exhibits and writing the set. Its marks and its checks show here when it is done.');
});

// The data panel's facts as panelFacts gives them (app/main/panel.js).
const HASH = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)];
const FACTS = {
  where: { matter: 'C:\\Demo Root\\Demo Matter', output: 'C:\\Demo Root\\Demo Matter\\court-bundler-output', cache: 'C:\\L\\cache', logs: 'C:\\L\\logs', electron: 'C:\\L\\electron' },
  files: [
    { file: 'court-bundler-output/Agreed Bundle v1.pdf', size: 1234567, modified: '2026-10-23T01:02:03.000Z', sha256: HASH[0] },
    { file: '.court-bundler/events/e1.json', size: 1, modified: '2026-10-23T01:02:04.000Z', sha256: HASH[1] },
  ],
  blocked: { count: 1, requests: [{ url: 'https://example.invalid/', time: '2026-10-23T01:02:04.000Z' }] },
  mainBlocked: { count: 2, calls: [{ name: 'fetch', target: 'https://example.invalid/' }, { name: 'net.connect', target: 'example.invalid:443' }] },
  versions: { app: '0.1.0', electron: '44.5.1' },
  electronCheck: { file: 'C:\\E\\electron.exe', pinned: 'd'.repeat(64), actual: 'd'.repeat(64), result: "matches the pinned hash of Electron's electron.exe" },
};

test("the tally of a build's checks counts the lines of each status, the fails first, and says how many fail", () => {
  const index = { caption: 'Index', columns: ['No.', 'Description'], rows: [['1', 'fail']] };
  const checks = (rows) => ({ caption: 'Checks', columns: ['Status', 'Rule ID'], rows });
  assert.deepEqual(working.checkTally({ tables: [index, checks([['pass', 'A'], ['fail', 'B'], ['pass', 'C'], ['not triggered', 'D'], ['fail', 'E']])] }), { text: '2 fail, 2 pass, 1 not triggered', fails: 2 });
  assert.deepEqual(working.checkTally({ tables: [index, checks([['pass', 'A'], ['warn', 'B']])] }), { text: '1 pass, 1 warn', fails: 0 });
  assert.deepEqual(working.checkTally({ tables: [index, checks([])] }), { text: 'None run', fails: 0 });
});

test('edge 7: a checksum check that does not match is marked a fail, and one that matches is not marked', () => {
  const row = (f) => working.panelList(f).electron.find((r) => r[0] === 'Checksum check');
  assert.deepEqual(row(FACTS), ['Checksum check', "matches the pinned hash of Electron's electron.exe"]);
  assert.deepEqual(row({ ...FACTS, electronCheck: { ...FACTS.electronCheck, actual: 'e'.repeat(64), result: "does not match the pinned hash of Electron's electron.exe" } }), ['Checksum check', "does not match the pinned hash of Electron's electron.exe", 'fail']);
  assert.deepEqual(row({ ...FACTS, electronCheck: { file: 'C:\\E\\electron.exe', pinned: null, actual: null, result: "does not match the pinned hash of Electron's electron.exe", reason: 'the pin could not be read (ENOENT)' } }), ['Checksum check', "does not match the pinned hash of Electron's electron.exe: the pin could not be read (ENOENT)", 'fail']);
});

test("edge 3a (build issue 237): the data panel's row for the running exe is labelled with the exe's own file name and with no file it keeps electron.exe and None", () => {
  const row = (file) => working.panelList({ ...FACTS, electronCheck: { ...FACTS.electronCheck, file } }).electron[2];
  assert.deepEqual(row('C:\\CourtBundler\\Court Bundler.exe'), ['Court Bundler.exe', 'C:\\CourtBundler\\Court Bundler.exe']);
  assert.deepEqual(row('C:\\E\\electron.exe'), ['electron.exe', 'C:\\E\\electron.exe']);
  assert.deepEqual(row('C:/CourtBundler/Court Bundler.exe'), ['Court Bundler.exe', 'C:/CourtBundler/Court Bundler.exe']);
  assert.deepEqual(row('C:\\x\\court bundler.exe'), ['court bundler.exe', 'C:\\x\\court bundler.exe']);
  for (const file of [undefined, null, '']) assert.deepEqual(row(file), ['electron.exe', 'None'], String(file));
});

test('edge 3: the data panel keeps every fact: where the data lives, each file written with its time, size and whole SHA-256, the checksum check and the count of blocked requests', () => {
  const v = working.panelList(FACTS);
  assert.deepEqual(v.where, [
    ['Matter folder', 'C:\\Demo Root\\Demo Matter'],
    ['Output folder', 'C:\\Demo Root\\Demo Matter\\court-bundler-output'],
    ['Local cache', 'C:\\L\\cache'],
    ['Diagnostic log', 'C:\\L\\logs'],
    ["Electron's own data", 'C:\\L\\electron'],
  ]);
  assert.deepEqual(v.electron, [
    ['App version', '0.1.0'],
    ['Electron version', '44.5.1'],
    ['electron.exe', 'C:\\E\\electron.exe'],
    ['Checksum check', "matches the pinned hash of Electron's electron.exe"],
    ['Pinned SHA-256', 'd'.repeat(64)],
    ['SHA-256 now', 'd'.repeat(64)],
  ]);
  assert.equal(v.blockedCount, "1 request blocked by the session's filter.");
  assert.deepEqual(v.blocked, ['2026-10-23T01:02:04.000Z https://example.invalid/']);
  assert.equal(v.mainBlockedCount, '2 calls stopped in the main process.');
  assert.deepEqual(v.mainBlocked, ['fetch https://example.invalid/', 'net.connect example.invalid:443']);
  assert.equal(v.filesCount, '2');
  assert.equal(v.note, '');
  assert.deepEqual(v.items, [
    {
      file: 'court-bundler-output/Agreed Bundle v1.pdf',
      modified: '2026-10-23T01:02:03.000Z',
      size: '1,234,567 bytes',
      sha256: HASH[0],
      name: 'Agreed Bundle v1.pdf',
      facts: [
        ['File', 'C:\\Demo Root\\Demo Matter\\court-bundler-output\\Agreed Bundle v1.pdf'],
        ['Written', '2026-10-23T01:02:03.000Z'],
        ['Size', '1,234,567 bytes'],
        ['SHA-256', HASH[0]],
      ],
    },
    {
      file: '.court-bundler/events/e1.json',
      modified: '2026-10-23T01:02:04.000Z',
      size: '1 byte',
      sha256: HASH[1],
      name: 'e1.json',
      facts: [
        ['File', 'C:\\Demo Root\\Demo Matter\\.court-bundler\\events\\e1.json'],
        ['Written', '2026-10-23T01:02:04.000Z'],
        ['Size', '1 byte'],
        ['SHA-256', HASH[1]],
      ],
    },
  ]);
});

test('edge 5: the data panel with no file says why, for a matter the app has written nothing for and for no matter open', () => {
  const fresh = working.panelList({ ...FACTS, files: [] });
  assert.deepEqual([fresh.items, fresh.filesCount, fresh.note], [[], '0', 'The app has written no file for this matter yet.']);
  const none = working.panelList({ ...FACTS, where: { ...FACTS.where, matter: null, output: null }, files: [] });
  assert.equal(none.note, 'No matter is open, so there is no file to list. Choose a matter folder on the Matter screen.');
  assert.deepEqual(none.where.slice(0, 2), [['Matter folder', 'No matter open'], ['Output folder', 'No matter open']]);
});

test("a file's size groups its digits in threes, and its full path uses the separator of the matter's path", () => {
  assert.deepEqual([0, 1, 999, 1000, 101804, 1234567890].map(working.bytes), ['0 bytes', '1 byte', '999 bytes', '1,000 bytes', '101,804 bytes', '1,234,567,890 bytes']);
  assert.equal(working.fullPath('C:\\Demo Matter\\', 'a/b.pdf'), 'C:\\Demo Matter\\a\\b.pdf');
  assert.equal(working.fullPath('/tmp/cb/Demo Matter', 'court-bundler-output/b.pdf'), '/tmp/cb/Demo Matter/court-bundler-output/b.pdf');
});

test('edge 8: a file named in Malay, Tamil or Chinese is in the list and in its detail by that name, whole', () => {
  const files = NAMES.map((n, i) => ({ file: `court-bundler-output/${n}`, size: 10, modified: '2026-10-23T01:02:03.000Z', sha256: HASH[i] }));
  const v = working.panelList({ ...FACTS, files });
  assert.deepEqual(v.items.map((i) => i.file), NAMES.map((n) => `court-bundler-output/${n}`));
  assert.deepEqual(v.items.map((i) => i.name), NAMES);
  assert.deepEqual(v.items.map((i) => i.facts[0][1]), NAMES.map((n) => `C:\\Demo Root\\Demo Matter\\court-bundler-output\\${n}`));
});

test('edge 5: what the data panel says while it reads names the matter only while one is open, and says each file is read in full', () => {
  assert.equal(working.panelWorkingText('C:\\Demo Matter'), 'Reading this PC and the matter. Every file the app wrote is read in full for its SHA-256.');
  assert.equal(working.panelWorkingText(null), 'Reading this PC.');
});

// What the licences call gives (app/main/licences.js), with synthetic entries.
const SCREEN = {
  packages: [
    { name: 'pdf-lib', version: '1.17.1', licence: 'MIT', note: '', texts: [{ file: 'LICENSE.md', text: 'MIT text' }] },
    { name: 'pako', version: '1.0.11', licence: '(MIT AND Zlib)', note: 'The app takes the MIT option.', texts: [] },
  ],
  failures: [{ name: 'gpl-pkg', version: '1.0.0', reason: 'GPL-3.0-only is GPL or AGPL only' }],
  fonts: [{ name: 'Geist', licence: 'OFL-1.1', files: ['app/renderer/fonts/geist/Geist[wght].ttf'], texts: [{ file: 'OFL.txt', text: 'OFL text' }] }],
  fontFailures: [{ name: 'app/renderer/fonts/bare', reason: 'holds no OFL.txt' }],
  electron: { licence: { file: 'LICENSE', text: 'Electron text' }, credits: { file: 'LICENSES.chromium.html', url: 'app://ui/licences/chromium.html', size: 10 } },
};

test('edge 4: the licences list holds every package and every font with its licence, then Electron and Chromium, and each item its lines and licence texts', () => {
  const v = working.licenceList(SCREEN);
  assert.deepEqual(v.groups, [
    {
      key: 'packages',
      heading: 'Packages',
      count: '2',
      items: [
        { name: 'pdf-lib 1.17.1', licence: 'MIT', lines: [], texts: [{ file: 'LICENSE.md', text: 'MIT text' }], credits: null },
        { name: 'pako 1.0.11', licence: '(MIT AND Zlib)', lines: ['The app takes the MIT option.', 'No licence file in the package.'], texts: [], credits: null },
      ],
      failures: ['gpl-pkg 1.0.0: GPL-3.0-only is GPL or AGPL only'],
    },
    {
      key: 'fonts',
      heading: 'Fonts',
      count: '1',
      items: [{ name: 'Geist', licence: 'OFL-1.1', lines: ['Files: app/renderer/fonts/geist/Geist[wght].ttf'], texts: [{ file: 'OFL.txt', text: 'OFL text' }], credits: null }],
      failures: ['app/renderer/fonts/bare: holds no OFL.txt'],
    },
    {
      key: 'runtime',
      heading: 'Electron and Chromium',
      count: '2',
      items: [
        { name: 'Electron', licence: 'LICENSE', lines: [], texts: [{ file: 'LICENSE', text: 'Electron text' }], credits: null },
        { name: 'Chromium', licence: 'Credits', lines: ["Chromium's credits list every open-source part of Chromium with its licence. The page is long, so it opens here only when you ask for it."], texts: [], credits: 'app://ui/licences/chromium.html' },
      ],
      failures: [],
    },
  ]);
  // The items of the list, in the order the arrow keys move through them.
  assert.deepEqual(v.items.map((i) => i.name), ['pdf-lib 1.17.1', 'pako 1.0.11', 'Geist', 'Electron', 'Chromium']);
});

test("edge 5: with Electron's licence or Chromium's credits missing, the item says which file is missing and how to restore it, and offers no credits page", () => {
  const v = working.licenceList({ ...SCREEN, electron: { licence: null, credits: null } });
  const [electron, chromium] = v.groups[2].items;
  assert.deepEqual(electron, { name: 'Electron', licence: 'Not found', lines: ["Electron's LICENSE was not found beside electron.exe. Unpack the pinned Electron again with tools/check-electron to restore it."], texts: [], credits: null });
  assert.deepEqual(chromium, {
    name: 'Chromium',
    licence: 'Credits',
    lines: ["Chromium's credits file, LICENSES.chromium.html, was not found beside electron.exe. Unpack the pinned Electron again with tools/check-electron to restore it."],
    texts: [],
    credits: '',
  });
  const none = working.licenceList({ ...SCREEN, packages: [], failures: [], fonts: [], fontFailures: [] });
  assert.equal(none.groups[0].count, '0');
  // Whether a package or a font is listed, or one the licence rules refused:
  // Electron and Chromium alone are not a list of what the app ships.
  assert.deepEqual([v.listed, none.listed], [true, false]);
  assert.equal(working.licenceList({ ...SCREEN, packages: [], fonts: [], fontFailures: [] }).listed, true);
});

// Edge 4 on what the app ships: the licences call's own answer for this tree.
test('edge 4: the list made from the tree the app ships holds every package of the call and Geist with the whole of its OFL', (t) => {
  const electronDir = tempDir(t);
  writeFile(path.join(electronDir, 'LICENSE'), 'Copyright (c) Electron contributors (synthetic)\n');
  writeFile(path.join(electronDir, 'LICENSES.chromium.html'), '<!doctype html><title>Credits</title>');
  const screen = licenceScreen({ root, electronDir });
  const v = working.licenceList(screen);
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const [packages, fonts] = v.groups;
  assert.ok(packages.items.length > 0);
  for (const item of packages.items) {
    const [name, version] = [item.name.slice(0, item.name.lastIndexOf(' ')), item.name.slice(item.name.lastIndexOf(' ') + 1)];
    const locked = lock.packages[`node_modules/${name}`];
    assert.equal(locked.version, version, item.name);
    assert.equal(item.licence, locked.license, item.name);
    assert.ok(item.texts.length > 0 && item.texts.every((x) => x.text.length > 100), `${item.name} shows no licence text`);
  }
  assert.equal(packages.count, String(packages.items.length));
  const ofl = fs.readFileSync(path.join(root, 'app', 'renderer', 'fonts', 'geist', 'OFL.txt'), 'utf8');
  assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.deepEqual(fonts.items, [{ name: 'Geist', licence: 'OFL-1.1', lines: ['Files: app/renderer/fonts/geist/Geist[wght].ttf'], texts: [{ file: 'OFL.txt', text: ofl }], credits: null }]);
  assert.equal(fonts.count, '1');
  assert.deepEqual([packages.failures, fonts.failures], [[], []]);
});
