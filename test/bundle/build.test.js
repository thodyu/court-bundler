'use strict';

// T1.4, T1.4a and the index, cover and bookmark rules of spec F1, built with the
// plain-Node test renderer. The same rows run with Electron's printToPDF in
// electron.test.js, by hand.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const h = require('./helpers');
const { testRenderer } = require('./renderer');
const { readIndex } = require('../../engine/check/index-pages');
const { outlineEntries } = require('../../engine/check/pdf');
const { assertT14 } = require('./t14');
const { sourceOf } = require('../../engine/bundle/source');

test('T1.4 state-disputed: cover, Form 22 index from page 2, Claimant 1 to 4 then Defendant 5 to 8, stamps, 8 bookmarks', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const m = h.manifest('state-disputed');
  const matter = h.newMatter(t);
  const result = await h.build(matter, h.inputsOf(dir, m));
  const starts = await assertT14(result, m, {
    volume: 'VOLUME III',
    heading: 'INDEX TO DISPUTED BUNDLE OF DOCUMENTS',
    name: 'DISPUTED BUNDLE OF DOCUMENTS',
    sections: [
      { heading: "Claimant's Documents", rows: [1, 2, 3, 4] },
      { heading: "Defendant's Documents", rows: [5, 6, 7, 8] },
    ],
  });
  // Each document's first page is that document's first page.
  await h.withPdf(result.files.pdf, async (doc) => {
    for (const [i, d] of m.documents.entries()) assert.equal(await h.textOf(doc, starts[i]), await h.sourceText(path.join(dir, d.file), 1));
  });
  assert.deepEqual(result.files, { pdf: path.join(matter, 'court-bundler-output', 'Disputed Bundle v1.pdf'), record: path.join(matter, 'court-bundler-output', 'Disputed Bundle v1.pdf.build.json') });
  assert.deepEqual(JSON.parse(fs.readFileSync(result.files.record, 'utf8')), result.record);
});

test('T1.4 state-agreed: cover, Form 21 index with its scope line from page 2, 25 bookmarks', { skip: h.fixtureSkip('state-agreed') }, async (t) => {
  const dir = h.fixture(t, 'state-agreed');
  const m = h.manifest('state-agreed');
  const result = await h.build(h.newMatter(t), h.inputsOf(dir, m));
  await assertT14(result, m, {
    volume: 'VOLUME II',
    heading: 'INDEX TO AGREED BUNDLE OF DOCUMENTS',
    name: 'AGREED BUNDLE OF DOCUMENTS',
    sections: [{ heading: null, rows: m.documents.map((_, i) => i + 1) }],
  });
  // assertT14 reads the scope line on the index.
  assert.equal(result.record.scope, m.scope);
});

test('T1.4a state-agreed-auth: two sections, 1, 2, 4 and 6 as rows 1 to 4, 3 and 5 as rows 5 and 6 with their line, titles the descriptions alone', async (t) => {
  const dir = h.fixture(t, 'state-agreed-auth');
  const m = h.manifest('state-agreed-auth');
  const result = await h.build(h.newMatter(t), h.inputsOf(dir, m));
  const order = [1, 2, 4, 6, 3, 5].map((n) => m.documents[n - 1]);
  await h.withPdf(result.files.pdf, async (doc) => {
    const index = await readIndex(doc, result.record);
    assert.deepEqual(index.sections, ['Documents of which authenticity is not in dispute', 'Documents of which authenticity is in dispute']);
    assert.deepEqual(
      index.rows.map((r) => [r.no, r.section, r.disputedBy]),
      [
        [1, 'Documents of which authenticity is not in dispute', null],
        [2, 'Documents of which authenticity is not in dispute', null],
        [3, 'Documents of which authenticity is not in dispute', null],
        [4, 'Documents of which authenticity is not in dispute', null],
        [5, 'Documents of which authenticity is in dispute', 'Defendant'],
        [6, 'Documents of which authenticity is in dispute', 'Defendant'],
      ],
    );
    assert.ok(index.text.includes('Authenticity disputed by: Defendant'));
    assert.ok(index.text.includes(`Scope of agreement: ${m.scope}`), index.text);
    assert.deepEqual(
      (await outlineEntries(doc)).map((b) => b.title),
      order.map((d) => d.description),
    );
    // The documents sit in index order.
    for (const [i, d] of order.entries()) assert.equal(await h.textOf(doc, result.record.entries[i].startPage), await h.sourceText(path.join(dir, d.file), 1));
  });
  assert.deepEqual(
    result.record.entries.map((e) => [e.no, e.description, e.authenticityDisputedBy || null]),
    order.map((d, i) => [i + 1, d.description, d.authenticityDisputedBy || null]),
  );
});

