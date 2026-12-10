'use strict';

// The path guard of the preload API (app/main/paths.js): a path from the renderer
// is refused unless it lies in the matter folder or the user chose it in a dialog,
// and a path with "..", a UNC or device path, a reserved device name, a stream
// name or a trailing dot or space is refused whatever its place.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkPath, checkFolder, chosenSet } = require('../../app/main/paths');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-paths-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A matter folder holding one file, and a file outside it.
function layout(t) {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Alpha Synthetic v Beta Synthetic');
  fs.mkdirSync(path.join(matter, 'docs'), { recursive: true });
  const inside = path.join(matter, 'docs', 'letter.pdf');
  fs.writeFileSync(inside, '%PDF-1.7 synthetic');
  const outside = path.join(dir, 'elsewhere.pdf');
  fs.writeFileSync(outside, '%PDF-1.7 synthetic');
  return { dir, matter, inside, outside };
}

const refusedWith = (fn, pattern) =>
  assert.throws(fn, (e) => {
    assert.equal(e.name, 'Refusal');
    assert.equal(e.code, 'path');
    assert.match(e.message, pattern);
    return true;
  });

test('a path in the matter folder is taken, and one outside it is refused unless it was chosen in a dialog', (t) => {
  const { matter, inside, outside } = layout(t);
  assert.equal(checkPath(inside, { matter, chosen: chosenSet() }), inside);
  refusedWith(() => checkPath(outside, { matter, chosen: chosenSet() }), /is not in the matter folder and was not chosen in a dialog\. Choose it in a dialog, with Add files or Choose the body PDF\.$/);
  const chosen = chosenSet();
  chosen.add(outside);
  assert.equal(checkPath(outside, { matter, chosen }), outside);
  // A path that only starts with the matter folder's name is outside it.
  const sibling = `${matter} 2${path.sep}x.pdf`;
  refusedWith(() => checkPath(sibling, { matter, chosen: chosenSet() }), /is not in the matter folder/);
  // The matter folder itself is not a file in it.
  refusedWith(() => checkPath(matter, { matter, chosen: chosenSet() }), /is not in the matter folder/);
});

test('with no matter open, only a chosen path is taken', (t) => {
  const { outside } = layout(t);
  refusedWith(() => checkPath(outside, { matter: null, chosen: chosenSet() }), /was not chosen/);
  const chosen = chosenSet();
  chosen.add(outside);
  assert.equal(checkPath(outside, { matter: null, chosen }), outside);
});

test('a path with "..", even one that ends inside the matter folder, is refused', (t) => {
  const { matter } = layout(t);
  const chosen = chosenSet();
  for (const p of [path.join(matter, 'docs') + `${path.sep}..${path.sep}docs${path.sep}letter.pdf`, `${matter}/docs/../../elsewhere.pdf`, `${matter}\\docs\\..\\letter.pdf`]) {
    chosen.add(p);
    refusedWith(() => checkPath(p, { matter, chosen }), /has a "\.\." part/);
  }
});

test('a UNC path and a device path are refused, even when chosen', () => {
  const chosen = chosenSet();
  for (const p of ['\\\\server\\share\\matter\\letter.pdf', '//server/share/letter.pdf', '\\\\?\\C:\\matter\\letter.pdf', '\\\\.\\C:\\matter\\letter.pdf', '\\\\.\\pipe\\x', '\\/server/share/x.pdf']) {
    chosen.add(p);
    refusedWith(() => checkPath(p, { matter: 'C:\\matter', chosen }), /network \(UNC\) path or a device path\. Choose the file through a drive letter mapped to the share\.$/);
  }
});

test('a reserved device name in any part of the path is refused, superscript digits and extensions too', () => {
  const chosen = chosenSet();
  for (const name of ['CON', 'con.pdf', 'nul', 'NUL.txt', 'aux', 'prn', 'COM1', 'com9.pdf', 'lpt1', 'LPT9.pdf', 'com\u00b9', 'lpt\u00b2.pdf', 'COM\u00b3', 'conin$', 'CONOUT$', 'nul .pdf', 'con.', 'Con ']) {
    for (const p of [`C:\\matter\\${name}`, `C:\\matter\\${name}\\letter.pdf`, `/matter/${name}`]) {
      chosen.add(p);
      refusedWith(() => checkPath(p, { matter: 'C:\\matter', chosen }), /names a device|ends in a dot or a space/);
    }
  }
});

