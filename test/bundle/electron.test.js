'use strict';

// The bundle builder with the real index renderer, Electron's printToPDF: T1.4 and
// T1.9 again, T1.11 (the glyph probe and the printed index's text) and T1.12 (the
// timing on perf-600). These run only in the pinned Electron, named by
// CB_ELECTRON, by hand on the build machine, and only when that file matches
// tools/electron-pin.json. Each Electron process is watched for free memory and
// stopped past its time limit, and builds through test/bundle/electron-main.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('./helpers');
const { assertT14 } = require('./t14');
const { judgePerf, judgeExtraction } = require('./judge');
const { version } = require('../../package.json');
const { PDFDocument, PDFName } = require('pdf-lib');
const { SKIP, inElectron } = require('./in-electron');

const FORMS = {
  'state-agreed': { volume: 'VOLUME II', heading: 'INDEX TO AGREED BUNDLE OF DOCUMENTS', name: 'AGREED BUNDLE OF DOCUMENTS', sections: (m) => [{ heading: null, rows: m.documents.map((_, i) => i + 1) }] },
  'state-disputed': {
    volume: 'VOLUME III',
    heading: 'INDEX TO DISPUTED BUNDLE OF DOCUMENTS',
    name: 'DISPUTED BUNDLE OF DOCUMENTS',
    sections: () => [
      { heading: "Claimant's Documents", rows: [1, 2, 3, 4] },
      { heading: "Defendant's Documents", rows: [5, 6, 7, 8] },
    ],
  },
};

test('T1.4 and T1.9 with printToPDF: each form built in two fresh Electron processes, as T1.4 asks, byte for byte the same', { skip: SKIP || h.fixtureSkip('state-agreed') }, async (t) => {
  const names = ['state-agreed', 'state-disputed'];
  const dirs = Object.fromEntries(names.map((n) => [n, h.fixture(t, n)]));
  const jobs = () => names.map((n) => ({ matter: h.newMatter(t), ...h.inputsOf(dirs[n], h.manifest(n)) }));
  const a = await inElectron(t, jobs());
  const b = await inElectron(t, jobs());
  for (const [i, n] of names.entries()) {
    const [ra, rb] = [a.jobs[i], b.jobs[i]];
    assert.equal(ra.ok, true, JSON.stringify(ra.error));
    assert.equal(rb.ok, true, JSON.stringify(rb.error));
    const m = h.manifest(n);
    await assertT14(ra, m, { ...FORMS[n], sections: FORMS[n].sections(m) });
    assert.deepEqual(ra.warnings, []);
    t.diagnostic(`${n}: index ${ra.record.index.pageCount} page(s), ${ra.pageCount} pages, built in ${(ra.ms / 1000).toFixed(1)} s`);

    // T1.9: the same bytes from two processes, its own Info, equal /ID entries,
    // and nothing of Chromium's own file.
    const [x, y] = [fs.readFileSync(ra.files.pdf), fs.readFileSync(rb.files.pdf)];
    assert.ok(x.equals(y), `${n}: the two builds differ`);
    const pdf = await PDFDocument.load(x, { updateMetadata: false });
    assert.equal(pdf.getProducer(), `Court Bundler ${version}`);
    assert.equal(pdf.getCreationDate().toISOString(), '2026-08-31T16:00:00.000Z');
    const info = pdf.context.lookup(pdf.context.trailerInfo.Info);
    assert.deepEqual(info.keys().map((k) => k.asString()).sort(), ['/CreationDate', '/ModDate', '/Producer', '/Title']);
    assert.equal(pdf.catalog.get(PDFName.of('Metadata')), undefined);
    assert.doesNotMatch(x.toString('latin1'), /Skia|Chromium/);
    const id = /\/ID\s*\[\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\]/.exec(x.toString('latin1'));
    assert.equal(id[1], id[2]);
  }
});