test('the disputed line is in italic under its description, and the index model says so', async (t) => {
  const dir = h.fixture(t, 'state-agreed-auth');
  const renderer = testRenderer();
  await h.build(h.newMatter(t), h.inputsOf(dir, h.manifest('state-agreed-auth')), { renderer });
  const model = renderer.calls.find((c) => c.kind === 'index').model;
  assert.deepEqual(
    model.sections.map((s) => s.rows.map((r) => r.disputedBy || null)),
    [
      [null, null, null, null],
      ['Defendant', 'Defendant'],
    ],
  );
  assert.match(renderer.calls.find((c) => c.kind === 'index').html, /<div class="disputed">Authenticity disputed by: Defendant<\/div>/);
});

test('the cover off: no cover, the index on page 1, the record gives its first page as 1', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const m = h.manifest('state-disputed');
  const result = await h.build(h.newMatter(t), { ...h.inputsOf(dir, m), settings: { cover: false } });
  assert.deepEqual(result.record.settings, { cover: false });
  await assertT14(result, m, {
    volume: 'VOLUME III',
    heading: 'INDEX TO DISPUTED BUNDLE OF DOCUMENTS',
    name: 'DISPUTED BUNDLE OF DOCUMENTS',
    cover: false,
    sections: [
      { heading: "Claimant's Documents", rows: [1, 2, 3, 4] },
      { heading: "Defendant's Documents", rows: [5, 6, 7, 8] },
    ],
  });
  await h.withPdf(result.files.pdf, async (doc) => assert.match(await h.textOf(doc, 1), /^VOLUME III INDEX TO DISPUTED BUNDLE OF DOCUMENTS/));
});

test('the cover is on by default, and the record says so', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const result = await h.build(h.newMatter(t), h.inputsOf(dir, h.manifest('state-disputed')));
  assert.deepEqual(result.record.settings, { cover: true });
  assert.equal(result.record.index.firstPage, 2);
});

test('an index that takes two pages moves every "Page" value on by one', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 40);
  const one = await h.build(h.newMatter(t), h.plainInputs(files.slice(0, 20)));
  const two = await h.build(h.newMatter(t), h.plainInputs(files));
  assert.equal(one.record.index.pageCount, 1);
  assert.equal(two.record.index.pageCount, 2);
  assert.deepEqual(
    two.record.entries.slice(0, 20).map((e) => e.startPage),
    one.record.entries.map((e) => e.startPage + 1),
  );
  assert.equal(two.record.entries[0].startPage, 4);
  await h.withPdf(two.files.pdf, async (doc) => {
    const index = await readIndex(doc, two.record);
    assert.deepEqual(index.pages, [2, 3]);
    assert.deepEqual(
      index.rows.map((r) => r.page),
      files.map((_, i) => 4 + i),
    );
    assert.deepEqual(
      index.rows.map((r) => r.no),
      files.map((_, i) => i + 1),
    );
  });
});

test('the index is rendered twice: once to count its pages, then with the page numbers in', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const renderer = testRenderer();
  const result = await h.build(h.newMatter(t), h.inputsOf(dir, h.manifest('state-disputed')), { renderer });
  assert.deepEqual(
    renderer.calls.map((c) => c.kind),
    ['cover', 'index', 'index'],
  );
  const pages = (call) => call.model.sections.flatMap((s) => s.rows.map((r) => r.page));
  assert.deepEqual(pages(renderer.calls[1]), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(
    pages(renderer.calls[2]),
    result.record.entries.map((e) => e.startPage),
  );
});

test('a second render with a different page count stops the build, and nothing is written', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const matter = h.newMatter(t);
  await assert.rejects(h.build(matter, h.inputsOf(dir, h.manifest('state-disputed')), { renderer: testRenderer({ growOn: 3 }) }), (e) => {
    assert.equal(e.code, 'render');
    assert.equal(e.message, 'The index took 1 page on its first render and 2 pages on its second, so its page numbers would be wrong. Court Bundler stopped the build.');
    return true;
  });
  // A shorter second render stops it too.
  await assert.rejects(h.build(matter, h.inputsOf(dir, h.manifest('state-disputed')), { renderer: testRenderer({ growOn: 2 }) }), {
    code: 'render',
    message: 'The index took 2 pages on its first render and 1 page on its second, so its page numbers would be wrong. Court Bundler stopped the build.',
  });
  assert.deepEqual(h.listTree(matter), []);
});

test('a cover that takes no page stops the build', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const matter = h.newMatter(t);
  const renderer = testRenderer();
  const plain = renderer.render;
  renderer.render = async (job) => (job.kind === 'cover' ? (await PDFDocument.create()).save({ addDefaultPage: false }) : plain(job));
  await assert.rejects(h.build(matter, h.inputsOf(dir, h.manifest('state-disputed')), { renderer }), { code: 'render', message: 'The cover took 0 pages, not 1. Court Bundler stopped the build.' });
  assert.deepEqual(h.listTree(matter), []);
});

