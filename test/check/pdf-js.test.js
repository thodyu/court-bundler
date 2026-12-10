'use strict';

// What pdfjs-dist 6.4.299 does where this repository's code meets it, as
// docs/notes/libraries.md states it. engine/check/pdf.js is the one place that
// opens a document, so the cases run through it, but for the import and for
// pdf.js's own data rule, which they reach another way. Each case runs on
// the installed version.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { pdfjs, openPdf, closePdf, pageText } = require('../../engine/check/pdf');
const { CONTENT, pageWith, encryptedLetter } = require('./hand-made');
const h = require('../bundle/helpers');

const root = path.join(__dirname, '..', '..');

// pdf.js's own open call, for its data rule. It sets isEvalSupported false after the
// options given, and stamps.test.js (T5.6 (j)) requires that this is the one line of
// this file that names the call.
const openRaw = (lib, options) => lib.getDocument({ ...options, isEvalSupported: false });

// The text of the one page of `bytes` as pdf.js reads it, or the error it throws.
async function textOf(bytes) {
  const doc = await openPdf({ data: bytes });
  try {
    return await pageText(await doc.getPage(1));
  } finally {
    await closePdf(doc);
  }
}

test('a document has no destroy, the loading task has, and closePdf ends the task', async () => {
  const doc = await openPdf({ data: pageWith('', CONTENT) });
  assert.equal(doc.destroy, undefined);
  assert.equal(typeof doc.loadingTask.destroy, 'function');
  assert.equal(doc.loadingTask.destroyed, false);
  await closePdf(doc);
  assert.equal(doc.loadingTask.destroyed, true);
});

// The import runs in a child process, since a module imports once and this
// process has imported pdf.js already.
const IMPORT_RAW = `
  const warns = [];
  console.warn = (...args) => warns.push(String(args[0]));
  import(require('node:url').pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href).then(() => console.log(JSON.stringify(warns)));
`;
const IMPORT_HELD = `
  const warns = [];
  console.warn = (...args) => warns.push(String(args[0]));
  const { pdfjs } = require('./engine/check/pdf');
  pdfjs().then(() => {
    console.warn('later');
    console.log(JSON.stringify(warns));
  });
`;
const inChild = (script) => {
  const r = spawnSync(process.execPath, ['-e', script], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('importing pdf.js warns through console.warn when its canvas package is missing, and pdfjs() holds those lines back', (t) => {
  let canvas = null;
  try {
    canvas = require.resolve('@napi-rs/canvas');
  } catch {
    // The optional package is not installed, the case this repository ships.
  }
  if (canvas) return t.skip(`@napi-rs/canvas is installed at ${canvas}, so pdf.js does not warn`);
  const warned = inChild(IMPORT_RAW);
  assert.equal(warned.length, 3, warned.join('\n'));
  assert.match(warned[0], /^Warning: Cannot load "@napi-rs\/canvas" package/);
  assert.match(warned[1], /^Warning: Cannot polyfill `DOMMatrix`/);
  assert.match(warned[2], /^Warning: Cannot polyfill `Path2D`/);
  // The held-back lines are those three, and console.warn works again after.
  assert.deepEqual(inChild(IMPORT_HELD), ['later']);
});

test('pdf.js takes its data as a Uint8Array only and detaches it, so openPdf hands it a copy', async () => {
  const lib = await pdfjs();
  const bytes = pageWith('', CONTENT);
  assert.ok(Buffer.isBuffer(bytes));
  assert.throws(() => openRaw(lib, { data: bytes, verbosity: 0 }), /Please provide binary data as `Uint8Array`, rather than `Buffer`/);
  const own = new Uint8Array(bytes);
  const task = openRaw(lib, { data: own, verbosity: 0 });
  await task.promise;
  assert.equal(own.byteLength, 0);
  await task.destroy();

  const before = Buffer.from(bytes);
  assert.equal(await textOf(bytes), 'HELLO');
  assert.equal(bytes.length, before.length);
  assert.ok(bytes.equals(before));
  const view = new Uint8Array(bytes);
  assert.equal(await textOf(view), 'HELLO');
  assert.equal(view.byteLength, before.length);
});

test('a content stream is read by its /F before its /Filter, by a short filter name, as Brotli, and past a /Crypt or a name pdf.js does not support, and nothing is read after an image filter', async () => {
  const deflated = zlib.deflateSync(CONTENT);
  const brotli = zlib.brotliCompressSync(CONTENT);
  const reads = [
    ['/Filter /FlateDecode', deflated, 'HELLO'],
    ['/Filter /Fl', deflated, 'HELLO'],
    ['/F /FlateDecode', deflated, 'HELLO'],
    ['/F /FlateDecode /Filter /DCTDecode', deflated, 'HELLO'],
    ['/Filter /BrotliDecode', brotli, 'HELLO'],
    ['/Filter [/Crypt /FlateDecode]', deflated, 'HELLO'],
    ['/Filter [/Bogus /FlateDecode]', deflated, 'HELLO'],
    ['/Filter [/DCTDecode /FlateDecode]', deflated, ''],
    ['/Filter [/JPXDecode /FlateDecode]', deflated, ''],
  ];
  for (const [dict, data, text] of reads) assert.equal(await textOf(pageWith(dict, data)), text, dict);
});

test('a content stream pdf.js cannot decode, or cannot parse, gives a page with no text and throws nothing', async () => {
  assert.equal(await textOf(pageWith('/Filter /FlateDecode', Buffer.from('not zlib at all'))), '');
  assert.equal(await textOf(pageWith('', Buffer.from('BT /F1 12 Tf ((((( 1 2 3 Tj [[[ ET Q Q Q <<< BDC'))), '');
});

test('a file encrypted under an empty user password opens with no password and gives its text, and one under another password throws a PasswordException', async (t) => {
  const open = await openPdf({ file: encryptedLetter(h.tempDir(t)) });
  try {
    assert.ok(open.numPages > 0);
    assert.notEqual((await pageText(await open.getPage(1))).trim(), '');
  } finally {
    await closePdf(open);
  }
  await assert.rejects(openPdf({ file: encryptedLetter(h.tempDir(t), 'synthetic-user') }), { name: 'PasswordException' });
});
