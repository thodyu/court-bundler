'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir, writeFile, runTool } = require('./helpers');
const {
  evaluateLicence,
  licenceOf,
  checkPackages,
  collectShipped,
  shippedFonts,
  renderNotices,
} = require('../../tools/lib/licences');

for (const expr of ['MIT', 'Apache-2.0', 'ISC', '0BSD', 'BlueOak-1.0.0', '(MIT AND Zlib)']) {
  test(`${expr} passes with no note`, () => {
    const r = evaluateLicence(expr);
    assert.equal(r.ok, true);
    assert.equal(r.note, undefined);
  });
}

test('(MIT OR GPL-3.0-or-later) passes and is noted as taken under MIT', () => {
  const r = evaluateLicence('(MIT OR GPL-3.0-or-later)');
  assert.equal(r.ok, true);
  assert.equal(r.taken, 'MIT');
  assert.match(r.note, /taken under its MIT option/);
});

test('a GPL choice with a non-MIT option is taken under that option, and the note says which', () => {
  const r = evaluateLicence('GPL-2.0-only OR BSD-3-Clause');
  assert.equal(r.ok, true);
  assert.match(r.note, /taken under its BSD-3-Clause option/);
});

test('a choice between two permissive licences needs no note', () => {
  const r = evaluateLicence('MIT OR Apache-2.0');
  assert.equal(r.ok, true);
  assert.equal(r.note, undefined);
});

for (const expr of [
  'GPL-3.0-only',
  'AGPL-3.0-or-later',
  'GPL-3.0',
  'GPL-2.0+',
  'GPL-2.0-only WITH Classpath-exception-2.0',
  'GPL-3.0-or-later OR AGPL-3.0-only',
  '(MIT AND GPL-3.0-only)',
  'gpl-3.0-only',
  'GPLv3',
  'GPLv2',
  'AGPLv3',
  'GPL3',
  'GPL_3.0',
  'GPL',
]) {
  test(`${expr} fails`, () => {
    const r = evaluateLicence(expr);
    assert.equal(r.ok, false);
    assert.match(r.reason, /is GPL or AGPL only/);
  });
}

test('MIT OR GPLv3 passes under MIT and says so', () => {
  const r = evaluateLicence('MIT OR GPLv3');
  assert.equal(r.ok, true);
  assert.match(r.note, /taken under its MIT option/);
});

test('MIT is preferred over another passing option even when it is not first', () => {
  const r = evaluateLicence('Apache-2.0 OR GPL-3.0-only OR MIT');
  assert.equal(r.ok, true);
  assert.equal(r.taken, 'MIT');
});

// A licence that is not plainly allowed fails, so a spelling nobody has reviewed cannot slip through.
for (const expr of ['LGPL-3.0-only', 'MPL-2.0', 'SSPL-1.0', 'Some-Made-Up-Licence', 'Apache-2.0 WITH LLVM-exception']) {
  test(`${expr} is not on the allowed list and fails`, () => {
    const r = evaluateLicence(expr);
    assert.equal(r.ok, false);
    assert.match(r.reason, /not on the allowed list/);
  });
}

test('an option that is not allowed but is not GPL is passed over without a GPL note', () => {
  const r = evaluateLicence('MIT OR LGPL-3.0');
  assert.equal(r.ok, true);
  assert.equal(r.taken, 'MIT');
  assert.doesNotMatch(r.note, /GPL/);
});

test('allowed identifiers are read without regard to case', () => {
  assert.equal(evaluateLicence('mit').ok, true);
  assert.equal(evaluateLicence('apache-2.0').ok, true);
});

test('lower-case operators and nested brackets are read', () => {
  assert.equal(evaluateLicence('(MIT or (GPL-3.0-only and ISC))').ok, true);
  assert.equal(evaluateLicence('((GPL-3.0-only and ISC) or AGPL-3.0-only)').ok, false);
});

test('an expression that does not parse fails', () => {
  assert.equal(evaluateLicence('MIT OR').ok, false);
  assert.equal(evaluateLicence('(MIT').ok, false);
  assert.equal(evaluateLicence('').ok, false);
});

test('licenceOf reads the licence field in its three forms and returns nothing for none', () => {
  assert.equal(licenceOf({ license: 'MIT' }), 'MIT');
  assert.equal(licenceOf({ license: { type: 'ISC', url: 'x' } }), 'ISC');
  assert.equal(licenceOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }), '(MIT OR Apache-2.0)');
  assert.equal(licenceOf({ name: 'x' }), undefined);
  assert.equal(licenceOf({ license: '' }), undefined);
});

