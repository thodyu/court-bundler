'use strict';

// The spike's plain-Node steps (spec section 4.5) on fixture perf-600: SP1 merge,
// SP2 stamp, SP3 outline read back with pdf.js, SP5 find every stamp with pdf.js,
// and SP9 the whole pipeline. Each returns its figures. Times are wall-clock
// milliseconds from performance.now().

const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { stampAll, buildBundle } = require('../../../fixtures/lib/bundle');
const { mergeDocuments } = require('../../../engine/bundle/output');
const { writeOutline } = require('../../../engine/bundle/outline');
const { openPdf, closePdf, pageItems, outlineEntries } = require('../../../engine/check/pdf');
const { readManifest } = require('../../../fixtures/lib/manifest');

const { MM } = require('../../../fixtures/lib/documents');

function perfInputs(fixturesDir) {
  const manifest = readManifest('perf-600');
  const docs = manifest.documents.map((doc) => ({ doc, file: path.join(fixturesDir, 'perf-600', doc.file) }));
  for (const d of docs) if (!fs.existsSync(d.file)) throw new Error(`missing ${d.file}. Generate perf-600 first`);
  return { manifest, docs };
}

// SP1, SP2 and SP3 build one file in turn: merge, then stamp, then the outline.
async function mergeStampOutline(fixturesDir, keepDir) {
  const { docs } = perfInputs(fixturesDir);

  let t = performance.now();
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const starts = await mergeDocuments(pdf, docs.map((d) => fs.readFileSync(d.file)));
  const sp1 = { ms: performance.now() - t, files: docs.length, pages: pdf.getPageCount() };

  t = performance.now();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  stampAll(pdf, font);
  const sp2 = { ms: performance.now() - t, pages: pdf.getPageCount() };

  t = performance.now();
  const entries = docs.map((d, i) => ({ title: d.doc.description, pageIndex: starts[i] }));
  writeOutline(pdf, entries);
  const bytes = Buffer.from(await pdf.save());
  const file = path.join(keepDir, 'sp3-outline.pdf');
  fs.writeFileSync(file, bytes);
  const writeMs = performance.now() - t;
  const expected = entries.map((e) => ({ title: e.title, page: e.pageIndex + 1 }));
  // The Electron half of SP3 checks the viewer against the same list.
  fs.writeFileSync(path.join(keepDir, 'sp3-expected.json'), JSON.stringify(expected));

  t = performance.now();
  const read = await openPdf({ data: bytes });
  let outline;
  try {
    outline = await outlineEntries(read);
  } finally {
    await closePdf(read);
  }
  const correct = expected.filter((e, i) => outline[i] && outline[i].title === e.title && outline[i].page === e.page).length;
  const sp3 = {
    writeMs,
    readMs: performance.now() - t,
    entries: expected.length,
    found: outline.length,
    correct,
    file,
  };
  return { sp1, sp2, sp3, file };
}

// SP5: re-reads every page with pdf.js and looks for its stamp, a whole number
// equal to the page number in the top 15% and right 30% of the visible page,
// reading upright. Also measures each stamp against its design place: right edge
// 10 mm from the visible right edge, glyph top 8 mm below the visible top edge.
async function findStamps(file) {
  const t = performance.now();
  const doc = await openPdf({ file });
  const missing = [];
  let worstRight = 0;
  let worstTop = 0;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const items = await pageItems(await doc.getPage(n));
      const stamp = items.find(
        (it) => it.str === String(n) && it.top < 0.15 * it.pageHeight && it.left > 0.7 * it.pageWidth && it.upright,
      );
      if (!stamp) {
        missing.push(n);
        continue;
      }
      // Times Roman's cap height is 662/1000, the top of its digits at 12 pt.
      worstRight = Math.max(worstRight, Math.abs(stamp.pageWidth - (stamp.left + stamp.width) - 10 * MM));
      worstTop = Math.max(worstTop, Math.abs(stamp.top - 0.662 * 12 - 8 * MM));
    }
    return {
      ms: performance.now() - t,
      pages: doc.numPages,
      found: doc.numPages - missing.length,
      missing,
      worstRightMm: worstRight / MM,
      worstTopMm: worstTop / MM,
    };
  } finally {
    await closePdf(doc);
  }
}

// SP9: the whole pipeline on perf-600, as one build: read and hash the 30 files,
// cover, an index drawn with pdf-lib, merge, stamps, outline, Info and trailer ID,
// save, write the file and its build record. The index here is drawn with pdf-lib
// in place of printToPDF, which needs Electron.
async function wholePipeline(fixturesDir, keepDir) {
  const { manifest, docs } = perfInputs(fixturesDir);
  const agreed = readManifest('state-agreed');
  const t = performance.now();
  const sources = docs.map((d) => ({ path: `perf-600/${d.doc.file}`, doc: d.doc, bytes: fs.readFileSync(d.file) }));
  const inputBytes = sources.reduce((s, x) => s + x.bytes.length, 0);
  const output = path.join(keepDir, 'sp9-bundle.pdf');
  const { bytes, record } = await buildBundle({
    bundle: 'agreed',
    matter: agreed.matter,
    scope: agreed.scope,
    bundleDate: '2026-09-01',
    filingParty: 'Claimant',
    sources,
    outputFile: path.basename(output),
  });
  fs.writeFileSync(output, bytes);
  fs.writeFileSync(`${output}.build.json`, `${JSON.stringify(record, null, 2)}\n`);
  return {
    ms: performance.now() - t,
    files: manifest.documents.length,
    pages: record.entries.reduce((s, e) => s + e.pageCount, 0),
    indexPages: record.index.pageCount,
    inputBytes,
    outputBytes: bytes.length,
    ratio: bytes.length / inputBytes,
    file: output,
  };
}

module.exports = { mergeStampOutline, findStamps, wholePipeline };
