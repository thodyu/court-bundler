'use strict';

// Build issue 13: the content-stream walk gives the same answer as the paint check of build issue 12
// shipped (paint-reference.js, from pdf.js's operator list) on the generator's
// fixtures. For every page of every affidavit fixture's body, and of rotation,
// dpi-400 and state-agreed (whose scans need Poppler), both are asked whether
// paint overlaps the page's stamp box, and each cell of a 4 by 4 grid over the
// page, so they agree on more than one small corner.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const paint = require('../../engine/check/paint');
const { stampBox } = require('../../engine/bundle/stamp');
const { openPdf, closePdf } = require('../../engine/check/pdf');
const { find } = require('../../fixtures/lib/registry');
const { skipFor } = require('../fixtures/helpers');
const reference = require('./paint-reference');
const { fixture, manifest } = require('./helpers');

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// The stamp box of page n, then the grid's cells, on a page w by h as the reader sees it.
function regions(w, h, n, font) {
  const box = stampBox(w, n, font);
  const out = [{ name: 'stamp box', left: box.left, right: box.right, top: box.top, bottom: box.baseline }];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) out.push({ name: `cell ${i},${j}`, left: (i * w) / 4, right: ((i + 1) * w) / 4, top: (j * h) / 4, bottom: ((j + 1) * h) / 4 });
  }
  return out;
}

const bodies = (m) => (m.body ? [m.body] : m.bodies || m.documents).map((b) => b.file);

for (const name of ['aff-state-11', 'aff-state-10', 'aff-state-order', 'aff-body-numbered', 'rotation', 'dpi-400', 'state-agreed']) {
  test(`${name}: the walk and the operator list agree on every page`, { skip: skipFor(find(name)) }, async (t) => {
    const dir = fixture(t, name);
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.TimesRoman);
    const m = manifest(name);
    const files = name === 'state-agreed' ? m.documents.map((d) => d.file) : bodies(m);
    let pages = 0;
    let painted = 0;
    for (const file of files) {
      const bytes = fs.readFileSync(path.join(dir, file));
      const doc = await openPdf({ data: bytes });
      const lib = await PDFDocument.load(bytes, { updateMetadata: false });
      try {
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          const { width, height } = page.getViewport({ scale: 1 });
          const now = await paint.paintBoxes(page, lib.getPage(n - 1));
          const before = await reference.paintBoxes(page);
          for (const r of regions(width, height, n, font)) {
            assert.equal(now.some((b) => overlaps(b, r)), before.some((b) => overlaps(b, r)), `${file} page ${n}, ${r.name}`);
          }
          pages += 1;
          if (before.length) painted += 1;
        }
      } finally {
        await closePdf(doc);
      }
    }
    assert.ok(pages > 0);
    t.diagnostic(`${pages} pages compared, ${painted} with paint`);
  });
}

test('damaged: neither reader opens it, so it has no page to compare', async (t) => {
  const dir = fixture(t, 'damaged');
  const bytes = fs.readFileSync(path.join(dir, manifest('damaged').documents[0].file));
  await assert.rejects(openPdf({ data: bytes }));
  await assert.rejects(PDFDocument.load(bytes, { updateMetadata: false }).then((pdf) => assert.ok(pdf.getPageCount() > 0)));
});