test('a package with no licence field fails and is named', () => {
  const r = checkPackages([
    { name: 'good', version: '1.0.0', manifest: { license: 'MIT' } },
    { name: 'nolicence', version: '2.3.4', manifest: { name: 'nolicence' } },
  ]);
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
  assert.equal(r.failures[0].name, 'nolicence');
  assert.equal(r.failures[0].version, '2.3.4');
  assert.match(r.failures[0].reason, /no licence/);
});

test('UNLICENSED and SEE LICENSE IN fail as unclear', () => {
  const r = checkPackages([
    { name: 'a', version: '1.0.0', manifest: { license: 'UNLICENSED' } },
    { name: 'b', version: '1.0.0', manifest: { license: 'SEE LICENSE IN LICENSE.txt' } },
  ]);
  assert.deepEqual(r.failures.map((f) => f.name), ['a', 'b']);
});

test('a copyleft-only package fails and is named, a choice passes with a note', () => {
  const r = checkPackages([
    { name: 'copyleft', version: '1.0.0', manifest: { license: 'GPL-3.0-only' } },
    { name: 'choice', version: '1.0.0', manifest: { license: '(MIT OR GPL-3.0-or-later)' } },
  ]);
  assert.deepEqual(r.failures.map((f) => f.name), ['copyleft']);
  assert.equal(r.entries.find((e) => e.name === 'choice').note.includes('MIT'), true);
});

test('collectShipped finds each installed package on disk once, skipping those not installed', (t) => {
  // The folder name holds a UUID, which npm masks if it prints a path, so the tool must not use npm's paths.
  const root = path.join(tempDir(t), '27b29dbf-8075-4279-ac24-dbbbb72248a2');
  const install = (rel, version) =>
    writeFile(path.join(root, rel, 'package.json'), JSON.stringify({ name: path.basename(rel), version }));
  install('node_modules/a', '1.0.0');
  install('node_modules/b', '1.0.0');
  install('node_modules/shared', '2.0.0');
  install('node_modules/@s/c', '3.0.0');
  install('node_modules/b/node_modules/shared', '2.5.0');
  const ls = {
    name: 'root',
    dependencies: {
      a: { version: '1.0.0', dependencies: { shared: { version: '2.0.0' } } },
      b: { version: '1.0.0', dependencies: { shared: { version: '2.5.0' } } },
      optional: { required: '^1.0.0' },
      '@s/c': { version: '3.0.0', path: 'ignored' },
    },
  };
  const shipped = collectShipped(ls, root);
  assert.deepEqual(
    shipped.map((p) => `${p.name}@${p.version}`),
    ['@s/c@3.0.0', 'a@1.0.0', 'b@1.0.0', 'shared@2.0.0', 'shared@2.5.0'],
  );
  assert.equal(shipped.find((p) => p.version === '2.5.0').path, path.join(root, 'node_modules/b/node_modules/shared'));
  assert.equal(shipped.find((p) => p.version === '2.0.0').path, path.join(root, 'node_modules/shared'));
});

test('collectShipped fails loudly when npm lists a package that is not on disk', (t) => {
  const root = tempDir(t);
  const ls = { dependencies: { ghost: { version: '1.0.0' } } };
  assert.throws(() => collectShipped(ls, root), /ghost@1\.0\.0 is listed by npm but not installed/);
});

test('the notices hold each package, its licence, any note and its licence text', () => {
  const text = renderNotices([
    {
      name: 'choice',
      version: '1.0.0',
      licence: '(MIT OR GPL-3.0-or-later)',
      note: 'Offered under a choice that includes the GPL, taken under its MIT option.',
      texts: [{ file: 'LICENSE', text: 'MIT text\r\nsecond line\r\n' }],
    },
    { name: 'bare', version: '2.0.0', licence: 'ISC', texts: [] },
  ]);
  assert.ok(!text.includes('\r'));
  assert.match(text, /choice 1\.0\.0\nLicence: \(MIT OR GPL-3\.0-or-later\)\nOffered under a choice that includes the GPL, taken under its MIT option\./);
  assert.match(text, /MIT text\nsecond line/);
  assert.match(text, /bare 2\.0\.0\nLicence: ISC\n/);
  assert.match(text, /no licence file in the package/);
  assert.ok(text.indexOf('bare 2.0.0') < text.indexOf('choice 1.0.0'));
});

