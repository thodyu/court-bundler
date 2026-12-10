'use strict';

// What a bundle is built from (spec F1): the document list and its checks, the
// bookmark titles kept as entered, and image files as pages. A refused input
// writes nothing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const h = require('./helpers');
const { outlineEntries } = require('../../engine/check/pdf');
const { encodePng } = require('../../fixtures/lib/png');

test('bookmark titles are the descriptions character for character, leading and trailing spaces kept', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 3);
  const inputs = h.plainInputs(files);
  inputs.documents[0].description = '  Letter with two leading spaces';
  inputs.documents[1].description = 'Invoice with a trailing space ';
  inputs.documents[2].description = 'Email  with  doubled  spaces';
  const result = await h.build(h.newMatter(t), inputs);
  await h.withPdf(result.files.pdf, async (doc) => {
    assert.deepEqual(
      (await outlineEntries(doc)).map((b) => b.title),
      ['  Letter with two leading spaces', 'Invoice with a trailing space ', 'Email  with  doubled  spaces'],
    );
  });
  assert.deepEqual(
    result.record.entries.map((e) => e.description),
    inputs.documents.map((d) => d.description),
  );
});

test('the count of bookmarks equals the index rows, none for the cover or the index', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 5);
  const result = await h.build(h.newMatter(t), h.plainInputs(files));
  await h.withPdf(result.files.pdf, async (doc) => {
    const found = await outlineEntries(doc);
    assert.equal(found.length, 5);
    assert.ok(found.every((b) => b.page > 2));
  });
});

// Each refused input, with its message, and nothing written.
const REFUSED = [
  ['no documents', (i) => ({ ...i, documents: [] }), 'Add at least one document.'],
  ['an empty description', (i) => (i.documents[1].description = '   ', i), 'Document 2 has no description.'],
  ['a line break in a description', (i) => (i.documents[0].description = 'Letter\ndated', i), 'The description of document 1 holds a line break or another control character (U+000A). Enter it on one line.'],
  ['a date that is not a date', (i) => (i.documents[0].date = '2026-02-30', i), 'Document 1\'s date "2026-02-30" is not a date. Enter it as YYYY-MM-DD.'],
  ['Original/Copy not either', (i) => (i.documents[2].originalCopy = 'copy', i), 'Document 3 must be "Original" or "Copy", not "copy".'],
  ['no scope for an agreed bundle', (i) => ({ ...i, scope: ' ' }), 'Enter the scope of agreement for the agreed bundle. Form 21 states it on the index.'],
  ['a party on the agreed bundle', (i) => (i.documents[0].party = 'Claimant', i), 'Document 1 has a party. Only the disputed bundle groups its documents by party.'],
  ['an empty disputed-by', (i) => (i.documents[0].authenticityDisputedBy = '', i), 'Document 1 is marked "authenticity in dispute" with no party named. Say by whom.'],
  ['a bundle that is not agreed or disputed', (i) => ({ ...i, bundle: 'trial' }), 'Choose the agreed or the disputed bundle, not "trial".'],
  ['no bundle date', (i) => ({ ...i, bundleDate: undefined }), 'The bundle date undefined is not a date. Enter it as YYYY-MM-DD.'],
  ['no case number with the cover on', (i) => ({ ...i, details: { ...i.details, caseNumber: '' } }), 'The cover needs the case number. Enter it, or turn the cover off.'],
  ['a cover setting that is not on or off', (i) => ({ ...i, settings: { cover: 'yes' } }), 'The cover setting must be on or off.'],
  ['an output name a file cannot take', (i) => ({ ...i, name: 'Bundle?' }), 'The output name "Bundle?" cannot be a file name. Use up to 120 characters, with none of < > : " / \\ | ? * and no dot or space at the end.'],
];

for (const [what, change, message] of REFUSED) {
  test(`refused, with nothing written: ${what}`, async (t) => {
    const files = await h.onePagers(h.tempDir(t), 3);
    const matter = h.newMatter(t);
    await assert.rejects(h.build(matter, change(h.plainInputs(files))), (e) => {
      assert.equal(e.name, 'Refusal');
      assert.equal(e.message, message);
      return true;
    });
    assert.deepEqual(h.listTree(matter), []);
  });
}

test('a disputed bundle refuses a document with no party, or a disputed-by line', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 2);
  const inputs = { ...h.plainInputs(files), bundle: 'disputed', scope: undefined };
  inputs.documents[0].party = 'Claimant';
  await assert.rejects(h.build(h.newMatter(t), inputs), { code: 'input', message: 'Document 2 needs its party, "Claimant" or "Defendant", for the disputed bundle.' });
  inputs.documents[1].party = 'Defendant';
  inputs.documents[1].authenticityDisputedBy = 'Claimant';
  await assert.rejects(h.build(h.newMatter(t), inputs), { code: 'input', message: 'Document 2 is marked "authenticity in dispute". Form 22 has no such line, so only the agreed bundle takes it.' });
});

test('the matter folder must exist', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 1);
  const missing = path.join(h.tempDir(t), 'no such matter');
  await assert.rejects(h.build(missing, h.plainInputs(files)), { code: 'matter', message: `The matter folder ${missing} does not exist. Choose the matter folder again.` });
  assert.equal(fs.existsSync(missing), false);
});

