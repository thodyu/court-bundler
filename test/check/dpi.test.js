'use strict';

// ST-DPI (spec F3, PD 86(3)): for each image drawn over 90% or more of the visible
// page area, the DPI along each of its sides, the higher taken. warn above 300,
// pass at or under, and not triggered when no page has such an image. One line per
// file. The images here hold a few bytes and claim their size in pixels: the check
// reads the claim and the transform, and decodes no image.

const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument, PDFName } = require('pdf-lib');
const { openPdf, closePdf } = require('../../engine/check/pdf');
const { checkDpi } = require('../../engine/check/dpi');

const A4 = [595.28, 841.89];
const LETTER = [612, 792];

// An image XObject of width by height pixels, its data a stand-in.
function image(pdf, width, height) {
  return pdf.context.register(pdf.context.stream(new Uint8Array(4), { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
}

// A page of `size` whose content is `content`, with Im0 (and Im1) as given and
// Fm0 a form drawing Im0, and its /Rotate.
function page(pdf, { size = A4, content, images = [], rotate = 0, form = null }) {
  const p = pdf.addPage(size);
  images.forEach(([w, h], i) => p.node.setXObject(PDFName.of(`Im${i}`), image(pdf, w, h)));
  if (form) {
    const resources = pdf.context.obj({ XObject: { Im0: image(pdf, ...form.image) } });
    const stream = pdf.context.stream(form.content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, size[0], size[1]], Resources: resources });
    p.node.setXObject(PDFName.of('Fm0'), pdf.context.register(stream));
  }
  p.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(content)));
  if (rotate) p.setRotation({ type: 'degrees', angle: rotate });
  return p;
}