// A small installed tree, as `npm ls --json` would describe it.
function makeTree(t, licences) {
  const dir = tempDir(t);
  const deps = {};
  for (const [name, licence] of Object.entries(licences)) {
    const pkgDir = path.join(dir, 'node_modules', name);
    const manifest = { name, version: '1.0.0' };
    if (licence !== undefined) manifest.license = licence;
    writeFile(path.join(pkgDir, 'package.json'), JSON.stringify(manifest));
    writeFile(path.join(pkgDir, 'LICENSE'), `Licence text of ${name}\n`);
    deps[name] = { version: '1.0.0' };
  }
  const lsFile = path.join(dir, 'ls.json');
  writeFile(lsFile, JSON.stringify({ name: 'root', dependencies: deps }));
  return { dir, lsFile, notices: path.join(dir, 'THIRD_PARTY_NOTICES.txt') };
}

test('the tool fails on a GPL-only package, names it and writes nothing', (t) => {
  const tree = makeTree(t, { fine: 'MIT', bad: 'GPL-3.0-only' });
  const r = runTool('check-licences', ['--root', tree.dir, '--ls', tree.lsFile, '--notices', tree.notices, '--write']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /bad@1\.0\.0/);
  assert.equal(fs.existsSync(tree.notices), false);
});

test('the tool writes the notices, then passes a check against them, then fails when they go stale', (t) => {
  const tree = makeTree(t, { alpha: 'MIT', beta: '(MIT OR GPL-3.0-or-later)' });
  const written = runTool('check-licences', ['--root', tree.dir, '--ls', tree.lsFile, '--notices', tree.notices, '--write']);
  assert.equal(written.status, 0);
  assert.match(written.stdout, /beta@1\.0\.0.*taken under its MIT option/);
  const notices = fs.readFileSync(tree.notices, 'utf8');
  assert.match(notices, /alpha 1\.0\.0/);
  assert.match(notices, /Licence text of beta/);

  const checked = runTool('check-licences', ['--root', tree.dir, '--ls', tree.lsFile, '--notices', tree.notices]);
  assert.equal(checked.status, 0);

  fs.writeFileSync(tree.notices, notices.replace('alpha', 'alphb'));
  const stale = runTool('check-licences', ['--root', tree.dir, '--ls', tree.lsFile, '--notices', tree.notices]);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /out of date/);

  fs.rmSync(tree.notices);
  const missing = runTool('check-licences', ['--root', tree.dir, '--ls', tree.lsFile, '--notices', tree.notices]);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /out of date|missing/);
});

test('collectShipped keeps each name and version once however many packages need it', (t) => {
  const root = tempDir(t);
  for (const name of ['a', 'b', 'c', 'shared']) {
    writeFile(path.join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  }
  const shared = { version: '1.0.0' };
  const ls = {
    dependencies: {
      a: { version: '1.0.0', dependencies: { shared } },
      b: { version: '1.0.0', dependencies: { shared } },
      c: { version: '1.0.0', dependencies: { shared } },
    },
  };
  assert.deepEqual(
    collectShipped(ls, root).map((p) => p.name),
    ['a', 'b', 'c', 'shared'],
  );
});

test('collectShipped fails when npm reports a required package as missing', (t) => {
  const ls = { dependencies: { 'pdf-lib': { required: '1.17.1', missing: true } } };
  assert.throws(() => collectShipped(ls, tempDir(t)), /pdf-lib is missing/);
});

test('an empty tree fails with a plain message and --write writes nothing', (t) => {
  const dir = tempDir(t);
  const lsFile = path.join(dir, 'ls.json');
  const notices = path.join(dir, 'THIRD_PARTY_NOTICES.txt');
  writeFile(lsFile, JSON.stringify({ name: 'root', dependencies: { 'omitted-optional': {} } }));
  for (const extra of [[], ['--write']]) {
    const r = runTool('check-licences', ['--root', dir, '--ls', lsFile, '--notices', notices, ...extra]);
    assert.equal(r.status, 1);
    assert.match(r.stdout + r.stderr, /no packages found/);
    assert.doesNotMatch(r.stderr, /\bat .*\.js:\d+/);
  }
  assert.equal(fs.existsSync(notices), false);
});

test('a tree with no dependencies key at all also fails', (t) => {
  const dir = tempDir(t);
  const lsFile = path.join(dir, 'ls.json');
  writeFile(lsFile, JSON.stringify({ name: 'root' }));
  const r = runTool('check-licences', ['--root', dir, '--ls', lsFile, '--notices', path.join(dir, 'n.txt'), '--write']);
  assert.equal(r.status, 1);
  assert.equal(fs.existsSync(path.join(dir, 'n.txt')), false);
});

test('a missing required package makes the tool fail with a plain message and write nothing', (t) => {
  const dir = tempDir(t);
  const lsFile = path.join(dir, 'ls.json');
  const notices = path.join(dir, 'n.txt');
  writeFile(lsFile, JSON.stringify({ dependencies: { 'pdf-lib': { required: '1.17.1', missing: true } } }));
  const r = runTool('check-licences', ['--root', dir, '--ls', lsFile, '--notices', notices, '--write']);
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /pdf-lib is missing/);
  assert.equal(fs.existsSync(notices), false);
});

