'use strict';

// T1.7 (spec F1, ST-PAGE): on a portrait page, a landscape page, a page with
// /Rotate 90 and a page whose CropBox is smaller than its MediaBox, the stamp's
// top right corner sits 10 mm from the visible right edge and 8 mm below the
// visible top edge as the reader sees the page, and reads upright. Its bounding
// box, from the text matrix of the content stream with the page's rotation and
// visible area applied (pdf.js's viewport), fits inside 20 mm by 8 mm.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const h = require('./helpers');
const { pdfjs } = require('../../engine/check/pdf');

const MM = 72 / 25.4;
// Half a millimetre either way, as the spike's SP5 measured.
const NEAR = 0.5 * MM;

// The stamp's glyph box on page n as the reader sees it, in points from the visible
// top left, measured from all four entries of its text matrix (viewport applied):
// the four corners of the box from Times Roman's ascender to its descender, which
// hold every digit, and from the start of the text to its advance width. `skew` is
// how far the matrix's axes are from upright and square: its two off-diagonal
// entries, and how far the horizontal and vertical axes are from a right angle.
async function stampOf(doc, n, font) {
  const lib = await pdfjs();
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale: 1 });
  const items = (await page.getTextContent()).items.filter((it) => it.str === String(n) && lib.Util.transform(viewport.transform, it.transform)[5] < 0.15 * viewport.height);
  assert.equal(items.length, 1, `page ${n} has ${items.length} stamps`);
  const [it] = items;
  const [a, b, c, d, e, f] = lib.Util.transform(viewport.transform, it.transform);
  const size = Math.hypot(a, b);
  const [ux, uy] = [[a / size, b / size], [c / Math.hypot(c, d), d / Math.hypot(c, d)]];
  const ascent = font.heightAtSize(12, { descender: false });
  const depth = font.heightAtSize(12) - ascent;
  // The vertical axis points up the page for upright text (the viewport counts y down), so the
  // ascender is at +ascent along it and the descender at -depth.
  const corners = [[0, ascent], [it.width, ascent], [it.width, -depth], [0, -depth]].map(([x, y]) => [e + x * ux[0] + y * uy[0], f + x * ux[1] + y * uy[1]]);
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  return {
    upright: a > 0 && d < 0 && Math.abs(b) < 1e-6,
    skew: Math.max(Math.abs(b), Math.abs(c), Math.abs(ux[0] * uy[0] + ux[1] * uy[1]) * size, Math.abs(Math.hypot(c, d) - size)),
    size,
    right: Math.max(...xs),
    top: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
    pageWidth: viewport.width,
  };
}

test('T1.7 rotation: every page stamped 10 mm from the visible right, 8 mm from the visible top, upright, inside 20 mm by 8 mm', async (t) => {
  const dir = h.fixture(t, 'rotation');
  const m = h.manifest('rotation');
  const result = await h.build(h.newMatter(t), h.plainInputs(m.documents.map((d) => path.join(dir, d.file))));
  const pdf = await PDFDocument.load(fs.readFileSync(result.files.pdf));
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  // The four fixture pages follow the cover and the index.
  const first = result.record.entries[0].startPage;
  assert.equal(first, 3);
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => {
      const p = pdf.getPage(first - 1 + i);
      const c = p.getCropBox();
      const mb = p.getMediaBox();
      return [p.getRotation().angle, c.width < mb.width || c.height < mb.height];
    }),
    [
      [0, false],
      [0, false],
      [90, false],
      [0, true],
    ],
  );
  await h.withPdf(result.files.pdf, async (doc) => {
    for (let n = 1; n <= doc.numPages; n++) {
      const s = await stampOf(doc, n, font);
      assert.equal(s.upright, true, `page ${n} is not upright`);
      assert.ok(Math.abs(s.size - 12) < 1e-6, `page ${n}: the stamp is set at ${s.size} points`);
      assert.ok(s.skew < 1e-6, `page ${n}: the stamp is skewed by ${s.skew}`);
      assert.ok(Math.abs(s.pageWidth - s.right - 10 * MM) <= NEAR, `page ${n}: right edge ${((s.pageWidth - s.right) / MM).toFixed(2)} mm from the visible right`);
      assert.ok(Math.abs(s.top - 8 * MM) <= NEAR, `page ${n}: top ${(s.top / MM).toFixed(2)} mm below the visible top`);
      assert.ok(s.width <= 20 * MM && s.height <= 8 * MM, `page ${n}: ${(s.width / MM).toFixed(2)} by ${(s.height / MM).toFixed(2)} mm`);
    }
  });
});

test('T1.7 the measure fails a stamp drawn 5 mm out of place, so a stamp that moved would be caught', async (t) => {
  const dir = h.fixture(t, 'rotation');
  const src = await PDFDocument.load(fs.readFileSync(path.join(dir, 'rotation.pdf')));
  const font = await src.embedFont(StandardFonts.TimesRoman);
  const { frame, drawAt } = require('../../engine/bundle/frame');
  // Page 3 (/Rotate 90) stamped "1" 15 mm from the right in place of 10 mm.
  const page = src.getPage(2);
  const f = frame(page);
  drawAt(page, f, '1', f.width - 15 * MM - font.widthOfTextAtSize('1', 12), 8 * MM + font.heightAtSize(12, { descender: false }), font, 12);
  const one = await PDFDocument.create();
  const [copied] = await one.copyPages(src, [2]);
  one.addPage(copied);
  await h.withPdf(Buffer.from(await one.save()), async (doc) => {
    const s = await stampOf(doc, 1, font);
    assert.equal(s.upright, true);
    assert.ok(Math.abs(s.pageWidth - s.right - 10 * MM) > NEAR);
    assert.ok(Math.abs(s.top - 8 * MM) <= NEAR);
  });
});
