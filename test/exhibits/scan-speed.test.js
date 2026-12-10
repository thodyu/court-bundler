'use strict';

// Build issue 13: the body check reads a scanned body without decoding its images. A body
// of 60 pages of 300 DPI scans, the size the review of build issue 12 timed, is built with
// the paint check, and again with the check stubbed out, in the same run, and
// the first must stay within a small multiple of the second.
//
// CI has no Poppler, so each page's scan is a JPEG made here: 2,480 by 3,508
// pixels of one grey, small on disk, which pdf.js decodes in full as it would a
// real scan. Each page holds its own copy, so pdf.js caches none of them.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, PDFName, StandardFonts } = require('pdf-lib');
const paint = require('../../engine/check/paint');
const { A4 } = require('../../engine/bundle/frame');
const { tempDir, newMatter, build } = require('./helpers');

const PAGES = 60;
// A4 at 300 DPI.
const [W, H] = [2480, 3508];
// The build with the paint check may take at most this many times the build
// without it. A check that decodes every image takes many times more.
const LIMIT = 3;

// A baseline JPEG of w by h pixels of one grey: one Huffman code of one bit for
// each table, so every 8 by 8 block is coded as two zero bits (DC difference 0,
// then end of block).
function greyJpeg(w, h) {
  const seg = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), Buffer.from(body)]);
  const oneCode = (tableClass) => [tableClass, 1, ...Array(15).fill(0), 0];
  const bits = Math.ceil(w / 8) * Math.ceil(h / 8) * 2;
  const scan = Buffer.alloc(Math.ceil(bits / 8));
  if (bits % 8) scan[scan.length - 1] = 0xff >> bits % 8;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xdb, [0, ...Array(64).fill(1)]),
    seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]),
    seg(0xc4, [...oneCode(0x00), ...oneCode(0x10)]),
    seg(0xda, [1, 1, 0x00, 0, 63, 0]),
    scan,
    Buffer.from([0xff, 0xd9]),
  ]);
}

async function scannedBody(t) {
  const jpeg = greyJpeg(W, H);
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (let n = 0; n < PAGES; n++) {
    const page = pdf.addPage(A4);
    const image = pdf.context.register(pdf.context.stream(jpeg, { Type: 'XObject', Subtype: 'Image', Width: W, Height: H, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'DCTDecode' }));
    page.node.setXObject(PDFName.of('Im0'), image);
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(`q ${A4[0]} 0 0 ${A4[1]} 0 0 cm /Im0 Do Q`)));
  }
  const file = path.join(tempDir(t), 'scanned-body.pdf');
  fs.writeFileSync(file, await pdf.save());
  return file;
}

async function oneExhibit(t) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  pdf.addPage(A4).drawText('Synthetic exhibit', { x: 100, y: 500, size: 12, font });
  const file = path.join(tempDir(t), 'exhibit.pdf');
  fs.writeFileSync(file, await pdf.save());
  return file;
}

test(`a ${PAGES}-page 300 DPI scanned body builds within ${LIMIT} times the build without the paint check`, async (t) => {
  const inputs = {
    deponent: 'Test Alpha Kappa',
    oath: 'affirmed',
    date: '2026-11-02',
    body: { file: await scannedBody(t) },
    exhibits: [{ file: await oneExhibit(t), nature: 'Synthetic exhibit 1', reference: 'para 3' }],
  };
  const original = paint.paintBoxes;
  t.after(() => {
    paint.paintBoxes = original;
  });
  const timed = async (stubbed) => {
    paint.paintBoxes = stubbed ? async () => [] : original;
    const start = process.hrtime.bigint();
    const result = await build(newMatter(t), inputs);
    return { ms: Number(process.hrtime.bigint() - start) / 1e6, result };
  };

  // The first build loads the modules, so it is not timed. Each way is then
  // timed twice, in turn, and the faster of each is kept.
  await timed(true);
  const runs = [];
  for (let i = 0; i < 2; i++) runs.push(await timed(true), await timed(false));
  const without = Math.min(...runs.filter((_, i) => i % 2 === 0).map((r) => r.ms));
  const withCheck = Math.min(...runs.filter((_, i) => i % 2 === 1).map((r) => r.ms));
  t.diagnostic(`without the paint check ${without.toFixed(0)} ms, with it ${withCheck.toFixed(0)} ms`);

  // The check ran: each page's scan covers its stamp, so every page is warned of.
  const line = runs[1].result.warnings.find((l) => l.ruleId === 'ST-EXH-PAGE');
  assert.ok(line, 'no ST-EXH-PAGE warn');
  assert.equal(line.pages.length, PAGES);
  assert.ok(withCheck < LIMIT * without, `with the paint check ${withCheck.toFixed(0)} ms, over ${LIMIT} times the ${without.toFixed(0)} ms without it`);
});