// The fonts the app ships (build issue 201, ruling 4): each folder of app/renderer/fonts/, with the licence
// file beside its font files. A folder with no licence file, or one that is not the Open Font
// Licence 1.1, is a failure, so no font ships without its licence.
const OFL = 'Copyright 2026 The Synthetic Font Authors\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nSIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n';
const fontFile = (dir, ...parts) => path.join(dir, 'app', 'renderer', 'fonts', ...parts);

test('shippedFonts lists each font folder by the name of its font files, with its files and its licence text, in name order', (t) => {
  const dir = tempDir(t);
  writeFile(fontFile(dir, 'zeta', 'Zeta-Regular.ttf'), 'z1');
  writeFile(fontFile(dir, 'zeta', 'Zeta-Bold.ttf'), 'z2');
  writeFile(fontFile(dir, 'zeta', 'OFL.txt'), OFL);
  writeFile(fontFile(dir, 'alpha', 'Alpha[wght].ttf'), 'a');
  writeFile(fontFile(dir, 'alpha', 'OFL.txt'), OFL);
  assert.deepEqual(shippedFonts(dir), {
    fonts: [
      { name: 'Alpha', licence: 'OFL-1.1', files: ['app/renderer/fonts/alpha/Alpha[wght].ttf'], texts: [{ file: 'OFL.txt', text: OFL }] },
      { name: 'Zeta', licence: 'OFL-1.1', files: ['app/renderer/fonts/zeta/Zeta-Bold.ttf', 'app/renderer/fonts/zeta/Zeta-Regular.ttf'], texts: [{ file: 'OFL.txt', text: OFL }] },
    ],
    failures: [],
  });
});

test('shippedFonts gives no font and no failure for a tree with no fonts folder or an empty one', (t) => {
  const dir = tempDir(t);
  assert.deepEqual(shippedFonts(dir), { fonts: [], failures: [] });
  fs.mkdirSync(fontFile(dir), { recursive: true });
  assert.deepEqual(shippedFonts(dir), { fonts: [], failures: [] });
});

test('a font folder with no OFL.txt, with a licence that is not the Open Font Licence 1.1, or with no font file fails by name, and a font file beside the folders fails too', (t) => {
  const dir = tempDir(t);
  writeFile(fontFile(dir, 'bare', 'Bare.ttf'), 'b');
  writeFile(fontFile(dir, 'other', 'Other.otf'), 'o');
  writeFile(fontFile(dir, 'other', 'OFL.txt'), 'Some other licence, Version 1.1\n');
  writeFile(fontFile(dir, 'old', 'Old.woff2'), 'o');
  writeFile(fontFile(dir, 'old', 'OFL.txt'), 'This Font Software is licensed under the SIL Open Font License, Version 1.0.\n');
  writeFile(fontFile(dir, 'empty', 'OFL.txt'), OFL);
  writeFile(fontFile(dir, 'Loose.ttf'), 'l');
  const { fonts, failures } = shippedFonts(dir);
  assert.deepEqual(fonts, []);
  assert.deepEqual(failures, [
    { name: 'app/renderer/fonts/Loose.ttf', reason: 'is not in a folder of its own with its licence' },
    { name: 'app/renderer/fonts/bare', reason: 'holds no OFL.txt' },
    { name: 'app/renderer/fonts/empty', reason: 'holds no font file' },
    { name: 'app/renderer/fonts/old', reason: 'its OFL.txt is not the SIL Open Font License, Version 1.1' },
    { name: 'app/renderer/fonts/other', reason: 'its OFL.txt is not the SIL Open Font License, Version 1.1' },
  ]);
});