test('the output goes to the folder the caller gives, and nothing to the matter', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const matter = h.newMatter(t);
  const outputDir = h.tempDir(t);
  const result = await h.build(matter, h.inputsOf(dir, h.manifest('state-disputed')), { outputDir });
  assert.deepEqual(result.files, { pdf: path.join(outputDir, 'Disputed Bundle v1.pdf'), record: path.join(outputDir, 'Disputed Bundle v1.pdf.build.json') });
  assert.deepEqual(h.listTree(outputDir), ['Disputed Bundle v1.pdf', 'Disputed Bundle v1.pdf.build.json']);
  assert.deepEqual(h.listTree(matter), []);
});

test('the build record holds a source in the matter by its path from the matter, and one outside the matter by its file name alone', async (t) => {
  const matter = h.newMatter(t);
  const inside = path.join(matter, 'Documents');
  fs.mkdirSync(inside);
  const [a] = await h.onePagers(inside, 1);
  const [, b] = await h.onePagers(h.tempDir(t), 2);
  const result = await h.build(matter, h.plainInputs([a, b]));
  assert.deepEqual(
    result.record.entries.map((e) => e.source.path),
    ['Documents/p-001.pdf', 'p-002.pdf'],
  );
});

test('sourceOf never gives a path that climbs out of the matter or names another drive', { skip: process.platform !== 'win32' && 'drive letters are Windows paths' }, () => {
  const matter = 'C:\\Matters\\Matter 1';
  const of = (file) => sourceOf(matter, file, 'ab').path;
  assert.equal(of('C:\\Matters\\Matter 1\\Documents\\a.pdf'), 'Documents/a.pdf');
  assert.equal(of('C:\\Matters\\Matter 1\\..drafts\\a.pdf'), '..drafts/a.pdf');
  assert.equal(of('C:\\Matters\\Matter 2\\b.pdf'), 'b.pdf');
  assert.equal(of('D:\\Scans\\c.pdf'), 'c.pdf');
  assert.deepEqual(sourceOf(matter, 'D:\\Scans\\c.pdf', 'ab'), { path: 'c.pdf', sha256: 'ab' });
});

test('a cover that takes more than one page stops the build', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const matter = h.newMatter(t);
  const renderer = testRenderer();
  const plain = renderer.render;
  renderer.render = async (job) => {
    const bytes = await plain(job);
    if (job.kind !== 'cover') return bytes;
    const pdf = await PDFDocument.load(bytes);
    pdf.addPage();
    return pdf.save();
  };
  await assert.rejects(h.build(matter, h.inputsOf(dir, h.manifest('state-disputed')), { renderer }), { code: 'render', message: 'The cover took 2 pages, not 1. Court Bundler stopped the build.' });
  assert.deepEqual(h.listTree(matter), []);
});

test('serial numbers run on across the sections of Form 22, whatever order the documents were entered in', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const m = h.manifest('state-disputed');
  // Defendant's documents entered first, and dated before the Claimant's.
  const documents = [...m.documents.slice(4), ...m.documents.slice(0, 4)].map((d, i) => ({ ...d, date: `2026-01-0${i + 1}` }));
  const result = await h.build(h.newMatter(t), h.inputsOf(dir, m, { documents }));
  assert.deepEqual(
    result.record.entries.map((e) => [e.no, e.party, e.description]),
    [...m.documents.slice(0, 4), ...m.documents.slice(4)].map((d, i) => [i + 1, d.party, d.description]),
  );
});

test('every later build writes the next version, and none overwrites', async (t) => {
  const dir = h.fixture(t, 'state-disputed');
  const matter = h.newMatter(t);
  const inputs = h.inputsOf(dir, h.manifest('state-disputed'));
  await h.build(matter, inputs);
  const second = await h.build(matter, inputs);
  assert.equal(path.basename(second.files.pdf), 'Disputed Bundle v2.pdf');
  assert.equal(second.record.output.file, 'Disputed Bundle v2.pdf');
  assert.deepEqual(h.listTree(matter), ['court-bundler-output/Disputed Bundle v1.pdf', 'court-bundler-output/Disputed Bundle v1.pdf.build.json', 'court-bundler-output/Disputed Bundle v2.pdf', 'court-bundler-output/Disputed Bundle v2.pdf.build.json']);
});

test('the build returns the checks it ran on the file, all passing, and no warnings', async (t) => {
  const dir = h.fixture(t, 'state-agreed-auth');
  const result = await h.build(h.newMatter(t), h.inputsOf(dir, h.manifest('state-agreed-auth')));
  assert.deepEqual(
    result.checks.map((l) => [l.ruleId, l.status]),
    [
      ['ST-PAGE', 'pass'],
      ['ST-VOL-INDEX', 'pass'],
      ['ST-INDEX-FORM', 'pass'],
      ['ST-ORIG-COPY', 'pass'],
      ['ST-BM-COUNT', 'pass'],
      ['ST-BM-NAME', 'pass'],
      ['ST-AUTH-SECTIONS', 'pass'],
      ['ST-AUTH-SECTIONS', 'needs a lawyer'],
    ],
  );
  assert.deepEqual(result.warnings, []);
  assert.equal(result.pageCount, result.record.entries.at(-1).startPage);
});