// The text of a page as T1.11 reads it: pdf.js's items joined in reading order, a
// line's end as one space, white space runs as one, normalised to NFC.
async function readingText(file, n) {
  return h.withPdf(file, async (doc) => {
    const content = await (await doc.getPage(n)).getTextContent();
    return content.items
      .map((it) => (it.str || '') + (it.hasEOL ? ' ' : ''))
      .join('')
      .replace(/\s+/g, ' ')
      .normalize('NFC');
  });
}

test('T1.11 with printToPDF: the glyph probe passes, the bookmark title is the description, and the printed index holds it', { skip: SKIP }, async (t) => {
  const dir = h.fixture(t, 'unicode');
  const m = h.manifest('unicode');
  const [d] = m.documents;
  const [r] = (await inElectron(t, [{ matter: h.newMatter(t), ...h.inputsOf(dir, m) }])).jobs;
  assert.equal(r.ok, true, JSON.stringify(r.error));
  await h.withPdf(r.files.pdf, async (doc) => {
    const outline = await doc.getOutline();
    assert.deepEqual(
      outline.map((o) => o.title),
      [d.description],
    );
  });
  const page = r.record.index.firstPage;
  const judged = judgeExtraction(d.description, await readingText(r.files.pdf, page));
  assert.notEqual(judged.verdict, 'differs', 'the printed index text differs from the description beyond the known Tamil reordering');
  // Open fact 7: Chromium's text layer may give a Tamil vowel sign before its
  // consonant. Then the extraction clause is a person's check of a printed page.
  if (judged.verdict === 'person check') {
    t.diagnostic(`person check (open fact 7): print page ${page} of ${r.files.pdf} and check the description reads "${d.description}". pdf.js gives ${judged.reorders.map((x) => `${x.sign} before ${x.consonant} in ${x.word}`).join(', ')}.`);
  }
});

test('the glyph probe stops a build with a character no installed font covers, naming it, and nothing is written', { skip: SKIP }, async (t) => {
  const [file] = await h.onePagers(h.tempDir(t), 1);
  const matter = h.newMatter(t);
  const inputs = h.plainInputs([file]);
  inputs.documents[0].description = 'Index check \u{10FFFD}';
  const [r] = (await inElectron(t, [{ matter, ...inputs }])).jobs;
  assert.equal(r.ok, false);
  assert.deepEqual(r.error, { name: 'Refusal', code: 'character', message: 'The index uses a character no installed font covers: "\u{10FFFD}" (U+10FFFD). Court Bundler stopped the build rather than print it as a box.', characters: ['U+10FFFD'] });
  assert.deepEqual(h.listTree(matter), []);
});

test('T1.12 perf-600: a full build in 60 s or less, with the main process at 1.5 GB or less', { skip: SKIP || h.fixtureSkip('perf-600') }, async (t) => {
  const dir = h.fixture(t, 'perf-600');
  const m = h.manifest('perf-600');
  const inputs = h.plainInputs(m.documents.map((d) => path.join(dir, d.file)));
  inputs.documents.forEach((d, i) => Object.assign(d, { description: m.documents[i].description, date: m.documents[i].date, originalCopy: m.documents[i].originalCopy }));
  const [r] = (await inElectron(t, [{ matter: h.newMatter(t), ...inputs }], { timeMs: 180000, label: 'T1.12 perf-600 in Electron' })).jobs;
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const inputBytes = m.documents.reduce((s, d) => s + fs.statSync(path.join(dir, d.file)).size, 0);
  const outputBytes = fs.statSync(r.files.pdf).size;
  t.diagnostic(`perf-600: ${r.pageCount} pages in ${(r.ms / 1000).toFixed(1)} s, main process peak ${(r.peakRss / 1e6).toFixed(0)} MB sampled (${(r.osPeakRss / 1e6).toFixed(0)} MB by the OS), every Electron process ${(r.peakAll / 1e6).toFixed(0)} MB, output ${(outputBytes / inputBytes).toFixed(3)} times the inputs`);
  assert.equal(r.pageCount, 600 + 1 + r.record.index.pageCount);
  assert.deepEqual(judgePerf(r), []);
  assert.deepEqual(r.warnings, []);
});