test('names that only look like device names, or start with two dots, are not refused for that', (t) => {
  const { matter } = layout(t);
  for (const name of ['console.pdf', 'com10.pdf', 'lpt0x.pdf', 'auxiliary.pdf', 'nullity.pdf', 'connect', '..notes.pdf', '...pdf']) {
    const p = path.join(matter, name);
    fs.writeFileSync(p, 'x');
    assert.equal(checkPath(p, { matter, chosen: chosenSet() }), p);
  }
});

test('a stream name, a trailing dot or space, a relative path, a control character and a value that is not a path are refused', () => {
  const chosen = chosenSet();
  const cases = [
    // Each says what to do (build issue 32).
    ['C:\\matter\\letter.pdf:secret', /holds a ":" that is not a drive's\. Choose a file whose name holds none\.$/],
    ['C:\\matter\\letter.pdf::$DATA', /":"/],
    ['C:\\matter\\docs.\\letter.pdf', /ends in a dot or a space \("docs\."\)\. Rename it so no part ends in one, then choose it again\.$/],
    ['C:\\matter\\letter.pdf ', /ends in a dot or a space/],
    ['matter\\letter.pdf', /is not a full path\. Choose the file in a dialog\.$/],
    ['letter.pdf', /not a full path/],
    ['C:\\matter\\let\u0000ter.pdf', /holds a control character\. Rename it without one, then choose it again\.$/],
    ['C:\\matter\\let\u001fter.pdf', /control character/],
  ];
  for (const [p, pattern] of cases) {
    chosen.add(p);
    refusedWith(() => checkPath(p, { matter: 'C:\\matter', chosen }), pattern);
  }
  for (const v of [undefined, null, 7, {}, ['C:\\x'], '']) refusedWith(() => checkPath(v, { matter: 'C:\\matter', chosen }), /is not a path\. Choose the file in a dialog\.$/);
  refusedWith(() => checkPath('C:\\matter\\NUL.pdf', { matter: 'C:\\matter', chosen }), /names a device \(NUL\.pdf\), not a file or folder\. Choose a file with another name\.$/);
  // A path over the limit: its length beside the limit, and what to do.
  refusedWith(() => checkPath(`C:\\${'a'.repeat(4100)}`, { matter: 'C:\\matter', chosen }), /^The path has 4103 characters, over the limit of 4096\. Choose a file whose path is shorter\.$/);
});

// Structured clone gives a BigInt and a circular object, which JSON cannot
// write, so the refusal names what kind of value it was, as args.js does. A
// long value is cut there too.
test('a value JSON cannot write, or a long one, is still refused as not a path', () => {
  const at = { matter: 'C:\\matter', chosen: chosenSet() };
  refusedWith(() => checkPath(1n, at), /^a bigint is not a path\. Choose the file in a dialog\.$/);
  const loop = {};
  loop.self = loop;
  refusedWith(() => checkFolder(loop), /^an object is not a path\. Choose the folder in a dialog\.$/);
  const long = { a: 'y'.repeat(50) };
  refusedWith(() => checkPath(long, at), new RegExp(`^\\{"a":"y{35}\\.\\.\\." \\(${JSON.stringify(long).length} characters\\) is not a path\\.`));
});

// A path is not cut as other values are, since its end names the file.
test('a path over 42 characters is shown whole in its refusal', () => {
  const p = path.join(os.tmpdir(), 'elsewhere', ...Array(8).fill('deep'), 'letter.pdf');
  assert.ok(JSON.stringify(p).length > 42);
  const whole = JSON.stringify(p).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  refusedWith(() => checkPath(p, { matter: path.join(os.tmpdir(), 'matter'), chosen: chosenSet() }), new RegExp(`^${whole} is not in the matter folder`));
});

test('a link inside the matter folder that leads outside it is refused', (t) => {
  const { dir, matter, outside } = layout(t);
  const target = path.join(dir, 'outside-folder');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'x.pdf'), 'x');
  const link = path.join(matter, 'linked');
  try {
    fs.symlinkSync(target, link, 'junction');
  } catch (error) {
    t.skip(`cannot make a link here: ${error.code}`);
    return;
  }
  refusedWith(() => checkPath(path.join(link, 'x.pdf'), { matter, chosen: chosenSet() }), /leads outside the matter folder, through a link or a junction\. Choose the file itself in a dialog, not through the link\.$/);
  assert.ok(fs.existsSync(outside));
});