const full = ([w, h]) => `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;

async function dpiOf(pages) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const spec of pages) page(pdf, spec);
  const bytes = await pdf.save();
  const lib = await PDFDocument.load(bytes, { updateMetadata: false });
  const doc = await openPdf({ data: bytes });
  try {
    return await checkDpi(doc, lib);
  } finally {
    await closePdf(doc);
  }
}

const line = (status, detail, pages) => [{ ruleId: 'ST-DPI', status, detail, pages }];

test('T3.4 in small: a full A4 scan of 3,307 by 4,677 pixels is about 400 DPI, a warn', async () => {
  assert.deepEqual(await dpiOf([{ content: full(A4), images: [[3307, 4677]] }]), line('warn', 'Page 1: about 400 DPI, above 300 DPI.', [1]));
});

test('a scan at exactly 300 DPI passes, and one at just over 300 warns, its DPI shown to one place', async () => {
  assert.deepEqual(await dpiOf([{ size: LETTER, content: full(LETTER), images: [[2550, 3300]] }]), line('pass', 'Page 1: about 300 DPI, no more than 300 DPI.', [1]));
  assert.deepEqual(await dpiOf([{ size: LETTER, content: full(LETTER), images: [[2559, 3300]] }]), line('warn', 'Page 1: about 301 DPI, above 300 DPI.', [1]));
  assert.deepEqual(await dpiOf([{ size: LETTER, content: full(LETTER), images: [[2551, 3300]] }]), line('warn', 'Page 1: about 300.1 DPI, above 300 DPI.', [1]));
  // The fixtures' 300 DPI scan of A4 is 2,480 by 3,507 pixels.
  assert.equal((await dpiOf([{ content: full(A4), images: [[2480, 3507]] }]))[0].status, 'pass');
});

test('an image under 90% of the page is not judged, one at 90% is', async () => {
  const [w, h] = A4;
  const notTriggered = line('not triggered', 'No page has an image drawn over 90% or more of its area.', []);
  assert.deepEqual(await dpiOf([{ content: `q ${w} 0 0 ${(h * 0.899).toFixed(3)} 0 0 cm /Im0 Do Q`, images: [[6000, 6000]] }]), notTriggered);
  assert.deepEqual(await dpiOf([{ content: `q ${w} 0 0 ${h * 0.9} 0 0 cm /Im0 Do Q`, images: [[6000, 6000]] }]), line('warn', 'Page 1: about 726 DPI, above 300 DPI.', [1]));
  // Drawn half off the page: only what is on the page counts.
  assert.deepEqual(await dpiOf([{ content: `q ${w} 0 0 ${h} 0 ${h / 2} cm /Im0 Do Q`, images: [[6000, 6000]] }]), notTriggered);
  assert.deepEqual(await dpiOf([{ content: 'BT ET' }]), notTriggered);
});

test('a scan drawn rotated takes the higher of the figures along its two sides', async () => {
  // Landscape A4, the image turned a quarter: its 3,307 pixels run down the
  // page's 595.28 points (400 DPI) and its 3,507 across its 841.89 (300 DPI). Read
  // as the box it fills, it would be 283 and 424.
  const [w, h] = A4;
  assert.deepEqual(await dpiOf([{ size: [h, w], content: `q 0 ${w} -${h} 0 ${h} 0 cm /Im0 Do Q`, images: [[3307, 3507]] }]), line('warn', 'Page 1: about 400 DPI, above 300 DPI.', [1]));
  // 2,480 by 3,507 turned the same way is 300 DPI along both sides.
  assert.equal((await dpiOf([{ size: [h, w], content: `q 0 ${w} -${h} 0 ${h} 0 cm /Im0 Do Q`, images: [[2480, 3507]] }]))[0].status, 'pass');
  // The higher side taken when the image is not turned too.
  assert.deepEqual(await dpiOf([{ content: full(A4), images: [[2480, 4677]] }]), line('warn', 'Page 1: about 400 DPI, above 300 DPI.', [1]));
  // A page with /Rotate 90 changes neither side.
  assert.deepEqual(await dpiOf([{ content: full(A4), images: [[3307, 4677]], rotate: 90 }]), line('warn', 'Page 1: about 400 DPI, above 300 DPI.', [1]));
});

test('an image drawn inside a form, and an inline image, are judged', async () => {
  assert.deepEqual(await dpiOf([{ content: '/Fm0 Do', form: { image: [3307, 4677], content: full(A4) } }]), line('warn', 'Page 1: about 400 DPI, above 300 DPI.', [1]));
  const [w, h] = A4;
  const inline = Buffer.from(`q ${w} 0 0 ${h} 0 0 cm BI /W 3307 /H 4677 /CS /G /BPC 8 /F /AHx ID 00> EI Q`, 'latin1');
  assert.deepEqual(await dpiOf([{ content: inline }]), line('warn', 'Page 1: about 400 DPI, above 300 DPI.', [1]));
});

test('one line per file: pages over 300 grouped by their figure, and the pass gives the range found', async () => {
  const at = (px) => ({ content: full(A4), images: [px] });
  const pages = [at([2480, 3507]), at([3307, 4677]), { content: 'BT ET' }, at([3307, 4677]), at([4961, 7016])];
  assert.deepEqual(await dpiOf(pages), line('warn', 'Pages 2 and 4: about 400 DPI, above 300 DPI. Page 5: about 600 DPI, above 300 DPI.', [2, 4, 5]));
  assert.deepEqual(await dpiOf([at([2480, 3507]), at([1654, 2339])]), line('pass', 'Pages 1 and 2: about 200 to 300 DPI, no more than 300 DPI.', [1, 2]));
});

test('of two full-page images on one page, the higher figure counts', async () => {
  const content = `${full(A4)} q ${A4[0]} 0 0 ${A4[1]} 0 0 cm /Im1 Do Q`;
  assert.deepEqual(await dpiOf([{ content, images: [[2480, 3507], [3307, 4677]] }]), line('warn', 'Page 1: about 400 DPI, above 300 DPI.', [1]));
});

test('a page whose content cannot be read is left to a person, and named beside a warn', async () => {
  const bad = { content: 'BT ET', bad: true };
  const at = { content: full(A4), images: [[3307, 4677]] };
  const run = async (specs) => {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    for (const s of specs) {
      const p = page(pdf, s);
      if (s.bad) p.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(new Uint8Array([1, 2, 3, 4]), { Filter: 'FlateDecode' })));
    }
    const bytes = await pdf.save();
    const doc = await openPdf({ data: bytes });
    try {
      return await checkDpi(doc, await PDFDocument.load(bytes, { updateMetadata: false }));
    } finally {
      await closePdf(doc);
    }
  };
  assert.deepEqual(await run([bad]), line('needs a person', 'The content of page 1 could not be read, so a person checks its scan resolution.', [1]));
  assert.deepEqual(await run([at, bad, bad]), line('warn', 'Page 1: about 400 DPI, above 300 DPI. The content of pages 2 and 3 could not be read, so a person checks their scan resolution.', [1]));
});

test('an image drawn off any edge counts only what is on the page', async () => {
  const [w, h] = A4;
  const notTriggered = line('not triggered', 'No page has an image drawn over 90% or more of its area.', []);
  for (const [e, f] of [[0, -h / 2], [w / 2, 0], [-w / 2, 0], [0, h / 2]]) {
    assert.deepEqual(await dpiOf([{ content: `q ${w} 0 0 ${h} ${e} ${f} cm /Im0 Do Q`, images: [[6000, 6000]] }]), notTriggered, `${e} ${f}`);
  }
});