test('a font folder that holds a folder fails, so no font file ships a level down where neither the list nor the page reaches it', (t) => {
  const dir = tempDir(t);
  writeFile(fontFile(dir, 'deep', 'Deep.ttf'), 'd');
  writeFile(fontFile(dir, 'deep', 'OFL.txt'), OFL);
  writeFile(fontFile(dir, 'deep', 'static', 'Deep-Bold.ttf'), 'd');
  assert.deepEqual(shippedFonts(dir), { fonts: [], failures: [{ name: 'app/renderer/fonts/deep', reason: 'holds a folder, and each font file must sit beside the licence' }] });
});

test('the notices list each font after the packages, with its licence, its files and its licence text', () => {
  const packages = [{ name: 'bare', version: '2.0.0', licence: 'ISC', texts: [] }];
  const fonts = [{ name: 'Alpha', licence: 'OFL-1.1', files: ['app/renderer/fonts/alpha/Alpha[wght].ttf'], texts: [{ file: 'OFL.txt', text: 'OFL text\r\nline two\r\n' }] }];
  const text = renderNotices(packages, fonts);
  assert.ok(!text.includes('\r'));
  assert.ok(text.endsWith(`\n${'='.repeat(72)}\nAlpha (font)\nLicence: OFL-1.1\nFiles: app/renderer/fonts/alpha/Alpha[wght].ttf\n\n--- OFL.txt ---\nOFL text\nline two\n`), text.slice(-300));
  assert.ok(text.indexOf('bare 2.0.0') < text.indexOf('Alpha (font)'));
  // With no font the notices hold the packages only.
  assert.equal(renderNotices(packages, []), renderNotices(packages));
  assert.ok(!renderNotices(packages).includes('(font)'));
});

test('the tool writes a shipped font into the notices and counts it, and fails on a font folder with no licence, naming it and writing nothing', (t) => {
  const tree = makeTree(t, { alpha: 'MIT' });
  writeFile(fontFile(tree.dir, 'alpha', 'Alpha[wght].ttf'), 'a');
  writeFile(fontFile(tree.dir, 'alpha', 'OFL.txt'), OFL);
  const args = ['--root', tree.dir, '--ls', tree.lsFile, '--notices', tree.notices];
  const written = runTool('check-licences', [...args, '--write']);
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.match(written.stdout, /wrote .* for 1 packages and 1 fonts/);
  assert.match(fs.readFileSync(tree.notices, 'utf8'), /Alpha \(font\)\nLicence: OFL-1\.1\n[^]*The Synthetic Font Authors/);
  const checked = runTool('check-licences', args);
  assert.equal(checked.status, 0, checked.stdout);
  assert.match(checked.stdout, /^ok: 1 packages, all on the allowed list, 1 fonts under the Open Font Licence, /m);
  // A font added later makes the notices stale.
  writeFile(fontFile(tree.dir, 'beta', 'Beta.ttf'), 'b');
  writeFile(fontFile(tree.dir, 'beta', 'OFL.txt'), OFL);
  assert.match(runTool('check-licences', args).stdout, /out of date/);
  fs.rmSync(fontFile(tree.dir, 'beta', 'OFL.txt'));
  fs.rmSync(tree.notices);
  const refused = runTool('check-licences', [...args, '--write']);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /app\/renderer\/fonts\/beta: holds no OFL\.txt/);
  assert.equal(fs.existsSync(tree.notices), false);
});

test("this repository's notices list Geist under the Open Font Licence, with the licence text beside the app's font", () => {
  const root = path.join(__dirname, '..', '..');
  const { fonts, failures } = shippedFonts(root);
  assert.deepEqual(failures, []);
  assert.deepEqual(fonts.map((f) => [f.name, f.licence, f.files]), [['Geist', 'OFL-1.1', ['app/renderer/fonts/geist/Geist[wght].ttf']]]);
  const notices = fs.readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.txt'), 'utf8').replace(/\r\n/g, '\n');
  const ofl = fs.readFileSync(path.join(root, 'app', 'renderer', 'fonts', 'geist', 'OFL.txt'), 'utf8').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  assert.ok(notices.includes(`Geist (font)\nLicence: OFL-1.1\nFiles: app/renderer/fonts/geist/Geist[wght].ttf\n\n--- OFL.txt ---\n${ofl}\n`));
});
