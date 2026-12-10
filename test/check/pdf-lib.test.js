'use strict';

// What pdf-lib 1.17.1 does where this repository's code meets it, as
// docs/notes/libraries.md states it. Each case runs on the installed version.

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { PDFContext, PDFDocument, PDFInvalidObject, PDFName, PDFRawStream, PDFRef, StandardFonts, decodePDFRawStream, EncryptedPDFError } = require('pdf-lib');
const { openPdf, closePdf, pageText } = require('../../engine/check/pdf');
const fs = require('node:fs');
const { pageWith, encryptedLetter } = require('./hand-made');
const h = require('../bundle/helpers');

async function onePage() {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  pdf.addPage([200, 200]).drawText('one two three', { font, size: 10 });
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}

test('load keeps views onto a Buffer it is given, so a later change to the Buffer reaches save, and copies a Uint8Array', async () => {
  const bytes = await onePage();
  for (const [given, copied] of [[Buffer.from(bytes), false], [new Uint8Array(bytes), true]]) {
    const pdf = await PDFDocument.load(given, { updateMetadata: false });
    assert.ok(Buffer.from(given).equals(bytes), 'load leaves the bytes it is given as they were');
    const before = Buffer.from(await pdf.save({ useObjectStreams: false }));
    given.fill(0x20);
    const after = Buffer.from(await pdf.save({ useObjectStreams: false }));
    assert.equal(before.equals(after), copied, Buffer.isBuffer(given) ? 'a Buffer' : 'a Uint8Array');
  }
});

test('the standard fonts throw on a character outside WinAnsi, from drawText, widthOfTextAtSize and encodeText alike', async () => {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const page = pdf.addPage([200, 200]);
  const thrown = { message: 'WinAnsi cannot encode "க" (0x0b95)' };
  assert.throws(() => page.drawText('க', { font, size: 10 }), thrown);
  assert.throws(() => font.widthOfTextAtSize('க', 10), thrown);
  assert.throws(() => font.encodeText('க'), thrown);
  // Latin-1 and the extra characters WinAnsi holds are drawn.
  page.drawText('café “quoted” €', { font, size: 10 });
});

test('load throws a plain Error for an encrypted file, so isEncrypted on a document loaded with ignoreEncryption is how a file is asked', async (t) => {
  const bytes = fs.readFileSync(encryptedLetter(h.tempDir(t)));
  const error = await PDFDocument.load(bytes, { updateMetadata: false }).catch((e) => e);
  assert.equal(error.constructor, Error);
  assert.equal(error.name, 'Error');
  assert.equal(error instanceof EncryptedPDFError, false);
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  assert.equal(pdf.isEncrypted, true);
  assert.equal((await PDFDocument.load(await onePage(), { updateMetadata: false })).isEncrypted, false);
});

test('the decoders take full filter names only, read /Filter and not /F, have no Brotli and undo no predictor', () => {
  const content = zlib.deflateSync(Buffer.from('BT (HELLO) Tj ET'));
  const stream = (dict, data) => PDFRawStream.of(PDFContext.create().obj(dict), data);
  const decoded = (s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1');
  assert.equal(decoded(stream({ Filter: 'FlateDecode' }, content)), 'BT (HELLO) Tj ET');
  assert.throws(() => decodePDFRawStream(stream({ Filter: 'Fl' }, content)).decode(), /\/Fl stream encoding not supported/);
  assert.throws(() => decodePDFRawStream(stream({ Filter: 'BrotliDecode' }, zlib.brotliCompressSync(Buffer.from('x')))).decode(), /\/BrotliDecode stream encoding not supported/);
  // Rows of 4 bytes behind a PNG predictor of type 0: pdf-lib gives them back as stored.
  const rows = Buffer.from([0, 1, 2, 3, 4, 0, 5, 6, 7, 8]);
  assert.deepEqual([...Buffer.from(decodePDFRawStream(stream({ Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } }, zlib.deflateSync(rows))).decode())], [...rows]);
  // /F names a filter for pdf.js and none for pdf-lib: its stream is taken as stored.
  assert.equal(decoded(stream({ F: 'FlateDecode' }, content)), content.toString('latin1'));
});

// What the console gets while `fn` runs, as lines.
async function quietly(fn) {
  const lines = [];
  const was = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(was)) console[k] = (...args) => lines.push(args.map(String).join(' '));
  try {
    return { value: await fn(), lines };
  } finally {
    Object.assign(console, was);
  }
}

test('a stream whose dictionary has a key that is not a name, or a bare word as a value, loads without throwing and keeps that object as an invalid one, not a stream, which pdf.js reads', async () => {
  const content = zlib.deflateSync(Buffer.from('BT /F1 12 Tf 72 700 Td (HELLO) Tj ET'));
  for (const dict of ['0 /Filter /FlateDecode', '/Foo bar /Filter /FlateDecode']) {
    const bytes = pageWith(dict, content);
    const { value: pdf, lines } = await quietly(() => PDFDocument.load(bytes, { updateMetadata: false }));
    assert.ok(pdf.context.lookup(PDFRef.of(5, 0)) instanceof PDFInvalidObject, dict);
    assert.ok(lines.some((l) => /Trying to parse invalid object/.test(l)), `${dict}: ${lines.join(' | ')}`);
    const doc = await openPdf({ data: bytes });
    try {
      assert.equal((await pageText(await doc.getPage(1))).trim(), 'HELLO', dict);
    } finally {
      await closePdf(doc);
    }
  }
});

test('save adds a blank page to a document with none unless it is told not to', async () => {
  const pages = async (options) => (await PDFDocument.load(await (await PDFDocument.create({ updateMetadata: false })).save(options), { updateMetadata: false })).getPageCount();
  assert.equal(await pages(), 1);
  assert.equal(await pages({ addDefaultPage: false }), 0);
});

test('the date setters write UTC, so a Singapore midnight reads as 16:00 the day before', async () => {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setCreationDate(new Date('2026-08-31T16:00:00.000Z'));
  assert.equal(pdf.getInfoDict().get(PDFName.of('CreationDate')).asString(), 'D:20260831160000Z');
});
