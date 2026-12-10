'use strict';

// T1.9 (spec F1, testability): the same inputs and settings built twice give
// byte-identical PDFs. The Info dictionary holds the bundle name, Court Bundler's
// producer string and the bundle date at 00:00 Singapore time, and nothing of the
// render's own Info dictionary, trailer ID or XMP stream reaches the file.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, PDFName, PDFHexString } = require('pdf-lib');
const h = require('./helpers');
const { canonical } = require('../../engine/bundle/output');
const { version } = require('../../package.json');
const crypto = require('node:crypto');

const idOf = (bytes) => {
  const m = /\/ID\s*\[\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\]/.exec(Buffer.from(bytes).toString('latin1'));
  return m && [m[1].toLowerCase(), m[2].toLowerCase()];
};

for (const [name, skip] of [
  ['state-disputed', false],
  ['state-agreed', h.fixtureSkip('state-agreed')],
]) {
  test(`T1.9 ${name} built twice gives the same bytes, its own Info dictionary and two equal /ID entries`, { skip }, async (t) => {
    const dir = h.fixture(t, name);
    const m = h.manifest(name);
    const matter = h.newMatter(t);
    const first = await h.build(matter, h.inputsOf(dir, m));
    const second = await h.build(matter, h.inputsOf(dir, m));
    const [a, b] = [fs.readFileSync(first.files.pdf), fs.readFileSync(second.files.pdf)];
    assert.ok(a.equals(b), 'the two builds differ');
    assert.notEqual(first.files.pdf, second.files.pdf);

    const pdf = await PDFDocument.load(a, { updateMetadata: false });
    const name21or22 = m.bundle === 'agreed' ? 'AGREED BUNDLE OF DOCUMENTS' : 'DISPUTED BUNDLE OF DOCUMENTS';
    assert.equal(pdf.getTitle(), name21or22);
    assert.equal(pdf.getProducer(), `Court Bundler ${version}`);
    assert.equal(pdf.getCreator(), undefined);
    assert.equal(pdf.getAuthor(), undefined);
    assert.equal(pdf.getCreationDate().toISOString(), '2026-08-31T16:00:00.000Z');
    assert.equal(pdf.getModificationDate().toISOString(), '2026-08-31T16:00:00.000Z');
    const info = pdf.context.lookup(pdf.context.trailerInfo.Info);
    assert.deepEqual(info.keys().map((k) => k.asString()).sort(), ['/CreationDate', '/ModDate', '/Producer', '/Title']);

    // Both /ID entries are the first 16 bytes of the SHA-256 of the build record's
    // inputs as canonical JSON, each source by its content.
    const [x, y] = idOf(a);
    assert.equal(x, y);
    const { output, ...inputs } = first.record;
    const byContent = { ...inputs, entries: inputs.entries.map((e) => ({ ...e, source: { sha256: e.source.sha256 } })) };
    assert.equal(x, crypto.createHash('sha256').update(canonical(byContent)).digest().subarray(0, 16).toString('hex'));
    assert.equal(output.sha256, crypto.createHash('sha256').update(a).digest('hex'));

    // Nothing of the render's own file: its producer, creator, XMP or ID.
    const text = a.toString('latin1');
    assert.doesNotMatch(text, /test renderer|Skia|Chromium/);
    assert.equal(pdf.catalog.get(PDFName.of('Metadata')), undefined);
  });
}

test('T1.9 the same files in another folder give the same bytes', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const m = h.manifest('state-disputed');
  // Each matter holds its own copy, at another path from the matter.
  const [one, two] = [h.newMatter(t), h.newMatter(t)];
  const [here, there] = [path.join(one, 'Documents'), path.join(two, 'Scans', 'Received')];
  fs.cpSync(dir, here, { recursive: true });
  fs.cpSync(dir, there, { recursive: true });
  const a = await h.build(one, h.inputsOf(here, m));
  const b = await h.build(two, h.inputsOf(there, m));
  assert.ok(fs.readFileSync(a.files.pdf).equals(fs.readFileSync(b.files.pdf)));
  assert.notDeepEqual(
    a.record.entries.map((e) => e.source.path),
    b.record.entries.map((e) => e.source.path),
  );
});

test('T1.9 a changed description changes the trailer ID', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const m = h.manifest('state-disputed');
  const matter = h.newMatter(t);
  const plain = await h.build(matter, h.inputsOf(dir, m));
  const inputs = h.inputsOf(dir, m);
  inputs.documents[3].description += ' (amended)';
  const changed = await h.build(matter, inputs);
  const [a, b] = [idOf(fs.readFileSync(plain.files.pdf)), idOf(fs.readFileSync(changed.files.pdf))];
  assert.notDeepEqual(a, b);
  assert.equal(b[0], b[1]);
});

test('T1.9 each other input changes the trailer ID too: a date, Original/Copy, the scope, the cover setting, the bundle date, the order', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 3);
  const matter = h.newMatter(t);
  const base = await h.build(matter, h.plainInputs(files));
  const baseId = idOf(fs.readFileSync(base.files.pdf));
  const changes = [
    (i) => (i.documents[0].date = '2026-06-02', i),
    (i) => (i.documents[1].originalCopy = 'Copy', i),
    (i) => ({ ...i, scope: 'Agreed in full (synthetic)' }),
    (i) => ({ ...i, settings: { cover: false } }),
    (i) => ({ ...i, bundleDate: '2026-09-02' }),
    (i) => ({ ...i, order: ['2', '1', '3'] }),
    (i) => ({ ...i, details: { ...i.details, firm: 'Other Firm (synthetic)' } }),
  ];
  for (const [n, change] of changes.entries()) {
    const built = await h.build(matter, change(h.plainInputs(files)));
    assert.notDeepEqual(idOf(fs.readFileSync(built.files.pdf)), baseId, `change ${n + 1} kept the ID`);
  }
});

test('canonical JSON sorts the keys at every level and has no spaces', () => {
  assert.equal(canonical({ b: 1, a: { d: [{ f: 1, e: 'x y' }], c: null } }), '{"a":{"c":null,"d":[{"e":"x y","f":1}]},"b":1}');
});

test('the Info dates are 00:00 Singapore time on the bundle date', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 1);
  const built = await h.build(h.newMatter(t), h.plainInputs(files, { bundleDate: '2027-01-01' }));
  const pdf = await PDFDocument.load(fs.readFileSync(built.files.pdf), { updateMetadata: false });
  assert.equal(pdf.getCreationDate().toISOString(), '2026-12-31T16:00:00.000Z');
  // The dictionary itself reads the bundle date, in Singapore time, and not 16:00
  // UTC on the day before.
  const info = pdf.getInfoDict();
  for (const key of ['CreationDate', 'ModDate']) assert.equal(info.get(PDFName.of(key)).asString(), "D:20270101000000+08'00'", key);
  // The trailer ID is a hex string pdf-lib wrote, not the render's.
  assert.ok(pdf.context.trailerInfo.ID.get(0) instanceof PDFHexString);
});