test('a path under such a link that does not exist yet is refused too, and one that does not exist in the matter folder is taken', (t) => {
  const { dir, matter } = layout(t);
  const target = path.join(dir, 'outside-folder');
  fs.mkdirSync(target);
  const link = path.join(matter, 'linked');
  try {
    fs.symlinkSync(target, link, 'junction');
  } catch (error) {
    t.skip(`cannot make a link here: ${error.code}`);
    return;
  }
  for (const p of [path.join(link, 'not-there.pdf'), path.join(link, 'new', 'deeper', 'not-there.pdf')]) {
    refusedWith(() => checkPath(p, { matter, chosen: chosenSet() }), /leads outside the matter folder/);
  }
  for (const p of [path.join(matter, 'docs', 'not-there.pdf'), path.join(matter, 'new', 'deeper', 'not-there.pdf')]) {
    assert.equal(checkPath(p, { matter, chosen: chosenSet() }), p);
  }
  // A junction whose target is not there yet leads nowhere, and is refused.
  const dangling = path.join(matter, 'dangling');
  fs.symlinkSync(path.join(dir, 'not-made-yet'), dangling, 'junction');
  for (const p of [path.join(dangling, 'x.pdf'), path.join(dangling, 'new', 'x.pdf')]) {
    refusedWith(() => checkPath(p, { matter, chosen: chosenSet() }), /through a link or a junction that leads nowhere\. Choose the file in a dialog\.$/);
  }
  // Each missing part is kept, so a path in a matter folder that is not there
  // either is still in it.
  const gone = path.join(dir, 'Matter not made');
  const deep = path.join(gone, 'new', 'not-there.pdf');
  assert.equal(checkPath(deep, { matter: gone, chosen: chosenSet() }), deep);
});

test('a matter given through a junction, as a root on a mapped drive can be, takes a file in it (spec 4.6, R3 on build issue 21)', (t) => {
  const dir = tempDir(t);
  const real = path.join(dir, 'real root');
  fs.mkdirSync(path.join(real, 'Matter 1', 'docs'), { recursive: true });
  fs.writeFileSync(path.join(real, 'Matter 1', 'docs', 'letter.pdf'), '%PDF-1.7 synthetic');
  const junction = path.join(dir, 'junction');
  try {
    fs.symlinkSync(real, junction, 'junction');
  } catch (error) {
    t.skip(`cannot make a link here: ${error.code}`);
    return;
  }
  const matter = path.join(junction, 'Matter 1');
  for (const p of [path.join(matter, 'docs', 'letter.pdf'), path.join(matter, 'court-bundler-output', 'not-there.pdf')]) {
    assert.equal(checkPath(p, { matter, chosen: chosenSet() }), p);
  }
});

test('the chosen set compares paths as Windows does, without regard to case', () => {
  const chosen = chosenSet('win32');
  chosen.add('C:\\Docs\\Letter.pdf');
  assert.equal(chosen.has('c:\\docs\\letter.PDF'), true);
  assert.equal(chosen.has('C:\\Docs\\Letter2.pdf'), false);
  const posix = chosenSet('linux');
  posix.add('/docs/Letter.pdf');
  assert.equal(posix.has('/docs/letter.pdf'), false);
});

test('a matter folder or a file chosen in the dialog passes the same checks, so a UNC one is refused with what to do instead', (t) => {
  const { matter, inside } = layout(t);
  assert.equal(checkFolder(matter), matter);
  assert.equal(checkFolder(inside, 'file'), inside);
  refusedWith(() => checkFolder('\\\\server\\share\\Matter 1'), /^"\\\\\\\\server\\\\share\\\\Matter 1" is a network \(UNC\) path or a device path\. Choose the folder through a drive letter mapped to the share\.$/);
  refusedWith(() => checkFolder('\\\\server\\share\\letter.pdf', 'file'), /Choose the file through a drive letter/);
  refusedWith(() => checkFolder('C:\\matters\\NUL'), /names a device/);
  refusedWith(() => checkFolder(`${matter}${path.sep}..`), /has a "\.\." part\. Choose the folder itself\.$/);
  refusedWith(() => checkFolder(`${matter}${path.sep}..${path.sep}a.pdf`, 'file'), /has a "\.\." part\. Choose the file itself\.$/);
});