test('a JPG and a PNG become one page each, and are stamped and bookmarked like a PDF', async (t) => {
  const dir = h.tempDir(t);
  const files = await h.onePagers(dir, 1);
  const png = path.join(dir, 'photo.png');
  // 60 by 40 pixels, wider than tall.
  fs.writeFileSync(
    png,
    encodePng(60, 40, () => [200, 200, 200]),
  );
  const jpg = path.join(dir, 'scan.jpg');
  // A real JPEG: the smallest baseline file, 1 by 1 pixel.
  fs.writeFileSync(
    jpg,
    Buffer.from(
      'ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffda0008010100003f00fbd3ffd9',
      'hex',
    ),
  );
  const inputs = h.plainInputs([files[0], png, jpg]);
  const result = await h.build(h.newMatter(t), inputs);
  assert.deepEqual(
    result.record.entries.map((e) => [e.description, e.pageCount, e.startPage]),
    [
      ['Synthetic document 1', 1, 3],
      ['Synthetic document 2', 1, 4],
      ['Synthetic document 3', 1, 5],
    ],
  );
  const pdf = await PDFDocument.load(fs.readFileSync(result.files.pdf));
  // The PNG is wider than tall, so its page is A4 landscape. The JPG is square, so portrait.
  assert.deepEqual(
    [3, 4].map((i) => {
      const { width, height } = pdf.getPage(i).getSize();
      return [Math.round(width), Math.round(height)];
    }),
    [
      [842, 595],
      [595, 842],
    ],
  );
  assert.equal(result.checks.find((l) => l.ruleId === 'ST-PAGE').status, 'pass');
});

test('a file that is not a PDF, a JPG or a PNG is refused when added', async (t) => {
  const dir = h.tempDir(t);
  const text = path.join(dir, 'notes.txt');
  fs.writeFileSync(text, 'SYNTHETIC TEST DOCUMENT notes');
  await assert.rejects(h.bundle.addDocument(text), { code: 'unreadable', message: 'notes.txt is not a PDF, JPG or PNG file' });
  const badPng = path.join(dir, 'broken.png');
  fs.writeFileSync(badPng, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('not a png')]));
  await assert.rejects(h.bundle.addDocument(badPng), { code: 'unreadable', message: 'broken.png cannot be read as a PNG image' });
});

test('a PDF may have bytes before its header, as PDF readers allow, and a .pdf file with no header cannot be read as a PDF', async (t) => {
  const dir = h.tempDir(t);
  const [file] = await h.onePagers(dir, 1);
  const padded = path.join(dir, 'padded.pdf');
  fs.writeFileSync(padded, Buffer.concat([Buffer.alloc(100, 0x20), fs.readFileSync(file)]));
  const added = await h.bundle.addDocument(padded);
  assert.deepEqual([added.kind, added.pageCount], ['pdf', 1]);
  const plain = path.join(dir, 'letter.pdf');
  fs.writeFileSync(plain, 'SYNTHETIC TEST DOCUMENT with no PDF header');
  await assert.rejects(h.bundle.addDocument(plain), { code: 'unreadable', message: 'letter.pdf cannot be read as a PDF' });
});

test('with the cover off, the cover details are not needed', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 1);
  const result = await h.build(h.newMatter(t), { ...h.plainInputs(files), settings: { cover: false }, details: {} });
  assert.equal(result.record.index.firstPage, 1);
  assert.deepEqual(result.record.details, {});
});

test('a description with a tab or another control character is refused, not only a line break', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 2);
  for (const [ch, code] of [
    ['\t', 'U+0009'],
    ['\u007f', 'U+007F'],
  ]) {
    const inputs = h.plainInputs(files);
    inputs.documents[1].description = `Letter${ch}dated`;
    await assert.rejects(h.build(h.newMatter(t), inputs), { code: 'input', message: `The description of document 2 holds a line break or another control character (${code}). Enter it on one line.` });
  }
});

test('two documents with the same id are refused', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 2);
  const inputs = h.plainInputs(files);
  inputs.documents[0].id = 'x';
  inputs.documents[1].id = 'x';
  const matter = h.newMatter(t);
  await assert.rejects(h.build(matter, inputs), { code: 'input', message: 'Two documents have the id "x". Give each its own.' });
  assert.deepEqual(h.listTree(matter), []);
});

test('a disputed bundle takes only "Claimant" or "Defendant" as the party', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 1);
  const inputs = { ...h.plainInputs(files), bundle: 'disputed', scope: undefined };
  inputs.documents[0].party = 'Plaintiff';
  await assert.rejects(h.build(h.newMatter(t), inputs), { code: 'input', message: 'Document 1 needs its party, "Claimant" or "Defendant", for the disputed bundle.' });
});

test('addDocument gives the kind, SHA-256 and page count of a file it can read', async (t) => {
  const [file] = await h.onePagers(h.tempDir(t), 1);
  const added = await h.bundle.addDocument(file);
  assert.equal(added.kind, 'pdf');
  assert.equal(added.pageCount, 1);
  assert.match(added.sha256, /^[0-9a-f]{64}$/);
  assert.equal(added.file, file);
});
