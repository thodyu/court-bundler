'use strict';

// The decode cap on source content (F9 of the review of build issue 17): a page whose
// content streams, and the forms, patterns, shadings, glyph procedures and
// soft mask group forms (build issue 104) its resources reach and its annotations'
// appearances (build issue 53), decode past 256 MiB is refused with its file named,
// before a bundle is built or a submission checked, as the exhibit set's
// paint check refuses a body page. The cap is each page's own. An image under
// /XObject counts what its stream decodes to, as pdf.js fetches it (build issue 139).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { PDFDocument, PDFDict, PDFName, PDFNull, PDFRef } = require('pdf-lib');
const { overCap, refuseOverCap, MAX_DECODED } = require('../../engine/check/decode-cap');
const h = require('../bundle/helpers');
const { stream, setResource, type3, axial, withKept, NOTHING_KEPT } = require('./page-cap-objects');

// The body of a test of what a page alone counts where the page reaches a
// Type 3 font, at a cap under the floor one font counts to the sum for the
// document (build issue 139). It runs with no charge to that sum, so that the page's
// own count is what puts it over the cap or leaves it under.
// decode-cap-fonts-images.test.js pins the sum.
const pageAlone = (body) => (t) => withKept(NOTHING_KEPT, () => body(t));

const flate = (pdf, text) => stream(pdf, zlib.deflateSync(Buffer.from(text, 'latin1')), { Filter: 'FlateDecode' });
const form = (pdf, content, resources = null) => stream(pdf, Buffer.from(content, 'latin1'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...(resources ? { Resources: resources } : {}) });

const setXObject = (pdf, holder, name, ref) => setResource(pdf, holder, 'XObject', name, ref);

// A PDF of one page per draw(pdf, page), loaded back as a source is.
async function pdfOf(draws) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const draw of draws) draw(pdf, pdf.addPage([200, 200]));
  return PDFDocument.load(await pdf.save(), { updateMetadata: false });
}

const contents = (ref) => (pdf, page) => page.node.set(PDFName.of('Contents'), typeof ref === 'function' ? ref(pdf) : ref);
const spaces = (n) => `${' '.repeat(n - 4)}q Q\n`;
const CAP = { maxDecoded: 4096 };

test('a page over the cap is found, at one byte over and not at the cap itself', async () => {
  assert.equal(await overCap(await pdfOf([contents((pdf) => flate(pdf, spaces(4096)))]), CAP), 0);
  assert.equal(await overCap(await pdfOf([contents((pdf) => flate(pdf, spaces(4096))), contents((pdf) => flate(pdf, spaces(4097)))]), CAP), 2);
  assert.equal(await overCap(await pdfOf([contents((pdf) => stream(pdf, Buffer.from(spaces(5000))))]), CAP), 1);
  assert.equal(await overCap(await pdfOf([contents((pdf) => pdf.context.obj([flate(pdf, spaces(2100)), flate(pdf, spaces(2100))]))]), CAP), 1);
});

test('F1: a stream listed twice in /Contents counts twice, as the reader reads it twice', async () => {
  const twice = (size) => contents((pdf) => {
    const s = flate(pdf, spaces(size));
    return pdf.context.obj([s, s]);
  });
  assert.equal(await overCap(await pdfOf([twice(2048)]), CAP), 0);
  assert.equal(await overCap(await pdfOf([twice(2100)]), CAP), 1);
});

test('forms in the resources count, nested ones too, on each page that has them, and a form that holds itself ends', async () => {
  const withForm = (size) => (pdf, page) => {
    page.node.set(PDFName.of('Contents'), flate(pdf, spaces(2000)));
    setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, spaces(size)));
  };
  assert.equal(await overCap(await pdfOf([withForm(2000)]), CAP), 0);
  assert.equal(await overCap(await pdfOf([withForm(2200)]), CAP), 1);
  // A form inside a form.
  const nested = (pdf, page) => {
    const inner = form(pdf, spaces(3000));
    const res = pdf.context.obj({});
    setXObject(pdf, res, 'Fm1', inner);
    setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, spaces(1500), res));
  };
  assert.equal(await overCap(await pdfOf([nested]), CAP), 1);
  // One form of 3,000 bytes on two pages: under the cap on each page.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const shared = form(pdf, spaces(3000));
  for (let i = 0; i < 2; i++) setXObject(pdf, pdf.addPage([200, 200]).node.Resources(), 'Fm0', shared);
  assert.equal(await overCap(await PDFDocument.load(await pdf.save()), CAP), 0);
  // The shared form counted again on a second page with content of its own.
  const both = await PDFDocument.create({ updateMetadata: false });
  const form3000 = form(both, spaces(3000));
  for (let i = 0; i < 2; i++) {
    const p = both.addPage([200, 200]);
    setXObject(both, p.node.Resources(), 'Fm0', form3000);
    if (i === 1) p.node.set(PDFName.of('Contents'), flate(both, spaces(2000)));
  }
  assert.equal(await overCap(await PDFDocument.load(await both.save()), CAP), 2);
  // A form whose resources name itself.
  const self = await PDFDocument.create({ updateMetadata: false });
  const res = self.context.obj({});
  const ref = form(self, spaces(100), res);
  setXObject(self, res, 'Fm0', ref);
  setXObject(self, self.addPage([200, 200]).node.Resources(), 'Fm0', ref);
  assert.equal(await overCap(await PDFDocument.load(await self.save()), CAP), 0);
});

test('an image under /XObject counts what its Flate stream decodes to, since pdf.js fetches the image for a content stream that draws it (build issue 139), so its page is read at a cap of exactly that and is over it at one byte less, and a Flate stream that decodes to nothing counts its own bytes', async () => {
  const decoded = 10000;
  const image = (pdf, page) => setXObject(pdf, page.node.Resources(), 'Im0', stream(pdf, zlib.deflateSync(Buffer.alloc(decoded)), { Type: 'XObject', Subtype: 'Image', Width: 100, Height: 100, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' }));
  assert.equal(await overCap(await pdfOf([image]), { maxDecoded: decoded }), 0);
  assert.equal(await overCap(await pdfOf([image]), { maxDecoded: decoded - 1 }), 1);
  assert.equal(await overCap(await pdfOf([image]), CAP), 1);
  const nothing = await pdfOf([contents((pdf) => stream(pdf, new Uint8Array([1, 2, 3, 4]), { Filter: 'FlateDecode' }))]);
  assert.equal(await overCap(nothing, CAP), 0);
  assert.equal(await overCap(nothing, { maxDecoded: 4 }), 0);
  assert.equal(await overCap(nothing, { maxDecoded: 3 }), 1);
});

test('refuseOverCap names the file and the page, and the cap is 256 MiB', async () => {
  assert.equal(MAX_DECODED, 256 * 2 ** 20);
  const bomb = await pdfOf([contents((pdf) => flate(pdf, 'q Q\n')), contents((pdf) => flate(pdf, spaces(5000)))]);
  assert.throws(
    () => refuseOverCap(bomb, path.join('folder', 'bomb.pdf'), CAP),
    (e) => {
      assert.equal(e.name, 'Refusal');
      assert.equal(e.code, 'too-large');
      assert.equal(e.page, 2);
      assert.equal(e.file, path.join('folder', 'bomb.pdf'));
      assert.equal(e.message, 'bomb.pdf has content on page 2 that decodes to more than 4,096 bytes. Court Bundler stopped rather than read it.');
      return true;
    },
  );
});

// The streams a page draws besides its content and its forms (build issue 53).

// Adds to the page an annotation whose /AP is ap.
const annotate = (pdf, page, ap) => page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [0, 0, 10, 10], AP: ap })));
const resources = (pdf, key, name, value) => {
  const res = pdf.context.obj({});
  setResource(pdf, res, key, name, value);
  return res;
};
const tiling = (pdf, text, res = pdf.context.obj({})) => stream(pdf, Buffer.from(text, 'latin1'), { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: res });
const shading = (pdf, text) => stream(pdf, Buffer.from(text, 'latin1'), { ShadingType: 4, ColorSpace: 'DeviceGray', BitsPerCoordinate: 8, BitsPerComponent: 8, BitsPerFlag: 8, Decode: [0, 10, 0, 10, 0, 1] });
const glyph = (pdf, text) => stream(pdf, Buffer.from(text, 'latin1'));

// overCap at the cap of 4,096 bytes on a page of 2,000 bytes of content to
// which attach(pdf, page, ref) adds a stream of size bytes, made by make. The
// page is over the cap at 2,200 bytes only when that stream counts, and under
// it at 2,000 bytes.
const reaching = (attach, make = form) => async (size) =>
  overCap(
    await pdfOf([
      (pdf, page) => {
        page.node.set(PDFName.of('Contents'), flate(pdf, spaces(2000)));
        attach(pdf, page, make(pdf, spaces(size)));
      },
    ]),
    CAP,
  );
// Asserts that the page is under the cap at 2,000 bytes and over it at 2,200.
const overOnlyPast = async (verdict, what) => {
  assert.equal(await verdict(2000), 0, `${what}, under the cap`);
  assert.equal(await verdict(2200), 1, `${what}, over the cap`);
};

test("build issue 53: two /AP /N streams of 0.6 MiB on one page are refused as over the page cap at a cap of 1 MiB, and two of 0.4 MiB are not", async () => {
  const mib = { maxDecoded: 2 ** 20 };
  const twoAppearances = (size) => pdfOf([(pdf, page) => [0, 1].forEach(() => annotate(pdf, page, { N: flate(pdf, spaces(Math.round(size * 2 ** 20))) }))]);
  assert.equal(overCap(await twoAppearances(0.4), mib), 0);
  const over = await twoAppearances(0.6);
  assert.throws(() => refuseOverCap(over, path.join('folder', 'appearances.pdf'), mib), {
    name: 'Refusal',
    code: 'too-large',
    page: 1,
    message: 'appearances.pdf has content on page 1 that decodes to more than 1,048,576 bytes. Court Bundler stopped rather than read it.',
  });
});

test("build issue 53: an annotation's /D and /R appearances count, each a stream or a dictionary of state streams, and so do the states of its /N", async () => {
  await overOnlyPast(reaching((pdf, page, ref) => annotate(pdf, page, { N: form(pdf, 'q Q\n'), D: { Off: form(pdf, 'q Q\n'), On: ref } })), 'a /D state stream');
  await overOnlyPast(reaching((pdf, page, ref) => annotate(pdf, page, { N: form(pdf, 'q Q\n'), D: ref })), 'a /D stream');
  await overOnlyPast(reaching((pdf, page, ref) => annotate(pdf, page, { R: ref })), 'an /R stream');
  await overOnlyPast(reaching((pdf, page, ref) => annotate(pdf, page, { R: { Off: form(pdf, 'q Q\n'), On: ref } })), 'an /R state stream');
  await overOnlyPast(reaching((pdf, page, ref) => annotate(pdf, page, { N: { On: ref } })), 'an /N state stream');
});

test('build issue 53: a tiling pattern counts, and a form its resources name', async () => {
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', ref), tiling), 'a tiling pattern');
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', tiling(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm0', ref)))), "a form in a tiling pattern's resources");
});

test('build issue 53: a shading stream counts, named by /Shading and named by a shading pattern, a dictionary or a stream', async () => {
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', ref), shading), 'named by /Shading');
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', pdf.context.register(pdf.context.obj({ PatternType: 2, Shading: ref }))), shading), 'named by a shading pattern');
  // pdf.js reads the /Shading of a shading pattern written as a stream too.
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { PatternType: 2, Shading: ref })), shading), 'named by a shading pattern written as a stream');
});

test("build issue 53: a Type 3 font's glyph procedure counts, and a form its resources or the glyph procedure's own name, and a font whose resources name itself ends", pageAlone(async () => {
  const selfNamed = (pdf, page, ref) => {
    const res = pdf.context.obj({});
    const font = type3(pdf, { a: ref }, res);
    setResource(pdf, res, 'Font', 'T3', font);
    setResource(pdf, page.node.Resources(), 'Font', 'T3', font);
  };
  await overOnlyPast(reaching(selfNamed, glyph), 'a font whose resources name itself');
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: ref })), glyph), 'a glyph procedure');
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: glyph(pdf, 'q Q\n') }, resources(pdf, 'XObject', 'Fm0', ref)))), "a form in a Type 3 font's resources");
  await overOnlyPast(reaching((pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: stream(pdf, Buffer.from('q Q\n', 'latin1'), { Resources: resources(pdf, 'XObject', 'Fm0', ref) }) }))), "a form in a glyph procedure's own resources");
}));

test("build issue 53: a form named by an appearance's /Resources counts", async () => {
  await overOnlyPast(reaching((pdf, page, ref) => annotate(pdf, page, { N: form(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm0', ref)) })), "a form in an appearance's resources");
});

test('build issue 53: a stream reached twice on a page, as an appearance and a form of the page, or as the appearance of two annotations, counts once', async () => {
  const twice = (content, attach) =>
    pdfOf([
      (pdf, page) => {
        page.node.set(PDFName.of('Contents'), flate(pdf, spaces(content)));
        attach(pdf, page, form(pdf, spaces(2500)));
      },
    ]);
  const asFormToo = (pdf, page, ref) => {
    annotate(pdf, page, { N: ref });
    setXObject(pdf, page.node.Resources(), 'Fm0', ref);
  };
  const twoAnnotations = (pdf, page, ref) => [0, 1].forEach(() => annotate(pdf, page, { N: ref }));
  for (const [what, attach] of [
    ['as an appearance and a form', asFormToo],
    ['as two appearances', twoAnnotations],
  ]) {
    // 1,000 and 2,500 are under the cap, 1,000 and twice 2,500 would be over it.
    assert.equal(overCap(await twice(1000, attach), CAP), 0, what);
    assert.equal(overCap(await twice(1700, attach), CAP), 1, what);
  }
});

test('build issue 53: each entry the page cap reads is followed when it is a reference to its value', pageAlone(async () => {
  const byRef = (pdf, value) => pdf.context.register(pdf.context.obj(value));
  // A resources dictionary by reference whose key names, by reference, a
  // dictionary that holds value as name.
  const refResources = (pdf, key, name, value) => byRef(pdf, { [key]: byRef(pdf, { [name]: value }) });
  const pageResources = (pdf, page, res) => page.node.set(PDFName.of('Resources'), res);
  for (const [what, attach, make] of [
    ['/Annots and its annotation', (pdf, page, ref) => page.node.set(PDFName.of('Annots'), byRef(pdf, [byRef(pdf, { Type: 'Annot', AP: { N: ref } })]))],
    ['/AP', (pdf, page, ref) => annotate(pdf, page, byRef(pdf, { N: ref }))],
    ['a dictionary of state streams', (pdf, page, ref) => annotate(pdf, page, { D: byRef(pdf, { On: ref }) })],
    ['/Resources and /XObject', (pdf, page, ref) => pageResources(pdf, page, refResources(pdf, 'XObject', 'Fm0', ref))],
    ['/Pattern', (pdf, page, ref) => pageResources(pdf, page, refResources(pdf, 'Pattern', 'P0', ref)), tiling],
    ['/Shading', (pdf, page, ref) => pageResources(pdf, page, refResources(pdf, 'Shading', 'Sh0', ref)), shading],
    ['/Font', (pdf, page, ref) => pageResources(pdf, page, refResources(pdf, 'Font', 'T3', type3(pdf, { a: ref }))), glyph],
    ['/CharProcs', (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, byRef(pdf, { a: ref }))), glyph],
    ["a Type 3 font's /Resources", (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: glyph(pdf, 'q Q\n') }, refResources(pdf, 'XObject', 'Fm0', ref)))],
    ["a form's /Resources", (pdf, page, ref) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n', refResources(pdf, 'XObject', 'Fm1', ref)))],
    ["a form's /Subtype", (pdf, page, ref) => setXObject(pdf, page.node.Resources(), 'Fm0', ref), (pdf, text) => stream(pdf, Buffer.from(text, 'latin1'), { Type: 'XObject', Subtype: pdf.context.register(PDFName.of('Form')), BBox: [0, 0, 10, 10] })],
    ["a Type 3 font's /Subtype", (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Font', 'T3', byRef(pdf, { Type: 'Font', Subtype: pdf.context.register(PDFName.of('Type3')), CharProcs: { a: ref } })), glyph],
  ]) {
    await overOnlyPast(reaching(attach, make), `${what} by reference`);
  }
}));

test('build issue 53: an entry that is not a stream the page cap counts, missing, null, a reference to nothing, a reference to a null or of another kind, is passed over, and the streams beside it still count', pageAlone(async () => {
  // pdf-lib reads a null in a dictionary as a missing entry, and keeps a null in
  // an array, so a number stands in where a dictionary is meant. A reference
  // to a null object reads as a null wherever it is.
  const nothing = PDFRef.of(9999);
  const five = (pdf) => pdf.context.obj(5);
  const toNull = (pdf) => pdf.context.register(PDFNull);
  const odd = (pdf, page, ref) => {
    const res = page.node.Resources();
    const refsToNull = pdf.context.obj({ XObject: toNull(pdf), Pattern: toNull(pdf), Shading: toNull(pdf), Font: toNull(pdf) });
    setXObject(pdf, res, 'Fm1', form(pdf, 'q Q\n', refsToNull));
    setXObject(pdf, res, 'Fm2', form(pdf, 'q Q\n', toNull(pdf)));
    setXObject(pdf, res, 'Fm3', toNull(pdf));
    setResource(pdf, res, 'Pattern', 'P5', toNull(pdf));
    setResource(pdf, res, 'Shading', 'Sh2', toNull(pdf));
    setResource(pdf, res, 'Font', 'F6', toNull(pdf));
    setResource(pdf, res, 'Font', 'F7', type3(pdf, toNull(pdf), toNull(pdf)));
    setResource(pdf, res, 'Font', 'F8', type3(pdf, { a: toNull(pdf) }));
    page.node.set(PDFName.of('Annots'), pdf.context.obj([PDFNull, nothing, five(pdf), pdf.context.obj({ Type: 'Annot' }), pdf.context.obj({ Type: 'Annot', AP: PDFNull }), pdf.context.obj({ Type: 'Annot', AP: 5 }), pdf.context.obj({ Type: 'Annot', AP: { N: nothing, R: PDFNull, D: { Off: nothing, On: pdf.context.obj({}), Mixed: 5 } } })]));
    annotate(pdf, page, toNull(pdf));
    annotate(pdf, page, { N: toNull(pdf), R: { On: toNull(pdf) }, D: toNull(pdf) });
    page.node.Annots().push(toNull(pdf));
    setResource(pdf, res, 'Pattern', 'P0', PDFNull);
    setResource(pdf, res, 'Pattern', 'P4', five(pdf));
    setResource(pdf, res, 'Font', 'F5', type3(pdf, pdf.context.obj([ref])));
    setResource(pdf, res, 'Pattern', 'P1', nothing);
    setResource(pdf, res, 'Pattern', 'P2', pdf.context.obj({ PatternType: 2, Shading: nothing }));
    setResource(pdf, res, 'Shading', 'Sh0', pdf.context.obj({ ShadingType: 2, ColorSpace: 'DeviceGray' }));
    setResource(pdf, res, 'Shading', 'Sh1', nothing);
    setResource(pdf, res, 'Font', 'F0', nothing);
    setResource(pdf, res, 'Font', 'F1', type3(pdf, PDFNull));
    setResource(pdf, res, 'Font', 'F2', type3(pdf, { a: nothing, b: PDFNull }, PDFNull));
    setResource(pdf, res, 'Font', 'F3', pdf.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', CharProcs: { a: ref } }));
    setXObject(pdf, res, 'Fm0', pdf.context.obj({ Subtype: 'Form' }));
  };
  // The Type 1 font's /CharProcs is not a glyph procedure, and an array is not
  // a /CharProcs, so their stream does not count.
  assert.equal(await reaching(odd, glyph)(4000), 0, 'the odd entries alone');
  const annotsFive = (pdf, page, ref) => {
    page.node.set(PDFName.of('Annots'), five(pdf));
    setXObject(pdf, page.node.Resources(), 'Fm0', ref);
  };
  await overOnlyPast(reaching(annotsFive), 'beside an /Annots that is a number, a form');
  const annotsToNull = (pdf, page, ref) => {
    page.node.set(PDFName.of('Annots'), toNull(pdf));
    setXObject(pdf, page.node.Resources(), 'Fm0', ref);
  };
  await overOnlyPast(reaching(annotsToNull), 'beside an /Annots that is a reference to a null, a form');
  for (const [what, attach] of [
    ['beside them, an appearance', (pdf, page, ref) => annotate(pdf, page, { N: ref })],
    ['beside them, a form in a tiling pattern', (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Pattern', 'P3', tiling(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm0', ref)))],
    ['beside them, a form in a Type 3 font with odd glyph procedures', (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Font', 'F4', type3(pdf, { a: glyph(pdf, 'q Q\n'), b: PDFNull, c: nothing }, resources(pdf, 'XObject', 'Fm0', ref)))],
  ]) {
    await overOnlyPast(
      reaching((pdf, page, ref) => {
        odd(pdf, page, glyph(pdf, 'q Q\n'));
        attach(pdf, page, ref);
      }),
      what,
    );
  }
}));

// A one-page PDF whose content is `bytes` of spaces in one Flate stream, written
// to dir. 257 MiB of spaces deflate to about 260 KB.
async function flateFile(dir, name, bytes) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const page = pdf.addPage([595.28, 841.89]);
  page.drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12 });
  const text = page.node.Contents();
  const big = stream(pdf, zlib.deflateSync(Buffer.alloc(bytes, 0x20)), { Filter: 'FlateDecode' });
  page.node.set(PDFName.of('Contents'), pdf.context.obj([big, text]));
  const file = path.join(dir, name);
  fs.writeFileSync(file, await pdf.save());
  return file;
}

test('F9: a source that inflates past the cap is refused when added and by a build, naming the file, and nothing is written', async (t) => {
  const dir = h.tempDir(t);
  const bomb = await flateFile(dir, 'bomb.pdf', MAX_DECODED + 2 ** 20);
  const message = /^bomb\.pdf has a stream \(object \d+\) that decodes to more than 268,435,456 bytes\. Court Bundler stopped rather than read it\.$/;
  await assert.rejects(h.bundle.addDocument(bomb), { name: 'Refusal', code: 'too-large', message, file: bomb });
  const matter = h.newMatter(t);
  const [plain] = await h.onePagers(h.tempDir(t), 1);
  await assert.rejects(h.build(matter, h.plainInputs([plain, bomb])), { code: 'too-large', message });
  assert.deepEqual(h.listTree(matter), []);
});

test('F9: a source under the cap is built', async (t) => {
  const file = await flateFile(h.tempDir(t), 'under.pdf', 2 ** 20);
  const added = await h.bundle.addDocument(file);
  assert.equal(added.pageCount, 1);
  const r = await h.build(h.newMatter(t), h.plainInputs([file]));
  assert.equal(r.pageCount, 3);
});

// F2 of the review of 0eddf59: every stream is read within the cap before pdf-lib
// loads a source and before pdf.js opens it, in the one reader the bundle, the
// check report and the exhibit set share. A small cap stands in for 256 MiB.
const SMALL = 64 * 1024;
const cap = require('../../engine/check/decode-cap');
const ex = require('../exhibits/helpers');
const rep = require('../report/helpers');

// The limits of the test t that setLimit has set, by name.
const limitsSet = new WeakMap();

// Sets cap.limits[name] to value, and puts back what it held before t's first
// call for that name once, after t, however many times t calls this.
function setLimit(t, name, value) {
  const names = limitsSet.get(t) ?? new Set();
  limitsSet.set(t, names);
  if (!names.has(name)) {
    names.add(name);
    const was = cap.limits[name];
    t.after(() => {
      cap.limits[name] = was;
    });
  }
  cap.limits[name] = value;
}

const smallCap = (t) => setLimit(t, 'maxDecoded', SMALL);

// A one-page PDF whose object stream holds a string of `size` spaces.
async function objectStreamFile(dir, name, size) {
  const { PDFString } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage([595.28, 841.89]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12 });
  pdf.context.register(pdf.context.obj({ Pad: PDFString.of(' '.repeat(size)) }));
  const file = path.join(dir, name);
  fs.writeFileSync(file, await pdf.save({ useObjectStreams: true }));
  return file;
}

// A one-page PDF whose font's ToUnicode stream is `size` spaces, deflated.
async function toUnicodeFile(dir, name, size) {
  const { StandardFonts } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([595.28, 841.89]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12, font });
  const ref = stream(pdf, zlib.deflateSync(Buffer.alloc(size, 0x20)), { Filter: 'FlateDecode' });
  await pdf.flush();
  pdf.context.lookup(font.ref).set(PDFName.of('ToUnicode'), ref);
  const file = path.join(dir, name);
  fs.writeFileSync(file, await pdf.save({ useObjectStreams: false }));
  return file;
}

// The three paths that read a source: a bundle's document, a checked file and an
// exhibit.
const PATHS = {
  bundle: (t, file) => h.bundle.addDocument(file),
  check: (t, file) => rep.check({ matter: h.newMatter(t), files: [file], check: 'bundle' }),
  'exhibit set': (t, file) => ex.build(ex.newMatter(t), { deponent: 'Test Alpha Kappa', oath: 'sworn', body: { pageCount: 2 }, exhibits: [{ file, nature: 'Synthetic letter', reference: 'Paragraph 3' }] }),
};

for (const [kind, make] of [['an object stream', objectStreamFile], ['a ToUnicode stream', toUnicodeFile]]) {
  test(`F2: ${kind} that decodes past the cap is refused in each path, naming the file`, async (t) => {
    smallCap(t);
    const file = await make(h.tempDir(t), 'bomb.pdf', 2 ** 20);
    for (const [where, read] of Object.entries(PATHS)) {
      await assert.rejects(read(t, file), (e) => {
        assert.equal(e.name, 'Refusal', where);
        assert.equal(e.code, 'too-large', where);
        assert.equal(e.file, file, where);
        assert.match(e.message, /^bomb\.pdf has a stream \(object \d+\) that decodes to more than 65,536 bytes\. Court Bundler stopped rather than read it\.$/, where);
        return true;
      });
    }
  });

  test(`F2: ${kind} under the cap is read in each path`, async (t) => {
    smallCap(t);
    const file = await make(h.tempDir(t), 'under.pdf', SMALL / 2);
    for (const read of Object.values(PATHS)) await read(t, file);
  });
}

test('F1: a page whose streams are each under the cap, one listed twice, is refused in each path by the page cap', async (t) => {
  smallCap(t);
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const page = pdf.addPage([595.28, 841.89]);
  page.drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12 });
  const s = flate(pdf, spaces(SMALL / 2 + 1));
  page.node.set(PDFName.of('Contents'), pdf.context.obj([s, s, page.node.Contents()]));
  const file = path.join(h.tempDir(t), 'twice.pdf');
  fs.writeFileSync(file, await pdf.save());
  for (const [where, read] of Object.entries(PATHS).filter(([w]) => w !== 'exhibit set')) {
    await assert.rejects(read(t, file), { code: 'too-large', file, page: 1, message: 'twice.pdf has content on page 1 that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it.' }, where);
  }
});

test('a file with no PDF header in its first 1,024 bytes is refused in each path before pdf.js opens it, which would take some 40 times its size', async (t) => {
  const reader = require('../../engine/check/pdf');
  let opened = 0;
  const was = reader.openPdf;
  reader.openPdf = async (...args) => {
    opened += 1;
    return was(...args);
  };
  t.after(() => {
    reader.openPdf = was;
  });
  const file = path.join(h.tempDir(t), 'zeros.pdf');
  fs.writeFileSync(file, Buffer.alloc(2 ** 20));
  for (const [where, read] of Object.entries(PATHS)) {
    await assert.rejects(read(t, file), { name: 'Refusal', code: 'unreadable', message: 'zeros.pdf cannot be read as a PDF', file }, where);
  }
  assert.equal(opened, 0);
});

// A PDF's bytes written by hand: one stream object with the dictionary given and
// these data, and the objects given after it.
const handMade = (dict, data, after = '') => Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n${dict}\nstream\n`, 'latin1'), data, Buffer.from(`\nendstream\nendobj\n${after}%%EOF\n`, 'latin1')]);

test('F2: the scan counts a stream to its /Length, direct or by reference, past an "endstream" in its data, and follows a /Filter by reference', async () => {
  // Stored, not compressed, so "endstream" sits plainly at the start of the data.
  const data = zlib.deflateSync(Buffer.concat([Buffer.from('endstream '), Buffer.alloc(2 * SMALL, 0x20)]), { level: 0 });
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const too = { code: 'too-large', message: 'hand.pdf has a stream (object 1) that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it.', object: 1 };
  await assert.rejects(refuse(handMade(`<< /Filter /FlateDecode /Length ${data.length} >>`, data)), too);
  await assert.rejects(refuse(handMade('<< /Filter /FlateDecode /Length 2 0 R >>', data, `2 0 obj\n${data.length}\nendobj\n`)), too);
  const small = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  await assert.rejects(refuse(handMade(`<< /Filter 3 0 R /Length ${small.length} >>`, small, '3 0 obj\n/FlateDecode\nendobj\n')), too);
  await assert.rejects(refuse(handMade(`<< /Filter [3 0 R] /Length ${small.length} >>`, small, '3 0 obj\n/FlateDecode\nendobj\n')), too);
  // A filter by a reference the scan cannot follow is tried as each filter.
  await assert.rejects(refuse(handMade(`<< /Filter 9 0 R /Length ${small.length} >>`, small)), too);
  // Under the cap, the same shapes pass.
  const under = zlib.deflateSync(Buffer.alloc(SMALL, 0x20));
  await refuse(handMade(`<< /Filter /FlateDecode /Length ${under.length} >>`, under));
});

test('F2: the scan runs a chain of the filters pdf-lib decodes within the cap, and decodes no image', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const hex = Buffer.from(`${zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20)).toString('hex')}>`, 'latin1');
  await assert.rejects(refuse(handMade(`<< /Filter [/ASCIIHexDecode /FlateDecode] /Length ${hex.length} >>`, hex)), { code: 'too-large' });
  await assert.rejects(refuse(handMade(`<< /Filter [/AHx /Fl /DCTDecode] /Length ${hex.length} >>`, hex)), { code: 'too-large' });
  const under = Buffer.from(`${zlib.deflateSync(Buffer.alloc(SMALL / 2, 0x20)).toString('hex')}>`, 'latin1');
  await refuse(handMade(`<< /Filter [/ASCIIHexDecode /FlateDecode] /Length ${under.length} >>`, under));
  // An image's own filter is never decoded here.
  const jpeg = Buffer.alloc(4 * SMALL, 0xff);
  await refuse(handMade(`<< /Subtype /Image /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg));
});

test('a PDF with up to 1,024 bytes before its header is read in each path, as the bundle builder takes it', async (t) => {
  const [one] = await h.onePagers(h.tempDir(t), 1);
  const file = path.join(h.tempDir(t), 'late header.pdf');
  fs.writeFileSync(file, Buffer.concat([Buffer.alloc(1000, 0x20), fs.readFileSync(one)]));
  for (const read of Object.values(PATHS)) await read(t, file);
});

test('F2: object streams count against the cap between them, since pdf-lib decodes and keeps every one as it loads', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // n object streams, each holding one string of `size` spaces.
  const objectStreams = (n, size) => {
    const parts = [Buffer.from('%PDF-1.7\n', 'latin1')];
    for (let i = 1; i <= n; i++) {
      const body = `${100 + i} 0 (${' '.repeat(size)})`;
      const data = zlib.deflateSync(Buffer.from(body, 'latin1'));
      parts.push(Buffer.from(`${i} 0 obj\n<< /Type /ObjStm /N 1 /First ${String(100 + i).length + 3} /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1'));
    }
    parts.push(Buffer.from('%%EOF\n', 'latin1'));
    return Buffer.concat(parts);
  };
  await refuse(objectStreams(1, SMALL - 100));
  await assert.rejects(refuse(objectStreams(2, SMALL / 2 + 100)), { code: 'too-large', message: 'hand.pdf has object streams that decode to more than 65,536 bytes between them. Court Bundler stopped rather than read it.' });
  // Each object stream is counted even when it is short enough on its own to skip.
  await assert.rejects(refuse(objectStreams(40, 2000)), { code: 'too-large' });
  // And under a filter other than Flate, here hex.
  const hexStreams = (n, size) => {
    const parts = [Buffer.from('%PDF-1.7\n', 'latin1')];
    for (let i = 1; i <= n; i++) {
      const data = Buffer.from(`${Buffer.from(`${100 + i} 0 (${' '.repeat(size)})`, 'latin1').toString('hex')}>`, 'latin1');
      parts.push(Buffer.from(`${i} 0 obj\n<< /Type /ObjStm /N 1 /First ${String(100 + i).length + 3} /Filter /ASCIIHexDecode /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1'));
    }
    return Buffer.concat([...parts, Buffer.from('%%EOF\n', 'latin1')]);
  };
  await refuse(hexStreams(1, SMALL - 100));
  await assert.rejects(refuse(hexStreams(2, SMALL / 2 + 100)), { code: 'too-large', message: 'hand.pdf has object streams that decode to more than 65,536 bytes between them. Court Bundler stopped rather than read it.' });
});

// The re-check of 7bd44cb (G1 to G5).

// data deflated `layers` times over.
const layered = (data, layers) => Array.from({ length: layers }).reduce((d) => zlib.deflateSync(d), data);
const flates = (layers) => (layers === 1 ? 'FlateDecode' : Array.from({ length: layers }, () => 'FlateDecode'));

// A one-page PDF whose font's ToUnicode stream is `size` spaces under `layers`
// Flate layers, and the number of that stream's object.
async function layeredToUnicode(dir, name, size, layers) {
  const { StandardFonts } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([595.28, 841.89]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12, font });
  const ref = stream(pdf, layered(Buffer.alloc(size, 0x20), layers), { Filter: flates(layers) });
  await pdf.flush();
  pdf.context.lookup(font.ref).set(PDFName.of('ToUnicode'), ref);
  const file = path.join(dir, name);
  fs.writeFileSync(file, await pdf.save({ useObjectStreams: false }));
  return { file, number: ref.objectNumber };
}

// A PDF's bytes with `objects` added before its last cross-reference table,
// whose own offsets still hold.
function beforeTable(bytes, objects) {
  const at = bytes.lastIndexOf('\nxref');
  const before = bytes.subarray(0, at);
  const tail = bytes.subarray(at).toString('latin1').replace(/startxref\s+\d+/, `startxref\n${before.length + objects.length + 1}`);
  return Buffer.concat([before, objects, Buffer.from(tail, 'latin1')]);
}

// A one-page PDF with object 901 an object stream added before its
// cross-reference table, holding one dictionary and `size` spaces, under
// `layers` Flate layers.
async function layeredObjectStream(dir, name, size, layers) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage([595.28, 841.89]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12 });
  const bytes = Buffer.from(await pdf.save({ useObjectStreams: false }));
  const head = '900 0 ';
  const data = layered(Buffer.concat([Buffer.from(`${head}<< /Pad /Synthetic >>`, 'latin1'), Buffer.alloc(size, 0x20)]), layers);
  const filter = [].concat(flates(layers)).map((f) => `/${f}`).join(' ');
  const object = Buffer.concat([Buffer.from(`\n901 0 obj\n<< /Type /ObjStm /N 1 /First ${head.length} /Filter [${filter}] /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj', 'latin1')]);
  const file = path.join(dir, name);
  fs.writeFileSync(file, beforeTable(bytes, object));
  return { file, number: 901 };
}

async function refusedIn(t, file, message) {
  for (const [where, read] of Object.entries(PATHS)) {
    await assert.rejects(read(t, file), (e) => {
      assert.equal(e.name, 'Refusal', where);
      assert.equal(e.code, 'too-large', where);
      assert.equal(e.file, file, where);
      assert.match(e.message, message, where);
      return true;
    });
  }
}

const OVER_SMALL = /^bomb\.pdf has a stream \(object \d+\) that decodes to more than 65,536 bytes\. Court Bundler stopped rather than read it\.$/;

for (const [kind, make] of [['a ToUnicode stream', layeredToUnicode], ['an object stream', layeredObjectStream]]) {
  test(`G1: ${kind} under two Flate layers that decodes past the cap is refused in each path, and one under the cap is read`, async (t) => {
    smallCap(t);
    // The outer layer is a few hundred bytes, short enough that on its own it
    // could not pass the cap.
    const { file } = await make(h.tempDir(t), 'bomb.pdf', 2 ** 20, 2);
    assert.ok(fs.statSync(file).size < 4000);
    await refusedIn(t, file, OVER_SMALL);
    const under = await make(h.tempDir(t), 'under.pdf', SMALL / 2, 2);
    for (const read of Object.values(PATHS)) await read(t, under.file);
  });

  test(`G2: ${kind} whose object header is glued to the byte before it is still counted, and refused in each path`, async (t) => {
    smallCap(t);
    const { file, number } = await make(h.tempDir(t), 'bomb.pdf', 2 ** 20, 1);
    const bytes = fs.readFileSync(file);
    const at = bytes.indexOf(`${number} 0 obj`);
    assert.ok(at > 0 && /\s/.test(String.fromCharCode(bytes[at - 1])));
    bytes[at - 1] = 0x5a;
    fs.writeFileSync(file, bytes);
    await refusedIn(t, file, OVER_SMALL);
  });
}

// bytes under a PNG predictor, each row "Up", 4 columns, as a reader undoes
// them with the parameters UP.
const UP = '<< /Predictor 12 /Columns 4 >>';
function upRows(bytes) {
  const columns = 4;
  const rows = [];
  let prev = Buffer.alloc(columns);
  for (let at = 0; at < bytes.length; at += columns) {
    const row = Buffer.alloc(columns);
    bytes.copy(row, 0, at, Math.min(at + columns, bytes.length));
    rows.push(Buffer.from([2]), row.map((b, i) => (b - prev[i]) & 255));
    prev = row;
  }
  return Buffer.concat(rows);
}

test('G1: each layer of a chain is counted, with its own predictor, and a chain stops at an image filter', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const too = { code: 'too-large', message: 'hand.pdf has a stream (object 1) that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it.' };
  const bomb = Buffer.alloc(4 * SMALL, 0x20);
  for (const layers of [2, 3]) {
    const data = layered(bomb, layers);
    await assert.rejects(refuse(handMade(`<< /Filter [${'/FlateDecode '.repeat(layers)}] /Length ${data.length} >>`, data)), too);
    await assert.rejects(refuse(handMade(`<< /Filter [${'/Fl '.repeat(layers)}] /Length ${data.length} >>`, data)), too);
  }
  // Flate, then hex, then Flate.
  const mixed = zlib.deflateSync(Buffer.from(`${zlib.deflateSync(bomb).toString('hex')}>`, 'latin1'));
  await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /ASCIIHexDecode /FlateDecode] /Length ${mixed.length} >>`, mixed)), too);
  // The inner layer behind a PNG predictor, which the reader undoes before it
  // inflates the next layer.
  const behind = zlib.deflateSync(upRows(zlib.deflateSync(bomb)));
  await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [${UP} null] /Length ${behind.length} >>`, behind)), too);
  // Run-length data, a filter pdf-lib decodes, grows up to 64 times: each pair
  // of bytes here gives 128 spaces.
  const runs = Buffer.concat([Buffer.alloc(2 * 1024).map((_, i) => (i % 2 ? 0x20 : 129)), Buffer.from([128])]);
  await assert.rejects(refuse(handMade(`<< /Filter /RunLengthDecode /Length ${runs.length} >>`, runs)), too);
  // Under the cap, a chain is read.
  const under = layered(Buffer.alloc(SMALL / 2, 0x20), 2);
  await refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /Length ${under.length} >>`, under));
  // An image's own filter after a Flate layer ends the count: the reader hands
  // DCT data to the image decoder, which no reader here runs.
  const jpeg = zlib.deflateSync(Buffer.alloc(SMALL / 2, 0xff));
  await refuse(handMade(`<< /Subtype /Image /Filter [/FlateDecode /DCTDecode] /Length ${jpeg.length} >>`, jpeg));
});

test('G2: a header is found whatever byte comes before it, and a reference to it is followed under each reading of its digits', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  const glued = (before) => Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n(x)\nendobj${before}5 0 obj\n<< /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
  for (const before of ['', 'Z', '7', ')', '\n%c\n']) await assert.rejects(refuse(glued(before)), { code: 'too-large' }, JSON.stringify(before));
  // "75 0 obj": a cross-reference table may name object 5 there. A /Filter given
  // by a reference to object 5 or to object 75 is followed to it.
  const hex = Buffer.from(`${data.toString('hex')}>`, 'latin1');
  const hexAt = (number) => Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Filter [${number} 0 R /FlateDecode] /Length ${hex.length} >>\nstream\n`, 'latin1'), hex, Buffer.from('\nendstream\nendobj\nx75 0 obj\n/ASCIIHexDecode\nendobj\n%%EOF\n', 'latin1')]);
  await assert.rejects(refuse(hexAt(5)), { code: 'too-large' });
  await assert.rejects(refuse(hexAt(75)), { code: 'too-large' });
});

// The time the scan takes over n copies of unit after the header and head, the
// least of three runs.
async function scanTime(n, unit = '1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', head = '') {
  const bytes = Buffer.from(`%PDF-1.4\n${head}${unit.repeat(n)}`, 'latin1');
  let least = Infinity;
  for (let i = 0; i < 3; i++) {
    const start = process.hrtime.bigint();
    await cap.refuseStreamsOverCap(bytes, 'many.pdf');
    least = Math.min(least, Number(process.hrtime.bigint() - start) / 1e6);
  }
  return least;
}

// A slow test starts "budget: ", a label for the skip and not always its subject.
// Skip them: node --test --test-skip-pattern="^budget: " test/check/decode-cap.test.js
test('budget: G3: the scan is linear, so 50,000 stream headers with no "endstream" take about five times what 10,000 take, not 25 times', async () => {
  const base = await scanTime(10000);
  const big = await scanTime(50000);
  assert.ok(big < 12 * base + 250, `50,000 headers took ${big.toFixed(0)} ms, 10,000 took ${base.toFixed(0)} ms`);
  // Each stream's /Length names object 2, a string that runs to the end of the
  // file: it is read once, not once for each stream.
  const length = ['1 0 obj<</Length 2 0 R/Filter/FlateDecode>>stream\nendstream\n', '2 0 obj('];
  const lengthBase = await scanTime(10000, ...length);
  const lengthBig = await scanTime(50000, ...length);
  assert.ok(lengthBig < 12 * lengthBase + 250, `50,000 took ${lengthBig.toFixed(0)} ms, 10,000 took ${lengthBase.toFixed(0)} ms`);
  // No line end anywhere: the first one after a keyword is sought once too.
  const flat = '1 0 obj<</Filter/FlateDecode>>stream ';
  const flatBase = await scanTime(10000, flat);
  const flatBig = await scanTime(50000, flat);
  assert.ok(flatBig < 12 * flatBase + 250, `50,000 took ${flatBig.toFixed(0)} ms, 10,000 took ${flatBase.toFixed(0)} ms`);
});

test('the scan refuses a file whose objects overlap, as an unclosed string in each of many dictionaries makes them, as one that cannot be read, and a parse from each header never runs on to the end of the file', async () => {
  const bytes = Buffer.from(`%PDF-1.4\n${'1 0 obj<</A('.repeat(20000)}`, 'latin1');
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'overlap.pdf'), { name: 'Refusal', code: 'unreadable', message: 'overlap.pdf cannot be read as a PDF', file: 'overlap.pdf' });
  // A few overlapping objects, as a stream's bytes can hold, are read.
  await cap.refuseStreamsOverCap(Buffer.from(`%PDF-1.4\n${'1 0 obj<</A('.repeat(20)}`, 'latin1'), 'few.pdf');
});

test('G4: an image that decodes past the cap is refused, and the refusal says it is an image, so its resolution can be lowered', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'scan.pdf', { maxDecoded: SMALL });
  const pixels = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x7f));
  const message = 'scan.pdf has an image (object 1) that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it. Save the image at a lower resolution and try again.';
  await assert.rejects(refuse(handMade(`<< /Type /XObject /Subtype /Image /Width 512 /Height 128 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${pixels.length} >>`, pixels)), { code: 'too-large', message, object: 1 });
  await assert.rejects(refuse(handMade(`<< /Subtype 2 0 R /Filter /FlateDecode /Length ${pixels.length} >>`, pixels, '2 0 obj\n/Image\nendobj\n')), { message });
  // Any other stream keeps the plain wording.
  await assert.rejects(refuse(handMade(`<< /Subtype /Form /Filter /FlateDecode /Length ${pixels.length} >>`, pixels)), { message: 'scan.pdf has a stream (object 1) that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it.' });
});

test('G5: a /Length shorter than the data does not cut the count short, since a Flate stream ends where its own data says', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  for (const length of [0, 5, data.length - 1]) {
    await assert.rejects(refuse(handMade(`<< /Filter /FlateDecode /Length ${length} >>`, data)), { code: 'too-large', object: 1 }, String(length));
  }
});

// An encrypted PDF is refused as password-protected before pdf.js opens it,
// since pdf.js would decrypt and decode it with an empty user password while
// the scan saw only its ciphertext.
const raw = require('../../fixtures/lib/fixtures/raw');
const { DEFAULT_SEED } = require('../../fixtures/lib/generate');
const { manifest } = require('../fixtures/helpers');

// The encrypted fixture's letter under the user password given, as `name`.
function encryptedFile(dir, name, userPassword) {
  const m = manifest('encrypted');
  raw.encrypted({ seed: DEFAULT_SEED, dir, manifest: { ...m, userPassword, documents: [{ ...m.documents[0], file: name }] } });
  return path.join(dir, name);
}

// The calls to the shared reader's openPdf, which opens a file in pdf.js.
function watchOpen(t) {
  const reader = require('../../engine/check/pdf');
  const opened = [];
  const was = reader.openPdf;
  reader.openPdf = async (...args) => {
    opened.push(args);
    return was(...args);
  };
  t.after(() => {
    reader.openPdf = was;
  });
  return opened;
}

test('an encrypted PDF, with an empty user password or another, is refused as password-protected in the bundle and exhibit set paths before pdf.js opens it', async (t) => {
  const dir = h.tempDir(t);
  const opened = watchOpen(t);
  for (const [name, password] of [['open.pdf', ''], ['locked.pdf', 'synthetic-user']]) {
    const file = encryptedFile(dir, name, password);
    for (const [where, read] of Object.entries(PATHS).filter(([w]) => w !== 'check')) {
      await assert.rejects(read(t, file), { name: 'Refusal', code: 'unreadable', message: `${name} is password-protected`, file }, `${where} ${name}`);
    }
  }
  assert.equal(opened.length, 0);
});

test('the check gives an encrypted PDF one line for a person, naming it as password-protected, and pdf.js never opens it', async (t) => {
  const dir = h.tempDir(t);
  const opened = watchOpen(t);
  const [plain] = await h.onePagers(dir, 1);
  const file = encryptedFile(dir, 'open.pdf', '');
  const report = await rep.check({ matter: h.newMatter(t), files: [plain, file], check: 'bundle' });
  assert.equal(opened.length, 1);
  const bytes = fs.readFileSync(file);
  assert.deepEqual(report.files[1], { name: 'open.pdf', path: file, bytes: bytes.length, pageCount: null, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'), record: 'not read' });
  assert.deepEqual(
    report.lines.filter((l) => l.fileIndex === 1).map((l) => [l.ruleId, l.status, l.check, l.detail]),
    [[null, 'needs a person', 'The file read', 'Not read: open.pdf is password-protected, so its checks were not run. Remove the password and check it again.']],
  );
});

test('the scan finds the /Encrypt of a trailer, of a cross-reference stream and under an escaped name, and not a name in a string', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const locked = { code: 'unreadable', message: 'hand.pdf is password-protected', file: 'hand.pdf', encrypted: true };
  const plain = Buffer.from('q Q\n');
  await assert.rejects(refuse(handMade('<< /Length 4 >>', plain, 'trailer\n<< /Root 1 0 R /Encrypt 2 0 R >>\n')), locked);
  await assert.rejects(refuse(handMade('<< /Length 4 >>', plain, 'trailer<</Encr#79pt << /Filter /Standard >> >>\n')), locked);
  await assert.rejects(refuse(handMade('<< /Type /XRef /Size 3 /W [1 1 1] /Encrypt 2 0 R /Length 4 >>', plain)), locked);
  await refuse(handMade('<< /Length 4 >>', plain, '2 0 obj\n(/Encrypt 2 0 R)\nendobj\ntrailer\n<< /Root 1 0 R >>\n'));
});

test('behind the scan, an encrypted PDF that pdf.js opens with an empty password is still refused as password-protected, as pdf-lib refuses it', async (t) => {
  const was = cap.refuseStreamsOverCap;
  cap.refuseStreamsOverCap = async () => undefined;
  t.after(() => {
    cap.refuseStreamsOverCap = was;
  });
  const file = encryptedFile(h.tempDir(t), 'open.pdf', '');
  await assert.rejects(h.bundle.addDocument(file), { code: 'unreadable', message: 'open.pdf is password-protected', encrypted: true });
});

// The spec review of 0eddf59...fd4fc4a.

test('a stream whose keyword is followed by white space before its line end is counted from where each reader starts its data', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  for (const after of [' \r\n', ' \n', '\t\n', '  \r', '\r\n', '\n']) {
    const bytes = Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode /Length ${data.length} >>\nstream${after}`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
    await assert.rejects(refuse(bytes), { code: 'too-large', object: 1 }, JSON.stringify(after));
  }
});

test('a generation number padded with zeros is read, so a reference to its object is followed', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const hex = Buffer.from(`${zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20)).toString('hex')}>`, 'latin1');
  const bytes = Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Filter [7 0 R /FlateDecode] /Length ${hex.length} >>\nstream\n`, 'latin1'), hex, Buffer.from('\nendstream\nendobj\n7 00000000000 obj\n/ASCIIHexDecode\nendobj\n%%EOF\n', 'latin1')]);
  await assert.rejects(refuse(bytes), { code: 'too-large', object: 1 });
  // A chain's parameters named that way are followed, so a stream under the cap
  // is read, not refused as one whose parameters cannot be found.
  const small = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(1024, 0x20)));
  await refuse(Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [7 0 R null] /Length ${small.length} >>\nstream\n`, 'latin1'), small, Buffer.from('\nendstream\nendobj\n7 00000000000 obj\n<< >>\nendobj\n%%EOF\n', 'latin1')]));
});

// The words of a refusal for a stream, or a page's content, whose decoded
// length the scan cannot work out (F2 of review-34).
const uncounted = (what, name) => `Court Bundler cannot work out what ${what} of ${name} decodes to, so it stopped rather than read it. Save the file again from the program that made it, or print it to a new PDF, and try again.`;

test('a lone filter by a reference the scan cannot follow is read the way that counts the most, and a chain with one is refused as one whose decoded length cannot be worked out', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const one = (dict, data) => Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n${dict}\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
  // A lone filter is tried as each filter pdf-lib decodes: here the data is run-length.
  const runs = Buffer.concat([Buffer.alloc(2 * 1024).map((_, i) => (i % 2 ? 0x20 : 129)), Buffer.from([128])]);
  await assert.rejects(refuse(one(`<< /Filter 9 0 R /Length ${runs.length} >>`, runs)), { code: 'too-large', object: 1 });
  await assert.rejects(refuse(one(`<< /Filter [9 0 R] /Length ${runs.length} >>`, runs)), { code: 'too-large', object: 1 });
  // In a chain, a filter or its parameters that cannot be followed refuses the
  // stream, as one whose decoded length cannot be worked out (F2 of review-34).
  const small = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(1024, 0x20)));
  const lost = { code: 'unreadable', message: uncounted('a stream (object 1)', 'hand.pdf'), object: 1 };
  await assert.rejects(refuse(one(`<< /Filter [9 0 R /FlateDecode] /Length ${small.length} >>`, small)), lost);
  await assert.rejects(refuse(one(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [9 0 R null] /Length ${small.length} >>`, small)), lost);
  await assert.rejects(refuse(one(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 9 0 R /Columns 4 >> null] /Length ${small.length} >>`, small)), lost);
  // The same chain with its parameters given, or none, is read.
  await refuse(one(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [null null] /Length ${small.length} >>`, small));
  await refuse(one(`<< /Filter [/FlateDecode /FlateDecode] /Length ${small.length} >>`, small));
  // A /Type that cannot be followed counts as an object stream's, so such streams count between them.
  const streams = [1, 2].map((i) => {
    const data = zlib.deflateSync(Buffer.from(`${100 + i} 0 (${' '.repeat(SMALL / 2 + 100)})`, 'latin1'));
    return Buffer.concat([Buffer.from(`${i} 0 obj\n<< /Type 9 0 R /N 1 /First 6 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
  });
  await assert.rejects(refuse(Buffer.concat([Buffer.from('%PDF-1.7\n'), ...streams, Buffer.from('%%EOF\n')])), { code: 'too-large', message: /between them/ });
});

// The second re-check of df0a096 (H1 to H5).

// Object n defined twice, as `first` and then as `second`.
const twice = (n, first, second) => `${n} 0 obj\n${first}\nendobj\n${n} 0 obj\n${second}\nendobj\n`;

test('H1: a /Filter, /DecodeParms, /Length, /Type or /Subtype by a reference to a number defined twice is read under each definition, and the most is counted', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const too = { code: 'too-large', message: 'hand.pdf has a stream (object 1) that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it.', object: 1 };
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  // A reader that follows the cross-reference table may take the first
  // definition, and pdf-lib takes the last.
  for (const decoy of ['/DCTDecode', '/ASCIIHexDecode']) {
    for (const [first, second] of [['/FlateDecode', decoy], [decoy, '/FlateDecode']]) {
      await assert.rejects(refuse(handMade(`<< /Filter 6 0 R /Length ${data.length} >>`, data, twice(6, first, second))), too, `${first} ${second}`);
      await assert.rejects(refuse(handMade(`<< /Filter [6 0 R] /Length ${data.length} >>`, data, twice(6, first, second))), too, `[${first} ${second}]`);
    }
  }
  // A chain's parameters, the predictor in one definition only.
  const behind = zlib.deflateSync(upRows(zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20))));
  for (const [first, second] of [[UP, '<< >>'], ['<< >>', UP]]) {
    await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [7 0 R null] /Length ${behind.length} >>`, behind, twice(7, first, second))), too, first);
  }
  // The data hold "endstream" at their start, so only the longer /Length takes them whole.
  const stored = zlib.deflateSync(Buffer.concat([Buffer.from('endstream '), Buffer.alloc(2 * SMALL, 0x20)]), { level: 0 });
  for (const [first, second] of [[stored.length, 1], [1, stored.length]]) {
    await assert.rejects(refuse(handMade('<< /Filter /FlateDecode /Length 2 0 R >>', stored, twice(2, first, second))), too, String(first));
  }
  // An image under either definition of its /Subtype is named as one.
  const image = { message: 'hand.pdf has an image (object 1) that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it. Save the image at a lower resolution and try again.' };
  for (const [first, second] of [['/Image', '/Form'], ['/Form', '/Image']]) {
    await assert.rejects(refuse(handMade(`<< /Subtype 2 0 R /Filter /FlateDecode /Length ${data.length} >>`, data, twice(2, first, second))), image, first);
  }
  // A cross-reference stream under either definition of its /Type is read for /Encrypt.
  for (const [first, second] of [['/XRef', '/XObject'], ['/XObject', '/XRef']]) {
    await assert.rejects(refuse(handMade('<< /Type 2 0 R /Encrypt 3 0 R /Length 4 >>', Buffer.from('q Q\n'), twice(2, first, second))), { code: 'unreadable', encrypted: true }, first);
  }
  // Object streams under either definition of their /Type count between them.
  for (const [first, second] of [['/ObjStm', '/XObject'], ['/XObject', '/ObjStm']]) {
    const streams = [1, 2].map((i) => {
      const body = zlib.deflateSync(Buffer.from(`${100 + i} 0 (${' '.repeat(SMALL / 2 + 100)})`, 'latin1'));
      return Buffer.concat([Buffer.from(`${i} 0 obj\n<< /Type 9 0 R /N 1 /First 6 /Filter /FlateDecode /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    });
    await assert.rejects(refuse(Buffer.concat([Buffer.from('%PDF-1.7\n'), ...streams, Buffer.from(`${twice(9, first, second)}%%EOF\n`, 'latin1')])), { code: 'too-large', message: /between them/ }, first);
  }
  // Two definitions that say the same are one, and a stream under the cap is read.
  const under = zlib.deflateSync(Buffer.alloc(SMALL / 2, 0x20));
  await refuse(handMade(`<< /Filter 6 0 R /Length ${under.length} >>`, under, twice(6, '/FlateDecode', '/FlateDecode')));
});

test('H1: a stream is read under at most 16 readings of its references, and one with more, none past the cap, is refused as one whose decoded length cannot be worked out', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // n Flate layers, each filter named by a reference defined twice, once by its short name.
  const chain = (n) => {
    const data = layered(Buffer.alloc(1024, 0x20), n);
    const refs = Array.from({ length: n }, (_, i) => `${21 + i} 0 R`).join(' ');
    const defs = Array.from({ length: n }, (_, i) => twice(21 + i, '/FlateDecode', '/Fl')).join('');
    return handMade(`<< /Filter [${refs}] /Length ${data.length} >>`, data, defs);
  };
  await refuse(chain(4));
  await assert.rejects(refuse(chain(5)), { code: 'unreadable', message: uncounted('a stream (object 1)', 'hand.pdf'), object: 1 });
  // Five numbers each defined twice the same way give one reading.
  const data = layered(Buffer.alloc(1024, 0x20), 5);
  const refs = [21, 22, 23, 24, 25].map((n) => `${n} 0 R`).join(' ');
  await refuse(handMade(`<< /Filter [${refs}] /Length ${data.length} >>`, data, [21, 22, 23, 24, 25].map((n) => twice(n, '/FlateDecode', '/FlateDecode')).join('')));
});

// The review's file for H1: a one-page PDF whose font's ToUnicode stream is
// `size` spaces, deflated, its /Filter a reference to /FlateDecode, and that
// number defined again as `decoy` after the last object.
async function twiceDefinedFilter(dir, name, size, decoy) {
  const { StandardFonts } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([595.28, 841.89]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12, font });
  const filter = pdf.context.register(PDFName.of('FlateDecode'));
  const ref = stream(pdf, zlib.deflateSync(Buffer.alloc(size, 0x20)), { Filter: filter });
  await pdf.flush();
  pdf.context.lookup(font.ref).set(PDFName.of('ToUnicode'), ref);
  const file = path.join(dir, name);
  fs.writeFileSync(file, beforeTable(Buffer.from(await pdf.save({ useObjectStreams: false })), Buffer.from(`\n${filter.objectNumber} 0 obj\n/${decoy}\nendobj`, 'latin1')));
  return file;
}

// A one-page PDF with objects 901 and 902 added, each an object stream of one
// dictionary and `size` spaces, their /Type a reference to object 903, which is
// defined as /ObjStm before them and again as `decoy` after them.
async function twiceTypedObjectStreams(dir, name, size, decoy) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage([595.28, 841.89]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12 });
  const parts = [Buffer.from('\n903 0 obj\n/ObjStm\nendobj', 'latin1')];
  for (const n of [901, 902]) {
    const head = `${n - 2} 0 `;
    const data = zlib.deflateSync(Buffer.concat([Buffer.from(`${head}<< /Pad /Synthetic >>`, 'latin1'), Buffer.alloc(size, 0x20)]));
    parts.push(Buffer.from(`\n${n} 0 obj\n<< /Type 903 0 R /N 1 /First ${head.length} /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj', 'latin1'));
  }
  parts.push(Buffer.from(`\n903 0 obj\n/${decoy}\nendobj`, 'latin1'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, beforeTable(Buffer.from(await pdf.save({ useObjectStreams: false })), Buffer.concat(parts)));
  return file;
}

test("H1: the review's file, a ToUnicode stream whose /Filter number is defined again after the last object, is refused in each path, and so are object streams whose /Type is", async (t) => {
  smallCap(t);
  for (const decoy of ['DCTDecode', 'ASCIIHexDecode']) {
    await refusedIn(t, await twiceDefinedFilter(h.tempDir(t), 'bomb.pdf', 2 ** 20, decoy), OVER_SMALL);
  }
  await refusedIn(t, await twiceTypedObjectStreams(h.tempDir(t), 'bomb.pdf', SMALL / 2 + 100, 'XObject'), /^bomb\.pdf has object streams that decode to more than 65,536 bytes between them\. Court Bundler stopped rather than read it\.$/);
  for (const read of Object.values(PATHS)) await read(t, await twiceDefinedFilter(h.tempDir(t), 'under.pdf', SMALL / 2, 'DCTDecode'));
});

test("H2: a stream inside another object's string is counted from its own first line end, where pdf.js starts its data", async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Data with no parenthesis or backslash, so the string that holds them ends where it should.
  let bomb = null;
  for (let n = 2 * SMALL; !bomb; n++) {
    const b = zlib.deflateSync(Buffer.alloc(n, 0x20));
    if (!b.some((c) => c === 0x28 || c === 0x29 || c === 0x5c)) bomb = b;
  }
  // A space after the keyword, so pdf-lib's start reads no Flate.
  const inner = Buffer.concat([Buffer.from(`2 0 obj\n<< /Filter /FlateDecode /Length ${bomb.length} >>\nstream \n`, 'latin1'), bomb, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
  const outer = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj\n<< /S (', 'latin1'), inner, Buffer.from(') >>\nstream\nxx\nendstream\nendobj\n%%EOF\n', 'latin1')]);
  await assert.rejects(refuse(outer), { code: 'too-large', object: 2 });
  await assert.rejects(refuse(Buffer.concat([Buffer.from('%PDF-1.4\n'), inner])), { code: 'too-large', object: 2 });
});

test('budget: H3: no parse in the scan reads past 1 MiB, so a file of 40 MB of unclosed strings or hex strings is refused in a small heap, in less than 8 times what 10 MB of them take', () => {
  const { spawnSync } = require('node:child_process');
  // The scan of `size` bytes of `unit` after a header, in a child whose heap is 128 MB.
  const child = `
    const cap = require(${JSON.stringify(require.resolve('../../engine/check/decode-cap'))});
    const bytes = Buffer.concat([Buffer.from('%PDF-1.4\\n'), Buffer.alloc(Number(process.argv[2]), process.argv[1])]);
    const start = process.hrtime.bigint();
    cap.refuseStreamsOverCap(bytes, 'o.pdf').then(() => 'read', (e) => e.message).then((result) => console.log(JSON.stringify({ result, ms: Number(process.hrtime.bigint() - start) / 1e6 })));
  `;
  const run = (unit, size) => {
    const r = spawnSync(process.execPath, ['--max-old-space-size=128', '-e', child, unit, String(size)], { encoding: 'utf8', timeout: 300000 });
    assert.equal(r.status, 0, `${unit}: ${(r.stderr || '').slice(-400)}`);
    return JSON.parse(r.stdout);
  };
  assert.equal(run(' ', 40e6).result, 'read');
  // Each unit is 32 bytes, so 40 MB of them hold fewer headers than the scan
  // reads (J4) and each is parsed. A scan that grows with the file takes about
  // 4 times as long for 40 MB as for 10 MB, and one that grows with its square
  // 16 times. The least of three runs of each size, taken in turn, so a slow
  // spell on the machine slows both.
  for (const unit of ['1 0 obj<</A(', '1 0 obj<</A<'].map((u) => u.padEnd(32))) {
    let small = Infinity;
    let large = Infinity;
    for (let i = 0; i < 3; i++) {
      for (const [size, keep] of [[10e6, (ms) => (small = Math.min(small, ms))], [40e6, (ms) => (large = Math.min(large, ms))]]) {
        const got = run(unit, size);
        assert.equal(got.result, 'o.pdf cannot be read as a PDF', `${unit.trim()} ${size}`);
        keep(got.ms);
      }
    }
    assert.ok(large < 8 * small, `${unit.trim()}: 40 MB took ${large.toFixed(0)} ms and 10 MB ${small.toFixed(0)} ms, ${(large / small).toFixed(1)} times, against a limit of 8 times`);
  }
});

test('H3: a dictionary or white space that runs past the window refuses the file, since what follows it cannot be read, and a referenced object past it is read the way that counts the most', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  const unreadable = { code: 'unreadable', message: 'hand.pdf cannot be read as a PDF' };
  // A stream whose dictionary holds a string over 1 MiB, or whose header is
  // followed by over 1 MiB of white space, would be hidden from the scan.
  await assert.rejects(refuse(handMade(`<< /Pad (${' '.repeat(2 ** 20)}) /Filter /FlateDecode /Length ${data.length} >>`, data)), unreadable);
  await assert.rejects(refuse(handMade(`${' '.repeat(2 ** 20)}<< /Filter /FlateDecode /Length ${data.length} >>`, data)), unreadable);
  await assert.rejects(refuse(Buffer.from(`%PDF-1.4\ntrailer${' '.repeat(2 ** 20)}<< /Root 1 0 R >>\n%%EOF\n`, 'latin1')), unreadable);
  // Just under the window, it is read.
  const under = zlib.deflateSync(Buffer.alloc(SMALL / 2, 0x20));
  await refuse(handMade(`<< /Pad (${' '.repeat(2 ** 20 - 200)}) /Filter /FlateDecode /Length ${under.length} >>`, under));
  // A /Filter whose object runs past the window cannot be followed, so it is
  // tried as each filter, and the data here are run-length.
  const runs = Buffer.concat([Buffer.alloc(2 * 1024).map((_, i) => (i % 2 ? 0x20 : 129)), Buffer.from([128])]);
  await assert.rejects(refuse(handMade(`<< /Filter 2 0 R /Length ${runs.length} >>`, runs, `2 0 obj\n[/FlateDecode (${' '.repeat(2 ** 20)})]\nendobj\n`)), { code: 'too-large', object: 1 });
});

test('H5: a glued header is followed under its longer reading and its shorter one, so a chain whose parameters it names is read, not refused', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const small = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(1024, 0x20)));
  for (const [number, header] of [[75, 'x75'], [5, 'x75'], [99, 'x99'], [9, 'x99'], [1234567890, 'x1234567890']]) {
    await refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [${number} 0 R null] /Length ${small.length} >>`, small, `${header} 0 obj\n<< >>\nendobj\n`));
  }
  // Another generation of the number, which cannot be parsed, is not taken.
  await refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [6 0 R null] /Length ${small.length} >>`, small, '6 0 obj\n<< >>\nendobj\n6 1 obj\n)\nendobj\n'));
});

test('H1: the definitions of the numbers most lately followed are kept, so references that many streams share are each read once', async () => {
  // Streams whose /Length names object 2 or object 3 in turn, each an unclosed
  // string that runs past the window. Reading each again for every stream
  // would pass what the scan's parses may read, and refuse the file.
  const streams = Array.from({ length: 40 }, (_, i) => `${10 + i} 0 obj<</Length ${2 + (i % 2)} 0 R>>stream\nq Q\nendstream\nendobj\n`).join('');
  const bytes = Buffer.from(`%PDF-1.4\n${streams}2 0 obj(\n3 0 obj(${' '.repeat(2 ** 20)}\n%%EOF\n`, 'latin1');
  await cap.refuseStreamsOverCap(bytes, 'shared.pdf');
});

test('H5: each filter of a chain takes its own entry of /DecodeParms', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Three layers, the predictor on the second only.
  const data = zlib.deflateSync(zlib.deflateSync(upRows(zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20)))));
  await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode /FlateDecode] /DecodeParms [null ${UP} null] /Length ${data.length} >>`, data)), { code: 'too-large', object: 1 });
});

// The /code-review of 7bd44cb...b4ec856.

test('budget: H3: the scan keeps of each definition only what it reads, so twelve arrays of 1 MiB named by /Length are read in a small heap', () => {
  const { spawnSync } = require('node:child_process');
  // Each array of just under 1 MiB parses to some 30 MB of objects.
  const child = `
    const cap = require(${JSON.stringify(require.resolve('../../engine/check/decode-cap'))});
    const array = '[' + '0 '.repeat((2 ** 20 - 100) / 2) + ']';
    const parts = ['%PDF-1.4\\n'];
    for (let i = 0; i < 12; i++) parts.push(\`\${1000 + i} 0 obj\\n\${array}\\nendobj\\n\${2000 + i} 0 obj\\n<< /Length \${1000 + i} 0 R >>\\nstream\\nq Q\\nendstream\\nendobj\\n\`);
    cap.refuseStreamsOverCap(Buffer.from(parts.join('') + '%%EOF\\n', 'latin1'), 'arrays.pdf').then(() => 'read', (e) => e.message).then((r) => console.log(r));
  `;
  const r = spawnSync(process.execPath, ['--max-old-space-size=128', '-e', child], { encoding: 'utf8', timeout: 300000 });
  assert.equal(r.status, 0, (r.stderr || '').slice(-400));
  assert.equal(r.stdout.trim(), 'read');
});

test('H1: a /Filter or /DecodeParms by reference is read when many objects have numbers that end in its digits, as a real file has them', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = zlib.deflateSync(Buffer.alloc(1024, 0x20));
  // Objects 12, 22 and so on: dictionaries, numbers (as a stream's /Length is
  // kept), streams and arrays.
  const others = Array.from({ length: 40 }, (_, k) => {
    const n = (k + 1) * 10 + 2;
    return [`${n} 0 obj\n<< /Type /Annot /N ${k} >>\nendobj\n`, `${n} 0 obj\n${k * 37}\nendobj\n`, `${n} 0 obj\n<< /Length 3 >>\nstream\nq Q\nendstream\nendobj\n`, `${n} 0 obj\n[${k} 0 0 ${k}]\nendobj\n`][k % 4];
  }).join('');
  for (const [dict, object] of [['/Filter /FlateDecode /DecodeParms 2 0 R', '<< /Predictor 1 >>'], ['/Filter 2 0 R', '/FlateDecode']]) {
    await refuse(Buffer.concat([Buffer.from(`%PDF-1.4\n2 0 obj\n${object}\nendobj\n${others}1 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]));
  }
});

test('H1: a chain of 33 filters named by a reference, longer than any reader needs, is refused as one whose decoded length cannot be worked out, and a chain of 32 is read', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = layered(Buffer.alloc(1024, 0x20), 2);
  await refuse(handMade(`<< /Filter 2 0 R /Length ${data.length} >>`, data, `2 0 obj\n[${'/Fl '.repeat(32)}]\nendobj\n`));
  await assert.rejects(refuse(handMade(`<< /Filter 2 0 R /Length ${data.length} >>`, data, `2 0 obj\n[${'/Fl '.repeat(33)}]\nendobj\n`)), { code: 'unreadable', message: uncounted('a stream (object 1)', 'hand.pdf'), object: 1 });
});

test('H1: a predictor parameter by a reference to a number defined twice is read under each definition', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const behind = zlib.deflateSync(upRows(zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20))));
  for (const [first, second] of [[12, 1], [1, 12]]) {
    await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 7 0 R /Columns 4 >> null] /Length ${behind.length} >>`, behind, twice(7, first, second))), { code: 'too-large', object: 1 }, String(first));
  }
  // The same number as a filter, where it reads as Flate, and as the predictor.
  await assert.rejects(refuse(handMade(`<< /Filter [7 0 R /FlateDecode] /DecodeParms [<< /Predictor 7 0 R /Columns 4 >> null] /Length ${behind.length} >>`, behind, '7 0 obj\n12\nendobj\n')), { code: 'too-large', object: 1 });
});

test('H1: a /Type with more definitions than the scan keeps is taken as an object stream\'s, and as a cross-reference stream\'s', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Objects 9, 19 to 89 and 109 to 909, each a name of its own, are kept
  // first, and object 99, which says /ObjStm or /XRef, is left out.
  const numbers = [9, 19, 29, 39, 49, 59, 69, 79, 89, 109, 209, 309, 409, 509, 609, 709, 809, 909];
  const types = (last) => `${numbers.map((n) => `${n} 0 obj\n/Name${n}\nendobj\n`).join('')}99 0 obj\n${last}\nendobj\n`;
  const streams = [1, 2].map((i) => {
    const body = zlib.deflateSync(Buffer.from(`${100 + i} 0 (${' '.repeat(SMALL / 2 + 100)})`, 'latin1'));
    return Buffer.concat([Buffer.from(`${i} 0 obj\n<< /Type 9 0 R /N 1 /First 6 /Filter /FlateDecode /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
  });
  await assert.rejects(refuse(Buffer.concat([Buffer.from('%PDF-1.7\n'), ...streams, Buffer.from(`${types('/ObjStm')}%%EOF\n`, 'latin1')])), { code: 'too-large', message: /between them/ });
  await assert.rejects(refuse(handMade('<< /Type 9 0 R /Encrypt 3 0 R /Length 4 >>', Buffer.from('q Q\n'), types('/XRef'))), { code: 'unreadable', encrypted: true });
});

// The third re-check of 5d0cf87 (J1 to J5), build issue 23.

// A PDF of the objects given, numbered from 1, with a cross-reference table that
// states where each starts. Each object is its text, or [dictionary, data, line]
// for a stream whose keyword is followed by line.
function pdfOfObjects(objects) {
  const parts = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets = [];
  let at = parts[0].length;
  const add = (b) => {
    parts.push(b);
    at += b.length;
  };
  objects.forEach((o, i) => {
    offsets.push(at);
    if (typeof o === 'string') return add(Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1'));
    const [dict, data, line = '\n'] = o;
    add(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${dict}\nstream${line}`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1')]));
  });
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  add(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}

// The review's file for J1: a one-page PDF whose font's ToUnicode stream, object
// 7, is `size` spaces deflated, with no /Length, and whose keyword is followed by
// line.
function toUnicodeAfter(line, size) {
  const text = 'BT /F1 12 Tf 72 700 Td (SYNTHETIC TEST DOCUMENT) Tj ET';
  return pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 7 0 R >>',
    [`<< /Length ${text.length} >>`, Buffer.from(text, 'latin1')],
    '<< /S (x) >>',
    ['<< /Filter /FlateDecode >>', zlib.deflateSync(Buffer.alloc(size, 0x20)), line],
  ]);
}

test('J1: a stream keyword followed by "endstream" on the same line is counted from where pdf.js starts its data, and refused in each path', async (t) => {
  smallCap(t);
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  for (const line of ['\n', ' endstream\n', ' endstream\r\n', 'endstream \r', ' endstream endstream\n']) {
    await assert.rejects(refuse(toUnicodeAfter(line, 2 ** 20)), { code: 'too-large', object: 7 }, JSON.stringify(line));
  }
  // A /Length shorter than the data, as a reader that finds no "endstream"
  // after it searches for one.
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  await assert.rejects(refuse(pdfOfObjects([[`<< /Filter /FlateDecode /Length 3 >>`, data, ' endstream\n']])), { code: 'too-large', object: 1 });
  const file = path.join(h.tempDir(t), 'bomb.pdf');
  fs.writeFileSync(file, toUnicodeAfter(' endstream\n', 2 ** 20));
  await refusedIn(t, file, OVER_SMALL);
  // Under the cap, the same file is read.
  const under = path.join(h.tempDir(t), 'under.pdf');
  fs.writeFileSync(under, toUnicodeAfter(' endstream\n', SMALL / 2));
  for (const read of Object.values(PATHS)) await read(t, under);
});

// The review's file for J2: a one-page PDF saved with object streams, whose
// font's ToUnicode stream is `size` spaces deflated, its /Filter a reference to
// a name that pdf-lib keeps in an object stream, and that number defined again
// as `decoy` after the end of the file, where the scan finds it and a reader
// that follows the cross-reference stream does not.
async function filterInObjectStream(dir, name, size, decoy) {
  const { StandardFonts } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([595.28, 841.89]).drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12, font });
  const filter = pdf.context.register(PDFName.of('FlateDecode'));
  const ref = stream(pdf, zlib.deflateSync(Buffer.alloc(size, 0x20)), { Filter: filter });
  await pdf.flush();
  pdf.context.lookup(font.ref).set(PDFName.of('ToUnicode'), ref);
  const bytes = Buffer.from(await pdf.save({ useObjectStreams: true }));
  const header = new RegExp(`(^|\\D)${filter.objectNumber} 0 obj`);
  assert.ok(!header.test(bytes.toString('latin1')));
  const file = path.join(dir, name);
  fs.writeFileSync(file, decoy ? Buffer.concat([bytes, Buffer.from(`\n${filter.objectNumber} 0 obj\n/${decoy}\nendobj\n`, 'latin1')]) : bytes);
  return file;
}

test("J2: the review's file, a ToUnicode stream whose /Filter is kept in an object stream and defined again after the end of the file, is refused in each path", async (t) => {
  smallCap(t);
  for (const decoy of [null, 'DCTDecode', 'ASCIIHexDecode']) {
    await refusedIn(t, await filterInObjectStream(h.tempDir(t), 'bomb.pdf', 2 ** 20, decoy), OVER_SMALL);
  }
  for (const read of Object.values(PATHS)) await read(t, await filterInObjectStream(h.tempDir(t), 'under.pdf', SMALL / 2, 'DCTDecode'));
});

test('J2: in a file that holds an object stream or a cross-reference stream, every reference is also read as one the scan cannot follow, whatever definitions it finds', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const too = { code: 'too-large', object: 1 };
  // An object stream and a cross-reference stream, with their /Type and
  // without, found by the key no reader reads one without, /First or /W, and a
  // /Type the scan must follow.
  const markers = [
    '<< /Type /ObjStm /N 0 /First 0 /Length 0 >>',
    '<< /Type /XRef /Size 9 /W [1 1 1] /Length 0 >>',
    '<< /N 0 /First 0 /Length 0 >>',
    '<< /Size 9 /W [1 1 1] /Length 0 >>',
    '<< /Type 9 0 R /Length 0 >>',
  ].map((dict) => `8 0 obj\n${dict}\nstream\n\nendstream\nendobj\n`);
  // Each shape is read as its one definition says with no object stream, and
  // refused with each marker.
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  const small = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(1024, 0x20)));
  // The data hold "endstream" at their start, so only a /Length past it takes them whole.
  const stored = zlib.deflateSync(Buffer.concat([Buffer.from('endstream '), Buffer.alloc(2 * SMALL, 0x20)]), { level: 0 });
  // A chain whose parameters cannot be followed is refused as one whose decoded
  // length cannot be worked out (F2 of review-34).
  const lost = { code: 'unreadable', message: uncounted('a stream (object 1)', 'hand.pdf'), object: 1 };
  const shapes = [
    // A /Filter whose one definition the scan finds is an image's.
    [`<< /Filter 7 0 R /Length ${data.length} >>`, data, '7 0 obj\n/DCTDecode\nendobj\n', too],
    // A chain's parameters, given.
    [`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [7 0 R null] /Length ${small.length} >>`, small, '7 0 obj\n<< >>\nendobj\n', lost],
    // A /Length, found and short, and one not found.
    ['<< /Filter /FlateDecode /Length 7 0 R >>', stored, '7 0 obj\n3\nendobj\n', too],
    ['<< /Filter /FlateDecode /Length 7 0 R >>', stored, '', too],
  ];
  for (const [dict, bytes, after, refused] of shapes) {
    await refuse(handMade(dict, bytes, after));
    for (const marker of markers) await assert.rejects(refuse(handMade(dict, bytes, `${after}${marker}`)), refused, `${dict} ${marker}`);
  }
  // Another stream's /First or /W in a string is no marker.
  await refuse(handMade(shapes[0][0], data, `${shapes[0][2]}8 0 obj\n<< /Note (/W [1 1 1] /First 0) /Length 0 >>\nstream\n\nendstream\nendobj\n`));
});

// The encrypted letter of encryptedFile with its cross-reference table and
// trailer given as a cross-reference stream instead, its /Type as `type`.
function withXRefStream(file, type) {
  const bytes = fs.readFileSync(file);
  const text = bytes.toString('latin1');
  const at = text.lastIndexOf('\nxref\n') + 1;
  const rows = [...text.slice(at).matchAll(/^(\d{10}) \d{5} ([nf])/gm)].map(([, o, kind]) => {
    const row = Buffer.alloc(7);
    row[0] = kind === 'n' ? 1 : 0;
    row.writeUInt32BE(Number(o), 1);
    if (kind === 'f') row.writeUInt16BE(65535, 5);
    return row;
  });
  const n = rows.length;
  rows.push(Buffer.from([1, ...[24, 16, 8, 0].map((s) => (at >>> s) & 255), 0, 0]));
  const data = Buffer.concat(rows);
  const trailer = /trailer\s*<<([\s\S]*)>>/.exec(text.slice(at))[1].replace(/\/Size \d+/, `/Size ${n + 1}`);
  const head = `${n} 0 obj\n<< ${type ? `/Type /${type} ` : ''}/W [1 4 2] ${trailer} /Length ${data.length} >>\nstream\n`;
  fs.writeFileSync(file, Buffer.concat([bytes.subarray(0, at), Buffer.from(head, 'latin1'), data, Buffer.from(`\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`, 'latin1')]));
  return file;
}

test('K1: an encrypted PDF whose cross-reference stream has no /Type, which pdf.js reads by its /W, is refused as password-protected before pdf.js opens it', async (t) => {
  const opened = watchOpen(t);
  for (const type of ['XRef', null]) {
    const file = withXRefStream(encryptedFile(h.tempDir(t), 'open.pdf', ''), type);
    // pdf.js reads it as encrypted, and opens it with the empty password.
    const reader = require('../../engine/check/pdf');
    const doc = await reader.openPdf({ data: new Uint8Array(fs.readFileSync(file)) });
    assert.equal(doc.numPages, 2);
    await reader.closePdf(doc);
    opened.length = 0;
    for (const [where, read] of Object.entries(PATHS).filter(([w]) => w !== 'check')) {
      await assert.rejects(read(t, file), { name: 'Refusal', code: 'unreadable', message: 'open.pdf is password-protected', file }, `${where} ${type}`);
    }
    assert.equal(opened.length, 0);
  }
});

// J5: the six mutants of the third re-check that no test caught.

test('J5 (Y01): the first line end after a stream keyword is found however many blocks of white space come before it', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = zlib.deflateSync(Buffer.alloc(2 * SMALL, 0x20));
  // 256 spaces always put the line end in the block after the keyword's.
  for (const spaces of [0, 1, 255, 256, 300, 511, 512, 600, 5000]) {
    const bytes = Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream${' '.repeat(spaces)}\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
    await assert.rejects(refuse(bytes), { code: 'too-large', object: 1 }, String(spaces));
  }
});

test('J5 (Y04): the parses may read at most four times the file between them, plus 1 MiB', async () => {
  // n objects that each start an unclosed string, in a file of some 600 KB, so
  // the parse from each runs to the end of the file: the parses read about
  // (n + 1) / 2 times the file, against 4 times it plus 1 MiB, some 5.75 times.
  const overlapping = (n) => Buffer.from(`%PDF-1.4\n${`1 0 obj<</A(${'x'.repeat(600000 / n - 12)}`.repeat(n)}`, 'latin1');
  await cap.refuseStreamsOverCap(overlapping(8), 'eight.pdf');
  await assert.rejects(cap.refuseStreamsOverCap(overlapping(16), 'sixteen.pdf'), { code: 'unreadable', message: 'sixteen.pdf cannot be read as a PDF' });
});

test('J5 (Y06): a /Type whose number has more than 17 definitions, the reading that cannot be followed among them, counts as a cross-reference stream for /Encrypt, and one with 17 does not', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // A /Type by reference reads each number also as one that cannot be
  // followed (J2), so k names give k + 1 definitions.
  const types = (k) => Array.from({ length: k }, (_, i) => `9 0 obj\n/Name${i}\nendobj\n`).join('');
  await refuse(handMade('<< /Type 9 0 R /Encrypt 3 0 R /Length 4 >>', Buffer.from('q Q\n'), types(16)));
  await assert.rejects(refuse(handMade('<< /Type 9 0 R /Encrypt 3 0 R /Length 4 >>', Buffer.from('q Q\n'), types(17))), { code: 'unreadable', encrypted: true });
});

test('J5 (Y09): a stream is read under 16 readings of its references, and one with 17, none past the cap, is refused as one whose decoded length cannot be worked out', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const data = zlib.deflateSync(Buffer.alloc(1024, 0x20));
  // Object 7 defined k ways, each a filter no reader here decodes.
  const filters = (k) => Array.from({ length: k }, (_, i) => `7 0 obj\n/Synthetic${i}Decode\nendobj\n`).join('');
  await refuse(handMade(`<< /Filter 7 0 R /Length ${data.length} >>`, data, filters(16)));
  await assert.rejects(refuse(handMade(`<< /Filter 7 0 R /Length ${data.length} >>`, data, filters(17))), { code: 'unreadable', message: uncounted('a stream (object 1)', 'hand.pdf'), object: 1 });
});

test('J5 (Y12): a predictor number given by a reference inside a definition is followed', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // The inner layer is behind a PNG predictor, named by object 8 inside the
  // parameters object 7 defines.
  const behind = zlib.deflateSync(upRows(zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20))));
  const after = '7 0 obj\n<< /Predictor 8 0 R /Columns 4 >>\nendobj\n8 0 obj\n12\nendobj\n';
  await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [7 0 R null] /Length ${behind.length} >>`, behind, after)), { code: 'too-large', object: 1 });
});

// How many times the scan has counted a Flate layer since this was called, as
// flate-count.js counts it (build issue 34).
function countInflates(t) {
  const flateCount = require('../../engine/check/flate-count');
  const was = flateCount.flateCount;
  let n = 0;
  flateCount.flateCount = (...args) => {
    n += 1;
    return was(...args);
  };
  t.after(() => {
    flateCount.flateCount = was;
  });
  return () => n;
}

// Object 7 defined 16 ways, as `dict(k)` for k from 1 to 16.
const sixteen = (dict) => Array.from({ length: 16 }, (_, k) => `7 0 obj\n${dict(k + 1)}\nendobj\n`).join('');

test('J3: readings of a stream that differ only in parameters share one inflate, and a stream with 17 definitions of its parameters, none past the cap, is refused as one whose decoded length cannot be worked out', async (t) => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Bytes long enough that the skip rule for a short Flate stream (1,032 bytes
  // for each byte and 65,535 more) leaves them to be inflated.
  const data = zlib.deflateSync(Buffer.from(Array.from({ length: SMALL / 2 }, (_, i) => (i * 7919) % 251)));
  assert.ok(data.length * 1032 + 0xffff > SMALL);
  const inflates = countInflates(t);
  await refuse(handMade(`<< /Filter /FlateDecode /DecodeParms 7 0 R /Length ${data.length} >>`, data, sixteen((k) => `<< /Predictor ${k} /Columns 4 >>`)));
  assert.equal(inflates(), 1);
  // The 17th definition is past what the scan reads, and none of the 16 it
  // reads is past the cap, so the stream is refused as one whose decoded length
  // cannot be worked out (build issue 54).
  await assert.rejects(refuse(handMade(`<< /Filter /FlateDecode /DecodeParms 7 0 R /Length ${data.length} >>`, data, `${sixteen((k) => `<< /Predictor ${k} /Columns 4 >>`)}7 0 obj\n<< /Predictor 17 >>\nendobj\n`)), { code: 'unreadable', message: uncounted('a stream (object 1)', 'hand.pdf'), object: 1 });
});

test('J3: the scan stops at the first reading of a stream past the cap', async (t) => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Two layers, the inner one behind a PNG predictor that each definition of
  // object 7 undoes the same way, so each reading is past the cap.
  const behind = zlib.deflateSync(upRows(zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20))));
  const inflates = countInflates(t);
  await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [7 0 R null] /Length ${behind.length} >>`, behind, sixteen((k) => `<< /Predictor 12 /Columns 4 /EarlyChange ${k} >>`))), { code: 'too-large', object: 1 });
  // The outer layer once, and the inner one for the first reading only.
  assert.equal(inflates(), 2);
});

test('J3: a reading that holds the first layer for a second one inflates it again after a reading that did not hold it', async (t) => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Object 7 is a lone Flate filter, then a chain of two. The outer layer is
  // stored, so it is long enough to be inflated on its own under the skip rule.
  const data = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20)), { level: 0 });
  assert.ok(data.length * 1032 + 0xffff > SMALL);
  const inflates = countInflates(t);
  await assert.rejects(refuse(handMade(`<< /Filter 7 0 R /Length ${data.length} >>`, data, '7 0 obj\n/FlateDecode\nendobj\n7 0 obj\n[/FlateDecode /FlateDecode]\nendobj\n')), { code: 'too-large', object: 1 });
  // The outer layer not held, then held, and the inner one.
  assert.equal(inflates(), 3);
});

test('J3: the scan stops at the first run of data past the cap, and does not inflate the other', async (t) => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Data with no line end straight after the keyword, where pdf-lib starts,
  // and other data after the line end, where pdf.js starts.
  let bomb = null;
  for (let n = 2 * SMALL; !bomb; n++) {
    const b = zlib.deflateSync(Buffer.alloc(n, 0x20));
    if (!b.some((c) => c === 10 || c === 13)) bomb = b;
  }
  const other = zlib.deflateSync(Buffer.from(Array.from({ length: 2000 }, (_, i) => (i * 7919) % 251)));
  const inflates = countInflates(t);
  const bytes = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream', 'latin1'), bomb, Buffer.from('\n'), other, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
  await assert.rejects(refuse(bytes), { code: 'too-large', object: 1 });
  assert.equal(inflates(), 1);
});

// What a child process with a heap of 48 MB prints of the scan of the review's
// file for J4: each of 4,000 streams' /Filter its own number, defined 16 ways
// as an array of 31 names, few of them distinct. It prints "read", or the
// words of the refusal. `first` is a statement the child runs before the
// scan, with the module as cap.
function scanOfJ4(first) {
  const { spawnSync } = require('node:child_process');
  const child = `
    const cap = require(${JSON.stringify(require.resolve('../../engine/check/decode-cap'))});
    ${first}
    const out = ['%PDF-1.4\\n'];
    for (let i = 0; i < 4000; i++) out.push(\`\${i + 1} 0 obj\\n<< /Filter \${500000 + i} 0 R /Length 2 >>\\nstream\\nxx\\nendstream\\nendobj\\n\`);
    for (let i = 0; i < 4000; i++) {
      for (let d = 0; d < 16; d++) {
        const names = Array.from({ length: 31 }, (_, j) => (j < 8 ? '/N' + (((i * 16 + d) >> (3 * j)) & 7) : '/Z'));
        out.push(\`\${500000 + i} 0 obj\\n[\${names.join(' ')}]\\nendobj\\n\`);
      }
    }
    cap.refuseStreamsOverCap(Buffer.from(out.join(''), 'latin1'), 'memo.pdf').then(() => 'read', (e) => e.message).then((r) => console.log(r));
  `;
  const r = spawnSync(process.execPath, ['--max-old-space-size=48', '-e', child], { encoding: 'utf8', timeout: 300000 });
  assert.equal(r.status, 0, (r.stderr || '').slice(-400));
  return r.stdout.trim();
}

// The layer floors of the file's 1,984,000 layers pass the budget of steps
// (build issue 136), so the child stands the budget in at no limit, to read the file
// whole and pin the heap.
test('budget: J4: the definitions the scan keeps are bounded, so a file of 64,000 definitions, 16 of each of 4,000 numbers, is read in a heap of 48 MB, with the budget of steps stood in at no limit', () => {
  assert.equal(scanOfJ4('cap.limits.stepsMost = Infinity;'), 'read');
});

test('budget: J4: the same file of 64,000 definitions is refused as too much work at the budget of steps as it ships, in a heap of 48 MB, since the floors of its layers pass the budget (build issue 136)', () => {
  assert.equal(scanOfJ4(''), tooMuchWork('memo.pdf', cap.limits.stepsMost));
});

test('budget: J4: the memo counts each entry of a dictionary inside an array, so a file of 9,600 such definitions, 16 of each of 600 numbers, is read in a heap of 48 MB', (t) => {
  const { spawnSync } = require('node:child_process');
  // Each stream's /DecodeParms its own number, defined 16 ways as an array of
  // 33 dictionaries of the five predictor keys, all different. The file is
  // written here, so the child holds it outside its heap.
  const file = path.join(h.tempDir(t), 'memo.pdf');
  const out = ['%PDF-1.4\n'];
  for (let i = 0; i < 600; i++) out.push(`${i + 1} 0 obj\n<< /Filter /FlateDecode /DecodeParms ${500000 + i} 0 R /Length 2 >>\nstream\nxx\nendstream\nendobj\n`);
  for (let i = 0; i < 600; i++) {
    for (let d = 0; d < 16; d++) {
      const v = i * 16 + d;
      const dicts = Array.from({ length: 33 }, (_, j) => `<</Predictor ${v}/Colors ${j}/BitsPerComponent ${v + j}/Columns ${j * 7}/EarlyChange ${v * 3 + j}>>`);
      out.push(`${500000 + i} 0 obj\n[${dicts.join(' ')} /D${v}]\nendobj\n`);
    }
  }
  fs.writeFileSync(file, out.join(''));
  const child = `
    const cap = require(${JSON.stringify(require.resolve('../../engine/check/decode-cap'))});
    cap.refuseStreamsOverCap(require('node:fs').readFileSync(${JSON.stringify(file)}), 'memo.pdf').then(() => 'read', (e) => e.message).then((r) => console.log(r));
  `;
  const r = spawnSync(process.execPath, ['--max-old-space-size=48', '-e', child], { encoding: 'utf8', timeout: 300000 });
  assert.equal(r.status, 0, (r.stderr || '').slice(-400));
  assert.equal(r.stdout.trim(), 'read');
});

test('J4: a file with more than 2,097,152 headers is refused as one that cannot be read', async (t) => {
  assert.equal(cap.limits.mostHeaders, 2 ** 21);
  const unreadable = { name: 'Refusal', code: 'unreadable', message: 'many.pdf cannot be read as a PDF' };
  await assert.rejects(cap.refuseStreamsOverCap(Buffer.from(`%PDF-1.4\n${'obj'.repeat(2 ** 21 + 1)}`, 'latin1'), 'many.pdf'), unreadable);
  // At a small limit, a file at it is read. "endobj" holds a header too.
  const was = cap.limits.mostHeaders;
  cap.limits.mostHeaders = 100;
  t.after(() => {
    cap.limits.mostHeaders = was;
  });
  const objects = (n) => Buffer.from(`%PDF-1.4\n${Array.from({ length: n }, (_, i) => `${i + 1} 0 obj\n(x)\nendobj\n`).join('')}%%EOF\n`, 'latin1');
  await cap.refuseStreamsOverCap(objects(50), 'many.pdf');
  await assert.rejects(cap.refuseStreamsOverCap(Buffer.concat([objects(50), Buffer.from('obj')]), 'many.pdf'), unreadable);
});

// The review's file for R1 of the gate of build issue 23: a cross-reference stream's /W
// when marker is set, then n streams of `filter`, each with /Length 9 0 R and
// the data `run`, by default 10,320 bytes of RunLength literal runs with no
// end-of-data byte, so 100 of them make about 1 MB. entry is each stream's
// /Filter, by default `filter` alone.
const literalRuns = Buffer.concat(Array.from({ length: 80 }, () => Buffer.concat([Buffer.from([127]), Buffer.alloc(128, 0x41)])));
const pastEndstream = (n, { marker = true, filter = 'RunLengthDecode', entry = `/${filter}`, run = literalRuns } = {}) => {
  const parts = [Buffer.from(`%PDF-1.7\n9 0 obj\n${run.length}\nendobj\n`, 'latin1')];
  if (marker) parts.push(Buffer.from('8 0 obj\n<< /W [1 1 1] /Size 0 /Length 0 >>\nstream\n\nendstream\nendobj\n', 'latin1'));
  for (let k = 0; k < n; k++) parts.push(Buffer.from(`${100 + k} 0 obj\n<< /Filter ${entry} /Length 9 0 R >>\nstream\n`, 'latin1'), run, Buffer.from('\nendstream\nendobj\n', 'latin1'));
  parts.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'));
  return Buffer.concat(parts);
};

// Bytes no encoder can shrink, from a seeded xorshift, so each keeps them as
// they are: each function this gives starts at the same seed.
const seededNoise = () => {
  let seed = 2463534242;
  return (n) =>
    Buffer.from(
      Array.from({ length: n }, () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return seed & 0xff;
      }),
    );
};
// The Brotli options that keep such bytes as they are.
const STORED_BROTLI = { params: { [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_GENERIC, [zlib.constants.BROTLI_PARAM_QUALITY]: 0 } };

// The least of three scans of bytes at the full cap, in ms, and what each gave.
const pastTime = async (bytes) => {
  let least = Infinity;
  let result;
  for (let i = 0; i < 3; i++) {
    const start = process.hrtime.bigint();
    result = await cap.refuseStreamsOverCap(bytes, 'past.pdf').then(() => 'read', (e) => e);
    least = Math.min(least, Number(process.hrtime.bigint() - start) / 1e6);
  }
  return { ms: least, result };
};

test('budget: R1: in a file with a cross-reference stream, the decoders read at most 4 times its length and 1 MiB more past the streams\' "endstream" between them, so the review\'s files of 2, 4 and 8 MB are refused as unreadable and that of 32 MB as too much work, in time that grows with the file', async () => {
  const ms = {};
  for (const [mb, n] of [[2, 200], [4, 400], [8, 800], [32, 3200]]) {
    const got = await pastTime(pastEndstream(n));
    ms[mb] = got.ms;
    // The budget of steps stops the 32 MB file before the readPast bound does,
    // since RunLength is charged STEPS_A_BYTE.runLength steps a byte read
    // (build issue 55), and reading to the bound takes more than the 2 ** 30 steps.
    if (mb === 32) {
      assert.equal(got.result.code, 'too-large', `${mb} MB: ${got.result}`);
      assert.equal(got.result.message, tooMuchWork('past.pdf', cap.limits.stepsMost));
      continue;
    }
    assert.equal(got.result.code, 'unreadable', `${mb} MB: ${got.result}`);
    assert.equal(got.result.message, 'past.pdf cannot be read as a PDF');
  }
  // A scan that grows with the file takes about 4 times as long for 8 MB as for
  // 2 MB, and one that grows with its square 16 times.
  assert.ok(ms[8] < 8 * ms[2], `8 MB took ${ms[8].toFixed(0)} ms and 2 MB ${ms[2].toFixed(0)} ms, ${(ms[8] / ms[2]).toFixed(1)} times, against a limit of 8 times`);
  // With no cross-reference stream, each stream ends at its "endstream", and
  // the 32 MB file is read.
  const plain = await pastTime(pastEndstream(3200, { marker: false }));
  assert.equal(plain.result, 'read');
  assert.ok(ms[32] < 8 * plain.ms, `32 MB took ${ms[32].toFixed(0)} ms to refuse and ${plain.ms.toFixed(0)} ms to read with no marker, against a limit of 8 times`);
});

test('R1: a stream that ends with its end-of-data marker is charged nothing past its "endstream", whatever its filter, and nor is a file pdf-lib saves with object streams', async (t) => {
  const was = cap.limits.readPast;
  cap.limits.readPast = { times: 0, more: 0 };
  t.after(() => {
    cap.limits.readPast = was;
  });
  // LZW codes of 9 bits, first bit first: clear, "ABC", end of data.
  const lzw = Buffer.from(
    [256, 65, 66, 67, 257]
      .map((c) => c.toString(2).padStart(9, '0'))
      .join('')
      .padEnd(48, '0')
      .match(/.{8}/g)
      .map((b) => parseInt(b, 2)),
  );
  const ended = {
    RunLengthDecode: Buffer.concat([literalRuns, Buffer.from([128])]),
    ASCIIHexDecode: Buffer.from(`${'41'.repeat(5000)}>`),
    ASCII85Decode: Buffer.from(`${'9jqo^'.repeat(2000)}~>`),
    LZWDecode: lzw,
    FlateDecode: zlib.deflateSync(Buffer.alloc(10000, 0x41)),
  };
  for (const [filter, run] of Object.entries(ended)) await cap.refuseStreamsOverCap(pastEndstream(50, { filter, run }), 'past.pdf');
  await assert.rejects(cap.refuseStreamsOverCap(pastEndstream(50), 'past.pdf'), { code: 'unreadable' });
  await cap.refuseStreamsOverCap(fs.readFileSync(await objectStreamFile(h.tempDir(t), 'saved.pdf', 1000)), 'saved.pdf');
});

test('R2: readings of a stream whose first layer gives the same bytes share the inflate of its second layer, so 16 definitions take near the time of one', async (t) => {
  const maxDecoded = 64 * 2 ** 20;
  // Two Flate layers that decode to 48 MiB, under the cap. Each definition of
  // object 9 gives the first layer a /Colors and no predictor, which leaves its
  // bytes as they are.
  const data = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(48 * 2 ** 20), { level: 9 }), { level: 9 });
  const file = (definitions) => handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms 9 0 R /Length ${data.length} >>`, data, Array.from({ length: definitions }, (_, k) => `9 0 obj\n[<< /Colors ${k + 1} >> null]\nendobj\n`).join(''));
  const inflates = countInflates(t);
  await cap.refuseStreamsOverCap(file(16), 'two.pdf', { maxDecoded });
  // The first layer once, held, and the second once.
  assert.equal(inflates(), 2);
  // The least of three runs, in ms.
  const time = async (bytes) => {
    let least = Infinity;
    for (let i = 0; i < 3; i++) {
      const start = process.hrtime.bigint();
      await cap.refuseStreamsOverCap(bytes, 'two.pdf', { maxDecoded });
      least = Math.min(least, Number(process.hrtime.bigint() - start) / 1e6);
    }
    return least;
  };
  const one = await time(file(1));
  const sixteen = await time(file(16));
  assert.ok(sixteen < 3 * one, `16 definitions took ${sixteen.toFixed(0)} ms and one ${one.toFixed(0)} ms, ${(sixteen / one).toFixed(1)} times, against a limit of 3 times`);
});

test('R3: a Brotli stream is counted as pdf.js decodes it, alone, in a chain and as the filter a lost reference may name, so the review\'s file of a few hundred bytes that decodes to 78 MB is refused at a cap of 1 MiB', async () => {
  const fast = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } };
  const bomb = zlib.brotliCompressSync(Buffer.alloc(78e6, 0x20), fast);
  assert.ok(bomb.length < 1000);
  const refuse = (bytes, maxDecoded = 2 ** 20) => cap.refuseStreamsOverCap(bytes, 'brotli.pdf', { maxDecoded });
  await assert.rejects(refuse(handMade(`<< /Length ${bomb.length} /Filter /BrotliDecode >>`, bomb)), { code: 'too-large', object: 1 });
  // A stream under the cap is read.
  const under = zlib.brotliCompressSync(Buffer.alloc(2 ** 19, 0x20), fast);
  await refuse(handMade(`<< /Length ${under.length} /Filter /BrotliDecode >>`, under));
  // Behind a Flate layer, and in front of one.
  const behind = zlib.deflateSync(bomb);
  await assert.rejects(refuse(handMade(`<< /Length ${behind.length} /Filter [/FlateDecode /BrotliDecode] >>`, behind)), { code: 'too-large', object: 1 });
  const before = zlib.brotliCompressSync(zlib.deflateSync(Buffer.alloc(4 * 2 ** 20, 0x20)), fast);
  await assert.rejects(refuse(handMade(`<< /Length ${before.length} /Filter [/BrotliDecode /FlateDecode] >>`, before)), { code: 'too-large', object: 1 });
  // A lone filter by a reference the scan cannot follow is tried as Brotli too.
  await assert.rejects(refuse(handMade(`<< /Length ${bomb.length} /Filter 7 0 R >>`, bomb)), { code: 'too-large', object: 1 });
});

test('R3: a /Crypt filter in a file with no /Encrypt passes its data on as pdf.js does, so a Flate layer after it is counted', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'crypt.pdf', { maxDecoded: SMALL });
  const bomb = zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20));
  await assert.rejects(refuse(handMade(`<< /Length ${bomb.length} /Filter [/Crypt /FlateDecode] /DecodeParms [<< /Name /Identity >> null] >>`, bomb)), { code: 'too-large', object: 1 });
  const small = zlib.deflateSync(Buffer.alloc(SMALL / 2, 0x20));
  await refuse(handMade(`<< /Length ${small.length} /Filter [/Crypt /FlateDecode] >>`, small));
});

test('R1: what a first layer reads past the "endstream" in its own data is charged, Flate, Brotli or ASCIIHex with no ">", also behind a /Crypt or a name pdf.js does not support, and no layer after one that decodes is charged', async (t) => {
  const was = cap.limits.readPast;
  cap.limits.readPast = { times: 0, more: 0 };
  t.after(() => {
    cap.limits.readPast = was;
  });
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'own.pdf', { maxDecoded: SMALL });
  // Data that holds "endstream" as it is, so the first one after the stream's
  // start is inside its data, and the decoder reads on past it.
  const noise = seededNoise();
  const inside = Buffer.concat([noise(15000), Buffer.from('\nendstream\n'), noise(15000)]);
  const flate = zlib.deflateSync(inside, { level: 0 });
  const brotli = zlib.brotliCompressSync(inside, STORED_BROTLI);
  const hex = Buffer.from(`${'41'.repeat(1000)}\nendstream\n${'42'.repeat(1000)}`);
  for (const [filter, data] of [['FlateDecode', flate], ['BrotliDecode', brotli], ['ASCIIHexDecode', hex]]) {
    assert.ok(data.includes('endstream'), filter);
    // A filter that passes its data on leaves the next one the first to read it
    // (B1 and B3 of the review of build issue 23).
    for (const entry of [`/${filter}`, `[/Crypt /${filter}]`, `[/Bogus /Crypt /${filter}]`]) {
      await assert.rejects(refuse(handMade(`<< /Filter ${entry} /Length ${data.length} >>`, data)), { code: 'unreadable' }, entry);
    }
  }
  // RunLength data longer than the Flate data it is held in, read by a second
  // layer, is charged nothing, behind a /Crypt too.
  const inner = zlib.deflateSync(Buffer.concat([literalRuns, Buffer.from([128])]));
  await refuse(handMade(`<< /Filter [/FlateDecode /RunLengthDecode] /Length ${inner.length} >>`, inner));
  await refuse(handMade(`<< /Filter [/Crypt /FlateDecode /Crypt /RunLengthDecode] /Length ${inner.length} >>`, inner));
});

test('R2: a reading that must hold a later layer for a layer after it inflates it again after a reading where it was the last', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'three.pdf', { maxDecoded: SMALL });
  // Object 7 is a chain of two Flate filters, then of three, and only the third
  // layer passes the cap.
  const data = zlib.deflateSync(zlib.deflateSync(zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20))));
  await assert.rejects(refuse(handMade(`<< /Filter 7 0 R /Length ${data.length} >>`, data, '7 0 obj\n[/FlateDecode /FlateDecode]\nendobj\n7 0 obj\n[/FlateDecode /FlateDecode /FlateDecode]\nendobj\n')), { code: 'too-large', object: 1 });
});

test('J3: the scan stops at the first reading past the cap, also where each reading gives a later layer other bytes', async (t) => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // The inner layer is a Flate stream past the cap, in rows of 4 bytes behind a
  // PNG predictor of type 0. Object 7 undoes it with /Columns 4, then 5 to 19,
  // so the first reading gives the inner stream back and each other one other
  // bytes, which still start with its zlib header.
  const inner = zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20));
  const rows = [];
  for (let i = 0; i < inner.length; i += 4) rows.push(Buffer.from([0]), inner.subarray(i, i + 4));
  const data = zlib.deflateSync(Buffer.concat(rows));
  const inflates = countInflates(t);
  await assert.rejects(refuse(handMade(`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms 7 0 R /Length ${data.length} >>`, data, sixteen((k) => `[<< /Predictor 10 /Columns ${k + 3} >> null]`))), { code: 'too-large', object: 1 });
  // The outer layer once, and the inner one for the first reading only.
  assert.equal(inflates(), 2);
});

// The review of e7e5e09 (B1 to B3).

test('budget: B1: the review\'s files of 2, 4 and 8 MB, whose streams put /Crypt or a name pdf.js does not support in front of RunLength, are refused as unreadable, the 8 MB in under 8 times what RunLength alone takes', async () => {
  const plain = await pastTime(pastEndstream(800));
  assert.equal(plain.result.code, 'unreadable');
  for (const entry of ['[/Crypt /RunLengthDecode]', '[/Crypt /Crypt /RunLengthDecode]', '[/Bogus /RunLengthDecode]']) {
    for (const n of [200, 400]) {
      const got = await cap.refuseStreamsOverCap(pastEndstream(n, { entry }), 'past.pdf').then(() => 'read', (e) => e);
      assert.equal(got.code, 'unreadable', `${entry}, ${n / 100} MB: ${got}`);
    }
    const got = await pastTime(pastEndstream(800, { entry }));
    assert.equal(got.result.code, 'unreadable', `${entry}, 8 MB: ${got.result}`);
    assert.ok(got.ms < 8 * plain.ms, `${entry}: 8 MB took ${got.ms.toFixed(0)} ms and RunLength alone ${plain.ms.toFixed(0)} ms, ${(got.ms / plain.ms).toFixed(1)} times, against a limit of 8 times`);
  }
});

test('B3: a filter name pdf.js does not support passes its data on, as pdf.js passes it, so a Flate layer after it is counted, and an image\'s filter, by its full name or its short one, still ends the count', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'bogus.pdf', { maxDecoded: SMALL });
  const bomb = zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20));
  // pdf.js matches a name by its case, so /flatedecode is one it does not support.
  for (const entry of ['[/Bogus /FlateDecode]', '[/Crypt /Bogus /FlateDecode]', '[/flatedecode /Fl]', '[/Bogus /Bogus /ASCIIHexDecode /FlateDecode]']) {
    const data = entry.includes('ASCIIHex') ? Buffer.from(`${bomb.toString('hex')}>`, 'latin1') : bomb;
    await assert.rejects(refuse(handMade(`<< /Filter ${entry} /Length ${data.length} >>`, data)), { code: 'too-large', object: 1 }, entry);
  }
  // pdf.js decodes nothing after an image's filter here, and nothing at all
  // under a lone name it does not support.
  for (const image of ['DCTDecode', 'DCT', 'JPXDecode', 'JPX', 'CCITTFaxDecode', 'CCF', 'JBIG2Decode']) await refuse(handMade(`<< /Filter [/${image} /FlateDecode] /Length ${bomb.length} >>`, bomb));
  await refuse(handMade(`<< /Filter /Bogus /Length ${bomb.length} >>`, bomb));
});

// The review's file for B2: a one-page PDF whose content stream, object 5, is
// `size` spaces and a line of text, deflated, with `dict` naming its filter.
const abbreviated = (dict, size) => {
  const data = zlib.deflateSync(Buffer.concat([Buffer.alloc(size, 0x20), Buffer.from('BT /F1 12 Tf 72 700 Td (SYNTHETIC TEST DOCUMENT) Tj ET', 'latin1')]));
  return pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    [`<< ${dict} /Length ${data.length} >>`, data],
  ]);
};

test('B2: a stream\'s filter is read as pdf.js reads it, /F before /Filter and /DP before /DecodeParms, and as pdf-lib reads it, so the review\'s file of a few KB that decodes to 3 MiB is refused at a cap of 1 MiB, and in each path', async (t) => {
  const refuse = (bytes, maxDecoded = 2 ** 20) => cap.refuseStreamsOverCap(bytes, 'abbrev.pdf', { maxDecoded });
  assert.ok(abbreviated('/F /FlateDecode', 3 * 2 ** 20).length < 5000);
  // pdf.js reads /F where the key is there, whatever /Filter says, and pdf-lib
  // reads /Filter, as it does for an object stream it decodes as it loads.
  for (const dict of ['/F /FlateDecode', '/F /FlateDecode /Filter /DCTDecode', '/F [/FlateDecode]', '/F /Fl /Filter /Bogus', '/F /DCTDecode /Filter /FlateDecode']) {
    await assert.rejects(refuse(abbreviated(dict, 3 * 2 ** 20)), { code: 'too-large', object: 5 }, dict);
  }
  await refuse(abbreviated('/F /FlateDecode', 2 ** 19));
  // Two Flate layers, the inner one in rows of 4 bytes behind a PNG predictor of
  // type 0, which only /Columns 4 undoes. pdf.js takes /DP, and pdf-lib
  // /DecodeParms.
  const inner = zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20));
  const rows = [];
  for (let i = 0; i < inner.length; i += 4) rows.push(Buffer.from([0]), inner.subarray(i, i + 4));
  const data = zlib.deflateSync(Buffer.concat(rows));
  const parms = (columns) => `[<< /Predictor 10 /Columns ${columns} >> null]`;
  const two = (dict) => cap.refuseStreamsOverCap(handMade(`<< ${dict} /Length ${data.length} >>`, data), 'hand.pdf', { maxDecoded: SMALL });
  await two(`/Filter [/FlateDecode /FlateDecode] /DecodeParms ${parms(5)}`);
  for (const dict of [`/Filter [/FlateDecode /FlateDecode] /DP ${parms(4)} /DecodeParms ${parms(5)}`, `/F [/FlateDecode /FlateDecode] /DP ${parms(4)}`, `/Filter [/FlateDecode /FlateDecode] /DP ${parms(5)} /DecodeParms ${parms(4)}`]) {
    await assert.rejects(two(dict), { code: 'too-large', object: 1 }, dict);
  }
  smallCap(t);
  const file = path.join(h.tempDir(t), 'bomb.pdf');
  fs.writeFileSync(file, abbreviated('/F /FlateDecode', 2 ** 20));
  await refusedIn(t, file, OVER_SMALL);
});

test('B2: a stream past the cap under the keys pdf-lib reads is refused as too large, and the keys pdf.js reads are not counted after it', async (t) => {
  const was = cap.limits.readPast;
  cap.limits.readPast = { times: 0, more: 0 };
  t.after(() => {
    cap.limits.readPast = was;
  });
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  // Flate data past the cap, with no ">", then an "endstream" inside the
  // stream's /Length, which ASCIIHex reads past, as it reads to its first ">".
  const bomb = zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20));
  assert.ok(!bomb.includes(0x3e));
  const data = Buffer.concat([bomb, Buffer.from('\nendstream\n', 'latin1'), Buffer.alloc(100, 0x41)]);
  await assert.rejects(refuse(handMade(`<< /Filter /FlateDecode /F /ASCIIHexDecode /Length ${data.length} >>`, data)), { code: 'too-large', object: 1 });
  // Counted alone, the keys pdf.js reads are charged past the budget.
  await assert.rejects(refuse(handMade(`<< /F /ASCIIHexDecode /Length ${data.length} >>`, data)), { code: 'unreadable' });
});

// A one-page PDF whose content streams, objects 5 on, are each `size` spaces
// and a line of text, deflated, with the dictionaries given naming their filters.
const pageOfStreams = (dicts, size) => {
  const data = zlib.deflateSync(Buffer.concat([Buffer.alloc(size, 0x20), Buffer.from(' BT /F1 12 Tf 72 700 Td (SYNTHETIC TEST DOCUMENT) Tj ET ', 'latin1')]));
  return pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents [${dicts.map((_, i) => `${i + 5} 0 R`).join(' ')}] /Resources << /Font << /F1 4 0 R >> >> >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...dicts.map((dict) => [`<< ${dict} /Length ${data.length} >>`, data]),
  ]);
};

// Two content streams on one page, each 0.6 MiB of spaces and a line of text,
// deflated, then put in rows of 4 bytes behind a PNG predictor of type 0, and
// deflated again, with the dictionaries given naming their filters.
const predictedPage = (dict) => {
  const content = Buffer.concat([Buffer.alloc(0.6 * 2 ** 20, 0x20), Buffer.from(' BT ET ', 'latin1')]);
  const inner = zlib.deflateSync(content);
  const rows = [];
  for (let i = 0; i < inner.length; i += 4) rows.push(Buffer.from([0]), inner.subarray(i, i + 4));
  const outer = zlib.deflateSync(Buffer.concat(rows));
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents [4 0 R 5 0 R] >>'];
  return pdfOfObjects([...objects, ...[0, 1].map(() => [`<< ${dict} /Length ${outer.length} >>`, outer])]);
};
const predictedPageCap = async (dict) => overCap(await PDFDocument.load(predictedPage(dict)), { maxDecoded: 2 ** 20 });

test('P1: the page cap counts each content stream under the keys pdf.js reads and those pdf-lib reads, the most of the two, so two /F streams each under the cap are refused together, in the bundle and check paths', async (t) => {
  const page = async (dicts, size = 0.6 * 2 ** 20) => overCap(await PDFDocument.load(pageOfStreams(dicts, size)), { maxDecoded: 2 ** 20 });
  assert.equal(await page(['/Filter /FlateDecode', '/Filter /FlateDecode']), 1);
  // pdf.js decodes a filter by its short name too, which pdf-lib's decoders do not.
  for (const dict of ['/F /FlateDecode', '/F [/FlateDecode]', '/F /Fl /Filter /DCTDecode', '/F /DCTDecode /Filter /FlateDecode', '/Filter /Fl', '/Filter [/Fl]']) assert.equal(await page([dict, dict]), 1, dict);
  // /DP before /DecodeParms: two Flate layers, the outer one's rows behind a PNG
  // predictor, so that only parameters with the rows' width give the inner layer
  // its bytes, and wrong ones give it bytes that decode to nothing.
  const good = '[<< /Predictor 10 /Columns 4 >> null]';
  const bad = '[<< /Predictor 10 /Columns 3 >> null]';
  assert.equal(await predictedPageCap(`/Filter [/FlateDecode /FlateDecode] /DecodeParms ${good}`), 1);
  assert.equal(await predictedPageCap(`/Filter [/FlateDecode /FlateDecode] /DecodeParms ${bad}`), 0);
  assert.equal(await predictedPageCap(`/Filter [/FlateDecode /FlateDecode] /DP ${good} /DecodeParms ${bad}`), 1);
  // A stream read the same under both keys counts once, and so does one whose
  // keys pdf.js reads decode to less, so two of them, 0.9 MiB between them, pass.
  for (const dict of ['/F /FlateDecode /Filter /FlateDecode', '/F /FlateDecode /Filter [/FlateDecode]', '/F /DCTDecode /Filter /FlateDecode']) assert.equal(await page([dict, dict], 0.45 * 2 ** 20), 0, dict);
  smallCap(t);
  const file = path.join(h.tempDir(t), 'twice.pdf');
  fs.writeFileSync(file, pageOfStreams(['/F /FlateDecode', '/F /FlateDecode'], 0.6 * SMALL));
  for (const [where, read] of Object.entries(PATHS).filter(([w]) => w !== 'exhibit set')) {
    await assert.rejects(read(t, file), { code: 'too-large', file, page: 1, message: 'twice.pdf has content on page 1 that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it.' }, where);
  }
});

// Build issue 33: a dictionary the scan must read that pdf-lib's parser cannot parse,
// which pdf.js reads, and objects nested past the scan's bound.

const UNREADABLE_HAND = { name: 'Refusal', code: 'unreadable', message: 'hand.pdf cannot be read as a PDF', file: 'hand.pdf' };

test('R1 and R3 of build issue 33: a stream whose dictionary, or a dictionary its /DecodeParms names, has a key that is not a name or a bare word as a value, is refused as one that cannot be read, and the same stream written well is counted', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: 2 ** 20 });
  // 3 MiB of spaces, deflated to a few KB, past a cap of 1 MiB.
  const data = zlib.deflateSync(Buffer.alloc(3 * 2 ** 20, 0x20));
  // Each holds one fault: a key that is not a name, or a bare word as a value.
  const length = `/Length ${data.length}`;
  for (const dict of [`<< 0 ${length} /Filter /FlateDecode >>`, `<< /Filter /FlateDecode ${length} 0 >>`, `<< /X junk ${length} /Filter /FlateDecode >>`, `<< /Filter /FlateDecode ${length} /X junk >>`]) {
    await assert.rejects(refuse(handMade(dict, data)), UNREADABLE_HAND, dict);
  }
  // Nor can a dictionary a reference names, since every object's dictionary is read.
  await assert.rejects(refuse(handMade(`<< /Filter /FlateDecode /DecodeParms 2 0 R /Length ${data.length} >>`, data, '2 0 obj\n<< 0 /Predictor 1 >>\nendobj\n')), UNREADABLE_HAND);
  // A cross-reference stream's dictionary so written cannot hide its /Encrypt.
  await assert.rejects(refuse(handMade('<< 0 /Type /XRef /Size 3 /W [1 1 1] /Encrypt 2 0 R /Length 4 >>', Buffer.from('q Q\n'))), UNREADABLE_HAND);
  // Written well, the stream is refused as too large, and under the cap it is read.
  await assert.rejects(refuse(handMade(`<< /Length ${data.length} /Filter /FlateDecode >>`, data)), { code: 'too-large', object: 1 });
  const under = zlib.deflateSync(Buffer.alloc(2 ** 19, 0x20));
  await refuse(handMade(`<< /Length ${under.length} /Filter /FlateDecode >>`, under));
});

test('R1 of build issue 33: a page whose content stream has a key that is not a name is refused in each path as one that cannot be read, and pdf.js never opens it', async (t) => {
  smallCap(t);
  const opened = watchOpen(t);
  const file = path.join(h.tempDir(t), 'hidden.pdf');
  fs.writeFileSync(file, pageOfStreams(['0 /Filter /FlateDecode'], 4 * SMALL));
  for (const [where, read] of Object.entries(PATHS)) {
    await assert.rejects(read(t, file), { name: 'Refusal', code: 'unreadable', message: 'hidden.pdf cannot be read as a PDF', file }, where);
  }
  assert.equal(opened.length, 0);
});

test('R3 of build issue 33: a trailer with a key that is not a name, a bare word as a value, an unclosed string, a lower-case # escape in /Encrypt, or cut short at the end of the file cannot hide its /Encrypt, so the file is refused in each path as one that cannot be read, and pdf.js never opens it', async (t) => {
  const dir = h.tempDir(t);
  const opened = watchOpen(t);
  const bytes = fs.readFileSync(encryptedFile(dir, 'open.pdf', '')).toString('latin1');
  const shapes = {
    key: bytes.replace(/trailer\s*<</, 'trailer\n<< 0 '),
    word: bytes.replace(/trailer\s*<</, 'trailer\n<< /X junk '),
    string: `${bytes.slice(0, bytes.lastIndexOf('>>'))} /X (`,
    cut: bytes.slice(0, bytes.lastIndexOf('/ID')),
    // pdf-lib decodes an upper-case escape such as /E#6E but keeps a lower-case one such as /E#6e as written, and pdf.js decodes both.
    escape: bytes.slice(0, bytes.lastIndexOf('trailer')) + bytes.slice(bytes.lastIndexOf('trailer')).replace('/Encrypt', '/E#6ecrypt'),
  };
  for (const [shape, text] of Object.entries(shapes)) {
    const key = shape === 'escape' ? '/E#6ecrypt' : '/Encrypt';
    assert.ok(text !== bytes && text.slice(text.lastIndexOf('trailer')).includes(key), shape);
    const file = path.join(dir, `${shape}.pdf`);
    fs.writeFileSync(file, Buffer.from(text, 'latin1'));
    for (const [where, read] of Object.entries(PATHS)) {
      await assert.rejects(read(t, file), { name: 'Refusal', code: 'unreadable', message: `${shape}.pdf cannot be read as a PDF`, file }, `${where} ${shape}`);
      assert.equal(opened.length, 0, `${where} ${shape}`);
    }
  }
});

test('F3 of review-33: a second trailer is read, so one with a key that is not a name is refused as unreadable and one with /Encrypt as password-protected, while two well-formed trailers are read', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: 2 ** 20 });
  const data = Buffer.from('q Q\n');
  const twice = (second) => handMade('<< /Length 4 >>', data, `trailer\n<< /Root 1 0 R >>\nstartxref\n0\n%%EOF\ntrailer\n<< ${second} >>\n`);
  await refuse(twice('/Root 1 0 R /Prev 0'));
  await assert.rejects(refuse(twice('0 /Root 1 0 R')), UNREADABLE_HAND);
  await assert.rejects(refuse(twice('/Root 1 0 R /Encrypt 1 0 R')), { code: 'unreadable', message: 'hand.pdf is password-protected' });
});

test('F1 of review-33: a name with a lower-case hex digit in a # escape, which pdf-lib reads as another name than pdf.js does, is refused as unreadable, while an upper-case or digit escape is read as before', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: 2 ** 20 });
  const data = zlib.deflateSync(Buffer.alloc(3 * 2 ** 20, 0x20));
  const xref = (encrypt) => handMade(`<< /Type /XRef /Size 3 /W [1 1 1] ${encrypt} 2 0 R /Length 4 >>`, Buffer.from('q Q\n'));
  const stream = (filter, name) => handMade(`<< ${filter} /${name} /Length ${data.length} >>`, data);
  // A cross-reference stream's /Encrypt, and a stream's /Filter and its filter's name.
  await assert.rejects(refuse(xref('/E#6ecrypt')), UNREADABLE_HAND);
  await assert.rejects(refuse(stream('/Fi#6cter', 'FlateDecode')), UNREADABLE_HAND);
  await assert.rejects(refuse(stream('/Filter', 'F#6cateDecode')), UNREADABLE_HAND);
  // Wherever the scan parses the name, as in an object a reference names.
  await assert.rejects(refuse(handMade(`<< /Filter 2 0 R /Length ${data.length} >>`, data, '2 0 obj\n/F#6cateDecode\nendobj\n')), UNREADABLE_HAND);
  // Both readers read a digit or an upper-case hex digit the same, so these are as they were.
  await assert.rejects(refuse(xref('/Encr#79pt')), { code: 'unreadable', message: 'hand.pdf is password-protected' });
  await assert.rejects(refuse(xref('/E#6Ecrypt')), { code: 'unreadable', message: 'hand.pdf is password-protected' });
  await assert.rejects(refuse(stream('/Fi#6Cter', 'Fl#61teDecode')), { code: 'too-large', object: 1 });
});

test('R4 of build issue 33: arrays nested 5,000 or 50,000 deep in a stream\'s dictionary are refused as unreadable, and so is one level past the scan\'s bound, in a stream\'s dictionary, a trailer and an object a reference names, while at the bound each is read, as are 300 arrays or dictionaries side by side', async () => {
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: SMALL });
  const arrays = (n) => `${'['.repeat(n)}${']'.repeat(n)}`;
  const dicts = (n) => `${'<< /X '.repeat(n)}1${' >>'.repeat(n)}`;
  const over = zlib.deflateSync(Buffer.alloc(4 * SMALL, 0x20));
  const under = zlib.deflateSync(Buffer.alloc(SMALL / 2, 0x20));
  // The shape of review-23's probe of build issue 23 (t-deep.js), past the cap and under it.
  for (const depth of [5000, 50000]) {
    for (const data of [over, under]) await assert.rejects(refuse(handMade(`<< /Filter /FlateDecode /X ${arrays(depth)} /Length ${data.length} >>`, data)), UNREADABLE_HAND, String(depth));
  }
  // The stream's dictionary is the first level, so at the bound it holds one
  // fewer arrays or dictionaries inside it.
  assert.equal(cap.MOST_NESTED, 256);
  const most = cap.MOST_NESTED;
  // Each place holds the text it is given as a value, so that the object named by
  // /Length, which is itself the first level, holds it in an array of its own.
  const places = {
    stream: (value) => handMade(`<< /Filter /FlateDecode /X ${value} /Length ${under.length} >>`, under),
    trailer: (value) => handMade(`<< /Filter /FlateDecode /Length ${under.length} >>`, under, `trailer\n<< /Root 1 0 R /X ${value} >>\n`),
    named: (value) => handMade('<< /Filter /FlateDecode /Length 2 0 R >>', under, `2 0 obj\n[${value}]\nendobj\n`),
  };
  for (const inner of [arrays, dicts]) {
    for (const [place, file] of Object.entries(places)) {
      await refuse(file(inner(most - 1)));
      await assert.rejects(refuse(file(inner(most))), UNREADABLE_HAND, `${inner.name} ${place}`);
    }
  }
  // F2 of review-33: many arrays or dictionaries side by side are not nested, so
  // the depth falls back as each one ends, and a file holding more than the bound
  // of them in one object is read.
  for (const [kind, one] of [['arrays', '[0] '], ['dicts', '<< /K 0 >> ']]) {
    for (const [place, file] of Object.entries(places)) await refuse(file(`[${one.repeat(most + 44)}]`)).catch((error) => assert.fail(`${kind} ${place}: ${error.message}`));
  }
});

// Build issue 34: Flate counted as pdf.js decodes it, the page cap on the scan's own
// layers, and the work budget across streams.

const { lenient } = require('../../fixtures/lib/flate-shapes');

// The entries the page cap is charged for the page of pageOf (build issue 103): the page
// itself, whose own /Resources it reads, the six keys of that dictionary, the
// font there, the font's /Subtype, the page's /Annots and the page's
// /Contents. The fifth key is /ExtGState (build issue 104) and the sixth /ColorSpace
// (build issue 139). The last five are the lookups of the font's streams (build issue 139): its
// /DescendantFonts, its /FontDescriptor, and its /ToUnicode, /Encoding and
// /CIDToGIDMap.
const PAGE_OF_ENTRIES = 11 + 5;
// A one-page PDF whose content is one stream of `data`, under the filter given,
// object 5, with any objects given after it.
const pageOf = (data, filter = '/Filter /FlateDecode', ...after) =>
  pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    [`<< ${filter} /Length ${data.length} >>`, data],
    ...after,
  ]);

// The text pdf.js reads on page 1.
async function pdfjsText(bytes) {
  const reader = require('../../engine/check/pdf');
  const doc = await reader.openPdf({ data: bytes });
  try {
    return await reader.pageText(await doc.getPage(1));
  } finally {
    await reader.closePdf(doc);
  }
}

test("edges 1 and 2 (B4 of review-23): the review's files of under 4 KB, an empty stored block or a match that reaches before the start, then 3 MiB of content, which zlib stops on and pdf.js reads, are refused at a cap of 1 MiB", async () => {
  const body = Buffer.concat([Buffer.alloc(3 * 2 ** 20, 0x20), Buffer.from(' BT /F1 12 Tf 10 100 Td (HELLOBOMB) Tj ET', 'latin1')]);
  for (const shape of ['empty stored', 'far distance']) {
    const bytes = pageOf(lenient(body, shape));
    assert.ok(bytes.length < 4096, shape);
    assert.match(await pdfjsText(bytes), /HELLOBOMB/, shape);
    await assert.rejects(cap.refuseStreamsOverCap(bytes, 'hand.pdf', { maxDecoded: 2 ** 20 }), { code: 'too-large', object: 5, message: 'hand.pdf has a stream (object 5) that decodes to more than 1,048,576 bytes. Court Bundler stopped rather than read it.' }, shape);
  }
});

test('edge 5 (P2 of build issue 23): two streams of 0.6 MiB on one page, each under two Flate layers with a predictor on the first, are each read by the scan and refused together by the page cap at 1 MiB', async () => {
  const dict = '/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 10 /Columns 4 >> null]';
  await cap.refuseStreamsOverCap(predictedPage(dict), 'p2.pdf', { maxDecoded: 2 ** 20 });
  assert.equal(await predictedPageCap(dict), 1);
});

test('edge 6 (P3 of build issue 23): two streams of 0.6 MiB on one page under a filter pdf.js passes over, before Flate or after it, are each read by the scan and refused together by the page cap at 1 MiB, and pdf.js reads both', async () => {
  const page = async (dict) => overCap(await PDFDocument.load(pageOfStreams([dict, dict], 0.6 * 2 ** 20)), { maxDecoded: 2 ** 20 });
  for (const dict of ['/Filter [/Bogus /FlateDecode]', '/Filter [/Crypt /FlateDecode]', '/Filter [/FlateDecode /Bogus]', '/F [/Bogus /Fl]']) {
    const bytes = pageOfStreams([dict, dict], 0.6 * 2 ** 20);
    await cap.refuseStreamsOverCap(bytes, 'p3.pdf', { maxDecoded: 2 ** 20 });
    assert.equal((await pdfjsText(bytes)).match(/SYNTHETIC TEST DOCUMENT/g).length, 2, dict);
    assert.equal(await page(dict), 1, dict);
  }
});

// limits.decodedMost stood in at `most` for the test t.
const smallBudget = (t, most) => setLimit(t, 'decodedMost', most);

// A one-page PDF and `n` streams no page names, each `size` spaces deflated.
const manyStreams = (n, size) => {
  const data = zlib.deflateSync(Buffer.alloc(size, 0x20));
  return pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
    ...Array.from({ length: n }, () => [`<< /Filter /FlateDecode /Length ${data.length} >>`, data]),
  ]);
};

test('R4 of build issue 34: the budget is 16 times the cap, 4 GiB', () => {
  assert.equal(cap.limits.decodedMost, 16 * MAX_DECODED);
  assert.equal(cap.limits.decodedMost, 4 * 2 ** 30);
});

test('edge 7 (R4 of build issue 34): a file whose streams, each under the cap, decode past the budget between them is refused in each path, naming the file, and one at the budget is read', async (t) => {
  smallCap(t);
  const size = 60 * 1024;
  smallBudget(t, 10 * size);
  await cap.refuseStreamsOverCap(manyStreams(10, size), 'many.pdf');
  const message = 'many.pdf decodes to more than the 614,400 bytes Court Bundler reads of one file. Court Bundler stopped rather than read it.';
  await assert.rejects(cap.refuseStreamsOverCap(manyStreams(11, size), 'many.pdf'), { name: 'Refusal', code: 'too-large', message, file: 'many.pdf' });
  const file = path.join(h.tempDir(t), 'many.pdf');
  fs.writeFileSync(file, manyStreams(11, size));
  for (const [where, read] of Object.entries(PATHS)) await assert.rejects(read(t, file), { name: 'Refusal', code: 'too-large', file, message }, where);
});

test('edge 8: a file of each kind under the cap and the budget is still read, by the scan and the page cap', async (t) => {
  smallCap(t);
  smallBudget(t, 2 * SMALL);
  const text = Buffer.concat([Buffer.alloc(SMALL / 4, 0x20), Buffer.from(' BT /F1 12 Tf 72 700 Td (SYNTHETIC TEST DOCUMENT) Tj ET ', 'latin1')]);
  const rows = [];
  for (let i = 0; i < text.length; i += 4) rows.push(Buffer.from([0]), text.subarray(i, i + 4));
  const kinds = {
    Flate: [zlib.deflateSync(text)],
    'Flate, short name': [zlib.deflateSync(text), '/Filter /Fl'],
    'Flate behind a predictor': [zlib.deflateSync(Buffer.concat(rows)), '/Filter /FlateDecode /DecodeParms << /Predictor 10 /Columns 4 >>'],
    'two Flate layers': [zlib.deflateSync(zlib.deflateSync(text)), '/Filter [/FlateDecode /FlateDecode]'],
    'Crypt, then Flate': [zlib.deflateSync(text), '/Filter [/Crypt /FlateDecode]'],
    Brotli: [zlib.brotliCompressSync(text), '/Filter /BrotliDecode'],
    ASCIIHex: [Buffer.from(`${text.toString('hex')}>`, 'latin1'), '/Filter /ASCIIHexDecode'],
    'no filter': [text, ''],
    'stopped at a flush': [zlib.deflateSync(text, { finishFlush: zlib.constants.Z_SYNC_FLUSH }), '/Filter /FlateDecode'],
  };
  for (const [kind, [data, filter]] of Object.entries(kinds)) {
    const bytes = pageOf(data, filter);
    await cap.refuseStreamsOverCap(bytes, 'kind.pdf').catch((error) => assert.fail(`${kind}: ${error.message}`));
    assert.equal(await overCap(await PDFDocument.load(bytes)), 0, kind);
  }
});

test('edge 9: a Flate stream with no final block, as a writer that flushes and stops leaves it, is read, and the page cap counts it as pdf.js decodes it', async () => {
  const text = Buffer.from('BT /F1 12 Tf 72 700 Td (A stream cut at a flush) Tj ET\n'.repeat(2000), 'latin1');
  const deflate = zlib.createDeflate();
  const parts = [];
  deflate.on('data', (c) => parts.push(c));
  await new Promise((done) => {
    deflate.write(text);
    deflate.flush(zlib.constants.Z_SYNC_FLUSH, done);
  });
  deflate.destroy();
  const bytes = pageOf(Buffer.concat(parts));
  await cap.refuseStreamsOverCap(bytes, 'flush.pdf', { maxDecoded: text.length });
  assert.match(await pdfjsText(bytes), /A stream cut at a flush/);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(await overCap(pdf, { maxDecoded: text.length }), 0);
  assert.equal(await overCap(pdf, { maxDecoded: text.length - 1 }), 1);
});

// What the stream scan and the page cap give bytes: 'read', or the refusal's
// code and words.
async function bothScans(bytes, name, options = {}) {
  const verdict = (error) => `${error.code}: ${error.message}`;
  const scan = await cap.refuseStreamsOverCap(bytes, name, options).then(() => 'read', verdict);
  let page = 'read';
  try {
    refuseOverCap(await PDFDocument.load(bytes), name, options);
  } catch (error) {
    page = verdict(error);
  }
  return { scan, page };
}

test("a whole zlib stream that pdf.js's own Flate loop stops on, and pdf.js reads through zlib, is counted as zlib reads it, and as the first of two Flate layers, whose two readings give the next layer other bytes, is refused by the scan and the page cap as one whose decoded length cannot be worked out, while a filter after it that decodes nothing here leaves it read (F2 of review-34)", async () => {
  const { readAhead } = require('../../fixtures/lib/flate-shapes');
  const body = Buffer.concat([Buffer.alloc(3 * 2 ** 20, 0x20), Buffer.from(' BT /F1 12 Tf 10 100 Td (HELLOBOMB) Tj ET', 'latin1')]);
  const options = { maxDecoded: 2 ** 20 };
  for (const k of [1, 5]) {
    const data = readAhead(body, k);
    assert.equal(zlib.inflateSync(data).length, body.length + k + 1);
    assert.ok(require('../../engine/check/flate-count').flateCount(data, 2 ** 30).length < 100, `k ${k}`);
    const bytes = pageOf(data);
    assert.match(await pdfjsText(bytes), /HELLOBOMB/, `k ${k}`);
    await assert.rejects(cap.refuseStreamsOverCap(bytes, 'hand.pdf', options), { code: 'too-large', object: 5 }, `k ${k}`);
    // As the first of two Flate layers, 1,002 bytes by zlib.
    const small = readAhead(Buffer.alloc(1000, 0x20), k);
    assert.equal(zlib.inflateSync(small).length, 1000 + k + 1);
    // An image's filter, a name pdf.js does not support or /Crypt after it
    // decodes nothing, so nothing reads the bytes the first layer gives.
    for (const filter of ['/Filter [/FlateDecode /DCTDecode]', '/Filter [/FlateDecode /Bogus]', '/Filter [/FlateDecode /Crypt]']) {
      assert.deepEqual(await bothScans(pageOf(small, filter), 'held.pdf', options), { scan: 'read', page: 'read' }, `k ${k}, ${filter}`);
    }
    assert.deepEqual(await bothScans(pageOf(small, '/Filter [/FlateDecode /FlateDecode]'), 'held.pdf', options), { scan: `unreadable: ${uncounted('a stream (object 5)', 'held.pdf')}`, page: `unreadable: ${uncounted('the content on page 1', 'held.pdf')}` }, `k ${k}`);
    assert.deepEqual(await bothScans(pageOf(readAhead(Buffer.alloc(1000, 0x20), 2), '/Filter [/FlateDecode /FlateDecode]'), 'held.pdf', options), { scan: 'read', page: 'read' });
  }
});

test('a Flate layer holds its bytes for a Flate layer after one or two names pdf.js passes over, so two Flate layers that decode to 3 MiB are refused by the scan and the page cap at 1 MiB, with nothing, /Bogus, /Crypt or two /Bogus between them', async () => {
  const data = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(3 * 2 ** 20, 0x20)));
  const scan = 'too-large: between.pdf has a stream (object 5) that decodes to more than 1,048,576 bytes. Court Bundler stopped rather than read it.';
  const page = 'too-large: between.pdf has content on page 1 that decodes to more than 1,048,576 bytes. Court Bundler stopped rather than read it.';
  for (const filter of ['[/FlateDecode /FlateDecode]', '[/FlateDecode /Bogus /FlateDecode]', '[/FlateDecode /Crypt /FlateDecode]', '[/FlateDecode /Bogus /Bogus /FlateDecode]']) {
    assert.deepEqual(await bothScans(pageOf(data, `/Filter ${filter}`), 'between.pdf', { maxDecoded: 2 ** 20 }), { scan, page }, filter);
  }
});

test('a chain on a page with a filter or parameters by a reference the scan cannot follow is refused by the scan and the page cap as one whose decoded length cannot be worked out, not as one past the cap, and in each path (F2 of review-34)', async (t) => {
  const small = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(1024, 0x20)));
  for (const filter of ['/Filter [9 0 R /FlateDecode]', '/Filter [/FlateDecode /FlateDecode] /DecodeParms [9 0 R null]']) {
    assert.deepEqual(await bothScans(pageOf(small, filter), 'lost.pdf', { maxDecoded: SMALL }), { scan: `unreadable: ${uncounted('a stream (object 5)', 'lost.pdf')}`, page: `unreadable: ${uncounted('the content on page 1', 'lost.pdf')}` }, filter);
  }
  const file = path.join(h.tempDir(t), 'lost.pdf');
  fs.writeFileSync(file, pageOf(small, '/Filter [9 0 R /FlateDecode]'));
  for (const [where, read] of Object.entries(PATHS)) await assert.rejects(read(t, file), { name: 'Refusal', code: 'unreadable', file, object: 5, message: uncounted('a stream (object 5)', 'lost.pdf') }, where);
});

test('a stored block cut short at the end of the data, 7 bytes that count 65,535 as pdf.js gives them (flate-count.test.js), is counted, and refused at a cap of 65,534', async () => {
  const data = Buffer.from([0x78, 0x9c, 0x01, 0xff, 0xff, 0x00, 0x00]);
  assert.equal(require('../../engine/check/flate-count').flateCount(data, 2 ** 20).length, 0xffff);
  await cap.refuseStreamsOverCap(pageOf(data), 'hand.pdf', { maxDecoded: 0xffff });
  await assert.rejects(cap.refuseStreamsOverCap(pageOf(data), 'hand.pdf', { maxDecoded: 0xfffe }), { code: 'too-large', object: 5 });
});

test('two Brotli streams of 0.6 MiB on one page, each read by the scan, are refused together by the page cap at 1 MiB', async () => {
  const data = zlib.brotliCompressSync(Buffer.concat([Buffer.alloc(0.6 * 2 ** 20, 0x20), Buffer.from(' BT ET ', 'latin1')]));
  const bytes = pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents [4 0 R 5 0 R] >>',
    ...[0, 1].map(() => [`<< /Filter /BrotliDecode /Length ${data.length} >>`, data]),
  ]);
  await cap.refuseStreamsOverCap(bytes, 'brotli.pdf', { maxDecoded: 2 ** 20 });
  assert.equal(await overCap(await PDFDocument.load(bytes), { maxDecoded: 2 ** 20 }), 1);
  assert.equal(await overCap(await PDFDocument.load(bytes), { maxDecoded: 1.3 * 2 ** 20 }), 0);
});

// F1 of review-34: a budget of steps for the Flate counts of one file.

const { emptyBlocks } = require('../../fixtures/lib/flate-shapes');
const { count } = require('../../engine/check/numbers');

// limits.stepsMost stood in at `most` for the test t. A later call in t sets
// the new figure, and the figure from before t's first call is put back once,
// after t.
const smallSteps = (t, most) => setLimit(t, 'stepsMost', most);

// The steps the floors of build issue 136 charge for the streams, readings, key sets and
// layers given, and for the decode calls given, how many of each kind, the
// kinds being the keys of cap.STEPS_A_CALL.
const floorSteps = ({ streams = 0, readings = 0, keySets = 0, layers = 0, calls = {} }) =>
  streams * cap.STEPS_A_STREAM + readings * cap.STEPS_A_READING + keySets * cap.STEPS_A_KEY_SET + layers * cap.STEPS_A_LAYER + Object.entries(calls).reduce((n, [kind, times]) => n + times * cap.STEPS_A_CALL[kind], 0);
// What the stream scan is charged for n streams it reads under one reading
// and one key set each, and the page cap for n streams it counts under one
// key set each, with the layers and the decode calls given between them.
const scannedSteps = (n, layers = 0, calls = {}) => floorSteps({ streams: n, readings: n, keySets: n, layers, calls });
const countedSteps = (n, layers = 0, calls = {}) => floorSteps({ streams: n, keySets: n, layers, calls });
// What the page cap is charged for the count it makes once more of each of n
// streams it reads as content, for the bytes whose operators it reads
// (build issue 139): a key set floor for each and no stream floor, with the layers and
// the decode calls given between them.
const bytesSteps = (n, layers = 0, calls = {}) => floorSteps({ keySets: n, layers, calls });

// The lists watchSteps gave each test, in order.
const watched = new WeakMap();

// What the page cap is charged for the bytes that the Flate counts given,
// as watchSteps lists them, held: cap.STEPS_A_HELD_BYTE for each byte of
// each that it did not copy from a match or a stored block, since the
// count charges a copied byte a step itself. It is for counts that held
// their bytes for the count for a content stream's bytes (build issue 139) and for no
// filter after them, which is not charged.
const heldSteps = (calls) => calls.reduce((n, c) => n + Math.ceil(c.held * cap.STEPS_A_HELD_BYTE), 0);

// The steps and the bytes read of each Flate count the scan makes since this
// was called, as flate-count.js counts them, and how many bytes each held
// that it did not copy.
// A list an earlier call in t gave
// keeps the counts made after this call too. The Flate count from before t's
// first call is put back once, after t.
function watchSteps(t) {
  const flateCount = require('../../engine/check/flate-count');
  const calls = [];
  if (!watched.has(t)) {
    const was = flateCount.flateCount;
    const lists = [];
    watched.set(t, lists);
    flateCount.flateCount = (...args) => {
      const got = was(...args);
      for (const list of lists) list.push({ steps: got.steps, read: got.read, held: got.bytes ? Math.max(0, got.bytes.length - got.copied) : 0 });
      return got;
    };
    t.after(() => {
      flateCount.flateCount = was;
    });
  }
  watched.get(t).push(calls);
  return calls;
}

// The words of the refusal for a file whose Flate counts pass `most` steps.
const tooMuchWork = (name, most) => `${name} takes more work to read than the ${count(most)} steps Court Bundler does for one file. Court Bundler stopped rather than read it.`;

test('F1 of review-34: the budget of steps is 2 ** 30', () => {
  assert.equal(cap.limits.stepsMost, 2 ** 30);
});

// The least each of five factors of STEPS_A_BYTE may be (build issue 142): the steps a
// byte of its filter's slowest point in the run that set it, over an empty
// dynamic Flate block step timed in the same process, in the largest of three
// runs, rounded up. Every row that pins a step of LZW, ASCIIHex, ASCII85 or
// RunLength to a figure reads its factor from the module, so none of them sees
// that factor slip back, and the rows that type a spare for those four, a
// step or half a step a byte, pin only a lower bound. These tests do see a
// slip, for all six: the five of this table, and LZW's by the test after the
// loop. A later run that sets a factor again changes its figure here with it.
// Six rows type a budget worked out from Brotli's or the predictor's figure
// (the two "build issue 34 re-check N1" pairs of the differential file, the 64 MiB Brotli
// row and the 16 MiB predictor row), so they see those two factors move as
// well.
const SLOWEST_POINT = {
  runLength: ['a literal run of 2 bytes, then a repeat run of 6', 15],
  asciiHex: ['a filler byte, 0xb2 or 0x9f, after each digit pair', 2],
  ascii85: ['the character z in every place of a group', 5],
  brotli: ['tiny compressed meta-blocks of 3 literals each, at a window of 2^17', 19],
  predictor: ['TIFF rows of 4 colours, 1 bit a component and 2 columns', 16],
};

for (const [kind, [shape, least]] of Object.entries(SLOWEST_POINT)) {
  test(`build issue 142: the factor of STEPS_A_BYTE for ${kind} is a whole number of at least ${least} steps a byte, the figure recorded for its slowest point (${shape})`, () => {
    const factor = cap.STEPS_A_BYTE[kind];
    assert.ok(Number.isInteger(factor), `${factor}`);
    assert.ok(factor >= least, `${factor} steps a byte against the ${least} of the slowest point`);
  });
}

// LZW's factor is 5, as it was before build issue 142, and is not set from its slowest
// point (a clear code every 17 codes, /EarlyChange 0, each code naming the
// newest table entry), which measured above 5. A factor at that point refused
// scanned bundles that were read before, so build issue 157 charges LZW by its work
// instead. This pins 5 until that ticket moves it.
test('build issue 142: the factor of STEPS_A_BYTE for lzw is 5 steps a byte, as before build issue 142 (its slowest point measured above 5, and build issue 157 charges LZW by its work)', () => {
  assert.equal(cap.STEPS_A_BYTE.lzw, 5);
});

test("F1 of review-34: the review's file, two Flate layers whose inner one is empty dynamic blocks that decode to nothing, is refused by the scan and the page cap once its Flate counts pass the budget of steps, and in each path, naming the file", async (t) => {
  const most = 2 ** 24;
  smallSteps(t, most);
  const outer = zlib.deflateSync(emptyBlocks(2 ** 20).data);
  const bytes = pageOf(outer, '/Filter [/FlateDecode /FlateDecode]');
  assert.ok(bytes.length < 8000, `${bytes.length} bytes`);
  // The outer layer, held, is far under the budget, so the inner one passes it.
  const outerSteps = require('../../engine/check/flate-count').flateCount(outer, MAX_DECODED, { hold: true }).steps;
  assert.ok(outerSteps < most / 4, `the outer layer took ${outerSteps} steps against ${most / 4}`);
  const message = tooMuchWork('work.pdf', most);
  assert.equal(message, 'work.pdf takes more work to read than the 16,777,216 steps Court Bundler does for one file. Court Bundler stopped rather than read it.');
  assert.deepEqual(await bothScans(bytes, 'work.pdf'), { scan: `too-large: ${message}`, page: `too-large: ${message}` });
  const file = path.join(h.tempDir(t), 'work.pdf');
  fs.writeFileSync(file, bytes);
  for (const [where, read] of Object.entries(PATHS)) await assert.rejects(read(t, file), { name: 'Refusal', code: 'too-large', file, message }, where);
});

test('F1 of review-34: one Flate layer of empty dynamic blocks past the budget of steps is refused by the scan and the page cap, and the count stops within a block of the budget, far short of the end of its data', async (t) => {
  const most = 2 ** 20;
  const { data, blocks } = emptyBlocks(2 ** 20);
  const block = Math.ceil(require('../../engine/check/flate-count').flateCount(data, MAX_DECODED).steps / blocks);
  smallSteps(t, most);
  const calls = watchSteps(t);
  const bytes = pageOf(data);
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'work.pdf'), { code: 'too-large', message: tooMuchWork('work.pdf', most) });
  assert.equal(calls.length, 1);
  const [{ steps, read }] = calls;
  // The stream's floors, its one layer's and its one count's are charged
  // before the count (build issue 136).
  const left = most - scannedSteps(1, 1, { flate: 1 });
  assert.ok(steps > left && steps <= left + block, `${steps} steps against the ${left} left of a budget of ${most} and a block of ${block}`);
  assert.ok(read < data.length / 2, `read ${read} of ${data.length} bytes`);
  const pdf = await PDFDocument.load(bytes);
  assert.throws(() => refuseOverCap(pdf, 'work.pdf'), { code: 'too-large', message: tooMuchWork('work.pdf', most) });
});

test('F1 of review-34: a file whose Flate counts take the budget of steps exactly is read by the scan and the page cap, and one step less refuses it, the scan\'s budget with the SHA-256 of the layer it holds, and the page cap\'s with the entries it is charged for the page, the lookups of its font\'s streams among them (build issues 103, 104, 139), each with the floors of the one stream (build issue 136)', async (t) => {
  const held = emptyBlocks(64 * 1024).data;
  const bytes = pageOf(zlib.deflateSync(held), '/Filter [/FlateDecode /FlateDecode]');
  const pdf = await PDFDocument.load(bytes);
  const calls = watchSteps(t);
  // The steps of the counts made since the last call, and the call floor of
  // each (build issue 136).
  const taken = () => {
    const made = calls.splice(0);
    return made.reduce((n, c) => n + c.steps, 0) + floorSteps({ calls: { flate: made.length } });
  };
  await cap.refuseStreamsOverCap(bytes, 'work.pdf');
  const scan = taken() + Math.ceil(held.length * cap.STEPS_A_BYTE.hash) + scannedSteps(1, 2);
  assert.equal(overCap(pdf), 0);
  // The page cap is charged the entries of pageOf's page. It counts the
  // content once more for its bytes (build issue 139), whose Flate counts taken() holds
  // too, with a key set floor and the two layers' floors. The content
  // decodes to nothing, so the read of its operators takes no step.
  const page = taken() + PAGE_OF_ENTRIES * cap.STEPS_AN_ENTRY + countedSteps(1, 2) + bytesSteps(1, 2);
  assert.ok(scan > 2 ** 20 && page > 2 ** 20, `${scan} and ${page} steps`);
  smallSteps(t, scan);
  await cap.refuseStreamsOverCap(bytes, 'work.pdf');
  cap.limits.stepsMost = scan - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'work.pdf'), { code: 'too-large', message: tooMuchWork('work.pdf', scan - 1) });
  cap.limits.stepsMost = page;
  assert.equal(overCap(pdf), 0);
  cap.limits.stepsMost = page - 1;
  assert.throws(() => refuseOverCap(pdf, 'work.pdf'), { code: 'too-large', message: tooMuchWork('work.pdf', page - 1) });
});

test('F1 of review-34: what a Flate layer after the first gives is charged to the budget of bytes, so streams of two layers whose first gives little are refused together past it', async (t) => {
  smallCap(t);
  const size = 60 * 1024;
  const data = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(size, 0x20)));
  const first = zlib.inflateSync(data).length;
  assert.ok(first < 1000, `the first layer gives ${first} bytes`);
  const most = 10 * (size + first);
  smallBudget(t, most);
  const streams = (n) =>
    pdfOfObjects([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      ...Array.from({ length: n }, () => [`<< /Filter [/FlateDecode /FlateDecode] /Length ${data.length} >>`, data]),
    ]);
  await cap.refuseStreamsOverCap(streams(10), 'many.pdf');
  await assert.rejects(cap.refuseStreamsOverCap(streams(11), 'many.pdf'), { code: 'too-large', message: `many.pdf decodes to more than the ${count(most)} bytes Court Bundler reads of one file. Court Bundler stopped rather than read it.` });
});

// The work outside the Flate counts: a Brotli layer and a predictor that read
// the bytes a Flate layer holds.

// A one-page PDF whose content, object 4, is `size` bytes of `fill` deflated
// under [/FlateDecode /<second>], its first layer's parameters a /Predictor and
// a /Columns of 7 0 R. Object 7 is defined `readings` times, as 1 and up, so the
// scan reads the stream under that many readings, and with `keys` 2 the stream
// has /DP too, so it is read under each reader's keys. For a Brotli layer the
// first byte is 0x0c, so that bytes of 0x06 after it are a Brotli stream of
// empty metadata blocks, which takes time to read and gives nothing. Bytes of
// 0x04 are PNG rows of type 4, Paeth, the slowest PNG rows to undo. Bytes
// given as plain are deflated in place of those of fill. With held false the
// stream is plain itself under [/<second>], the parameters on that one filter.
// With streams of 2 or 3 the page's /Contents lists that many such streams,
// objects 4, 8 and 9.
function heldChain({ size, fill, plain = Buffer.alloc(size, fill), second, predictor, readings = 16, keys = 2, held = true, streams = 1 }) {
  if (second === 'BrotliDecode') plain[0] = 0x0c;
  const data = held ? zlib.deflateSync(plain, { level: 9 }) : plain;
  const parms = `<< /Predictor ${predictor} /Columns 7 0 R >>`;
  const filter = held ? `[/FlateDecode /${second}]` : `[/${second}]`;
  const chained = held ? `[${parms} null]` : `[${parms}]`;
  const dict = `<< /Filter ${filter} /DecodeParms ${chained}${keys === 2 ? ` /DP ${chained}` : ''} /Length ${data.length} >>`;
  const object = (n, body) => Buffer.from(`${n} 0 obj\n${body}\nendobj\n`, 'latin1');
  const numbers = [4, 8, 9].slice(0, streams);
  const contents = streams === 1 ? '4 0 R' : `[${numbers.map((n) => `${n} 0 R`).join(' ')}]`;
  return Buffer.concat([
    Buffer.from('%PDF-1.7\n', 'latin1'),
    object(1, '<< /Type /Catalog /Pages 2 0 R >>'),
    object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents ${contents} >>`),
    ...numbers.flatMap((n) => [Buffer.from(`${n} 0 obj\n${dict}\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1')]),
    ...Array.from({ length: readings }, (_, k) => object(7, String(k + 1))),
    Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
  ]);
}
const brotliChain = (size, options = {}) => heldChain({ size, fill: 0x06, second: 'BrotliDecode', predictor: 1, ...options });
const paethChain = (size, options = {}) => heldChain({ size, fill: 0x04, second: 'FlateDecode', predictor: 15, ...options });

// How many Brotli decodes, by the stream the scan reads or the call the page
// cap makes, and how many predictors undone there are since this was called.
function countWork(t) {
  const content = require('../../engine/check/content');
  const calls = [t.mock.method(zlib, 'createBrotliDecompress'), t.mock.method(zlib, 'brotliDecompressSync'), t.mock.method(content, 'unpredict')];
  const before = [0, 0, 0];
  // The counts since the last call.
  return () => {
    const now = calls.map((c) => c.mock.callCount());
    const got = { brotli: now[0] + now[1] - before[0] - before[1], unpredict: now[2] - before[2] };
    before.splice(0, 3, ...now);
    return got;
  };
}

test("budget: a Brotli layer and a predictor after a held Flate layer are each worked once for each input they are given, over 16 readings and the keys of both readers, in the scan and the page cap, and the Brotli layer once more in the page cap for the bytes of the page's content (build issue 139)", async (t) => {
  const size = 16 * 2 ** 20;
  const brotli = brotliChain(size);
  // Few enough bytes that the 16 predictors, charged STEPS_A_BYTE.predictor
  // steps a byte, take a half of the budget of steps.
  const paeth = paethChain(Math.floor(cap.limits.stepsMost / 32 / cap.STEPS_A_BYTE.predictor));
  const taken = countWork(t);
  // The Brotli layer is given the same bytes under every reading and both keys.
  await cap.refuseStreamsOverCap(brotli, 'brotli.pdf');
  assert.deepEqual(taken(), { brotli: 1, unpredict: 0 }, 'the scan');
  // The page cap decodes it once for the stream's count and once more for
  // the bytes of the page's content (build issue 139), since the stream has the keys
  // of both readers: the answer kept under the first reader's keys holds no
  // bytes, and pdf.js's keys, under which the bytes are held, are given it.
  assert.equal(overCap(await PDFDocument.load(brotli)), 0);
  assert.deepEqual(taken(), { brotli: 2, unpredict: 0 }, 'the page cap');
  // The predictor is given the same bytes with 16 /Columns, the same under
  // both keys, and the page cap reads one of them.
  await cap.refuseStreamsOverCap(paeth, 'paeth.pdf');
  assert.deepEqual(taken(), { brotli: 0, unpredict: 16 }, 'the scan');
  assert.equal(overCap(await PDFDocument.load(paeth)), 0);
  assert.deepEqual(taken(), { brotli: 0, unpredict: 1 }, 'the page cap');
});

test("a Flate stream counted twice, as pdf.js's own loop and as zlib read the bits before a stored block, is charged the steps of both readings, so the scan and the page cap read it at a budget of both, the page cap's with the entries it is charged for the page (build issues 103, 104) and the bytes that its one count of the content holds of each reading (build issue 139), and refuse it at one step less, which the first reading alone fits", async (t) => {
  const { readAhead } = require('../../fixtures/lib/flate-shapes');
  const bytes = pageOf(readAhead(Buffer.alloc(1000, 0x20), 1));
  const options = { maxDecoded: 4096 };
  const pdf = await PDFDocument.load(bytes);
  // Every count shares the fixed code tables, which start to keep the entries
  // they find once looked up often enough, so a count's steps hang on the
  // counts before it. A stream of many fixed codes makes them keep entries, and
  // a scan keeps this stream's, so each count below takes the same steps.
  const text = Buffer.from(Array.from({ length: 4096 }, (_, i) => 0x41 + ((i * 7919) % 26)));
  require('../../engine/check/flate-count').flateCount(zlib.deflateSync(text, { strategy: zlib.constants.Z_FIXED }), MAX_DECODED);
  await cap.refuseStreamsOverCap(bytes, 'two.pdf', options);
  const calls = watchSteps(t);
  await cap.refuseStreamsOverCap(bytes, 'two.pdf', options);
  const scan = calls.splice(0);
  assert.equal(overCap(pdf, options), 0);
  const page = calls.splice(0);
  // The page cap's one count of the page's content holds the bytes of each
  // reading for the count for its bytes (build issue 139), which makes no Flate count
  // and is given none, since the two readings give other bytes, so no
  // operators of it are read.
  for (const [where, got] of [['the scan', scan], ['the page cap', page]]) {
    assert.equal(got.length, 2, `${where} counted it ${got.length} times`);
    assert.ok(got[1].steps > 0, `${where}'s second reading took ${got[1].steps} steps`);
  }
  const both = (got) => got.reduce((n, c) => n + c.steps, 0);
  // Each scan is charged the floors of the one stream too, of its one layer
  // and of its two counts (build issue 136).
  const scanned = both(scan) + scannedSteps(1, 1, { flate: 2 });
  smallSteps(t, scanned);
  await cap.refuseStreamsOverCap(bytes, 'two.pdf', options);
  cap.limits.stepsMost = scanned - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'two.pdf', options), { code: 'too-large', message: tooMuchWork('two.pdf', scanned - 1) });
  // The page cap is charged the entries of pageOf's page, each byte its one
  // count holds of the two readings, and the floors of the count for the
  // content's bytes, a key set's and its one layer's, with no Flate count.
  assert.ok(heldSteps(page) > 0, `the page cap's count held ${page.map((c) => c.held)} bytes`);
  const walked = both(page) + PAGE_OF_ENTRIES * cap.STEPS_AN_ENTRY + countedSteps(1, 1, { flate: 2 }) + heldSteps(page) + bytesSteps(1, 1);
  cap.limits.stepsMost = walked;
  assert.equal(overCap(pdf, options), 0);
  cap.limits.stepsMost = walked - 1;
  assert.throws(() => refuseOverCap(pdf, 'two.pdf', options), { code: 'too-large', message: tooMuchWork('two.pdf', walked - 1) });
});

// What the scan and the page cap give bytes at a budget of steps of what each
// one's Flate counts take with no budget of steps, and spare.scan or
// spare.page more: 'read', 'too much work' for the refusal of a file past that
// budget, or the code and words of another refusal.
async function withSpare(t, bytes, name, spare) {
  const calls = watchSteps(t);
  const taken = () => calls.splice(0).reduce((n, c) => n + c.steps, 0);
  const pdf = await PDFDocument.load(bytes);
  smallSteps(t, Infinity);
  await cap.refuseStreamsOverCap(bytes, name);
  const scanMost = taken() + spare.scan;
  assert.equal(overCap(pdf), 0);
  const pageMost = taken() + spare.page;
  const verdict = (most) => (error) => (error.code === 'too-large' && error.message === tooMuchWork(name, most) ? 'too much work' : `${error.code}: ${error.message}`);
  cap.limits.stepsMost = scanMost;
  const scan = await cap.refuseStreamsOverCap(bytes, name).then(() => 'read', verdict(scanMost));
  cap.limits.stepsMost = pageMost;
  let page = 'read';
  try {
    refuseOverCap(pdf, name);
  } catch (error) {
    page = verdict(pageMost)(error);
  }
  return { scan, page };
}

// The steps of the SHA-256 of `size` bytes, as the scans charge it.
const hashSteps = (size) => Math.ceil(size * cap.STEPS_A_BYTE.hash);

test('smallCap, smallBudget, smallSteps, watchSteps and withSpare called twice in one test leave the limits and the Flate count as they were before it, and each list watchSteps gave keeps the counts made after its call', async (t) => {
  const flateCount = require('../../engine/check/flate-count');
  const stepsBefore = cap.limits.stepsMost;
  const maxBefore = cap.limits.maxDecoded;
  const budgetBefore = cap.limits.decodedMost;
  const countBefore = flateCount.flateCount;
  assert.equal(stepsBefore, 2 ** 30);
  await t.test('the calls', async (sub) => {
    smallSteps(sub, 2 ** 20);
    smallSteps(sub, 2 ** 21);
    assert.equal(cap.limits.stepsMost, 2 ** 21, 'the later call of smallSteps sets its figure');
    smallCap(sub);
    smallCap(sub);
    assert.equal(cap.limits.maxDecoded, SMALL);
    smallBudget(sub, 2 ** 20);
    smallBudget(sub, 2 ** 21);
    assert.equal(cap.limits.decodedMost, 2 ** 21, 'the later call of smallBudget sets its figure');
    const data = zlib.deflateSync(Buffer.alloc(1024, 0x20));
    const first = watchSteps(sub);
    flateCount.flateCount(data, MAX_DECODED);
    const second = watchSteps(sub);
    flateCount.flateCount(data, MAX_DECODED);
    assert.equal(first.length, 2, 'the first list holds the counts made from its call on');
    assert.equal(second.length, 1, 'the second list holds the counts made from its call on');
    assert.deepEqual(second[0], first[1]);
    const rest = watchSteps(sub);
    const bytes = pageOf(zlib.deflateSync(Buffer.alloc(1024, 0x20)));
    const spare = { scan: 2 ** 20, page: 2 ** 20 };
    for (const name of ['one.pdf', 'two.pdf']) assert.deepEqual(await withSpare(sub, bytes, name, spare), { scan: 'read', page: 'read' }, name);
    assert.ok(rest.length > 0, 'withSpare made counts');
    assert.deepEqual(first.slice(2), rest, 'the first list keeps the counts made after the later calls');
    assert.deepEqual(second.slice(1), rest, 'the second list keeps the counts made after the later calls');
  });
  assert.equal(cap.limits.stepsMost, stepsBefore);
  assert.equal(cap.limits.maxDecoded, maxBefore);
  assert.equal(cap.limits.decodedMost, budgetBefore);
  assert.equal(flateCount.flateCount, countBefore);
});

test('budget: a Brotli layer is charged to the budget of steps for each byte it reads, so 64 MiB of empty metadata blocks behind a held Flate layer, under 16 readings and both readers\' keys, is refused by the scan and the page cap at a budget their Flate counts and hashes fit with 1,184 Mi steps, eighteen and a half a byte read, to spare', async (t) => {
  const size = 64 * 2 ** 20;
  // The scan hashes the held layer under each reading and each reader's keys,
  // 32 times, and the page cap under each reader's keys. The Brotli layer is
  // decoded once, its answer kept, and charged 19 steps for each of the size
  // bytes it reads and an output step for each byte it gives, which for empty
  // metadata blocks is none, so 19 * size steps beyond the hashes. The spare
  // beyond the hashes, 18 * size + size / 2, is eighteen and a half steps a
  // byte read, so a charge of 19 steps a byte is refused by size / 2 steps,
  // and one of 18 steps a byte, or 1, would be read (build issue 142).
  const spare = { scan: 32 * hashSteps(size) + 18 * size + size / 2, page: 2 * hashSteps(size) + 18 * size + size / 2 };
  assert.deepEqual(await withSpare(t, brotliChain(size), 'brotli.pdf', spare), { scan: 'too much work', page: 'too much work' });
});

test('budget: a predictor is charged to the budget of steps for each byte it reads where it reads more than it gives, so 8 MiB of Paeth rows behind a held Flate layer, under 16 readings and both readers\' keys, is refused by the scan and the page cap at a budget their Flate counts and hashes fit with 8 Mi steps to spare', async (t) => {
  const size = 8 * 2 ** 20;
  // The scan hashes the held layer, and what the predictor gives of it for the
  // second Flate layer, which is less, under each reading and each reader's
  // keys, at most 64 times, and the page cap the held layer under each
  // reader's keys.
  const spare = { scan: 64 * hashSteps(size) + size, page: 2 * hashSteps(size) + size };
  assert.deepEqual(await withSpare(t, paethChain(size), 'paeth.pdf', spare), { scan: 'too much work', page: 'too much work' });
});

test('the SHA-256 by which the scan keeps a later Flate layer\'s answer is charged to the budget of steps for each byte it reads, so 16 MiB held for a second Flate layer is refused by the scan at a budget its Flate counts fit with 1 Mi steps to spare, and the page cap, which keeps no later Flate layer\'s answer, reads it', async (t) => {
  const size = 16 * 2 ** 20;
  const bytes = heldChain({ size, fill: 0x04, second: 'FlateDecode', predictor: 1, readings: 1, keys: 1 });
  assert.deepEqual(await withSpare(t, bytes, 'held.pdf', { scan: size / 16, page: size / 16 }), { scan: 'too much work', page: 'read' });
});

test('the SHA-256 by which the scan keeps a later Flate layer\'s answer is charged half a step for each byte it reads, so 4 MiB held for a second Flate layer and hashed once is read by the scan at a budget of its Flate counts and 2 Mi steps, and refused at one step less (build issue 90)', async (t) => {
  const size = 4 * 2 ** 20;
  const bytes = heldChain({ size, fill: 0x04, second: 'FlateDecode', predictor: 1, readings: 1, keys: 1 });
  const calls = watchSteps(t);
  const hashes = t.mock.method(require('node:crypto'), 'createHash');
  smallSteps(t, Infinity);
  await cap.refuseStreamsOverCap(bytes, 'held.pdf');
  assert.deepEqual(hashes.mock.calls.map((c) => c.arguments), [['sha256']]);
  // At an eighth of a step a byte the hash would take 0.5 Mi steps, so the
  // budget one step under 2 Mi steps more than the Flate counts would fit it.
  // The budget holds the floors of the one stream too, of its two layers and
  // of each count (build issue 136).
  const most = calls.reduce((n, c) => n + c.steps, 0) + size / 2 + scannedSteps(1, 2, { flate: calls.length });
  cap.limits.stepsMost = most;
  await cap.refuseStreamsOverCap(bytes, 'held.pdf');
  cap.limits.stepsMost = most - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'held.pdf'), { code: 'too-large', message: tooMuchWork('held.pdf', most - 1) });
});

test('the SHA-256 by which the scan keeps a later Flate layer\'s answer is charged before it runs, so 4 MiB held for a second Flate layer and hashed once is refused by the scan at a budget of its Flate counts and one step under the hash\'s steps, and the hash is not run at that budget (build issue 56)', async (t) => {
  const size = 4 * 2 ** 20;
  const bytes = heldChain({ size, fill: 0x04, second: 'FlateDecode', predictor: 1, readings: 1, keys: 1 });
  const calls = watchSteps(t);
  const hashes = t.mock.method(require('node:crypto'), 'createHash');
  smallSteps(t, Infinity);
  await cap.refuseStreamsOverCap(bytes, 'held.pdf');
  // The scan counts the first Flate layer, charges the hash of the size bytes
  // it gave, runs the hash and counts the second layer, which takes no steps,
  // since bytes of 0x04 are not a zlib stream. So at a budget of the Flate
  // counts and one step under the hash's steps, the hash's charge does not
  // fit, and a scan that charged it after the hash would run the hash first.
  // The budget holds the floors charged before the hash too (build issue 136): those of
  // the one stream, of its two layers and of the first count. The second
  // count's floor is charged after the hash, so the budget holds none of it.
  assert.deepEqual(calls.map((c) => c.steps > 0), [true, false]);
  const most = calls.reduce((n, c) => n + c.steps, 0) + hashSteps(size) + scannedSteps(1, 2, { flate: 1 }) - 1;
  // The hash is run by createHash, so its count at the budget can fail.
  assert.equal(hashes.mock.callCount(), 1);
  hashes.mock.resetCalls();
  cap.limits.stepsMost = most;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'held.pdf'), { code: 'too-large', message: tooMuchWork('held.pdf', most) });
  assert.equal(hashes.mock.callCount(), 0);
});

// The layers pdf-lib decodes other than Flate: LZW, ASCIIHex, ASCII85 and
// RunLength (build issue 55).

// LZW codes, first bit first, at the widths pdf.js and pdf-lib read them under
// /EarlyChange 1: 9 bits after a clear code, and one bit more each time the
// next entry of the table plus one reaches a power of two, at most 12.
function lzwCodes(codes) {
  let width = 9;
  let next = 258;
  let entries = false;
  const bits = [];
  for (const code of codes) {
    for (let i = width - 1; i >= 0; i--) bits.push((code >> i) & 1);
    if (code === 256) {
      [width, next, entries] = [9, 258, false];
      continue;
    }
    if (entries && !((++next + 1) & next)) width = Math.min(Math.floor(Math.log2(next + 1)) + 1, 12);
    entries = true;
  }
  while (bits.length % 8) bits.push(0);
  return Buffer.from(Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((b, bit) => (b << 1) | bit, 0)));
}
// Eight clear codes in 9 bytes, which give nothing.
const CLEAR_CODES = lzwCodes(new Array(8).fill(256));
// LZW whose codes each name the newest entry of the table, one byte longer
// than the entry before it, up to entry 4,095, and then that entry 60,000
// times, each code of 12 bits giving its 3,839 bytes.
const GROWING = lzwCodes([256, 65, ...Array.from({ length: 4096 - 258 }, (_, k) => 258 + k), ...new Array(60000).fill(4095)]);

// bytes coded for each filter pdf-lib decodes other than Flate.
const CODED = {
  LZWDecode: (bytes) => lzwOf(bytes),
  ASCIIHexDecode: (bytes) => Buffer.from(`${bytes.toString('hex')}>`, 'latin1'),
  ASCII85Decode: require('./differential').a85,
  RunLengthDecode: (bytes) => {
    const runs = [];
    for (let i = 0; i < bytes.length; i += 128) {
      const run = bytes.subarray(i, i + 128);
      runs.push(Buffer.from([run.length - 1]), run);
    }
    return Buffer.concat([...runs, Buffer.from([128])]);
  },
};

// How many streams pdf-lib's decoders have decoded whole since this was last
// called, as the scans decode a layer of LZW, ASCIIHex, ASCII85 or RunLength.
function countDecodes(t) {
  const DecodeStream = require('pdf-lib/cjs/core/streams/DecodeStream').default;
  const decode = t.mock.method(DecodeStream.prototype, 'decode');
  let before = 0;
  return () => {
    const got = decode.mock.callCount() - before;
    before += got;
    return got;
  };
}

test('a layer of LZW, ASCIIHex, ASCII85 or RunLength, the first or one after a held Flate layer, is decoded once for each input it is given, over 16 readings and the keys of both readers, in the scan, and in the page cap once for its count and once for the bytes of the page\'s content (build issues 55, 139)', async (t) => {
  const text = Buffer.from('q Q\n'.repeat(1024), 'latin1');
  const decodes = countDecodes(t);
  const got = {};
  for (const [second, code] of Object.entries(CODED)) {
    for (const held of [true, false]) {
      const bytes = heldChain({ plain: code(text), second, predictor: 1, held });
      await cap.refuseStreamsOverCap(bytes, 'layer.pdf');
      const scan = decodes();
      assert.equal(overCap(await PDFDocument.load(bytes)), 0);
      got[`${second}, ${held ? 'after a held Flate layer' : 'the first layer'}`] = { scan, page: decodes() };
    }
  }
  // The page cap decodes the layer once for the stream's count and once
  // more for the content's bytes (build issue 139), since each stream has the keys of
  // both readers: the answer kept under the first reader's keys holds no
  // bytes, and pdf.js's keys, under which the bytes are held, are given it.
  assert.deepEqual(got, Object.fromEntries(Object.keys(got).map((where) => [where, { scan: 1, page: 2 }])));
});

test("budget: a later LZW layer is charged to the budget of steps for each byte it reads, so three streams of 64 MiB of clear codes, which give nothing, each behind a held Flate layer, under 16 readings and both readers' keys, are refused by the scan and the page cap at a budget their Flate counts and hashes fit with 64 Mi steps to spare (build issue 55)", async (t) => {
  const size = 64 * 2 ** 20;
  const bytes = heldChain({ plain: Buffer.alloc(size, CLEAR_CODES), second: 'LZWDecode', predictor: 1, streams: 3 });
  // The scan hashes each stream's held layer under each reading and each
  // reader's keys, 32 times, and the page cap under each reader's keys. The
  // budget fits the Flate counts and the hashes with 64 Mi steps to spare, more
  // than the few hundred bytes the clear codes give are charged, so the LZW
  // layer's input charge is the one cause of the refusal. A budget under the
  // hashes would refuse the file for them alone.
  const spare = { scan: 3 * 32 * hashSteps(size) + size, page: 3 * 2 * hashSteps(size) + size };
  assert.deepEqual(await withSpare(t, bytes, 'lzw.pdf', spare), { scan: 'too much work', page: 'too much work' });
});

// What each filter is given below, and the most it gives of 16,908,288 bytes:
// clear codes, which give nothing but what pdf-lib's LZW decoder gives as it
// reads past the end of the data, at most a block of codes, spaces, which
// ASCIIHex and ASCII85 pass over, and RunLength's literal runs, which give 128
// bytes of each 129.
const LITTLE = {
  LZWDecode: { fill: CLEAR_CODES, gives: 4096 },
  ASCIIHexDecode: { fill: 0x20, gives: 0 },
  ASCII85Decode: { fill: 0x20, gives: 0 },
  RunLengthDecode: { fill: Buffer.concat([Buffer.from([127]), Buffer.alloc(128, 0x41)]), gives: 128 * 2 ** 17 },
};
for (const [second, { fill, gives }] of Object.entries(LITTLE)) {
  test(`a layer of ${second} is charged to the budget of steps for each byte it reads, so 16,908,288 bytes of it behind a held Flate layer are refused by the scan and the page cap at a budget their Flate counts and hashes and what the layer gives fit with half a step a byte read to spare (build issue 55)`, async (t) => {
    const size = 129 * 2 ** 17;
    const bytes = heldChain({ size, fill, second, predictor: 1, readings: 1, keys: 1 });
    const spare = hashSteps(size) + gives + size / 2;
    assert.deepEqual(await withSpare(t, bytes, 'layer.pdf', { scan: spare, page: spare }), { scan: 'too much work', page: 'too much work' });
  });
}

test('budget: what a layer of LZW gives is charged to the budget of steps at a step a byte, so 95,409 bytes of LZW whose codes each name the newest entry, and then the longest again and again, are refused by the scan and the page cap at a budget of 64 Mi steps, and read at the full budget (build issue 55)', async (t) => {
  assert.equal(GROWING.length, 95409);
  const bytes = pageOf(GROWING, '/Filter /LZWDecode');
  assert.deepEqual(await bothScans(bytes, 'grow.pdf'), { scan: 'read', page: 'read' });
  smallSteps(t, 2 ** 26);
  const words = `too-large: ${tooMuchWork('grow.pdf', 2 ** 26)}`;
  assert.deepEqual(await bothScans(bytes, 'grow.pdf'), { scan: words, page: words });
});

test('a first layer of LZW, ASCIIHex, ASCII85 or RunLength is charged for what it reads before it is decoded, so 1,056,768 bytes of each are refused by the scan and the page cap at a budget of half a step a byte, and no decoder runs (build issue 55)', async (t) => {
  const size = 129 * 2 ** 13;
  const decodes = countDecodes(t);
  smallSteps(t, size / 2);
  const got = {};
  for (const [second, { fill }] of Object.entries(LITTLE)) {
    const bytes = heldChain({ size, fill, second, predictor: 1, readings: 1, keys: 1, held: false });
    const verdicts = await bothScans(bytes, 'layer.pdf');
    got[second] = { ...verdicts, decodes: decodes() };
  }
  const words = `too-large: ${tooMuchWork('layer.pdf', size / 2)}`;
  assert.deepEqual(got, Object.fromEntries(Object.keys(LITTLE).map((second) => [second, { scan: words, page: words, decodes: 0 }])));
});

test('what a first layer of RunLength reads past its "endstream" is charged to the budget of steps after the decode, so a stream whose /Length cannot be followed, in a file with a cross-reference stream, and which reads on through 1 MiB of bytes after it, is refused by the scan at a budget of 4 Mi steps, and the same file without that 1 MiB is read (build issue 55)', async (t) => {
  // RunLength reads on through bytes below 128, which are none of them its
  // end of data, so the stream reads every byte after it. The bytes are no
  // comment, since a comment past the 1 MiB a parse reads refuses the file.
  const tail = Buffer.concat([Buffer.alloc(2 ** 20, 0x41), Buffer.from('\n', 'latin1')]);
  const plain = pastEndstream(1);
  const at = plain.indexOf('trailer');
  const long = Buffer.concat([plain.subarray(0, at), tail, plain.subarray(at)]);
  smallSteps(t, 2 ** 22);
  await cap.refuseStreamsOverCap(plain, 'past.pdf');
  await assert.rejects(cap.refuseStreamsOverCap(long, 'past.pdf'), { code: 'too-large', message: tooMuchWork('past.pdf', 2 ** 22) });
});

test('a first Brotli layer is charged before the decode for its data up to its "endstream" only, so 2,000 Brotli streams of 1 KB whose /Length cannot be followed, in a file with a cross-reference stream, each of which ends at its own end of data, are read by the scan at the full budget (build issue 89)', async () => {
  // Each stream's data runs to the end of the file, so a charge on all of it
  // before the decode would charge each stream 19 steps a byte of the rest of
  // the file, some 38 Gi steps between them.
  const run = zlib.brotliCompressSync(seededNoise()(1000), STORED_BROTLI);
  assert.ok(run.length > 1000, `${run.length} bytes`);
  await cap.refuseStreamsOverCap(pastEndstream(2000, { filter: 'BrotliDecode', run }), 'brotli.pdf');
});

test('what a first Brotli layer reads past its "endstream" is charged to the budget of steps after the decode, so a stream whose /Length cannot be followed, in a file with a cross-reference stream, whose data holds "endstream" and reads on through 1 MiB past it, is refused by the scan at a budget of 2 Mi steps, and one that ends at its own end of data before 1 MiB of bytes is read (build issue 89)', async (t) => {
  const noise = seededNoise();
  const far = zlib.brotliCompressSync(Buffer.concat([noise(100), Buffer.from('\nendstream\n'), noise(2 ** 20)]), STORED_BROTLI);
  assert.ok(far.indexOf('endstream') < 200 && far.length > 2 ** 20, `"endstream" at ${far.indexOf('endstream')} of ${far.length} bytes`);
  // The bytes are no comment, since a comment past the 1 MiB a parse reads
  // refuses the file.
  const tail = Buffer.concat([Buffer.alloc(2 ** 20, 0x41), Buffer.from('\n', 'latin1')]);
  const plain = pastEndstream(1, { filter: 'BrotliDecode', run: zlib.brotliCompressSync(Buffer.from('BT ET', 'latin1')) });
  const at = plain.indexOf('trailer');
  const long = Buffer.concat([plain.subarray(0, at), tail, plain.subarray(at)]);
  smallSteps(t, 2 ** 21);
  await cap.refuseStreamsOverCap(long, 'past.pdf');
  await assert.rejects(cap.refuseStreamsOverCap(pastEndstream(1, { filter: 'BrotliDecode', run: far }), 'past.pdf'), { code: 'too-large', message: tooMuchWork('past.pdf', 2 ** 21) });
});

test('what a first Brotli layer that ends in a decode error reads past its "endstream" is charged to the budget of steps after the decode, so a stream whose /Length cannot be followed, in a file with a cross-reference stream, whose data is 1 MiB of Brotli metadata holding "endstream" and then a reserved bit set, is refused by the scan at a budget of 2 Mi steps (build issue 89)', async (t) => {
  // A window of 64 KiB, then a metadata block of 1 MiB of bytes, which the
  // decoder skips in one round with nothing given, then a block header with
  // its reserved bit set, which fails that round. zlib counts no input of a
  // round that fails, so what the decoder read must not come from that count.
  const skip = 2 ** 20 - 1;
  const header = Buffer.from([0b01101100 | ((skip & 1) << 7), (skip >> 1) & 0xff, (skip >> 9) & 0xff, (skip >> 17) & 0x7f]);
  const meta = Buffer.concat([Buffer.from('\nendstream\n'), seededNoise()(2 ** 20 - 11)]);
  const run = Buffer.concat([header, meta, Buffer.from([0b00001110])]);
  assert.throws(() => zlib.brotliDecompressSync(run), { code: 'ERR__ERROR_FORMAT_RESERVED' });
  smallSteps(t, 2 ** 21);
  await assert.rejects(cap.refuseStreamsOverCap(pastEndstream(1, { filter: 'BrotliDecode', run }), 'past.pdf'), { code: 'too-large', message: tooMuchWork('past.pdf', 2 ** 21) });
});

test('budget: what a Brotli layer gives is charged to the budget of steps at a step a byte, so 64 MiB of spaces from under 100 bytes of Brotli at the largest window are refused by the scan and the page cap at a budget of 32 Mi steps, and read at the full budget (build issue 89)', async (t) => {
  const data = zlib.brotliCompressSync(Buffer.alloc(64 * 2 ** 20, 0x20), { params: { [zlib.constants.BROTLI_PARAM_LGWIN]: 24 } });
  assert.ok(data.length < 100, `${data.length} bytes`);
  const bytes = pageOf(data, '/Filter /BrotliDecode');
  assert.deepEqual(await bothScans(bytes, 'grow.pdf'), { scan: 'read', page: 'read' });
  smallSteps(t, 2 ** 25);
  const words = `too-large: ${tooMuchWork('grow.pdf', 2 ** 25)}`;
  assert.deepEqual(await bothScans(bytes, 'grow.pdf'), { scan: words, page: words });
});

test('budget: what a Brotli layer after a held Flate layer gives is charged to the budget of steps at a step a byte, so 64 MiB of spaces from under 100 bytes of Brotli at the largest window, deflated, are refused by the scan and the page cap at a budget of 32 Mi steps, and read at the full budget (build issue 89)', async (t) => {
  const brotli = zlib.brotliCompressSync(Buffer.alloc(64 * 2 ** 20, 0x20), { params: { [zlib.constants.BROTLI_PARAM_LGWIN]: 24 } });
  assert.ok(brotli.length < 100, `${brotli.length} bytes`);
  const bytes = pageOf(zlib.deflateSync(brotli), '/Filter [/FlateDecode /BrotliDecode]');
  assert.deepEqual(await bothScans(bytes, 'grow.pdf'), { scan: 'read', page: 'read' });
  smallSteps(t, 2 ** 25);
  const words = `too-large: ${tooMuchWork('grow.pdf', 2 ** 25)}`;
  assert.deepEqual(await bothScans(bytes, 'grow.pdf'), { scan: words, page: words });
});

// The predictor, read as pdf.js reads it: its parameters, and what it gives.

const MIB = { maxDecoded: 2 ** 20 };
// What the scan and the page cap say of hand.pdf, a pageOf file, when its
// stream decodes past 1 MiB, and when its decoded length cannot be worked out.
const OVER_MIB = {
  scan: 'too-large: hand.pdf has a stream (object 5) that decodes to more than 1,048,576 bytes. Court Bundler stopped rather than read it.',
  page: 'too-large: hand.pdf has content on page 1 that decodes to more than 1,048,576 bytes. Court Bundler stopped rather than read it.',
};
const UNCOUNTED_PAGE = { scan: `unreadable: ${uncounted('a stream (object 5)', 'hand.pdf')}`, page: `unreadable: ${uncounted('the content on page 1', 'hand.pdf')}` };
const READ = { scan: 'read', page: 'read' };
// 3 MiB of content, deflated to a few KB.
const BOMB = zlib.deflateSync(Buffer.concat([Buffer.alloc(3 * 2 ** 20, 0x20), Buffer.from(' BT /F1 12 Tf 10 100 Td (HELLOBOMB) Tj ET', 'latin1')]));
// bytes in PNG rows of `row` bytes, each after a row type of 0, the last
// padded with zeros, and the types given in place of the first rows' types.
function rowsOf(bytes, row, types = []) {
  const out = [];
  for (let i = 0, r = 0; i < bytes.length; i += row, r++) {
    const data = Buffer.alloc(row);
    bytes.copy(data, 0, i, Math.min(i + row, bytes.length));
    out.push(Buffer.from([types[r] || 0]), data);
  }
  return Buffer.concat(out);
}
// bytes coded as LZW, a code of 9 bits for each byte, first bit first, after a
// clear code and again every `every` bytes, then an end of data. At 250 the
// codes stay 9 bits wide under either /EarlyChange. At 254 they do under
// /EarlyChange 0 only, and /EarlyChange 1 reads the clear code after each run
// of 254 bytes as 10 bits wide.
function lzwOf(bytes, every = 250) {
  const codes = [];
  bytes.forEach((b, i) => {
    if (i % every === 0) codes.push(256);
    codes.push(b);
  });
  codes.push(257);
  const bits = codes.map((c) => c.toString(2).padStart(9, '0')).join('');
  return Buffer.from(bits.padEnd(Math.ceil(bits.length / 8) * 8, '0').match(/.{8}/g).map((b) => parseInt(b, 2)));
}

test("a Flate layer inside a Flate layer, behind a predictor whose rows /BPC, /BitsPerComponent or /Colors set, read as pdf.js reads them, is refused by the scan and the page cap at 1 MiB, and pdf.js reads the inner layer's text", async () => {
  for (const [parms, row] of [
    ['<< /Predictor 12 /Columns 2 /BitsPerComponent 16 >>', 4],
    ['<< /Predictor 12 /Columns 2 /BPC 16 >>', 4],
    ['<< /Predictor 12 /Colors 99 >>', 99],
    ['<< /Predictor 12 /Columns 2 /BPC null /BitsPerComponent 16 >>', 2],
    ['<< /Predictor 12 /Columns 2 /BPC 0 /BitsPerComponent 16 >>', 2],
    ['<< /Predictor 10 /Columns 0 /Colors 0 >>', 1],
  ]) {
    const bytes = pageOf(zlib.deflateSync(rowsOf(BOMB, row)), `/Filter [/FlateDecode /FlateDecode] /DecodeParms [${parms} null]`);
    assert.match(await pdfjsText(bytes), /HELLOBOMB/, parms);
    assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB, parms);
  }
});

test('a Flate layer behind an LZW layer whose predictor has /BPC 16 is refused by the scan and the page cap at 1 MiB, and pdf.js reads its text', async () => {
  const bytes = pageOf(lzwOf(rowsOf(BOMB, 4)), '/Filter [/LZWDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 2 /BPC 16 >> null]');
  assert.match(await pdfjsText(bytes), /HELLOBOMB/);
  assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB);
});

test('a few bytes under one Flate layer, behind a PNG or a TIFF predictor whose /Columns makes rows past the cap, are refused by the scan and the page cap at 1 MiB, and the predictor allocates nothing for them, also behind a held layer', async (t) => {
  const predictor = require('../../engine/check/predictor');
  const room = t.mock.method(predictor, 'room');
  for (const parms of ['<< /Predictor 12 /Columns 1048577 >>', '<< /Predictor 2 /Columns 1048577 >>']) {
    const lone = pageOf(zlib.deflateSync(Buffer.from([0, 1, 2])), `/Filter /FlateDecode /DecodeParms ${parms}`);
    assert.deepEqual(await bothScans(lone, 'hand.pdf', MIB), OVER_MIB, parms);
    const held = pageOf(zlib.deflateSync(Buffer.concat([Buffer.from([0]), BOMB.subarray(0, 100)])), `/Filter [/FlateDecode /FlateDecode] /DecodeParms [${parms} null]`);
    assert.deepEqual(await bothScans(held, 'hand.pdf', MIB), OVER_MIB, `${parms}, held`);
  }
  assert.equal(room.mock.callCount(), 0);
  // At the cap, the held layer's one row is allocated, once by each scan, and
  // the stream is read.
  const atCap = pageOf(zlib.deflateSync(Buffer.from([0, 1, 2])), '/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 1048576 >> null]');
  assert.deepEqual(await bothScans(atCap, 'hand.pdf', MIB), READ);
  assert.deepEqual(
    room.mock.calls.map((c) => c.arguments[0]),
    [2 ** 20, 2 ** 20],
  );
});

test('a predictor pdf.js refuses, /Predictor 3 or 16, on a Flate or an LZW layer before a Flate layer, gives nothing, so the scan and the page cap read the stream without reading the inner layer, as pdf.js reads no text', async (t) => {
  const flate = require('../../engine/check/flate-count');
  const counts = t.mock.method(flate, 'flateCount');
  for (const [coded, filter] of [
    [zlib.deflateSync(BOMB), 'FlateDecode'],
    [lzwOf(BOMB), 'LZWDecode'],
  ]) {
    for (const predictor of [3, 16]) {
      const bytes = pageOf(coded, `/Filter [/${filter} /FlateDecode] /DecodeParms [<< /Predictor ${predictor} >> null]`);
      assert.equal(await pdfjsText(bytes), '', `${filter} ${predictor}`);
      assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), READ, `${filter} ${predictor}`);
    }
  }
  assert.equal(counts.mock.calls.filter((c) => BOMB.equals(Buffer.from(c.arguments[0]))).length, 0, 'the inner layer read');
});

test('a predictor whose /Colors is -1 or 1.5, whose bits are 32, whose parameter is a name, a string or an array, whose row length wraps 32 bits, or whose parameter or whose /DecodeParms is by a reference the scan cannot follow is refused by the scan and the page cap as one whose decoded length cannot be worked out, under Flate and under LZW', async () => {
  for (const parms of [
    '<< /Predictor 12 /Colors -1 >>',
    '<< /Predictor 2 /Colors 1.5 >>',
    '<< /Predictor 12 /BitsPerComponent 32 >>',
    '<< /Predictor 12 /Colors 4 /BPC 16 /Columns 33554432 >>',
    '<< /Predictor /Foo /Columns 4 >>',
    '<< /Predictor (12) /Columns 4 >>',
    '<< /Predictor [12] /Columns 4 >>',
    '<< /Predictor 12 /Columns 9 0 R >>',
    '<< /Predictor 9 0 R >>',
    '9 0 R',
  ]) {
    assert.deepEqual(await bothScans(pageOf(zlib.deflateSync(Buffer.from('\x00q Q', 'latin1')), `/Filter /FlateDecode /DecodeParms ${parms}`), 'hand.pdf', MIB), UNCOUNTED_PAGE, parms);
    assert.deepEqual(await bothScans(pageOf(lzwOf(Buffer.from('\x00q Q', 'latin1')), `/Filter /LZWDecode /DecodeParms ${parms}`), 'hand.pdf', MIB), UNCOUNTED_PAGE, `${parms} under LZW`);
  }
  // A chain's parameters by a reference the scan cannot follow, in their array.
  assert.deepEqual(await bothScans(pageOf(zlib.deflateSync(Buffer.from('\x00q Q', 'latin1')), '/Filter [/FlateDecode] /DecodeParms [9 0 R]'), 'hand.pdf', MIB), UNCOUNTED_PAGE, '[9 0 R]');
  // A parameter by a reference the scan cannot follow, where no predictor is
  // set, or where the predictor is one pdf.js refuses and gives nothing for, is read.
  assert.deepEqual(await bothScans(pageOf(zlib.deflateSync(Buffer.from('q Q', 'latin1')), '/Filter /FlateDecode /DecodeParms << /Predictor 1 /Columns 9 0 R >>'), 'hand.pdf', MIB), READ);
  assert.deepEqual(await bothScans(pageOf(zlib.deflateSync(Buffer.from('q Q', 'latin1')), '/Filter /FlateDecode /DecodeParms << /Predictor 3 /Columns 9 0 R >>'), 'hand.pdf', MIB), READ, 'refused');
});

test('a lone Flate stream whose /DecodeParms is by a reference to an ordinary dictionary is read by the scan, and in a file that holds an object stream or a cross-reference stream, where every reference is also read as one the scan cannot follow, is refused by the scan as one whose decoded length cannot be worked out', async () => {
  const data = zlib.deflateSync(rowsOf(Buffer.from('q Q', 'latin1'), 4));
  const dict = `<< /Filter /FlateDecode /DecodeParms 7 0 R /Length ${data.length} >>`;
  const refuse = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', MIB);
  const lost = { name: 'Refusal', code: 'unreadable', message: uncounted('a stream (object 1)', 'hand.pdf'), object: 1 };
  for (const parms of ['<< /Predictor 12 /Columns 4 >>', '<< >>']) {
    const after = `7 0 obj\n${parms}\nendobj\n`;
    await refuse(handMade(dict, data, after));
    for (const marker of ['<< /Type /ObjStm /N 0 /First 0 /Length 0 >>', '<< /Type /XRef /Size 9 /W [1 1 1] /Length 0 >>']) {
      await assert.rejects(refuse(handMade(dict, data, `${after}8 0 obj\n${marker}\nstream\n\nendstream\nendobj\n`)), lost, `${parms} ${marker}`);
    }
  }
});

test("a Flate layer inside a Flate layer behind a /Predictor that is a name, a string or an array, which pdf.js reads as PNG, there or behind a reference, is refused by the scan and the page cap as one whose decoded length cannot be worked out, a null /Predictor is read as none, and pdf.js reads the inner layer's text of each", async () => {
  for (const parms of ['<< /Predictor /Foo /Columns 4 >>', '<< /Predictor (12) /Columns 4 >>', '<< /Predictor [12] /Columns 4 >>']) {
    const bytes = pageOf(zlib.deflateSync(rowsOf(BOMB, 4)), `/Filter [/FlateDecode /FlateDecode] /DecodeParms [${parms} null]`);
    assert.match(await pdfjsText(bytes), /HELLOBOMB/, parms);
    assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), UNCOUNTED_PAGE, parms);
  }
  // The same behind a reference, to the /Predictor or to the /DecodeParms.
  for (const [parms, object] of [
    ['<< /Predictor 6 0 R /Columns 4 >>', '(12)'],
    ['6 0 R', '<< /Predictor /Foo /Columns 4 >>'],
  ]) {
    const data = zlib.deflateSync(rowsOf(BOMB, 4));
    const bytes = pdfOfObjects([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      [`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [${parms} null] /Length ${data.length} >>`, data],
      object,
    ]);
    assert.match(await pdfjsText(bytes), /HELLOBOMB/, `${parms} ${object}`);
    assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), UNCOUNTED_PAGE, `${parms} ${object}`);
  }
  const none = pageOf(zlib.deflateSync(BOMB), '/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor null /Columns 4 >> null]');
  assert.match(await pdfjsText(none), /HELLOBOMB/);
  assert.deepEqual(await bothScans(none, 'hand.pdf', MIB), OVER_MIB);
});

test("a /BPC of false or () behind a reference is read as the default of 8 bits, in place of the /BitsPerComponent 16 after it, as pdf.js reads it, so a Flate layer inside a Flate layer behind the predictor is refused by the scan and the page cap at 1 MiB, and pdf.js reads the inner layer's text", async () => {
  for (const object of ['false', '()']) {
    const data = zlib.deflateSync(rowsOf(BOMB, 2));
    const bytes = pdfOfObjects([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      [`<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 2 /BPC 6 0 R /BitsPerComponent 16 >> null] /Length ${data.length} >>`, data],
      object,
    ]);
    assert.match(await pdfjsText(bytes), /HELLOBOMB/, object);
    assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB, object);
  }
});

test('an LZW layer is decoded with its /EarlyChange, so a Flate layer behind LZW coded for /EarlyChange 0 is refused by the scan and the page cap at 1 MiB, and pdf.js reads its text', async () => {
  // A comment of hashes, which deflate little, comes first, so the bytes the
  // two readings of the LZW layer share inflate to far less than the cap.
  const hashes = Array.from({ length: 64 }, (_, k) => require('node:crypto').createHash('sha256').update(`${k}`).digest('hex')).join('');
  const inner = zlib.deflateSync(Buffer.concat([Buffer.from(`%${hashes}\n`, 'latin1'), zlib.inflateSync(BOMB)]));
  const bytes = pageOf(lzwOf(inner, 254), '/Filter [/LZWDecode /FlateDecode] /DecodeParms [<< /EarlyChange 0 >> null]');
  assert.match(await pdfjsText(bytes), /HELLOBOMB/);
  assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB);
});

// "q Q" coded as LZW, read the same under any early change.
const SMALL_LZW = lzwOf(Buffer.from('q Q', 'latin1'));
// bytes coded as LZW for the early change given, 0 or 1, as a writer codes
// them: each code the longest run its table holds, first bit first, the table
// cleared before it is full. Each code is as wide as pdf.js reads it, from the
// count of the table pdf.js keeps, one entry behind the coder's, and the early
// change added to it.
function lzwEarly(bytes, early) {
  const out = [];
  let bits = 0;
  let held = 0;
  let read = 258;
  let width = 9;
  let first = true;
  const put = (code) => {
    bits = (bits << width) | code;
    held += width;
    while (held >= 8) {
      held -= 8;
      out.push((bits >> held) & 0xff);
    }
    bits &= (1 << held) - 1;
    if (code === 256) {
      [read, width, first] = [258, 9, true];
    } else if (first) {
      first = false;
    } else {
      read++;
      const due = read + early;
      if ((due & (due - 1)) === 0) width = Math.min(Math.log(due) / 0.6931471805599453 + 1, 12) | 0;
    }
  };
  put(256);
  let table = new Map();
  let next = 258;
  let run = bytes[0];
  for (const b of bytes.subarray(1)) {
    const got = table.get(run * 256 + b);
    if (got !== undefined) {
      run = got;
      continue;
    }
    put(run);
    if (next < 4000) {
      table.set(run * 256 + b, next++);
    } else {
      put(256);
      [table, next] = [new Map(), 258];
    }
    run = b;
  }
  put(run);
  put(257);
  if (held) out.push((bits << (8 - held)) & 0xff);
  return Buffer.from(out);
}
// BOMB's 3 MiB of content coded as LZW for an early change of 0, which an
// early change of 1 reads otherwise, and coded for an early change of 1, the
// default, which an early change of 0 reads otherwise.
const ZERO_BOMB = lzwEarly(zlib.inflateSync(BOMB), 0);
const ONE_BOMB = lzwEarly(zlib.inflateSync(BOMB), 1);
// The /EarlyChange values that are there and are neither a number nor true.
const NOT_EARLY = ['null', 'false', '()', '(0)', '(1)', '<30>', '[]', '[0]', '[1]', '/Foo', '<< >>'];
// What bothScans gives for each of keys, as an object, and that object with
// each key given the same verdict.
async function verdicts(keys, bytesOf, options = MIB) {
  const got = {};
  for (const key of keys) got[key] = await bothScans(bytesOf(key), 'hand.pdf', options);
  return got;
}
const each = (keys, verdict) => Object.fromEntries(keys.map((key) => [key, verdict]));

test('an /EarlyChange of null, false, () or [] on an LZW layer, which pdf.js reads as 0, is refused by the scan and the page cap as one whose decoded length cannot be worked out, so a file of under 4,200 bytes whose LZW layer is coded for an early change of 0 is not read, while pdf.js reads the text at the end of its content', async () => {
  const values = ['null', 'false', '()', '[]'];
  const bytesOf = (early) => pageOf(ZERO_BOMB, `/Filter /LZWDecode /DecodeParms << /EarlyChange ${early} >>`);
  for (const early of values) {
    assert.ok(bytesOf(early).length < 4200, `${early}: ${bytesOf(early).length} bytes`);
    assert.match(await pdfjsText(bytesOf(early)), /HELLOBOMB/, early);
  }
  assert.deepEqual(await verdicts(values, bytesOf), each(values, UNCOUNTED_PAGE));
});

test('an /EarlyChange on a lone LZW filter that is there and is neither a number nor true, null, false, a string, an array, a name or a dictionary, is refused by the scan and the page cap as one whose decoded length cannot be worked out, and so is /EarlyChange /Foo on LZW after Flate in a chain, and under the /DP pdf.js reads or the /DecodeParms pdf-lib reads, while on a Flate layer it is read', async () => {
  assert.deepEqual(await verdicts(NOT_EARLY, (early) => pageOf(SMALL_LZW, `/Filter /LZWDecode /DecodeParms << /EarlyChange ${early} >>`)), each(NOT_EARLY, UNCOUNTED_PAGE));
  const chain = pageOf(zlib.deflateSync(SMALL_LZW), '/Filter [/FlateDecode /LZWDecode] /DecodeParms [null << /EarlyChange /Foo >>]');
  assert.deepEqual(await bothScans(chain, 'hand.pdf', MIB), UNCOUNTED_PAGE, 'chain');
  const keyed = ['/DecodeParms << /EarlyChange 1 >> /DP << /EarlyChange /Foo >>', '/DecodeParms << /EarlyChange /Foo >> /DP << /EarlyChange 1 >>'];
  assert.deepEqual(await verdicts(keyed, (parms) => pageOf(SMALL_LZW, `/Filter /LZWDecode ${parms}`)), each(keyed, UNCOUNTED_PAGE));
  const flate = pageOf(zlib.deflateSync(Buffer.from('q Q', 'latin1')), '/Filter /FlateDecode /DecodeParms << /EarlyChange /Foo >>');
  assert.deepEqual(await bothScans(flate, 'hand.pdf', MIB), READ, 'Flate');
});

test('a file of under 700 bytes whose lone LZW layer has /EarlyChange /Foo is refused by the scan and the page cap at the cap of 256 MiB as one whose decoded length cannot be worked out', async () => {
  // pdf.js reads its codes with no bits and never ends, so it is not run here.
  const bytes = pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms << /EarlyChange /Foo >>');
  assert.ok(bytes.length < 700, `${bytes.length} bytes`);
  assert.deepEqual(await bothScans(bytes, 'hand.pdf'), UNCOUNTED_PAGE);
});

test('an /EarlyChange of 0, 1, 2, -1, 1.5 or true on an LZW layer is read as before, so a small stream is read, and BOMB coded in runs that read the same under each is refused by the scan and the page cap at 1 MiB as past the cap, and an LZW layer with no /EarlyChange is read', async () => {
  for (const early of ['0', '1', '2', '-1', '1.5', 'true']) {
    assert.deepEqual(await bothScans(pageOf(SMALL_LZW, `/Filter /LZWDecode /DecodeParms << /EarlyChange ${early} >>`), 'hand.pdf', MIB), READ, early);
    const bomb = pageOf(lzwOf(BOMB), `/Filter [/LZWDecode /FlateDecode] /DecodeParms [<< /EarlyChange ${early} >> null]`);
    assert.deepEqual(await bothScans(bomb, 'hand.pdf', MIB), OVER_MIB, `${early}, BOMB`);
  }
  for (const filter of ['/Filter /LZWDecode', '/Filter /LZWDecode /DecodeParms << >>', '/Filter /LZWDecode /DecodeParms << /Predictor 1 >>']) {
    assert.deepEqual(await bothScans(pageOf(SMALL_LZW, filter), 'hand.pdf', MIB), READ, filter);
  }
});

// Streams whose /DP is null, which pdf.js stores as null and so decodes with no
// parameters, in place of the /DecodeParms that pdf-lib reads.
for (const [place, data, filter, ...after] of [
  ['before /DecodeParms', ONE_BOMB, '/Filter /LZWDecode /DP null /DecodeParms << /EarlyChange 0 >>'],
  ['after /DecodeParms', ONE_BOMB, '/Filter /LZWDecode /DecodeParms << /EarlyChange 0 >> /DP null'],
  ['over a chain of LZW and Flate', lzwOf(BOMB), '/Filter [/LZWDecode /FlateDecode] /DP null /DecodeParms [<< /Predictor 12 /Columns 4 >> null]'],
  ['by a reference to an object that is null', ONE_BOMB, '/Filter /LZWDecode /DP 6 0 R /DecodeParms << /EarlyChange 0 >>', 'null'],
]) {
  test(`a /DP of null ${place} hides no parameters from the count, so a file of under 4,200 bytes that pdf.js decodes to 3 MiB with none is refused by the scan and the page cap at 1 MiB as past the cap, and pdf.js reads the text at its end`, async () => {
    const bytes = pageOf(data, filter, ...after);
    assert.ok(bytes.length < 4200, `${bytes.length} bytes`);
    assert.match(await pdfjsText(bytes), /HELLOBOMB/);
    assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB);
  });
}

test('the same LZW stream under /DecodeParms << /EarlyChange 0 >> and no /DP is read by the scan and the page cap, and pdf.js does not read its text, and a small stream with a /DP of null and no /DecodeParms reads as before, under every reading of the keys', async () => {
  const early = pageOf(ONE_BOMB, '/Filter /LZWDecode /DecodeParms << /EarlyChange 0 >>');
  assert.doesNotMatch(await pdfjsText(early), /HELLOBOMB/);
  assert.deepEqual(await bothScans(early, 'hand.pdf', MIB), READ, 'no /DP');
  assert.deepEqual(await bothScans(pageOf(SMALL_LZW, '/Filter /LZWDecode /DP null'), 'hand.pdf', MIB), READ, 'no /DecodeParms');
});

test("an LZW layer under each reader's keys with another /EarlyChange keeps an answer for each, so BOMB coded for one early change, under /DecodeParms of the other, which pdf-lib's keys read first, and /DP of its own, is refused by the scan and the page cap at 1 MiB, as the first layer and after a Flate layer (build issue 55)", async () => {
  const cases = {
    'coded for 0, the first layer': pageOf(ZERO_BOMB, '/Filter /LZWDecode /DecodeParms << /EarlyChange 1 >> /DP << /EarlyChange 0 >>'),
    'coded for 1, the first layer': pageOf(ONE_BOMB, '/Filter /LZWDecode /DecodeParms << /EarlyChange 0 >> /DP << /EarlyChange 1 >>'),
    'coded for 0, after a Flate layer': pageOf(zlib.deflateSync(ZERO_BOMB), '/Filter [/FlateDecode /LZWDecode] /DecodeParms [null << /EarlyChange 1 >>] /DP [null << /EarlyChange 0 >>]'),
    'coded for 1, after a Flate layer': pageOf(zlib.deflateSync(ONE_BOMB), '/Filter [/FlateDecode /LZWDecode] /DecodeParms [null << /EarlyChange 0 >>] /DP [null << /EarlyChange 1 >>]'),
  };
  const got = {};
  for (const [where, bytes] of Object.entries(cases)) got[where] = await bothScans(bytes, 'hand.pdf', MIB);
  assert.deepEqual(got, each(Object.keys(cases), OVER_MIB));
});

test('a /F of null before a /Filter of /FlateDecode leaves a Flate bomb refused by the scan and the page cap at 1 MiB, and a small Flate stream reads as before, under every reading of the keys', async () => {
  assert.deepEqual(await bothScans(pageOf(zlib.deflateSync(Buffer.from('q Q', 'latin1')), '/F null /Filter /FlateDecode'), 'hand.pdf', MIB), READ, 'small');
  assert.deepEqual(await bothScans(pageOf(BOMB, '/F null /Filter /FlateDecode'), 'hand.pdf', MIB), OVER_MIB, 'bomb');
});

// The scan reads a stream under pdf-lib's keys, /Filter with /DecodeParms, and
// under pdf.js's, /F with /DP. With /F null kept as there, pdf.js's reading has
// no filter. Read as absent, it would pair /Filter with /DP, a pairing neither
// reader takes, and refuse the stream for a predictor that nothing applies.
test('a /F of null and a null /DecodeParms, with a /DP whose predictor makes rows past the cap, leave a small Flate stream read by the scan and the page cap at 1 MiB', async () => {
  const bytes = pageOf(zlib.deflateSync(Buffer.from([0, 1, 2])), '/F null /Filter /FlateDecode /DecodeParms null /DP << /Predictor 12 /Columns 1048577 >>');
  assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), READ);
});

// A /F by a reference to a null counts as there too. pdf.js's reading then has
// a filter that is not a name, which the scan tries as Flate, and Flate fails at
// once on LZW data. Read as absent, the stream would be counted as LZW under the
// /DP, which pdf.js does not apply, and refused.
test('a /F by a reference to an object that is null before a /Filter of /LZWDecode, with a null /DecodeParms and a /DP of /EarlyChange 0 over LZW coded for 0, is read by the scan and the page cap at 1 MiB, and pdf.js does not read its text', async () => {
  const bytes = pageOf(ZERO_BOMB, '/F 6 0 R /Filter /LZWDecode /DecodeParms null /DP << /EarlyChange 0 >>', 'null');
  assert.doesNotMatch(await pdfjsText(bytes), /HELLOBOMB/);
  assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), READ);
});

test('an /EarlyChange on an LZW layer by a reference the scan cannot follow is refused by the scan and the page cap as one whose decoded length cannot be worked out, on a lone LZW filter and on LZW after Flate in a chain', async () => {
  assert.deepEqual(await bothScans(pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms << /EarlyChange 9 0 R >>'), 'hand.pdf', MIB), UNCOUNTED_PAGE, 'lone');
  const chain = pageOf(zlib.deflateSync(SMALL_LZW), '/Filter [/FlateDecode /LZWDecode] /DecodeParms [null << /EarlyChange 9 0 R >>]');
  assert.deepEqual(await bothScans(chain, 'hand.pdf', MIB), UNCOUNTED_PAGE, 'chain');
});

test('an /EarlyChange that is neither a number nor true is refused by the scan and the page cap as one whose decoded length cannot be worked out on LZW at place 0 or place 2 of a chain of three, and on a lone filter by a reference the scan cannot follow, which the scan tries as each filter it decodes, LZW among them', async () => {
  const deflatedTwice = (bytes) => zlib.deflateSync(zlib.deflateSync(bytes));
  const rows = new Map([
    ['place 0', () => pageOf(lzwOf(deflatedTwice(Buffer.from('q Q', 'latin1'))), '/Filter [/LZWDecode /FlateDecode /FlateDecode] /DecodeParms [<< /EarlyChange null >> null null]')],
    ['place 2', () => pageOf(deflatedTwice(SMALL_LZW), '/Filter [/FlateDecode /FlateDecode /LZWDecode] /DecodeParms [null null << /EarlyChange () >>]')],
    ['lost filter', () => pageOf(SMALL_LZW, '/Filter 9 0 R /DecodeParms << /EarlyChange /Foo >>')],
  ]);
  assert.deepEqual(await verdicts([...rows.keys()], (key) => rows.get(key)()), each([...rows.keys()], UNCOUNTED_PAGE));
});

test('an /EarlyChange on an LZW layer behind a reference the scan follows, to the value, to the /DecodeParms that holds it or to a chain entry of /DecodeParms, is refused by the scan and the page cap as one whose decoded length cannot be worked out where it is not a number, true among them, so the file of under 4,200 bytes with [] there is not read, while pdf.js reads the text at the end of its content, and a number there is read', async () => {
  // Behind a reference the scan reads any value that is not a number or null
  // as true, so a true there cannot be told from (0) or [0].
  const lone = (parms) => (object) => pageOf(SMALL_LZW, `/Filter /LZWDecode /DecodeParms ${parms}`, object);
  const chain = (object) => pageOf(zlib.deflateSync(SMALL_LZW), '/Filter [/FlateDecode /LZWDecode] /DecodeParms [null 6 0 R]', object);
  const cases = new Map([
    ...['null', '(0)', '[]', '/Foo', '<< >>', 'true'].map((early) => [`<< /EarlyChange 6 0 R >> to ${early}`, () => lone('<< /EarlyChange 6 0 R >>')(early)]),
    ...['null', '()', '(0)', '[]', '[0]', '/Foo', '<< >>', 'true'].map((early) => [`6 0 R to << /EarlyChange ${early} >>`, () => lone('6 0 R')(`<< /EarlyChange ${early} >>`)]),
    ...['(0)', 'true'].map((early) => [`[null 6 0 R] to << /EarlyChange ${early} >>`, () => chain(`<< /EarlyChange ${early} >>`)]),
  ]);
  assert.deepEqual(await verdicts([...cases.keys()], (key) => cases.get(key)()), each([...cases.keys()], UNCOUNTED_PAGE));
  const bomb = pageOf(ZERO_BOMB, '/Filter /LZWDecode /DecodeParms 6 0 R', '<< /EarlyChange [] >>');
  assert.ok(bomb.length < 4200, `${bomb.length} bytes`);
  assert.match(await pdfjsText(bomb), /HELLOBOMB/);
  assert.deepEqual(await bothScans(bomb, 'hand.pdf', MIB), UNCOUNTED_PAGE, 'bomb');
  for (const bytes of [lone('<< /EarlyChange 6 0 R >>')('0'), lone('6 0 R')('<< /EarlyChange 1 >>'), chain('<< /EarlyChange 1 >>')]) {
    assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), READ);
  }
});

test('a PNG row of a type pdf.js does not know, after two rows that hold a Flate layer, ends the rows there, and the two rows are read, so the inner layer is refused by the scan and the page cap at 1 MiB, under Flate and under LZW', async () => {
  const row = Math.ceil(BOMB.length / 2);
  const rows = Buffer.concat([rowsOf(BOMB, row), Buffer.from([7]), Buffer.alloc(row, 0x41), Buffer.from([0]), Buffer.alloc(row, 0x42)]);
  for (const [data, filter] of [
    [zlib.deflateSync(rows), 'FlateDecode'],
    [lzwOf(rows), 'LZWDecode'],
  ]) {
    const bytes = pageOf(data, `/Filter [/${filter} /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns ${row} >> null]`);
    assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB, filter);
  }
});

test('a predictor is charged to the budget of steps on the larger of what it reads and what it gives, so 3 bytes behind a held Flate layer that give a short row of 16 MiB are refused by the scan and the page cap at a budget their Flate counts and hashes fit with 1 Mi steps to spare', async (t) => {
  const size = 16 * 2 ** 20;
  const data = zlib.deflateSync(Buffer.from([0, 1, 2]));
  const bytes = pageOf(data, `/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns ${size} >> null]`);
  // The scan hashes the row it gives for the second Flate layer's answer, and
  // each scan hashes the held layer's 3 bytes.
  const spare = { scan: hashSteps(size) + 2 + 2 ** 20, page: 1 + 2 ** 20 };
  assert.deepEqual(await withSpare(t, bytes, 'short.pdf', spare), { scan: 'too much work', page: 'too much work' });
});

test('a predictor is charged 16 steps for each byte of the larger of what it reads and what it gives, so 3 bytes behind a held Flate layer that give a short row of 16 MiB are refused by the scan and the page cap at a budget their Flate counts and hashes fit with 15.5 steps a byte of the row to spare, and read with 16.5 (build issue 142)', async (t) => {
  const size = 16 * 2 ** 20;
  const data = zlib.deflateSync(Buffer.from([0, 1, 2]));
  const bytes = pageOf(data, `/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns ${size} >> null]`);
  // The scan hashes the row it gives for the second Flate layer's answer, and
  // each scan hashes the held layer's 3 bytes. A Flate count's steps hang on
  // the counts before it, so the budgets are half a step a byte either side.
  const spare = (perByte) => ({ scan: hashSteps(size) + 2 + perByte * size, page: 1 + perByte * size });
  assert.deepEqual(await withSpare(t, bytes, 'short.pdf', spare(15.5)), { scan: 'too much work', page: 'too much work' });
  cap.limits.stepsMost = 2 ** 30;
  assert.deepEqual(await withSpare(t, bytes, 'short.pdf', spare(16.5)), READ);
});

test('a predictor behind an LZW layer is charged to the budget of steps as one behind a Flate layer is, so 3 bytes of LZW that give a short row of 16 MiB are refused by the scan and the page cap at a budget their Flate counts and hashes fit with 1 Mi steps to spare', async (t) => {
  const size = 16 * 2 ** 20;
  const bytes = pageOf(lzwOf(Buffer.from([0, 1, 2])), `/Filter [/LZWDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns ${size} >> null]`);
  const spare = { scan: hashSteps(size) + 2 + 2 ** 20, page: 1 + 2 ** 20 };
  assert.deepEqual(await withSpare(t, bytes, 'short.pdf', spare), { scan: 'too much work', page: 'too much work' });
});

test('a predictor set on ASCIIHex, which pdf.js does not undo, leaves a Flate layer after it to be read, so the scan and the page cap refuse it at 1 MiB, and one pdf.js could not read under Flate is read', async () => {
  const hex = (bytes) => Buffer.from(`${bytes.toString('hex')}>`, 'latin1');
  const bytes = pageOf(hex(BOMB), '/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [<< /Predictor 12 >> null]');
  assert.match(await pdfjsText(bytes), /HELLOBOMB/);
  assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB);
  assert.deepEqual(await bothScans(pageOf(hex(Buffer.from('q Q', 'latin1')), '/Filter /ASCIIHexDecode /DecodeParms << /Predictor 12 /Colors -1 >>'), 'hand.pdf', MIB), READ);
});

test('what a predictor gives counts toward the bytes the scan reads of one file, so five streams of a short row of 0.9 MiB each, under a cap of 1 MiB, pass a budget of 4 MiB between them, and four do not', async (t) => {
  smallBudget(t, 4 * 2 ** 20);
  // 2 KB that deflate to too much to be passed over unread, as one PNG row.
  const row = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i ? (i * 2654435761) >>> 24 : 0)));
  const data = zlib.deflateSync(row);
  assert.ok(data.length * 1032 > 2 ** 20);
  const streams = (n) =>
    pdfOfObjects([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      ...Array.from({ length: n }, () => [`<< /Filter /FlateDecode /DecodeParms << /Predictor 10 /Columns 943718 >> /Length ${data.length} >>`, data]),
    ]);
  await cap.refuseStreamsOverCap(streams(4), 'rows.pdf', MIB);
  await assert.rejects(cap.refuseStreamsOverCap(streams(5), 'rows.pdf', MIB), { code: 'too-large', message: 'rows.pdf decodes to more than the 4,194,304 bytes Court Bundler reads of one file. Court Bundler stopped rather than read it.' });
});

test('a predictor counts toward the bytes the scan reads of one file only what it gives past the layer it undoes, and gives none back where it gives less, so a lone Flate stream of PNG rows that decodes to S bytes is read by the scan and the page cap at a budget of S + 1, and refused by the scan at S - 1, two such streams are read by the scan at 2S and refused at 2S - 1, and pdf.js reads its text', async (t) => {
  smallCap(t);
  const text = Buffer.concat([Buffer.alloc(SMALL / 2, 0x20), Buffer.from(' BT /F1 12 Tf 72 700 Td (SYNTHETIC TEST DOCUMENT) Tj ET ', 'latin1')]);
  const rows = rowsOf(text, 4);
  const data = zlib.deflateSync(rows);
  // Too much to be passed over unread at the small cap.
  assert.ok(data.length * 1032 + 0xffff > SMALL);
  const bytes = pageOf(data, '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >>');
  assert.match(await pdfjsText(bytes), /SYNTHETIC TEST DOCUMENT/);
  smallBudget(t, rows.length + 1);
  assert.deepEqual(await bothScans(bytes, 'rows.pdf'), READ);
  const refused = (most) => ({ code: 'too-large', message: `rows.pdf decodes to more than the ${count(most)} bytes Court Bundler reads of one file. Court Bundler stopped rather than read it.` });
  cap.limits.decodedMost = rows.length - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'rows.pdf'), refused(rows.length - 1));
  const two = pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
    ...Array.from({ length: 2 }, () => [`<< /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >> /Length ${data.length} >>`, data]),
  ]);
  cap.limits.decodedMost = 2 * rows.length;
  await cap.refuseStreamsOverCap(two, 'rows.pdf');
  cap.limits.decodedMost = 2 * rows.length - 1;
  await assert.rejects(cap.refuseStreamsOverCap(two, 'rows.pdf'), refused(2 * rows.length - 1));
});

test('a predictor that gives more than the layer it undoes counts toward the bytes the scan reads of one file what it gives past that layer, so 3 bytes behind a /Columns of 60,000 that give a row of 60,000 are read by the scan at a budget of 60,000 and refused at 59,999, and the page cap, which has no budget of bytes, reads them', async (t) => {
  smallCap(t);
  const data = zlib.deflateSync(Buffer.from([0, 1, 2]));
  const bytes = pageOf(data, '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 60000 >>');
  smallBudget(t, 60000);
  assert.deepEqual(await bothScans(bytes, 'row.pdf'), READ);
  cap.limits.decodedMost = 59999;
  assert.deepEqual(await bothScans(bytes, 'row.pdf'), { scan: 'too-large: row.pdf decodes to more than the 59,999 bytes Court Bundler reads of one file. Court Bundler stopped rather than read it.', page: 'read' });
});

test("a predictor whose row passes a stream's cap counts toward the bytes the scan reads of one file only up to just past that cap, so 3 bytes behind a /Columns of 100,000 at a budget of the cap and 1 are refused as a stream past the cap, and at the cap as a file past its budget", async (t) => {
  smallCap(t);
  const data = zlib.deflateSync(Buffer.from([0, 1, 2]));
  const bytes = pageOf(data, '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 100000 >>');
  smallBudget(t, SMALL + 1);
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'row.pdf'), {
    name: 'Refusal',
    code: 'too-large',
    message: 'row.pdf has a stream (object 5) that decodes to more than 65,536 bytes. Court Bundler stopped rather than read it.',
    object: 5,
  });
  cap.limits.decodedMost = SMALL;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'row.pdf'), {
    name: 'Refusal',
    code: 'too-large',
    message: 'row.pdf decodes to more than the 65,536 bytes Court Bundler reads of one file. Court Bundler stopped rather than read it.',
  });
});

test('the scan keeps a predictor\'s answer under its /BPC, so /BPC 8 and /BPC 16 on the same bytes are undone once each, and the page cap reads one of them', async (t) => {
  const plain = Buffer.alloc(64 * 1024);
  const data = zlib.deflateSync(plain);
  const object = (n, body) => Buffer.from(`${n} 0 obj\n${body}\nendobj\n`, 'latin1');
  const bytes = Buffer.concat([
    Buffer.from('%PDF-1.7\n', 'latin1'),
    object(1, '<< /Type /Catalog /Pages 2 0 R >>'),
    object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'),
    Buffer.from(`4 0 obj\n<< /Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 4 /BPC 7 0 R >> null] /Length ${data.length} >>\nstream\n`, 'latin1'),
    data,
    Buffer.from('\nendstream\nendobj\n', 'latin1'),
    object(7, '8'),
    object(7, '16'),
    Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
  ]);
  const taken = countWork(t);
  await cap.refuseStreamsOverCap(bytes, 'bpc.pdf');
  assert.deepEqual(taken(), { brotli: 0, unpredict: 2 }, 'the scan');
  assert.equal(overCap(await PDFDocument.load(bytes)), 0);
  assert.deepEqual(taken(), { brotli: 0, unpredict: 1 }, 'the page cap');
});

// Build issue 71: numerals that pdf.js and pdf-lib read two ways. pdf.js builds a number
// a digit at a time and pdf-lib reads a numeral's text with Number, so pdf.js
// reads LONG as another number, and ONE_DOT as NaN where pdf-lib reads 1.
const LONG = '95856742788586415897161';
const ONE_DOT = `1.${'0'.repeat(400)}`;
// What the scan and the page cap say of hand.pdf when it holds such a numeral
// where they take a number: the words of a name read two ways.
const TWO_WAYS = { scan: 'unreadable: hand.pdf cannot be read as a PDF', page: 'unreadable: hand.pdf cannot be read as a PDF' };
// The keys of /DecodeParms the scan takes a number from.
const NUMBER_KEYS = ['EarlyChange', 'Predictor', 'Colors', 'BPC', 'BitsPerComponent', 'Columns'];
// The parameters that set key to value, under a PNG predictor where key is the
// predictor's and not /Predictor itself, and the filter and data they are read
// on: LZW for /EarlyChange and Flate for the rest.
const parmsOf = (key, value) => (key === 'EarlyChange' || key === 'Predictor' ? `/${key} ${value}` : `/Predictor 12 /${key} ${value}`);
const layerOf = (key) => (key === 'EarlyChange' ? { filter: '/LZWDecode', data: SMALL_LZW } : { filter: '/FlateDecode', data: zlib.deflateSync(rowsOf(Buffer.from('q Q', 'latin1'), 1)) });
// Each form in which the scan meets key's value: in /DecodeParms, in the /DP
// pdf.js reads, after a /DP of null or by a reference to a null, by a
// reference to the value, by a reference to /DecodeParms, in a chain's entry,
// and in a chain's entry by a reference. Each gives a pageOf file.
function formsOf(key, value) {
  const { filter, data } = layerOf(key);
  const p = parmsOf(key, value);
  return new Map([
    ['in /DecodeParms', () => pageOf(data, `/Filter ${filter} /DecodeParms << ${p} >>`)],
    ['in /DP', () => pageOf(data, `/Filter ${filter} /DP << ${p} >>`)],
    ['after /DP null', () => pageOf(data, `/Filter ${filter} /DP null /DecodeParms << ${p} >>`)],
    ['after a /DP by a reference to a null', () => pageOf(data, `/Filter ${filter} /DP 6 0 R /DecodeParms << ${p} >>`, 'null')],
    ['by a reference to the value', () => pageOf(data, `/Filter ${filter} /DecodeParms << ${parmsOf(key, '6 0 R')} >>`, value)],
    ['by a reference to /DecodeParms', () => pageOf(data, `/Filter ${filter} /DecodeParms 6 0 R`, `<< ${p} >>`)],
    ['in a chain entry', () => pageOf(zlib.deflateSync(data), `/Filter [/FlateDecode ${filter}] /DecodeParms [null << ${p} >>]`)],
    ['in a chain entry by a reference', () => pageOf(zlib.deflateSync(data), `/Filter [/FlateDecode ${filter}] /DecodeParms [null 6 0 R]`, `<< ${p} >>`)],
  ]);
}

for (const key of NUMBER_KEYS) {
  for (const form of formsOf(key, '1').keys()) {
    test(`build issue 71: /${key} ${form}, of ${LONG} or of 1. and 400 zeros, which pdf.js and pdf-lib read as two numbers, is refused by the scan and the page cap as unreadable, and /${key} 1 there is read`, async () => {
      assert.deepEqual(await bothScans(formsOf(key, LONG).get(form)(), 'hand.pdf', MIB), TWO_WAYS, 'LONG');
      assert.deepEqual(await bothScans(formsOf(key, ONE_DOT).get(form)(), 'hand.pdf', MIB), TWO_WAYS, 'ONE_DOT');
      assert.deepEqual(await bothScans(formsOf(key, '1').get(form)(), 'hand.pdf', MIB), READ, '1');
    });
  }
}

test('build issue 71: /Colors of 95856742788586415897161 or of 1. and 400 zeros in a /DecodeParms held in an object stream is refused by the page cap as unreadable, and /Colors 1 there is read', async () => {
  const { objectStreamOf } = require('./differential');
  const data = zlib.deflateSync(rowsOf(Buffer.from('q Q', 'latin1'), 1));
  const held = (value) => pageOf(data, '/Filter /FlateDecode /DecodeParms 9 0 R', objectStreamOf([[9, `<< /Predictor 12 /Colors ${value} >>`]]));
  const page = async (bytes) => {
    try {
      refuseOverCap(await PDFDocument.load(bytes), 'hand.pdf', MIB);
      return 'read';
    } catch (error) {
      return `${error.code}: ${error.message}`;
    }
  };
  assert.equal(await page(held(LONG)), TWO_WAYS.page, 'LONG');
  assert.equal(await page(held(ONE_DOT)), TWO_WAYS.page, 'ONE_DOT');
  assert.equal(await page(held('1')), 'read', '1');
});

test('build issue 71: a /Length by a reference to an object defined twice, once as a number pdf.js and pdf-lib read two ways, is refused by the scan as unreadable whichever definition comes first', async () => {
  const length = zlib.deflateSync(Buffer.from('q Q', 'latin1')).length;
  const twice = (first, second) => Buffer.from(lengthPage('6 0 R', first).toString('latin1').replace('xref\n', `6 0 obj\n${second}\nendobj\nxref\n`), 'latin1');
  for (const [order, bytes] of [
    ['the real length first', twice(String(length), ONE_DOT)],
    ['ONE_DOT first', twice(ONE_DOT, String(length))],
  ]) {
    assert.equal((await bothScans(bytes, 'hand.pdf', MIB)).scan, TWO_WAYS.scan, order);
  }
});

test('build issue 71: a %PDF- version whose minor number pdf.js and pdf-lib would read as two numbers leaves the file read by the scan and the page cap, which take no number from it', async () => {
  const bytes = Buffer.from(pageOf(zlib.deflateSync(Buffer.from('q Q', 'latin1'))).toString('latin1').replace('%PDF-1.4', '%PDF-1.37369060844577267'), 'latin1');
  assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), READ);
});

// The scan parses at most 1 MiB from where an object starts, so a numeral that
// runs past that is cut short there for pdf-lib's parser, where pdf.js reads it
// whole.
test('build issue 71: a numeral in an object a reference names that runs past the 1 MiB the scan parses of it is refused by the scan as unreadable, as 10 cut to 1 and 1. and 400 zeros cut to 1.00', async () => {
  for (const [numeral, spaces] of [
    ['10', 2 ** 20 - 2],
    [ONE_DOT, 2 ** 20 - 5],
  ]) {
    const bytes = pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms << /EarlyChange 6 0 R >>', `${' '.repeat(spaces)}${numeral}`);
    assert.equal((await bothScans(bytes, 'hand.pdf', MIB)).scan, TWO_WAYS.scan, numeral.slice(0, 4));
  }
});

test("build issue 71: a second load of decode-cap.js wraps pdf-lib's parsers no second time, and the page cap of each load refuses a numeral read two ways", async () => {
  const { PDFParser } = require('pdf-lib');
  const file = require.resolve('../../engine/check/decode-cap');
  const first = require.cache[file];
  const wrapped = PDFParser.prototype.parseNumberOrRef;
  delete require.cache[file];
  try {
    const again = require(file);
    assert.equal(PDFParser.prototype.parseNumberOrRef, wrapped);
    const bytes = pageOf(SMALL_LZW, `/Filter /LZWDecode /DecodeParms << /EarlyChange ${ONE_DOT} >>`);
    for (const [load, module] of [
      ['first', cap],
      ['second', again],
    ]) {
      const pdf = await PDFDocument.load(bytes);
      assert.throws(() => module.refuseOverCap(pdf, 'hand.pdf', MIB), { code: 'unreadable', message: 'hand.pdf cannot be read as a PDF' }, load);
    }
  } finally {
    require.cache[file] = first;
  }
});

test('build issue 71: a file of under 1,100 bytes whose lone LZW layer has /EarlyChange of 1. and 400 zeros, which pdf.js reads as NaN, is refused by the scan and the page cap as unreadable at the cap of 256 MiB', async () => {
  // Build issue 71 found that pdf.js never ends on an early change of NaN, so it is not
  // run here.
  const bytes = pageOf(SMALL_LZW, `/Filter /LZWDecode /DecodeParms << /EarlyChange ${ONE_DOT} >>`);
  assert.ok(bytes.length < 1100, `${bytes.length} bytes`);
  assert.deepEqual(await bothScans(bytes, 'hand.pdf'), TWO_WAYS);
});

// A one-page PDF whose content, object 5, is a few bytes of Flate under the
// /Length given, with any objects given after it.
const lengthPage = (length, ...after) =>
  pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    [`<< /Filter /FlateDecode /Length ${length} >>`, zlib.deflateSync(Buffer.from('q Q', 'latin1'))],
    ...after,
  ]);

test('build issue 71: a /Length that pdf.js and pdf-lib read as two numbers, written there or by a reference, is refused by the scan and the page cap as unreadable, and the real length there or by a reference is read', async () => {
  const length = zlib.deflateSync(Buffer.from('q Q', 'latin1')).length;
  const cases = new Map([
    ['LONG', () => lengthPage(LONG)],
    ['ONE_DOT', () => lengthPage(ONE_DOT)],
    ['the length and 400 zeros', () => lengthPage(`${length}.${'0'.repeat(400)}`)],
    ['LONG by a reference', () => lengthPage('6 0 R', LONG)],
    ['ONE_DOT by a reference', () => lengthPage('6 0 R', ONE_DOT)],
  ]);
  assert.deepEqual(await verdicts([...cases.keys()], (c) => cases.get(c)()), each([...cases.keys()], TWO_WAYS));
  assert.deepEqual(await bothScans(lengthPage(length), 'hand.pdf', MIB), READ, 'there');
  assert.deepEqual(await bothScans(lengthPage('6 0 R', String(length)), 'hand.pdf', MIB), READ, 'by a reference');
});

test('build issue 71: a numeral that pdf.js and pdf-lib read as two numbers where the scan takes no number from it, in a /MediaBox or under a key of a stream that no reader decodes with, leaves the file read by the scan and the page cap', async () => {
  const data = zlib.deflateSync(Buffer.from('q Q', 'latin1'));
  for (const value of [LONG, ONE_DOT]) {
    const box = Buffer.from(pageOf(data).toString('latin1').replace('/MediaBox [0 0 595 842]', `/MediaBox [0 0 ${value} 842]`), 'latin1');
    assert.deepEqual(await bothScans(box, 'hand.pdf', MIB), READ, `/MediaBox, ${value.slice(0, 12)}`);
    assert.deepEqual(await bothScans(pageOf(data, `/Filter /FlateDecode /X ${value}`), 'hand.pdf', MIB), READ, `/X, ${value.slice(0, 12)}`);
  }
});

// Numerals that pdf.js ends at another byte than pdf-lib: pdf-lib ends 1.5-3
// before its minus, which pdf.js passes over to read 1.53, and pdf-lib ends
// 0.0-1 at its minus too, where pdf.js reads 0.01.
test('build issue 71: a numeral that pdf.js ends at another byte than pdf-lib is refused by the scan and the page cap as unreadable wherever the scan meets it, in a page\'s /MediaBox, in an array in a stream\'s dictionary, and by a reference to the value of /EarlyChange', async () => {
  const data = zlib.deflateSync(Buffer.from('q Q', 'latin1'));
  const cases = new Map([
    ['/MediaBox', () => Buffer.from(pageOf(data).toString('latin1').replace('/MediaBox [0 0 595 842]', '/MediaBox [0 0 595.5-3 842]'), 'latin1')],
    ['an array in a stream', () => pageOf(data, '/Filter /FlateDecode /X [1.5-3]')],
    ['/EarlyChange by a reference', () => pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms << /EarlyChange 6 0 R >>', '0.0-1')],
  ]);
  assert.deepEqual(await verdicts([...cases.keys()], (c) => cases.get(c)()), each([...cases.keys()], TWO_WAYS));
  assert.deepEqual(await bothScans(pageOf(data, '/Filter /FlateDecode /X [1.5 -3]'), 'hand.pdf', MIB), READ, 'with a space');
});

test('build issue 71: a reference whose object number or generation pdf.js and pdf-lib read as two numbers is refused by the scan and the page cap as unreadable, where pdf.js reads 6. and 400 zeros as NaN, so as no reference, and 37369060844577267 as 37369060844577270, and the same reference written plainly is read', async () => {
  const cases = new Map([
    ['the object number', () => pageOf(SMALL_LZW, `/Filter /LZWDecode /DecodeParms 6.${'0'.repeat(400)} 0 R`, '<< /EarlyChange 1 >>')],
    ['the generation', () => pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms 6 37369060844577267 R', '<< /EarlyChange 1 >>')],
  ]);
  assert.deepEqual(await verdicts([...cases.keys()], (c) => cases.get(c)()), each([...cases.keys()], TWO_WAYS));
  assert.deepEqual(await bothScans(pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms 6 0 R', '<< /EarlyChange 1 >>'), 'hand.pdf', MIB), READ);
});

// Number reads the generation 37369060844577267 as 37369060844577260, which
// a reference's 37369060844577260 is to both readers, and pdf.js reads it as
// 37369060844577270, so the header is object 6 of that reference to the scan
// and to pdf-lib and not to pdf.js.
test('build issue 71: an object header whose generation pdf.js and pdf-lib read as two numbers, for an object a reference names, is refused by the scan and the page cap as unreadable, and the header whose generation both read alike is read', async () => {
  const withGeneration = (header) => Buffer.from(pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms 6 37369060844577260 R', '<< /EarlyChange 1 >>').toString('latin1').replace('6 0 obj', `6 ${header} obj`), 'latin1');
  assert.deepEqual(await bothScans(withGeneration('37369060844577267'), 'hand.pdf', MIB), TWO_WAYS, 'read two ways');
  assert.deepEqual(await bothScans(withGeneration('37369060844577260'), 'hand.pdf', MIB), READ, 'read alike');
});

// The scan reads each definition of a number, where pdf-lib keeps the last and
// pdf.js takes the one its cross-reference table names, here the first.
test('build issue 71: a number read two ways by a reference that two objects define is refused by the scan as unreadable whichever definition comes first', async () => {
  const twice = (first, second) => {
    const text = pageOf(SMALL_LZW, '/Filter /LZWDecode /DecodeParms << /EarlyChange 6 0 R >>', first).toString('latin1');
    return Buffer.from(text.replace('xref\n', `6 0 obj\n${second}\nendobj\nxref\n`), 'latin1');
  };
  for (const [order, bytes] of [
    ['1 first', twice('1', ONE_DOT)],
    ['ONE_DOT first', twice(ONE_DOT, '1')],
  ]) {
    assert.equal((await bothScans(bytes, 'hand.pdf', MIB)).scan, TWO_WAYS.scan, order);
  }
});

// Build issue 54: a chain longer than any reader needs, and a stream with more
// readings than the scan takes, refused with words that claim no length.

// The /Filter of a chain of n Flate filters, and any objects after the stream,
// in each form the scan and the page cap can meet the chain in.
const CHAIN_FORMS = {
  'the array written there': (n) => [`/Filter [${'/FlateDecode '.repeat(n)}]`],
  'each entry a null written there': (n) => [`/Filter [${'null '.repeat(n)}]`],
  'the array by a reference': (n) => ['/Filter 6 0 R', `[${'/FlateDecode '.repeat(n)}]`],
  'each entry by a reference': (n) => [`/Filter [${'6 0 R '.repeat(n)}]`, '/FlateDecode'],
  'each entry by a reference to a null': (n) => [`/Filter [${'6 0 R '.repeat(n)}]`, 'null'],
};
// A pageOf file whose content is 1 KiB of spaces under n Flate layers, its
// chain in the form given.
const chainPage = (form, n) => pageOf(layered(Buffer.alloc(1024, 0x20), n), ...CHAIN_FORMS[form](n));

test('build issue 54: a chain of 33 filters is refused by the scan and the page cap as one whose decoded length cannot be worked out, naming its object and its page, and a chain of 32 is read by both, with the array written there or by a reference, each entry a null written there, and each entry by a reference to a filter or to a null', async () => {
  const forms = Object.keys(CHAIN_FORMS);
  assert.deepEqual(await verdicts(forms, (form) => chainPage(form, 33)), each(forms, UNCOUNTED_PAGE));
  assert.deepEqual(await verdicts(forms, (form) => chainPage(form, 32)), each(forms, READ));
});

// A pageOf file whose content has the data and the filter given, with object 6
// defined once for each of defs, in order.
const definedEach = (data, filter, defs) => Buffer.from(pageOf(data, filter, defs[0]).toString('latin1').replace('xref\n', `${defs.slice(1).map((d) => `6 0 obj\n${d}\nendobj\n`).join('')}xref\n`), 'latin1');
const SPACES = zlib.deflateSync(Buffer.alloc(1024, 0x20));
// The forms in which a stream's content names object 6, each with its data and
// definition i of object 6, all of which decode to 1 KiB at most.
const READING_FORMS = {
  '/Filter by a reference': { data: SPACES, filter: '/Filter 6 0 R', def: (i) => `/Synthetic${i}Decode` },
  'the /Filter array by a reference': { data: SPACES, filter: '/Filter 6 0 R', def: (i) => `[/FlateDecode /Synthetic${i}Decode]` },
  'an entry of /Filter by a reference': { data: SPACES, filter: '/Filter [/FlateDecode 6 0 R]', def: (i) => `/Synthetic${i}Decode` },
  'an entry of /DecodeParms by a reference': { data: zlib.deflateSync(SPACES), filter: '/Filter [/FlateDecode /FlateDecode] /DecodeParms [6 0 R null]', def: (i) => `<< /Columns ${i + 1} >>` },
};
// A file of the form given whose object 6 has k definitions, the last of them
// a null where last is set.
const readingsPage = (form, k, last = false) => {
  const { data, filter, def } = READING_FORMS[form];
  return definedEach(data, filter, Array.from({ length: k }, (_, i) => (last && i === k - 1 ? 'null' : def(i))));
};

test('build issue 54: a stream with 17 readings of its references, none past the cap, is refused by the scan as one whose decoded length cannot be worked out, naming its object, and one with 16 is read, with /Filter, the /Filter array, an entry of /Filter or an entry of /DecodeParms by a reference, the last definition a null or not, and the page cap, which reads one definition of each reference, reads both', async () => {
  const forms = Object.keys(READING_FORMS);
  const uncountedScan = { scan: UNCOUNTED_PAGE.scan, page: 'read' };
  for (const last of [false, true]) {
    assert.deepEqual(await verdicts(forms, (form) => readingsPage(form, 17, last)), each(forms, uncountedScan), `17, a null last: ${last}`);
    assert.deepEqual(await verdicts(forms, (form) => readingsPage(form, 16, last)), each(forms, READ), `16, a null last: ${last}`);
  }
});

test('build issue 54: a stream whose reading past the cap is the first or the 16th of 17 is still refused by the scan as one past the cap, and one whose reading past the cap is the 17th, which the scan does not read, as one whose decoded length cannot be worked out', async () => {
  // Object 6 defined 17 ways, /FlateDecode the one at `at`, from 0, and each
  // other a filter no reader here decodes.
  const bomb = (at) => definedEach(BOMB, '/Filter 6 0 R', Array.from({ length: 17 }, (_, i) => (i === at ? '/FlateDecode' : `/Synthetic${i}Decode`)));
  const scan = (bytes) => cap.refuseStreamsOverCap(bytes, 'hand.pdf', MIB);
  const over = { code: 'too-large', message: OVER_MIB.scan.replace('too-large: ', ''), object: 5 };
  await assert.rejects(scan(bomb(0)), over, 'the first');
  await assert.rejects(scan(bomb(15)), over, 'the 16th');
  await assert.rejects(scan(bomb(16)), { code: 'unreadable', message: uncounted('a stream (object 5)', 'hand.pdf'), object: 5 }, 'the 17th');
});

// Build issue 103: the page cap's walk of a page's resources and annotations, and what
// the page cap itself reads of the page, are charged to the budget of steps,
// STEPS_AN_ENTRY for each entry read, and a stream or a Type 3 font more than
// MOST_NESTED deep is refused as one that cannot be read. Since build issue 140 the
// depth is that of the nearest route, which the tests of build issue 140 pin. The
// chains of these tests have one route to each stream, so the path they
// speak of is that route.

// The steps the page cap is charged for n entries.
const entrySteps = (n) => n * cap.STEPS_AN_ENTRY;
// The entries the walk is charged for the keys it looks up on a /Resources
// dictionary. WALK_KEYS are the five under which it finds the dictionary's
// streams, /XObject, /Pattern, /Shading, /Font and, since build issue 104, /ExtGState,
// each looked up before what the walk reads under it. KEYS are those and
// /ColorSpace (build issue 139), which the walk looks up after all it reads under the
// five. OWN are those the page cap is charged for any page that has such a
// dictionary of its own and a /Contents that is no array: the page itself,
// whose /Resources it reads, those six, the page's /Annots and the page's
// /Contents.
const WALK_KEYS = 5;
const KEYS = WALK_KEYS + 1;
const OWN = KEYS + 3;
// The entries the walk is charged, after the six keys of a dictionary, for
// each thing there that may hold a function or a colour space (build issue 139): an
// image's /CS, /ColorSpace and /SMask, the /Group of a form under /XObject
// and of a soft mask's group form, the /CS, /ColorSpace, /Function and
// /ShadingType of a shading that is a dictionary or a stream, under /Shading
// or as a pattern's /Shading, and a soft mask's /TR. A graphics state's /TR
// and /TR2 are in STATE, below.
const AN_IMAGE = 3;
const A_FORM = 1;
const A_SHADING = 4;
const A_MASK = 1;
// The entries the walk is charged for the streams of fonts and images, the
// first time the document's walks meet each (build issue 139). FONT_STREAMS are those
// of a font dictionary with no descriptor and no descendant, under /Font or
// as the first element of a graphics state's /Font: its /DescendantFonts,
// its /FontDescriptor, and its /ToUnicode, /Encoding and /CIDToGIDMap.
// IMAGE_STREAMS are those of an image under /XObject with no mask that is a
// stream: its /SMask and its /Mask, and its own /DecodeParms and /DP.
// AN_ANNOTATION is the lookup of the /Subtype of each element of /Annots
// that is a dictionary, after its /AP.
const FONT_STREAMS = 5;
const IMAGE_STREAMS = 4;
const AN_ANNOTATION = 1;
// The steps the page cap is charged for a content stream that decodes to n
// bytes (build issue 139), a page's own content, a form, a glyph procedure or an
// appearance. soughtSteps is the search for BI in them,
// STEPS_A_SOUGHT_BYTE for each byte, which every content stream is charged.
// lexedSteps is the read of their operators, STEPS_A_LEXED_BYTE for each
// byte, which a glyph procedure is charged, and another content stream
// where its bytes hold BI or where the dictionary it is read with names a
// form. Q_READ is the search of the four bytes of
// 'q Q\n', which each such stream of the rows below holds, with the key
// set floor of the count that gives the page cap those bytes (bytesSteps),
// the stream having no filter. Q_LEXED is what a glyph procedure of those
// four bytes is charged beside it.
const soughtSteps = (n) => Math.ceil(n * cap.STEPS_A_SOUGHT_BYTE);
const lexedSteps = (n) => Math.ceil(n * cap.STEPS_A_LEXED_BYTE);
const Q_READ = bytesSteps(1) + soughtSteps('q Q\n'.length);
const Q_LEXED = lexedSteps('q Q\n'.length);
// An image, which the walk reads as an entry and reads the /Subtype of, and
// whose colour spaces it reads after the dictionary's streams. The page
// counts its stream, as pdf.js fetches it (build issue 139).
const image = (pdf) => stream(pdf, Buffer.from([0]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });

test("build issue 103: a resources dictionary shared by every page is charged to the budget of steps once for each page, so a file is refused as too much work at a budget that fits its content's count, what its images' streams are charged once for the document (build issue 139) and the walk of every page but the last, read at a budget of exactly the walk's charge and those, and refused at one step less", async (t) => {
  const pages = 8;
  const images = 50;
  const source = await PDFDocument.create({ updateMetadata: false });
  const shared = source.context.register(source.context.obj({ XObject: Object.fromEntries(Array.from({ length: images }, (_, i) => [`Im${i}`, image(source)])) }));
  // Empty dynamic blocks, whose count takes the same steps each time.
  const content = stream(source, emptyBlocks(64).data, { Filter: 'FlateDecode' });
  for (let i = 0; i < pages; i++) {
    const page = source.addPage([200, 200]);
    page.node.set(PDFName.of('Resources'), shared);
    page.node.set(PDFName.of('Contents'), content);
  }
  const pdf = await PDFDocument.load(await source.save(), { updateMetadata: false });
  // The content is one stream, counted once with one Flate count, which
  // holds its bytes for the count for them (build issue 139), and what both give kept.
  const calls = watchSteps(t);
  assert.equal(overCap(pdf), 0);
  assert.equal(calls.length, 1);
  // With its count the one stream is charged its floors, its one layer's and
  // its one count's, once (build issue 136), and with the count for its bytes a key
  // set floor and the layer's, with no Flate count. It decodes to nothing,
  // so no byte is held and the read of its operators takes no step (build issue 139).
  // Each image is charged once
  // for the document, on the first page that reaches it, the lookups of
  // its streams and the floors of the count of its own stream (build issue 139).
  assert.equal(heldSteps(calls), 0);
  const counts = calls[0].steps + countedSteps(1, 1, { flate: 1 }) + bytesSteps(1, 1) + entrySteps(IMAGE_STREAMS * images) + countedSteps(images);
  assert.ok(calls[0].steps > 0, `the content's count took ${calls[0].steps} steps`);
  // Each page is charged OWN, the dictionary's six keys among them, the 50
  // entries of its /XObject, the /Subtype of each image there and the three
  // lookups of each image's colour spaces.
  const aPage = OWN + (2 + AN_IMAGE) * images;
  const walk = entrySteps(pages * aPage);
  const short = counts + entrySteps((pages - 1) * aPage);
  smallSteps(t, short);
  const file = path.join('folder', 'shared.pdf');
  assert.throws(() => refuseOverCap(pdf, file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('shared.pdf', short) });
  cap.limits.stepsMost = counts + walk;
  assert.equal(overCap(pdf), 0);
  cap.limits.stepsMost = counts + walk - 1;
  assert.throws(() => refuseOverCap(pdf, file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('shared.pdf', counts + walk - 1) });
});

// What the walk reads of one page, and how many entries it is charged for.
// Each page has a /Resources dictionary, so each row counts OWN and what the
// row names. A row's fourth, where it has one, is how many streams the page
// cap counts on the page, each charged a stream floor and a key set floor
// (build issue 136). A row's fifth, where it has one, is how many of those streams the
// page cap seeks BI in, each charged Q_READ (build issue 139): a form, a glyph
// procedure, an appearance and the page's own content, and not an image, a
// pattern, a shading or a soft mask's group form. A row's sixth, where it
// has one, is how many of them are glyph procedures, whose operators the
// page cap reads, each charged Q_LEXED more.
const WALKED = [
  ['an image under /XObject: its entry, its /Subtype, its /CS, /ColorSpace and /SMask, and the four lookups of its streams', (pdf, page) => setXObject(pdf, page.node.Resources(), 'Im0', image(pdf)), OWN + 2 + AN_IMAGE + IMAGE_STREAMS, 1],
  ['a form under /XObject: its entry, its /Subtype, its /Resources and its /Group', (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n')), OWN + 3 + A_FORM, 1, 1],
  [
    'a form named twice under /XObject: its two entries, its /Subtype and its /Group for each, and its /Resources once',
    (pdf, page) => {
      const twice = form(pdf, 'q Q\n');
      for (const name of ['Fm0', 'Fm1']) setXObject(pdf, page.node.Resources(), name, twice);
    },
    OWN + 5 + 2 * A_FORM,
    1,
    1,
  ],
  ["a form in a form's /Resources: the entry, the /Subtype, the /Resources and the /Group of each, and the six keys of the outer one's /Resources", (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm1', form(pdf, 'q Q\n')))), OWN + 3 + A_FORM + KEYS + 3 + A_FORM, 2, 2],
  ["a tiling pattern: its entry, its /Resources, that dictionary's six keys and its /Shading", (pdf, page) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', tiling(pdf, 'q Q\n')), OWN + 2 + KEYS + 1, 1],
  ["a shading pattern: its entry, its /Shading, the shading stream's /Resources, and the shading's /CS, /ColorSpace, /Function and /ShadingType", (pdf, page) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', pdf.context.obj({ PatternType: 2, Shading: shading(pdf, 'q Q\n') })), OWN + 3 + A_SHADING, 1],
  ['a pattern that is a number: its entry', (pdf, page) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', pdf.context.obj(5)), OWN + 1],
  ['a null under /XObject: its entry', (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', PDFNull), OWN + 1],
  ['a reference to a null under /XObject: its entry', (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', pdf.context.register(PDFNull)), OWN + 1],
  ['a reference to nothing under /Shading: its entry', (pdf, page) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', PDFRef.of(9999)), OWN + 1],
  ['a form whose /Resources is a reference to a null: its entry, its /Subtype, its /Resources and its /Group', (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n', pdf.context.register(PDFNull))), OWN + 3 + A_FORM, 1, 1],
  ['a null and a reference to a null in /Annots: the place of each there', (pdf, page) => page.node.set(PDFName.of('Annots'), pdf.context.obj([PDFNull, pdf.context.register(PDFNull)])), OWN + 2],
  ['a shading stream under /Shading: its entry, its /Resources, and its /CS, /ColorSpace, /Function and /ShadingType', (pdf, page) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', shading(pdf, 'q Q\n')), OWN + 2 + A_SHADING, 1],
  ['a Type 1 font: its entry, its /Subtype and the five lookups of its streams', (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'F0', pdf.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' })), OWN + 2 + FONT_STREAMS],
  ["a Type 3 font of two glyph procedures: its entry, its /Subtype, its /CharProcs, the two entries of that, each glyph procedure's /Resources, its own /Resources and the five lookups of its streams", (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: glyph(pdf, 'q Q\n'), b: glyph(pdf, 'q Q\n') })), OWN + 8 + FONT_STREAMS, 2, 2, 2],
  ["an annotation whose /N is a stream: its place in /Annots, its /AP, the /N, /R and /D of that, the stream's /Resources and its /Subtype", (pdf, page) => annotate(pdf, page, { N: form(pdf, 'q Q\n') }), OWN + 6 + AN_ANNOTATION, 1, 1],
  ["an annotation whose /D holds two state streams: its place in /Annots, its /AP, the /N, /R and /D of that, the two entries of the /D, each state stream's /Resources and its /Subtype", (pdf, page) => annotate(pdf, page, { D: { On: form(pdf, 'q Q\n'), Off: form(pdf, 'q Q\n') } }), OWN + 9 + AN_ANNOTATION, 2, 2],
  ['an annotation with no /AP: its place in /Annots, its /AP and its /Subtype', (pdf, page) => page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot' }))), OWN + 2 + AN_ANNOTATION],
  ['a number in /Annots: its place there', (pdf, page) => page.node.set(PDFName.of('Annots'), pdf.context.obj([5])), OWN + 1],
];

// Each lookup the walk makes on a dictionary besides those of WALKED, each
// charged as an entry (ruling 8 of build issue 103), with the entries of its page.
const LOOKED_UP = [
  ['a page with an empty /Resources: the page, the six keys of that, and the /Annots and the /Contents of the page', () => {}, OWN],
  ['a page with no /Resources under a root with none: the page, the root, and the /Annots and the /Contents of the page', (pdf, page) => page.node.delete(PDFName.of('Resources')), 4],
  [
    'a /Resources whose /XObject is a null and whose /Font is a reference to a null: its six keys',
    (pdf, page) => {
      page.node.Resources().set(PDFName.of('XObject'), PDFNull);
      page.node.Resources().set(PDFName.of('Font'), pdf.context.register(PDFNull));
    },
    OWN,
  ],
  ["a page whose /Resources is by a reference: that dictionary's six keys", (pdf, page) => page.node.set(PDFName.of('Resources'), pdf.context.register(pdf.context.obj({}))), OWN],
  ["a form with an empty /Resources of its own: its entry, its /Subtype, its /Resources, its /Group and that dictionary's six keys", (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n', pdf.context.obj({}))), OWN + 3 + A_FORM + KEYS, 1, 1],
  ["a shading stream with an empty /Resources of its own: its entry, its /Resources, its /CS, /ColorSpace, /Function and /ShadingType, and that dictionary's six keys", (pdf, page) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { ShadingType: 4, Resources: {} })), OWN + 2 + A_SHADING + KEYS, 1],
  ["an annotation whose /N is a stream with an empty /Resources of its own: the six entries of the annotation, that dictionary's six keys and the annotation's /Subtype", (pdf, page) => annotate(pdf, page, { N: form(pdf, 'q Q\n', pdf.context.obj({})) }), OWN + 6 + KEYS + AN_ANNOTATION, 1, 1],
  ['a stream with no /Subtype under /XObject: its entry and its /Subtype', (pdf, page) => setXObject(pdf, page.node.Resources(), 'X0', stream(pdf, Buffer.from('q Q\n', 'latin1'))), OWN + 2],
  ['a stream whose /Subtype is a reference to a null under /XObject: its entry and its /Subtype', (pdf, page) => setXObject(pdf, page.node.Resources(), 'X0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { Subtype: pdf.context.register(PDFNull) })), OWN + 2],
  ['a form whose /Subtype is by a reference under /XObject: its entry, its /Subtype, its /Resources and its /Group', (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { Subtype: pdf.context.register(PDFName.of('Form')) })), OWN + 3 + A_FORM, 1, 1],
  ['a dictionary under /XObject, which has no /Subtype the walk reads: its entry', (pdf, page) => setXObject(pdf, page.node.Resources(), 'X0', pdf.context.obj({ Subtype: 'Form' })), OWN + 1],
  ['a dictionary with no /Subtype under /Font: its entry, its /Subtype and the five lookups of its streams', (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'F0', pdf.context.obj({ Type: 'Font' })), OWN + 2 + FONT_STREAMS],
  ['a stream under /Font, which has no /Subtype the walk reads and is no font it reads the streams of: its entry', (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'F0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { Subtype: 'Type3' })), OWN + 1],
  ['a number under /Font: its entry', (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'F0', pdf.context.obj(5)), OWN + 1],
  ['a Type 3 font with no /CharProcs and no /Resources: its entry, its /Subtype, its /CharProcs, its /Resources and the five lookups of its streams', (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'T3', pdf.context.obj({ Type: 'Font', Subtype: 'Type3' })), OWN + 4 + FONT_STREAMS],
  ['a Type 3 font whose /CharProcs is a reference to a null: its entry, its /Subtype, its /CharProcs, its /Resources and the five lookups of its streams', (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'T3', pdf.context.obj({ Type: 'Font', Subtype: 'Type3', CharProcs: pdf.context.register(PDFNull) })), OWN + 4 + FONT_STREAMS],
  ["a Type 3 font with no glyph procedure and an empty /Resources of its own: its entry, its /Subtype, its /CharProcs, its /Resources, that dictionary's six keys and the five lookups of the font's streams", (pdf, page) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, {}, pdf.context.obj({}))), OWN + 4 + KEYS + FONT_STREAMS],
];

// Asserts that the page cap reads a page of each row at a budget of exactly
// the row's entries, the floors of the streams it counts there (build issue 136), the
// search of those it reads as content and the read of the operators of its
// glyph procedures (build issue 139), and refuses it as too much work at one step
// less.
async function readAtExactly(t, rows) {
  // Each row sets the budget, and this puts it back after the test.
  smallSteps(t, cap.limits.stepsMost);
  for (const [what, attach, entries, streams = 0, read = 0, glyphs = 0] of rows) {
    const pdf = await pdfOf([attach]);
    const most = entrySteps(entries) + countedSteps(streams) + read * Q_READ + glyphs * Q_LEXED;
    cap.limits.stepsMost = most;
    assert.equal(overCap(pdf), 0, what);
    cap.limits.stepsMost = most - 1;
    assert.throws(() => refuseOverCap(pdf, 'walked.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('walked.pdf', most - 1) }, what);
  }
}

test('build issue 103: each entry the walk reads is charged STEPS_AN_ENTRY steps, so a page of each kind of entry is read at a budget of exactly its entries and refused as too much work at one step less', (t) => readAtExactly(t, WALKED));

test("build issue 103: each lookup the walk makes on a dictionary is charged as an entry, so a page is read at a budget of exactly its entries and refused as too much work at one step less: the six keys of a /Resources dictionary, the page's own or one of a stream or a Type 3 font, the /Subtype of a stream under /XObject and of a dictionary under /Font, a Type 3 font's /CharProcs, and the page's /Annots", (t) => readAtExactly(t, LOOKED_UP));

test('build issue 103: the entries of a dictionary, of /Annots or of a /Contents array are charged before any is looked up, so at a budget one step under the charge of them and of the entries before them the file is refused as too much work and none of them is looked up, and at a budget of the whole page each is', async (t) => {
  const most = 20;
  // Each row ends with the entries of the lookups charged before the entries
  // held, the entries of the whole walk, and, where it has any, the streams
  // the page cap counts on the page, each charged its floors (build issue 136), and
  // how many of those it reads the operators of (build issue 139).
  for (const [what, attach, held, before, entries, streams = 0, read = 0] of [
    // The page and the /XObject key of its /Resources come before the
    // dictionary's entries, and the walk reads each image's /Subtype after
    // them, the four lookups of its streams after those (build issue 139), and its
    // /CS, /ColorSpace and /SMask after the dictionary's other keys. The
    // page counts each image's own stream (build issue 139).
    ['the /XObject dictionary', (pdf, page) => Array.from({ length: most }, (_, i) => setXObject(pdf, page.node.Resources(), `Im${i}`, image(pdf))), (node) => node.Resources().lookup(PDFName.of('XObject'), PDFDict).values(), 2, OWN + (2 + AN_IMAGE + IMAGE_STREAMS) * most, most],
    // The page, the six keys of its /Resources and its /Annots come before
    // the array's elements, and its /Contents after them. Each annotation is
    // charged for its place in /Annots, for its /AP and for its /Subtype
    // (build issue 139).
    ['/Annots', (pdf, page) => Array.from({ length: most }, () => page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot' })))), (node) => node.Annots().asArray(), OWN - 1, OWN + (2 + AN_ANNOTATION) * most],
    // Everything else the page is charged comes before the array's elements
    // (ruling 13 of build issue 103).
    ['a /Contents array', (pdf, page) => page.node.set(PDFName.of('Contents'), pdf.context.obj(Array.from({ length: most }, () => stream(pdf, Buffer.from('q Q\n', 'latin1'))))), (node) => node.Contents().asArray(), OWN, OWN + most, most, most],
  ]) {
    await t.test(what, (t) => noneLookedUpUnder(t, attach, held, most, before, entries, streams, read));
  }
});

// Asserts of the one page attach makes, where held(node) gives `most`
// references the page cap looks up after `before` charged entries: at a
// budget of the page's `entries`, of the floors of the `streams` the page
// cap counts there (build issue 136) and of the read of the operators of `read` of
// them, each of 'q Q\n' (build issue 139), each of them is looked up, and at a budget
// one step under the charge of them and of the entries before them the file
// is refused as too much work and none of them is looked up.
async function noneLookedUpUnder(t, attach, held, most, before, entries, streams = 0, read = 0) {
  const pdf = await pdfOf([attach]);
  const refs = held(pdf.getPage(0).node);
  assert.equal(refs.length, most);
  for (const ref of refs) assert.ok(ref instanceof PDFRef);
  const lookup = t.mock.method(pdf.context, 'lookup');
  // How many of the entries were looked up since the last call.
  const looked = () => {
    const seen = new Set(lookup.mock.calls.map((call) => call.arguments[0]));
    lookup.mock.resetCalls();
    return refs.filter((ref) => seen.has(ref)).length;
  };
  smallSteps(t, entrySteps(entries) + countedSteps(streams) + read * Q_READ);
  assert.equal(overCap(pdf), 0);
  assert.equal(looked(), most);
  cap.limits.stepsMost = entrySteps(before + most) - 1;
  assert.throws(() => refuseOverCap(pdf, 'before.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('before.pdf', entrySteps(before + most) - 1) });
  assert.equal(looked(), 0);
}

// What the page cap itself reads of a page is charged as the walk's entries
// are (ruling 13 of build issue 103): one entry for each page tree node it reads to find
// the page's /Resources, the page the first and then each node a /Parent
// names, up to the first that holds a /Resources, one for the lookup of the
// page's /Contents, and one for each element of an array there.

// A /Resources that holds one font, and the entries the walk is charged for
// it: its six keys, the font, the font's /Subtype and the five lookups of
// the font's streams (build issue 139).
const ONE_FONT = '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>';
const ONE_FONT_ENTRIES = KEYS + 2 + FONT_STREAMS;
// The entries a page is charged for its /Annots and its /Contents, where
// that is no array.
const ANNOTS_AND_CONTENTS = 2;
// A document of the objects given, numbered from 2, after a catalog whose
// /Pages is object 2, loaded as a source is.
const treeOf = (...objects) => PDFDocument.load(pdfOfObjects(['<< /Type /Catalog /Pages 2 0 R >>', ...objects]), { updateMetadata: false });
// The root of a page tree, object 2, whose one kid is object 3, with the keys
// given, and a page, with the keys given.
const rootOf = (keys = '') => `<< /Type /Pages /Kids [3 0 R] /Count 1 ${keys} >>`;
const leafOf = (keys = '') => `<< /Type /Page /MediaBox [0 0 10 10] ${keys} >>`;

// Asserts that the page cap reads the document of each row at a budget of
// exactly the row's entries, and refuses it as too much work at one step
// less.
async function treeReadAtExactly(t, rows) {
  // Each row sets the budget, and this puts it back after the test.
  smallSteps(t, cap.limits.stepsMost);
  for (const [what, objects, entries] of rows) {
    const pdf = await treeOf(...objects);
    assert.equal(pdf.getPageCount(), 1, what);
    cap.limits.stepsMost = entrySteps(entries);
    assert.equal(overCap(pdf), 0, what);
    cap.limits.stepsMost = entrySteps(entries) - 1;
    assert.throws(() => refuseOverCap(pdf, 'tree.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('tree.pdf', entrySteps(entries) - 1) }, what);
  }
}

test("build issue 103: the read of a page's /Resources is charged an entry for each page tree node it reads, the page the first and then each node a /Parent names, and it ends at the first node that holds a /Resources, which is the one the walk reads", (t) =>
  treeReadAtExactly(t, [
    ['a page with a /Resources of its own, under a root with another: the page alone, and the walk of its own', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 2 0 R /Resources << >>')], 1 + KEYS + ANNOTS_AND_CONTENTS],
    ["a page that inherits the root's /Resources: the page and the root", [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 2 0 R')], 2 + ONE_FONT_ENTRIES + ANNOTS_AND_CONTENTS],
    ["a page that inherits a root's /Resources that is by a reference: the page and the root", [rootOf('/Resources 4 0 R'), leafOf('/Parent 2 0 R'), ONE_FONT], 2 + ONE_FONT_ENTRIES + ANNOTS_AND_CONTENTS],
    ['a page two nodes below the root whose /Resources it inherits: the page and both nodes', [rootOf(`/Resources ${ONE_FONT}`), '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R] /Count 1 >>', leafOf('/Parent 3 0 R')], 3 + ONE_FONT_ENTRIES + ANNOTS_AND_CONTENTS],
    ['a page below a node with an empty /Resources, under a root with another: the page and that node, and the walk of the empty one', [rootOf(`/Resources ${ONE_FONT}`), '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R] /Count 1 /Resources << >> >>', leafOf('/Parent 3 0 R')], 2 + KEYS + ANNOTS_AND_CONTENTS],
    ["a page whose /Resources is a null written there, which pdf-lib reads as none: the page and the root, whose /Resources it inherits", [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 2 0 R /Resources null')], 2 + ONE_FONT_ENTRIES + ANNOTS_AND_CONTENTS],
    ['a page whose /Resources is a reference to a null: the page alone, and no walk', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 2 0 R /Resources 4 0 R'), 'null'], 1 + ANNOTS_AND_CONTENTS],
    ['a page whose /Resources is a reference to nothing: the page alone, and no walk', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 2 0 R /Resources 99 0 R')], 1 + ANNOTS_AND_CONTENTS],
    ['a page whose /Resources is a number: the page alone, and no walk', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 2 0 R /Resources 5')], 1 + ANNOTS_AND_CONTENTS],
    ['a page with no /Resources and no /Parent: the page alone', [rootOf(`/Resources ${ONE_FONT}`), leafOf()], 1 + ANNOTS_AND_CONTENTS],
    ['a page whose /Parent is a null written there: the page alone', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent null')], 1 + ANNOTS_AND_CONTENTS],
    ['a page whose /Parent is a reference to a null: the page and what its /Parent names', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 4 0 R'), 'null'], 2 + ANNOTS_AND_CONTENTS],
    ['a page whose /Parent is a reference to nothing: the page and what its /Parent names', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 99 0 R')], 2 + ANNOTS_AND_CONTENTS],
    ['a page whose /Parent is a number: the page and what its /Parent names', [rootOf(`/Resources ${ONE_FONT}`), leafOf('/Parent 5')], 2 + ANNOTS_AND_CONTENTS],
    ['a page whose /Parent is a dictionary written there that is no page tree node: the page and that dictionary, whose /Resources it inherits', [rootOf(), leafOf(`/Parent << /Resources ${ONE_FONT} >>`)], 2 + ONE_FONT_ENTRIES + ANNOTS_AND_CONTENTS],
    ['a page with no /Resources under a root with none and no /Parent: the page and the root', [rootOf(), leafOf('/Parent 2 0 R')], 2 + ANNOTS_AND_CONTENTS],
  ]));

test("build issue 103: the page cap walks the /Resources that pdf-lib's Resources() finds for a page: the page's own, that of the node above it, that of the root two levels up, and none where no node holds one", async (t) => {
  // A form whose data is the Flate data of its name, so the data a count is
  // given tells which /Resources the walk read.
  const named = (name) => {
    const data = zlib.deflateSync(Buffer.from(name, 'latin1'));
    return [`<< /Type /XObject /Subtype /Form /BBox [0 0 10 10] /Filter /FlateDecode /Length ${data.length} >>`, data];
  };
  const nameOf = (data) => zlib.inflateSync(data).toString('latin1');
  // A /Resources that names object n as its one form. Object 2 is the root,
  // object 3 the node below it, object 4 the page, and objects 5 to 7 are
  // the forms of the root, the node and the page.
  const holding = (n) => `/Resources << /XObject << /Fm0 ${n} 0 R >> >>`;
  const counted = t.mock.method(require('../../engine/check/flate-count'), 'flateCount');
  for (const [what, ofRoot, ofNode, ofPage, names] of [
    ["the page's own", holding(5), holding(6), holding(7), ['of the page']],
    ['that of the node above it', holding(5), holding(6), '', ['of the node']],
    ['that of the root two levels up', holding(5), '', '', ['of the root']],
    ['none', '', '', '', []],
  ]) {
    const pdf = await treeOf(rootOf(ofRoot), `<< /Type /Pages /Parent 2 0 R /Kids [4 0 R] /Count 1 ${ofNode} >>`, leafOf(`/Parent 3 0 R ${ofPage}`), named('of the root'), named('of the node'), named('of the page'));
    const found = pdf.getPage(0).node.Resources();
    const forms = found ? found.lookup(PDFName.of('XObject'), PDFDict).values() : [];
    assert.deepEqual(forms.map((ref) => nameOf(pdf.context.lookup(ref).contents)), names, `${what}, as pdf-lib finds it`);
    counted.mock.resetCalls();
    assert.equal(overCap(pdf), 0, what);
    // The form's one count gives its bytes too, with no second Flate count
    // (build issue 139).
    assert.deepEqual(counted.mock.calls.map((call) => nameOf(call.arguments[0])), names, `${what}, as the page cap walks it`);
  }
});

test("build issue 103: the lookup of a page's /Contents is charged as an entry, and each element of an array there as one more, whatever it names and however often it names one stream, and the operators of each stream there are read once, however often the array names it (build issue 139)", (t) =>
  readAtExactly(t, [
    ['a /Contents that is one stream: its lookup alone', contents((pdf) => stream(pdf, Buffer.from('q Q\n', 'latin1'))), OWN, 1, 1],
    ['a /Contents that is a null: its lookup alone', contents(PDFNull), OWN],
    ['a /Contents that is a reference to a null: its lookup alone', contents((pdf) => pdf.context.register(PDFNull)), OWN],
    ['a /Contents array of three streams: its three elements', contents((pdf) => pdf.context.obj([1, 2, 3].map(() => stream(pdf, Buffer.from('q Q\n', 'latin1'))))), OWN + 3, 3, 3],
    ['a /Contents array by a reference: its two elements', contents((pdf) => pdf.context.register(pdf.context.obj([1, 2].map(() => stream(pdf, Buffer.from('q Q\n', 'latin1')))))), OWN + 2, 2, 2],
    [
      'a /Contents array that names one stream three times: its three elements',
      contents((pdf) => {
        const s = stream(pdf, Buffer.from('q Q\n', 'latin1'));
        return pdf.context.obj([s, s, s]);
      }),
      OWN + 3,
      1,
      1,
    ],
    ['a /Contents array of a null, a reference to a null, a reference to nothing and a number: its four elements', contents((pdf) => pdf.context.obj([PDFNull, pdf.context.register(PDFNull), PDFRef.of(9999), 5])), OWN + 4],
  ]));

test('build issue 103: a page tree 50 deep over 20 pages, with the one /Resources at its root, is charged an entry for each node each page climbs, so the file is refused as too much work at a budget that fits every page but the last, read at a budget of exactly what the pages are charged, and refused at one step less', async (t) => {
  const pages = 20;
  const deep = 50;
  // Object 2 is the root, objects 3 to deep + 2 are the nodes below it, each
  // the one kid of the node before it, and the pages are the kids of the last.
  const kids = Array.from({ length: pages }, (_, i) => `${deep + 3 + i} 0 R`).join(' ');
  const pdf = await treeOf(
    `<< /Type /Pages /Kids [3 0 R] /Count ${pages} /Resources << >> >>`,
    ...Array.from({ length: deep }, (_, k) => `<< /Type /Pages /Parent ${k + 2} 0 R /Kids [${k + 1 < deep ? `${k + 4} 0 R` : kids}] /Count ${pages} >>`),
    ...Array.from({ length: pages }, () => leafOf(`/Parent ${deep + 2} 0 R`)),
  );
  assert.equal(pdf.getPageCount(), pages);
  // Each page is charged itself, the nodes below the root and the root, then
  // the six keys of the root's /Resources, its /Annots and its /Contents.
  const aPage = 1 + deep + 1 + KEYS + ANNOTS_AND_CONTENTS;
  const short = entrySteps((pages - 1) * aPage);
  smallSteps(t, short);
  const file = path.join('folder', 'deep-tree.pdf');
  assert.throws(() => refuseOverCap(pdf, file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('deep-tree.pdf', short) });
  cap.limits.stepsMost = entrySteps(pages * aPage);
  assert.equal(overCap(pdf), 0);
  cap.limits.stepsMost = entrySteps(pages * aPage) - 1;
  assert.throws(() => refuseOverCap(pdf, file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('deep-tree.pdf', entrySteps(pages * aPage) - 1) });
});

test('build issue 103: a /Contents array of 80 references to one empty stream, shared by 20 pages, is charged an entry for each element on each page, the stream counted already or not, so the file is refused as too much work at a budget that fits every page but the last, read at a budget of exactly what the pages are charged, and refused at one step less', async (t) => {
  const pages = 20;
  const listed = 80;
  // Object 3 is the /Resources every page shares, object 4 the empty stream,
  // object 5 the array, and the pages follow.
  const pdf = await treeOf(
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${6 + i} 0 R`).join(' ')}] /Count ${pages} >>`,
    '<< >>',
    ['<< /Length 0 >>', Buffer.alloc(0)],
    `[${Array.from({ length: listed }, () => '4 0 R').join(' ')}]`,
    ...Array.from({ length: pages }, () => leafOf('/Parent 2 0 R /Resources 3 0 R /Contents 5 0 R')),
  );
  assert.equal(pdf.getPageCount(), pages);
  const aPage = OWN + listed;
  // The one stream is counted once, on the first page, and charged its
  // floors there (build issue 136), with the key set floor of the count for its bytes
  // (build issue 139).
  const short = entrySteps((pages - 1) * aPage) + countedSteps(1) + bytesSteps(1);
  smallSteps(t, short);
  const file = path.join('folder', 'contents.pdf');
  assert.throws(() => refuseOverCap(pdf, file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('contents.pdf', short) });
  const whole = entrySteps(pages * aPage) + countedSteps(1) + bytesSteps(1);
  cap.limits.stepsMost = whole;
  assert.equal(overCap(pdf), 0);
  cap.limits.stepsMost = whole - 1;
  assert.throws(() => refuseOverCap(pdf, file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('contents.pdf', whole - 1) });
});

test('build issue 103: each page tree node is charged before it is looked up, so at a budget one step under the entries of the page and the node above it that node is not looked up, at one step under those and the root the node is looked up and the root is not, and at a budget of the whole page both are', async (t) => {
  const pdf = await treeOf(rootOf(`/Resources ${ONE_FONT}`), '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R] /Count 1 >>', leafOf('/Parent 3 0 R'));
  // The pages are found once and kept, so that no later lookup is theirs.
  assert.equal(pdf.getPages().length, 1);
  const lookup = t.mock.method(pdf.context, 'lookup');
  // Whether the node above the page, and the root, were looked up since the
  // last call.
  const looked = () => {
    const seen = new Set(lookup.mock.calls.map((call) => call.arguments[0]));
    lookup.mock.resetCalls();
    return [3, 2].map((n) => seen.has(PDFRef.of(n)));
  };
  const refused = (most) => {
    cap.limits.stepsMost = most;
    assert.throws(() => refuseOverCap(pdf, 'climb.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('climb.pdf', most) });
    return looked();
  };
  smallSteps(t, cap.limits.stepsMost);
  assert.deepEqual(refused(entrySteps(2) - 1), [false, false]);
  assert.deepEqual(refused(entrySteps(3) - 1), [true, false]);
  cap.limits.stepsMost = entrySteps(3 + ONE_FONT_ENTRIES + ANNOTS_AND_CONTENTS);
  assert.equal(overCap(pdf), 0);
  assert.deepEqual(looked(), [true, true]);
});

test('build issue 103: a page whose /Parent names 20,000 dictionaries, each through the one before it, with the one /Resources on the last, is read by the page cap at a budget of exactly an entry for each of them and for what the page holds, and refused as too much work at one step less, with no other error', async (t) => {
  const long = 20000;
  // Objects 4 to long + 3 are the dictionaries, the first the page's /Parent.
  const pdf = await treeOf(rootOf(), leafOf('/Parent 4 0 R'), ...Array.from({ length: long }, (_, k) => (k + 1 < long ? `<< /Parent ${k + 5} 0 R >>` : '<< /Resources << >> >>')));
  const entries = 1 + long + KEYS + ANNOTS_AND_CONTENTS;
  smallSteps(t, entrySteps(entries));
  assert.equal(overCap(pdf), 0);
  cap.limits.stepsMost = entrySteps(entries) - 1;
  assert.throws(() => refuseOverCap(pdf, 'long.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('long.pdf', entrySteps(entries) - 1) });
});

test('build issue 103: a page with no /Resources under a root whose /Parent names the root itself is refused by the page cap as too much work at the whole budget of steps, with no other error', async () => {
  const pdf = await treeOf(rootOf('/Parent 2 0 R'), leafOf('/Parent 2 0 R'));
  assert.throws(() => refuseOverCap(pdf, 'ring.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('ring.pdf', cap.limits.stepsMost) });
});

test('build issue 103: the walk adds the streams a page reaches in this order: each form with what its /Resources reach before the next, then each pattern with its /Shading, the shadings, each Type 3 font with its glyph procedures and then what its /Resources reach, and the appearances under /N before those under /D', async (t) => {
  // Each stream is the Flate data of its own name, so the data each count is
  // given tells which stream it is, in the order the page cap counts them.
  const made = (pdf, name, dict = {}) => stream(pdf, zlib.deflateSync(Buffer.from(name, 'latin1')), { Filter: 'FlateDecode', ...dict });
  const formOf = (pdf, name, res = null) => made(pdf, name, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...(res ? { Resources: res } : {}) });
  const pdf = await pdfOf([
    (pdf, page) => {
      const res = page.node.Resources();
      // Attached in another order than the walk reads them in.
      annotate(pdf, page, { D: { On: formOf(pdf, 'state On'), Off: formOf(pdf, 'state Off') }, N: formOf(pdf, 'normal', resources(pdf, 'XObject', 'Fm0', formOf(pdf, 'in normal'))) });
      setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: made(pdf, 'glyph a'), b: made(pdf, 'glyph b') }, resources(pdf, 'XObject', 'Fm0', formOf(pdf, 'in the font'))));
      setResource(pdf, res, 'Shading', 'Sh0', made(pdf, 'shading', { ShadingType: 4 }));
      setResource(pdf, res, 'Pattern', 'P0', made(pdf, 'pattern', { PatternType: 1, Shading: made(pdf, "the pattern's shading") }));
      setXObject(pdf, res, 'Fm0', formOf(pdf, 'first', resources(pdf, 'XObject', 'Fm0', formOf(pdf, 'in the first'))));
      setXObject(pdf, res, 'Fm1', formOf(pdf, 'second'));
    },
  ]);
  const counted = t.mock.method(require('../../engine/check/flate-count'), 'flateCount');
  assert.equal(overCap(pdf), 0);
  const names = counted.mock.calls.map((call) => zlib.inflateSync(call.arguments[0]).toString('latin1'));
  // Each form, glyph procedure and appearance has one Flate count, which
  // gives the count for its bytes what it held (build issue 139).
  assert.deepEqual(names, ['first', 'in the first', 'second', 'pattern', "the pattern's shading", 'shading', 'glyph a', 'glyph b', 'in the font', 'normal', 'in normal', 'state On', 'state Off']);
});

// The first of a chain of `depth` forms, each named by the /Resources of the
// one before it, the last with the /Resources given, or with none.
function nestedForms(pdf, depth, last = null) {
  let inner = form(pdf, 'q Q\n', last);
  for (let i = 1; i < depth; i++) inner = form(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm0', inner));
  return inner;
}

const CANNOT_BE_READ = 'Refusal unreadable: deep.pdf cannot be read as a PDF';
// What the page cap makes of the one page that draw(pdf, page) fills: 'read',
// or the name, code and words of what it throws.
async function pageVerdict(draw) {
  const pdf = await pdfOf([draw]);
  try {
    refuseOverCap(pdf, 'deep.pdf');
    return 'read';
  } catch (error) {
    return `${error.name} ${error.code}: ${error.message}`;
  }
}
// What the page cap makes of one page to which attach(pdf, page, res) adds
// something whose /Resources is res, a dictionary that names the first of a
// chain of `depth` forms, as pageVerdict gives it. The last form of the chain
// has the /Resources that last(pdf) gives.
const chainVerdict = (attach, depth, last = () => null) => pageVerdict((pdf, page) => attach(pdf, page, resources(pdf, 'XObject', 'Fm0', nestedForms(pdf, depth, last(pdf)))));
// Asserts that below `above` streams and Type 3 fonts, each reached through
// the one before it and by no other route, a chain of forms that makes the
// path MOST_NESTED long is read, and a chain of one form more is refused as
// a file that cannot be read.
async function deepOnlyPast(what, attach, above) {
  assert.equal(await chainVerdict(attach, cap.MOST_NESTED - above), 'read', `${what}, a path of ${cap.MOST_NESTED}`);
  assert.equal(await chainVerdict(attach, cap.MOST_NESTED - above + 1), CANNOT_BE_READ, `${what}, a path of ${cap.MOST_NESTED + 1}`);
}
const ownResources = (pdf, page, res) => page.node.set(PDFName.of('Resources'), res);
// A stream with the dictionary given and the /Resources res.
const withResources = (pdf, dict, res) => stream(pdf, Buffer.from('q Q\n', 'latin1'), { ...dict, Resources: res });

test("build issue 103: a chain of MOST_NESTED forms, the first named by the page's own /Resources, is read by the page cap, and a chain of MOST_NESTED + 1 is refused as a file that cannot be read", async () => {
  assert.equal(cap.MOST_NESTED, 256);
  await deepOnlyPast("the page's own /Resources", ownResources, 0);
});

test('build issue 103: a chain of 20,000 forms is refused by the page cap as a file that cannot be read, and with no other error', async () => {
  assert.equal(await chainVerdict(ownResources, 20000), CANNOT_BE_READ);
});

test("build issue 103: a Type 3 font and its glyph procedure each count toward the depth, so forms below the font's own /Resources make a path one longer, and forms below a glyph procedure's /Resources one longer again", async () => {
  await deepOnlyPast("a Type 3 font's own /Resources", (pdf, page, res) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: glyph(pdf, 'q Q\n') }, res)), 1);
  await deepOnlyPast("a glyph procedure's /Resources", (pdf, page, res) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: withResources(pdf, {}, res) })), 2);
});

test('build issue 103: a Type 3 font with no glyph procedure and no /Resources is itself refused past MOST_NESTED: named by the last of a chain of MOST_NESTED - 1 forms it is read, and named by the last of MOST_NESTED forms the file is refused as one that cannot be read', async () => {
  const font = (pdf) => resources(pdf, 'Font', 'T3', type3(pdf, {}));
  assert.equal(await chainVerdict(ownResources, cap.MOST_NESTED - 1, font), 'read');
  assert.equal(await chainVerdict(ownResources, cap.MOST_NESTED, font), CANNOT_BE_READ);
});

test("build issue 103: an annotation's appearance counts toward the depth, a stream under /N or a state stream under /D, so forms below its /Resources make a path one longer", async () => {
  await deepOnlyPast("an /N stream's /Resources", (pdf, page, res) => annotate(pdf, page, { N: form(pdf, 'q Q\n', res) }), 1);
  await deepOnlyPast("a state stream's /Resources", (pdf, page, res) => annotate(pdf, page, { D: { On: form(pdf, 'q Q\n', res) } }), 1);
});

test('build issue 103: a tiling pattern and a shading stream each count toward the depth, and the /Shading of a pattern counts one deeper than the pattern where the pattern is a stream, and as deep as the pattern would where it is a dictionary', async () => {
  const shade = (pdf, res) => withResources(pdf, { ShadingType: 4 }, res);
  await deepOnlyPast("a tiling pattern's /Resources", (pdf, page, res) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', tiling(pdf, 'q Q\n', res)), 1);
  await deepOnlyPast('the /Resources of a shading stream under /Shading', (pdf, page, res) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', shade(pdf, res)), 1);
  await deepOnlyPast('the /Resources of the /Shading of a pattern that is a dictionary', (pdf, page, res) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', pdf.context.obj({ PatternType: 2, Shading: shade(pdf, res) })), 1);
  await deepOnlyPast('the /Resources of the /Shading of a pattern that is a stream', (pdf, page, res) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { PatternType: 1, Shading: shade(pdf, res) })), 2);
});

// Build issue 104: the page cap counts a soft mask's group form, the stream a graphics
// state under /ExtGState names as the /G of its /SMask, with what the group
// form's /Resources reach, through the same walk, charge and depth bound as
// the streams of build issue 53. pdf.js draws what /G names for each graphics state with
// a soft mask that a page sets, and reads no /Subtype of it (handleSMask,
// pdf.worker.mjs line 40342).

// A graphics state whose soft mask's group form is g.
const masked = (pdf, g) => pdf.context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: g } });
// Sets name to value under /ExtGState of a resources dictionary.
const setState = (pdf, holder, name, value) => setResource(pdf, holder, 'ExtGState', name, value);
// Names under /ExtGState of the page's /Resources a graphics state whose soft
// mask's group form is g.
const mask = (pdf, page, g) => setState(pdf, page.node.Resources(), 'GS0', masked(pdf, g));
// A sampled function, a stream of the text given, with a table of two
// samples, which the page cap counts for each parse of it (build issue 139).
const sampled = (pdf, text) => stream(pdf, Buffer.from(text, 'latin1'), { FunctionType: 0, Domain: [0, 1], Range: [0, 1], Size: [2], BitsPerSample: 8 });

test("build issue 104: a soft mask's group form counts, a form or a stream with no /Subtype, beside a /TR that is the name /Identity, which counts nothing, or with none, and so does a form its /Resources name, and the group form of a soft mask those name", async () => {
  await overOnlyPast(reaching(mask), 'a group form');
  await overOnlyPast(reaching(mask, glyph), 'a group form with no /Subtype');
  await overOnlyPast(reaching((pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: ref, TR: 'Identity' } }))), 'the group form of a soft mask with a /TR');
  await overOnlyPast(reaching((pdf, page, ref) => mask(pdf, page, form(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm0', ref)))), "a form in a group form's resources");
  await overOnlyPast(reaching((pdf, page, ref) => mask(pdf, page, form(pdf, 'q Q\n', resources(pdf, 'ExtGState', 'GS0', masked(pdf, ref))))), "a group form in a group form's resources");
  await overOnlyPast(reaching((pdf, page, ref) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n', resources(pdf, 'ExtGState', 'GS0', masked(pdf, ref))))), "a group form in a form's resources");
});

test("build issue 104: a soft mask's group form shared by two pages counts on each, and one whose resources name itself ends", async () => {
  // One group form of 3,000 bytes on two pages: under the cap on each page.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const shared = form(pdf, spaces(3000));
  for (let i = 0; i < 2; i++) mask(pdf, pdf.addPage([200, 200]), shared);
  assert.equal(overCap(await PDFDocument.load(await pdf.save()), CAP), 0);
  // The shared group form counted again on a second page with content of its
  // own: 2,000 and 3,000 are past the cap on that page alone.
  const both = await PDFDocument.create({ updateMetadata: false });
  const form3000 = form(both, spaces(3000));
  for (let i = 0; i < 2; i++) {
    const p = both.addPage([200, 200]);
    mask(both, p, form3000);
    if (i === 1) p.node.set(PDFName.of('Contents'), flate(both, spaces(2000)));
  }
  assert.equal(overCap(await PDFDocument.load(await both.save()), CAP), 2);
  // A group form whose resources name a soft mask of itself.
  const self = await PDFDocument.create({ updateMetadata: false });
  const res = self.context.obj({});
  const ref = form(self, spaces(100), res);
  setState(self, res, 'GS0', masked(self, ref));
  mask(self, self.addPage([200, 200]), ref);
  assert.equal(overCap(await PDFDocument.load(await self.save()), CAP), 0);
});

test("build issue 104: a soft mask's group form reached twice on a page, by two graphics states or as a form of the page too, counts once", async () => {
  const twice = (content, attach) =>
    pdfOf([
      (pdf, page) => {
        page.node.set(PDFName.of('Contents'), flate(pdf, spaces(content)));
        attach(pdf, page, form(pdf, spaces(2500)));
      },
    ]);
  const twoStates = (pdf, page, ref) => ['GS0', 'GS1'].forEach((name) => setState(pdf, page.node.Resources(), name, masked(pdf, ref)));
  const asFormToo = (pdf, page, ref) => {
    mask(pdf, page, ref);
    setXObject(pdf, page.node.Resources(), 'Fm0', ref);
  };
  for (const [what, attach] of [
    ['by two graphics states', twoStates],
    ['as a group form and a form', asFormToo],
  ]) {
    // 1,000 and 2,500 are under the cap, 1,000 and twice 2,500 would be over it.
    assert.equal(overCap(await twice(1000, attach), CAP), 0, what);
    assert.equal(overCap(await twice(1700, attach), CAP), 1, what);
  }
});

test("build issue 104: each entry the page cap reads to reach a soft mask's group form is followed when it is a reference to its value", async () => {
  const byRef = (pdf, value) => pdf.context.register(pdf.context.obj(value));
  const soft = (g) => ({ Type: 'Mask', S: 'Luminosity', G: g });
  for (const [what, attach] of [
    ['/ExtGState', (pdf, page, ref) => page.node.Resources().set(PDFName.of('ExtGState'), byRef(pdf, { GS0: masked(pdf, ref) }))],
    ['a graphics state', (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.register(masked(pdf, ref)))],
    ['/SMask', (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ SMask: byRef(pdf, soft(ref)) }))],
    ["a group form's /Resources", (pdf, page, ref) => mask(pdf, page, form(pdf, 'q Q\n', byRef(pdf, { ExtGState: byRef(pdf, { GS0: byRef(pdf, { SMask: byRef(pdf, soft(ref)) }) }) })))],
  ]) {
    await overOnlyPast(reaching(attach), `${what} by reference`);
  }
});

test('build issue 104: an entry under /ExtGState that names no group form, missing, null, a reference to nothing, a reference to a null or of another kind, is passed over, and a group form beside it still counts', async () => {
  // pdf.js takes a graphics state and a soft mask only where each is a
  // dictionary (pdf.worker.mjs lines 41252 and 40509), so the /G of a graphics
  // state that is a stream, and of a soft mask that is a stream, do not count.
  const nothing = PDFRef.of(9999);
  const toNull = (pdf) => pdf.context.register(PDFNull);
  const odd = (pdf, page, ref) => {
    const res = page.node.Resources();
    const data = Buffer.from('q Q\n', 'latin1');
    [
      PDFNull,
      toNull(pdf),
      nothing,
      pdf.context.obj(5),
      pdf.context.obj([masked(pdf, ref)]),
      stream(pdf, data, { SMask: { Type: 'Mask', G: ref } }),
      pdf.context.obj({ Type: 'ExtGState' }),
      pdf.context.obj({ SMask: 'None' }),
      pdf.context.obj({ SMask: PDFNull }),
      pdf.context.obj({ SMask: toNull(pdf) }),
      pdf.context.obj({ SMask: nothing }),
      pdf.context.obj({ SMask: 5 }),
      pdf.context.obj({ SMask: stream(pdf, data, { Type: 'Mask', G: ref }) }),
      pdf.context.obj({ SMask: {} }),
      pdf.context.obj({ SMask: { G: PDFNull } }),
      pdf.context.obj({ SMask: { G: toNull(pdf) } }),
      pdf.context.obj({ SMask: { G: nothing } }),
      pdf.context.obj({ SMask: { G: 5 } }),
      pdf.context.obj({ SMask: { G: { Subtype: 'Form', Resources: resources(pdf, 'XObject', 'Fm0', ref) } } }),
    ].forEach((state, i) => setState(pdf, res, `GS${i}`, state));
  };
  assert.equal(await reaching(odd)(4000), 0, 'the odd entries alone');
  await overOnlyPast(
    reaching((pdf, page, ref) => {
      odd(pdf, page, form(pdf, 'q Q\n'));
      setState(pdf, page.node.Resources(), 'GS99', masked(pdf, ref));
    }),
    'beside the odd entries, a group form',
  );
  for (const [what, value] of [
    ['a number', (pdf) => pdf.context.obj(5)],
    ['a null', () => PDFNull],
    ['a reference to a null', toNull],
    ['a reference to nothing', () => nothing],
    ['an array', (pdf, ref) => pdf.context.obj([masked(pdf, ref)])],
    ['a stream', (pdf, ref) => stream(pdf, Buffer.from('q Q\n', 'latin1'), { GS0: masked(pdf, ref) })],
  ]) {
    assert.equal(await reaching((pdf, page, ref) => page.node.Resources().set(PDFName.of('ExtGState'), value(pdf, ref)))(4000), 0, `an /ExtGState that is ${what}, alone`);
    await overOnlyPast(
      reaching((pdf, page, ref) => {
        page.node.Resources().set(PDFName.of('ExtGState'), value(pdf, form(pdf, 'q Q\n')));
        setXObject(pdf, page.node.Resources(), 'Fm0', ref);
      }),
      `beside an /ExtGState that is ${what}, a form`,
    );
  }
});

// What the walk reads of one page to reach a soft mask's group form, and how
// many entries it is charged for (ruling 6 of build issue 104). Each page has a
// /Resources dictionary, so each row counts OWN, the lookup of /ExtGState
// among it, and what the row names. A row's fourth is the streams the page
// cap counts on the page, as in WALKED (build issue 136), and its fifth how many of
// them it reads the operators of (build issue 139): a group form that is a form under
// /XObject too, and no group form that is that alone.

// The entries the walk is charged for each graphics state that is a
// dictionary, whatever it holds: its entry under /ExtGState, the lookup of
// its /SMask, since ruling 10 of build issue 104 the lookup of its /Font, and since
// build issue 139 those of its /TR and its /TR2.
const STATE = 5;
const MASKED = [
  ['a graphics state with no soft mask: its entry, its /SMask, its /Font, its /TR and its /TR2', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ Type: 'ExtGState' })), OWN + STATE],
  ['a graphics state whose /SMask is /None: its entry, its /SMask, its /Font, its /TR and its /TR2', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ SMask: 'None' })), OWN + STATE],
  ['a graphics state whose /SMask is a null written there: its entry, its /SMask, its /Font, its /TR and its /TR2', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ SMask: PDFNull })), OWN + STATE],
  ['a graphics state whose /SMask is a reference to a null: its entry, its /SMask, its /Font, its /TR and its /TR2', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ SMask: pdf.context.register(PDFNull) })), OWN + STATE],
  ["a soft mask whose /G is a null written there: the graphics state's five entries and the soft mask's /G and /TR", (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', masked(pdf, PDFNull)), OWN + STATE + 1 + A_MASK],
  ["a soft mask whose /G is a reference to a null: the graphics state's five entries and the soft mask's /G and /TR", (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', masked(pdf, pdf.context.register(PDFNull))), OWN + STATE + 1 + A_MASK],
  ["a soft mask whose /G is a reference to nothing: the graphics state's five entries and the soft mask's /G and /TR", (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', masked(pdf, PDFRef.of(9999))), OWN + STATE + 1 + A_MASK],
  ["a soft mask with no /G: the graphics state's five entries and the soft mask's /G and /TR", (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ SMask: { Type: 'Mask' } })), OWN + STATE + 1 + A_MASK],
  ["a soft mask whose /G is a dictionary: the graphics state's five entries and the soft mask's /G and /TR", (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', masked(pdf, pdf.context.obj({ Subtype: 'Form' }))), OWN + STATE + 1 + A_MASK],
  ["a soft mask with a group form: the graphics state's five entries, the soft mask's /G and /TR, and the group form's /Resources and /Group", (pdf, page) => mask(pdf, page, form(pdf, 'q Q\n')), OWN + STATE + 2 + A_MASK + A_FORM, 1],
  ["a group form with an empty /Resources of its own: the graphics state's five entries, the soft mask's /G and /TR, the group form's /Resources and /Group, and that dictionary's six keys", (pdf, page) => mask(pdf, page, form(pdf, 'q Q\n', pdf.context.obj({}))), OWN + STATE + 2 + A_MASK + A_FORM + KEYS, 1],
  [
    "a group form named by two graphics states: the five entries of each, each soft mask's /G and /TR, the group form's /Group for each, and its /Resources once",
    (pdf, page) => {
      const twice = form(pdf, 'q Q\n');
      for (const name of ['GS0', 'GS1']) setState(pdf, page.node.Resources(), name, masked(pdf, twice));
    },
    OWN + 2 * (STATE + 1 + A_MASK + A_FORM) + 1,
    1,
  ],
  [
    "a group form that is a form under /XObject too: the three entries of the form, the graphics state's five entries, the soft mask's /G and /TR, and the form's /Group once as a form and once as a group form",
    (pdf, page) => {
      const both = form(pdf, 'q Q\n');
      setXObject(pdf, page.node.Resources(), 'Fm0', both);
      mask(pdf, page, both);
    },
    OWN + 3 + A_FORM + STATE + 1 + A_MASK + A_FORM,
    1,
    1,
  ],
  ['a number under /ExtGState: its entry', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj(5)), OWN + 1],
  ['a null under /ExtGState: its entry', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', PDFNull), OWN + 1],
  ['a reference to a null under /ExtGState: its entry', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.register(PDFNull)), OWN + 1],
  ['a reference to nothing under /ExtGState: its entry', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', PDFRef.of(9999)), OWN + 1],
  ['a stream under /ExtGState, which has no /SMask the walk reads: its entry', (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { SMask: { G: form(pdf, 'q Q\n') } })), OWN + 1],
  ["a soft mask that is a stream, which has no /G the walk reads: the graphics state's five entries", (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ SMask: stream(pdf, Buffer.from('q Q\n', 'latin1'), { G: form(pdf, 'q Q\n') }) })), OWN + STATE],
  ['an /ExtGState that is a null written there: no entry besides its lookup', (pdf, page) => page.node.Resources().set(PDFName.of('ExtGState'), PDFNull), OWN],
  ['an /ExtGState that is a reference to a null: no entry besides its lookup', (pdf, page) => page.node.Resources().set(PDFName.of('ExtGState'), pdf.context.register(PDFNull)), OWN],
];

test("build issue 104: each entry the walk reads to reach a soft mask's group form is charged STEPS_AN_ENTRY steps, so a page is read at a budget of exactly its entries and refused as too much work at one step less: the lookup of /ExtGState on a /Resources dictionary, each value under /ExtGState, the /SMask, the /Font, the /TR and the /TR2 of each that is a dictionary, the /G and the /TR of each soft mask that is a dictionary, and the group form's /Resources and /Group", (t) => readAtExactly(t, MASKED));

test("build issue 104: the entries under /ExtGState, a graphics state's /SMask, a soft mask's /G and a group form's /Resources are each charged before they are looked up, so at a budget one step under the charge of each and of the entries before it the file is refused as too much work and it is not looked up, and at a budget of the whole page it is", async (t) => {
  const most = 20;
  const byRef = (pdf, value) => pdf.context.register(pdf.context.obj(value));
  const states = (node) => node.Resources().lookup(PDFName.of('ExtGState'), PDFDict);
  const softMask = (node) => states(node).lookup(PDFName.of('GS0'), PDFDict).lookup(PDFName.of('SMask'), PDFDict);
  // The page and the five keys of its /Resources under which the walk finds
  // streams, /ExtGState the last of them, come before the entries under
  // /ExtGState. The sixth key, /ColorSpace, and what the walk reads for
  // functions and colour spaces come after all of them (build issue 139).
  const first = 1 + WALK_KEYS;
  // Each row ends with how many references it holds, the entries charged
  // before them, the entries of the whole page, and, where it has one, the
  // stream the page cap counts on the page, charged its floors (build issue 136).
  for (const [what, attach, held, holds, before, entries, streams = 0] of [
    // The walk reads each graphics state's /SMask and /Font after the
    // entries, and its /TR and /TR2 last.
    ['the /ExtGState dictionary', (pdf, page) => Array.from({ length: most }, (_, i) => setState(pdf, page.node.Resources(), `GS${i}`, byRef(pdf, { Type: 'ExtGState' }))), (node) => states(node).values(), most, first, OWN + STATE * most],
    // The graphics state's entry comes before its /SMask, and the soft
    // mask's /G and /TR and the graphics state's /Font after it.
    ["a graphics state's /SMask", (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ SMask: byRef(pdf, { Type: 'Mask' }) })), (node) => [states(node).lookup(PDFName.of('GS0'), PDFDict).get(PDFName.of('SMask'))], 1, first + 1, OWN + STATE + 1 + A_MASK],
    // The entry and the /SMask come before the /G, and the group form's
    // /Resources and /Group, the soft mask's /TR and the graphics state's
    // /Font after it.
    ["a soft mask's /G", (pdf, page) => mask(pdf, page, form(pdf, 'q Q\n')), (node) => [softMask(node).get(PDFName.of('G'))], 1, first + 2, OWN + STATE + 2 + A_MASK + A_FORM, 1],
    // The entry, the /SMask and the /G come before the group form's
    // /Resources, and that dictionary's six keys, the group form's /Group,
    // the soft mask's /TR and the graphics state's /Font after it.
    ["a group form's /Resources", (pdf, page) => mask(pdf, page, form(pdf, 'q Q\n', byRef(pdf, {}))), (node) => [softMask(node).lookup(PDFName.of('G')).dict.get(PDFName.of('Resources'))], 1, first + 3, OWN + STATE + 2 + A_MASK + A_FORM + KEYS, 1],
  ]) {
    await t.test(what, (t) => noneLookedUpUnder(t, attach, held, holds, before, entries, streams));
  }
});

test("build issue 104: a soft mask's group form counts toward the depth as a form does, so forms below its /Resources make a path one longer, and it is itself refused past MOST_NESTED: named by the /Resources of the last of a chain of MOST_NESTED - 1 forms it is read, and by those of the last of MOST_NESTED forms the file is refused as one that cannot be read", async () => {
  await deepOnlyPast("a group form's /Resources", (pdf, page, res) => mask(pdf, page, form(pdf, 'q Q\n', res)), 1);
  const grouped = (pdf) => resources(pdf, 'ExtGState', 'GS0', masked(pdf, form(pdf, 'q Q\n')));
  assert.equal(await chainVerdict(ownResources, cap.MOST_NESTED - 1, grouped), 'read');
  assert.equal(await chainVerdict(ownResources, cap.MOST_NESTED, grouped), CANNOT_BE_READ);
});

// Ruling 10 of build issue 104: the page cap counts a Type 3 font that a graphics state
// under /ExtGState names as the first element of its /Font, an array of a
// font and a size, as it counts one under /Font: its glyph procedures and
// what its /Resources reach. pdf.js loads that first element as a font, a
// reference or a dictionary written there, for each such graphics state a
// page sets (setGState and loadFont, pdf.worker.mjs lines 40494 to 40500 and
// 40561 to 40584), and takes no other element of the array as one.

// A graphics state whose /Font names the font given at a size of 12.
const fonted = (pdf, font) => pdf.context.obj({ Type: 'ExtGState', Font: [font, 12] });
// Names under /ExtGState of the page's /Resources a graphics state whose
// /Font names the font given.
const stateFont = (pdf, page, font) => setState(pdf, page.node.Resources(), 'GS0', fonted(pdf, font));
// Names under /ExtGState of the page's /Resources the graphics state that
// make(pdf) gives the keys of.
const stated = (make) => (pdf, page) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj(make(pdf)));

test("build issue 104: a Type 3 font that a graphics state's /Font names counts as one under /Font does: a font whose glyph procedure has a page refused as over the cap under /Font has it refused under a graphics state's /Font too, the font by a reference or written in the array, and so do a form its /Resources or the glyph procedure's own name, a font in a form's or a group form's resources, and a font and a group form of one graphics state, and a font whose resources name it again ends", pageAlone(async () => {
  const underFont = (pdf, page, font) => setResource(pdf, page.node.Resources(), 'Font', 'T3', font);
  for (const [where, attach] of [
    ['under /Font', underFont],
    ["under a graphics state's /Font", stateFont],
  ]) {
    // The same font each time: a glyph procedure of 2,200 bytes on a page of
    // 2,000 bytes.
    const pdf = await pdfOf([
      (pdf, page) => {
        page.node.set(PDFName.of('Contents'), flate(pdf, spaces(2000)));
        attach(pdf, page, type3(pdf, { a: glyph(pdf, spaces(2200)) }));
      },
    ]);
    assert.throws(
      () => refuseOverCap(pdf, path.join('folder', 'font.pdf'), CAP),
      { name: 'Refusal', code: 'too-large', page: 1, message: 'font.pdf has content on page 1 that decodes to more than 4,096 bytes. Court Bundler stopped rather than read it.' },
      `a font ${where}`,
    );
    await overOnlyPast(reaching((pdf, page, ref) => attach(pdf, page, type3(pdf, { a: ref })), glyph), `a glyph procedure of a font ${where}`);
  }
  await overOnlyPast(reaching((pdf, page, ref) => stateFont(pdf, page, pdf.context.obj({ Type: 'Font', Subtype: 'Type3', CharProcs: { a: ref } })), glyph), 'a glyph procedure of a font written in the array');
  await overOnlyPast(reaching((pdf, page, ref) => stateFont(pdf, page, type3(pdf, { a: glyph(pdf, 'q Q\n') }, resources(pdf, 'XObject', 'Fm0', ref)))), "a form in the font's resources");
  await overOnlyPast(reaching((pdf, page, ref) => stateFont(pdf, page, type3(pdf, { a: stream(pdf, Buffer.from('q Q\n', 'latin1'), { Resources: resources(pdf, 'XObject', 'Fm0', ref) }) }))), "a form in a glyph procedure's own resources");
  await overOnlyPast(reaching((pdf, page, ref) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n', resources(pdf, 'ExtGState', 'GS0', fonted(pdf, type3(pdf, { a: ref }))))), glyph), "a font in a form's resources");
  await overOnlyPast(reaching((pdf, page, ref) => mask(pdf, page, form(pdf, 'q Q\n', resources(pdf, 'ExtGState', 'GS0', fonted(pdf, type3(pdf, { a: ref }))))), glyph), "a font in a group form's resources");
  const soft = (g) => ({ Type: 'Mask', S: 'Luminosity', G: g });
  await overOnlyPast(reaching((pdf, page, ref) => stated(() => ({ SMask: soft(form(pdf, 'q Q\n')), Font: [type3(pdf, { a: ref }), 12] }))(pdf, page), glyph), 'the font of a graphics state with a group form');
  await overOnlyPast(reaching((pdf, page, ref) => stated(() => ({ SMask: soft(ref), Font: [type3(pdf, { a: glyph(pdf, 'q Q\n') }), 12] }))(pdf, page)), 'the group form of a graphics state with a font');
  // A font whose /Resources name a graphics state whose /Font is the font.
  const selfNamed = (pdf, page, ref) => {
    const res = pdf.context.obj({});
    const font = type3(pdf, { a: ref }, res);
    setState(pdf, res, 'GS0', fonted(pdf, font));
    stateFont(pdf, page, font);
  };
  await overOnlyPast(reaching(selfNamed, glyph), 'a font whose resources name it again');
}));

test("build issue 104: a Type 3 font that graphics states of two pages name counts on each", pageAlone(async () => {
  // One glyph procedure of 3,000 bytes on two pages: under the cap on each.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const shared = type3(pdf, { a: glyph(pdf, spaces(3000)) });
  for (let i = 0; i < 2; i++) stateFont(pdf, pdf.addPage([200, 200]), shared);
  assert.equal(overCap(await PDFDocument.load(await pdf.save()), CAP), 0);
  // The shared font counted again on a second page with content of its own:
  // 2,000 and 3,000 are past the cap on that page alone.
  const both = await PDFDocument.create({ updateMetadata: false });
  const font3000 = type3(both, { a: glyph(both, spaces(3000)) });
  for (let i = 0; i < 2; i++) {
    const p = both.addPage([200, 200]);
    stateFont(both, p, font3000);
    if (i === 1) p.node.set(PDFName.of('Contents'), flate(both, spaces(2000)));
  }
  assert.equal(overCap(await PDFDocument.load(await both.save()), CAP), 2);
}));

test("build issue 104: a Type 3 font reached twice on a page, by the /Font of two graphics states or under /Font too, counts once", pageAlone(async () => {
  const twice = (content, attach) =>
    pdfOf([
      (pdf, page) => {
        page.node.set(PDFName.of('Contents'), flate(pdf, spaces(content)));
        attach(pdf, page, type3(pdf, { a: glyph(pdf, spaces(2500)) }));
      },
    ]);
  const twoStates = (pdf, page, font) => ['GS0', 'GS1'].forEach((name) => setState(pdf, page.node.Resources(), name, fonted(pdf, font)));
  const underFontToo = (pdf, page, font) => {
    stateFont(pdf, page, font);
    setResource(pdf, page.node.Resources(), 'Font', 'T3', font);
  };
  for (const [what, attach] of [
    ['by two graphics states', twoStates],
    ["by a graphics state's /Font and under /Font", underFontToo],
  ]) {
    // 1,000 and 2,500 are under the cap, 1,000 and twice 2,500 would be over it.
    assert.equal(overCap(await twice(1000, attach), CAP), 0, what);
    assert.equal(overCap(await twice(1700, attach), CAP), 1, what);
  }
}));

test("build issue 104: each entry the page cap reads to reach a Type 3 font from a graphics state is followed when it is a reference to its value: the graphics state, its /Font, and the font's /Subtype, /CharProcs and /Resources", pageAlone(async () => {
  const byRef = (pdf, value) => pdf.context.register(pdf.context.obj(value));
  for (const [what, attach, make] of [
    ['a graphics state', (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.register(fonted(pdf, type3(pdf, { a: ref })))), glyph],
    ["a graphics state's /Font", (pdf, page, ref) => stated(() => ({ Font: byRef(pdf, [type3(pdf, { a: ref }), 12]) }))(pdf, page), glyph],
    ["the font's /Subtype", (pdf, page, ref) => stateFont(pdf, page, byRef(pdf, { Type: 'Font', Subtype: pdf.context.register(PDFName.of('Type3')), CharProcs: { a: ref } })), glyph],
    ["the font's /CharProcs", (pdf, page, ref) => stateFont(pdf, page, type3(pdf, byRef(pdf, { a: ref }))), glyph],
    ["the font's /Resources", (pdf, page, ref) => stateFont(pdf, page, type3(pdf, { a: glyph(pdf, 'q Q\n') }, byRef(pdf, { XObject: byRef(pdf, { Fm0: ref }) }))), form],
  ]) {
    await overOnlyPast(reaching(attach, make), `${what} by reference`);
  }
}));

test("build issue 104: a graphics state's /Font whose first element is no Type 3 font is read as before, a size or a null in place of the font with a Type 3 font after it among them, and so is a /Font that is no array, missing, null, a reference to nothing, a reference to a null, the font itself or of another kind, and a Type 3 font that a graphics state beside them names still counts", pageAlone(async () => {
  // pdf.js takes the first element of the array alone as the font
  // (pdf.worker.mjs line 40496), and a font only where that is a dictionary
  // (line 40584), so a Type 3 font after a size or a null there is not
  // loaded, and neither is one that is the /Font itself, one in a
  // dictionary there, or one that is a stream.
  const nothing = PDFRef.of(9999);
  const toNull = (pdf) => pdf.context.register(PDFNull);
  const odd = (pdf, page, ref) => {
    const res = page.node.Resources();
    const data = Buffer.from('q Q\n', 'latin1');
    const font = type3(pdf, { a: ref });
    [
      pdf.context.obj({ Font: [12, font] }),
      pdf.context.obj({ Font: [PDFNull, font] }),
      pdf.context.obj({ Font: [toNull(pdf), font] }),
      pdf.context.obj({ Font: [nothing, font] }),
      pdf.context.obj({ Font: [[font, 12], 12] }),
      pdf.context.obj({ Font: [stream(pdf, data, { Type: 'Font', Subtype: 'Type3', CharProcs: { a: ref } }), 12] }),
      pdf.context.obj({ Font: [{ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', CharProcs: { a: ref } }, 12] }),
      pdf.context.obj({ Font: [{ Type: 'Font', CharProcs: { a: ref } }, 12] }),
      pdf.context.obj({ Font: [] }),
      pdf.context.obj({ Font: 12 }),
      pdf.context.obj({ Font: PDFNull }),
      pdf.context.obj({ Font: toNull(pdf) }),
      pdf.context.obj({ Font: nothing }),
      pdf.context.obj({ Font: font }),
      pdf.context.obj({ Font: { T3: font } }),
      pdf.context.obj({ Font: stream(pdf, data, { T3: font }) }),
      pdf.context.obj({ Type: 'ExtGState' }),
      stream(pdf, data, { Font: [font, 12] }),
      pdf.context.obj([font, 12]),
    ].forEach((state, i) => setState(pdf, res, `GS${i}`, state));
  };
  assert.equal(await reaching(odd, glyph)(4000), 0, 'the odd entries alone');
  await overOnlyPast(
    reaching((pdf, page, ref) => {
      odd(pdf, page, glyph(pdf, 'q Q\n'));
      setState(pdf, page.node.Resources(), 'GS99', fonted(pdf, type3(pdf, { a: ref })));
    }, glyph),
    'beside the odd entries, a Type 3 font',
  );
}));

// What the walk reads of one page to reach a Type 3 font from a graphics
// state, and how many entries it is charged for (ruling 10 of build issue 104). Each
// row counts OWN, the STATE entries of its graphics state, the lookup of its
// /Font among them, and what the row names. A row's fourth is the streams
// the page cap counts on the page, as in WALKED (build issue 136).
const FONTED = [
  ["a /Font that is a number, a size alone: the graphics state's five entries", stated(() => ({ Font: 12 })), OWN + STATE],
  ["a /Font that is a null written there: the graphics state's five entries", stated(() => ({ Font: PDFNull })), OWN + STATE],
  ["a /Font that is a reference to a null: the graphics state's five entries", stated((pdf) => ({ Font: pdf.context.register(PDFNull) })), OWN + STATE],
  ["a /Font that is a reference to nothing: the graphics state's five entries", stated(() => ({ Font: PDFRef.of(9999) })), OWN + STATE],
  ["a /Font that is a Type 3 font, with no array: the graphics state's five entries", stated((pdf) => ({ Font: type3(pdf, {}) })), OWN + STATE],
  ["a /Font that is a dictionary of a Type 3 font: the graphics state's five entries", stated((pdf) => ({ Font: { T3: type3(pdf, {}) } })), OWN + STATE],
  ["a /Font that is a stream: the graphics state's five entries", stated((pdf) => ({ Font: stream(pdf, Buffer.from('q Q\n', 'latin1')) })), OWN + STATE],
  ["a /Font that is an empty array: the graphics state's five entries and the array's first element", stated(() => ({ Font: [] })), OWN + STATE + 1],
  ["a /Font whose first element is a size, with a Type 3 font after it: the graphics state's five entries and the array's first element", stated((pdf) => ({ Font: [12, type3(pdf, {})] })), OWN + STATE + 1],
  ["a /Font whose first element is a null written there, with a Type 3 font after it: the graphics state's five entries and the array's first element", stated((pdf) => ({ Font: [PDFNull, type3(pdf, {})] })), OWN + STATE + 1],
  ["a /Font whose first element is a reference to a null, with a Type 3 font after it: the graphics state's five entries and the array's first element", stated((pdf) => ({ Font: [pdf.context.register(PDFNull), type3(pdf, {})] })), OWN + STATE + 1],
  ["a /Font whose first element is a reference to nothing, with a Type 3 font after it: the graphics state's five entries and the array's first element", stated((pdf) => ({ Font: [PDFRef.of(9999), type3(pdf, {})] })), OWN + STATE + 1],
  ["a /Font whose first element is a stream, which has no /Subtype the walk reads: the graphics state's five entries and the array's first element", stated((pdf) => ({ Font: [stream(pdf, Buffer.from('q Q\n', 'latin1'), { Subtype: 'Type3' }), 12] })), OWN + STATE + 1],
  ["a /Font whose first element is an array: the graphics state's five entries and the array's first element", stated((pdf) => ({ Font: [[type3(pdf, {}), 12], 12] })), OWN + STATE + 1],
  ["a /Font that names a Type 1 font: the graphics state's five entries, the array's first element, the font's /Subtype and the five lookups of its streams", stated(() => ({ Font: [{ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }, 12] })), OWN + STATE + 2 + FONT_STREAMS],
  ["a /Font that names a dictionary with no /Subtype: the graphics state's five entries, the array's first element, the dictionary's /Subtype and the five lookups of its streams", stated(() => ({ Font: [{ Type: 'Font' }, 12] })), OWN + STATE + 2 + FONT_STREAMS],
  ["a /Font that names a Type 3 font with no /CharProcs and no /Resources, by a reference: the graphics state's five entries, the array's first element, the font's /Subtype, /CharProcs and /Resources, and the five lookups of its streams", stated((pdf) => ({ Font: [pdf.context.register(pdf.context.obj({ Type: 'Font', Subtype: 'Type3' })), 12] })), OWN + STATE + 4 + FONT_STREAMS],
  ["a /Font that names a Type 3 font written in the array: the graphics state's five entries, the array's first element, the font's /Subtype, /CharProcs and /Resources, and the five lookups of its streams", stated(() => ({ Font: [{ Type: 'Font', Subtype: 'Type3' }, 12] })), OWN + STATE + 4 + FONT_STREAMS],
  ["a /Font that names a Type 3 font of two glyph procedures: the nine entries of the graphics state and the font, the two entries of the /CharProcs, each glyph procedure's /Resources and the five lookups of the font's streams", (pdf, page) => stateFont(pdf, page, type3(pdf, { a: glyph(pdf, 'q Q\n'), b: glyph(pdf, 'q Q\n') })), OWN + STATE + 4 + 4 + FONT_STREAMS, 2, 2, 2],
  ["a /Font that names a Type 3 font with no glyph procedure and an empty /Resources of its own: the nine entries of the graphics state and the font, that dictionary's six keys and the five lookups of the font's streams", (pdf, page) => stateFont(pdf, page, type3(pdf, {}, pdf.context.obj({}))), OWN + STATE + 4 + KEYS + FONT_STREAMS],
  [
    "a Type 3 font that two graphics states name: the five entries, the array's first element and the font's /Subtype for each, and the font's /CharProcs and /Resources and the five lookups of its streams once",
    (pdf, page) => {
      const twice = type3(pdf, {});
      for (const name of ['GS0', 'GS1']) setState(pdf, page.node.Resources(), name, fonted(pdf, twice));
    },
    OWN + 2 * (STATE + 2) + 2 + FONT_STREAMS,
  ],
  [
    "a Type 3 font under /Font that a graphics state names too: the four entries of the font under /Font and the five lookups of its streams, once, and the graphics state's five entries, the array's first element and the font's /Subtype",
    (pdf, page) => {
      const both = type3(pdf, {});
      setResource(pdf, page.node.Resources(), 'Font', 'T3', both);
      stateFont(pdf, page, both);
    },
    OWN + 4 + FONT_STREAMS + STATE + 2,
  ],
  ["a graphics state with a group form and a Type 3 font: its five entries, the soft mask's /G and /TR, the group form's /Resources and /Group, the array's first element, the font's /Subtype, /CharProcs and /Resources, and the five lookups of its streams", stated((pdf) => ({ SMask: { Type: 'Mask', G: form(pdf, 'q Q\n') }, Font: [type3(pdf, {}), 12] })), OWN + STATE + 2 + A_MASK + A_FORM + 4 + FONT_STREAMS, 1],
];

test("build issue 104: each entry the walk reads to reach a Type 3 font from a graphics state is charged STEPS_AN_ENTRY steps, so a page is read at a budget of exactly its entries and refused as too much work at one step less: the /Font of each graphics state that is a dictionary, the first element of an array there, the /Subtype of a dictionary that element names, and a Type 3 font's /CharProcs and /Resources", (t) => readAtExactly(t, FONTED));

test("build issue 104: a graphics state's /Font, the first element of the array there, and the /CharProcs and the /Resources of the Type 3 font it names are each charged before they are looked up, so at a budget one step under the charge of each and of the entries before it the file is refused as too much work and it is not looked up, and at a budget of the whole page it is", async (t) => {
  const byRef = (pdf, value) => pdf.context.register(pdf.context.obj(value));
  const state = (node) => node.Resources().lookup(PDFName.of('ExtGState'), PDFDict).lookup(PDFName.of('GS0'), PDFDict);
  const fontOf = (node) => state(node).lookup(PDFName.of('Font')).lookup(0, PDFDict);
  // The page, the five keys of its /Resources under which the walk finds
  // streams, the graphics state's entry and its /SMask come before its
  // /Font. The sixth key, /ColorSpace, and the graphics state's /TR and /TR2
  // come after all the walk reads to reach the font (build issue 139).
  const first = 1 + WALK_KEYS + 2;
  // Each row ends with the entries charged before the one reference it
  // holds, and the entries of the whole page.
  for (const [what, attach, held, before, entries] of [
    // The first element of the array comes after it.
    ["a graphics state's /Font", stated((pdf) => ({ Font: byRef(pdf, []) })), (node) => state(node).get(PDFName.of('Font')), first, OWN + STATE + 1],
    // The /Font comes before it, and the font's /Subtype, /CharProcs and
    // /Resources and the five lookups of its streams (build issue 139) after it.
    ['the first element of the array', (pdf, page) => stateFont(pdf, page, type3(pdf, {})), (node) => state(node).lookup(PDFName.of('Font')).get(0), first + 1, OWN + STATE + 4 + FONT_STREAMS],
    // The first element and the font's /Subtype come before it, and the
    // font's /Resources and the five lookups of its streams after it.
    ["the font's /CharProcs", (pdf, page) => stateFont(pdf, page, type3(pdf, byRef(pdf, {}))), (node) => fontOf(node).get(PDFName.of('CharProcs')), first + 3, OWN + STATE + 4 + FONT_STREAMS],
    // The font's /CharProcs comes before it, and that dictionary's six keys
    // and the five lookups of the font's streams after it.
    ["the font's /Resources", (pdf, page) => stateFont(pdf, page, type3(pdf, {}, byRef(pdf, {}))), (node) => fontOf(node).get(PDFName.of('Resources')), first + 4, OWN + STATE + 4 + KEYS + FONT_STREAMS],
  ]) {
    await t.test(what, (t) => noneLookedUpUnder(t, attach, (node) => [held(node)], 1, before, entries));
  }
});

test("build issue 104: a Type 3 font that a graphics state's /Font names counts toward the depth as one under /Font does, so forms below its own /Resources make a path one longer and forms below a glyph procedure's /Resources one longer again, and it is itself refused past MOST_NESTED: named by a graphics state of the /Resources of the last of a chain of MOST_NESTED - 1 forms it is read, and by one of those of the last of MOST_NESTED forms the file is refused as one that cannot be read", async () => {
  await deepOnlyPast("the font's own /Resources", (pdf, page, res) => stateFont(pdf, page, type3(pdf, { a: glyph(pdf, 'q Q\n') }, res)), 1);
  await deepOnlyPast("a glyph procedure's /Resources", (pdf, page, res) => stateFont(pdf, page, type3(pdf, { a: withResources(pdf, {}, res) })), 2);
  const named = (pdf) => resources(pdf, 'ExtGState', 'GS0', fonted(pdf, type3(pdf, {})));
  assert.equal(await chainVerdict(ownResources, cap.MOST_NESTED - 1, named), 'read');
  assert.equal(await chainVerdict(ownResources, cap.MOST_NESTED, named), CANNOT_BE_READ);
});

test("build issue 104: the walk adds what a graphics state names in this order, after the Type 3 fonts under /Font: its soft mask's group form with what that one's /Resources reach, then the glyph procedures of the Type 3 font its /Font names and what the font's /Resources reach, and then the next graphics state's", async (t) => {
  // Each stream is the Flate data of its own name, as in the test of the
  // order above.
  const made = (pdf, name, dict = {}) => stream(pdf, zlib.deflateSync(Buffer.from(name, 'latin1')), { Filter: 'FlateDecode', ...dict });
  const formOf = (pdf, name, res = null) => made(pdf, name, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...(res ? { Resources: res } : {}) });
  const pdf = await pdfOf([
    (pdf, page) => {
      const res = page.node.Resources();
      // Attached in another order than the walk reads them in, and each
      // graphics state's /Font written before its /SMask.
      setState(pdf, res, 'GS0', pdf.context.obj({ Font: [type3(pdf, { a: made(pdf, 'glyph of the first state') }, resources(pdf, 'XObject', 'Fm0', formOf(pdf, "in the first state's font"))), 12], SMask: { Type: 'Mask', G: formOf(pdf, 'group form of the first state', resources(pdf, 'XObject', 'Fm0', formOf(pdf, 'in the group form'))) } }));
      setState(pdf, res, 'GS1', pdf.context.obj({ Font: [type3(pdf, { a: made(pdf, 'glyph of the second state') }), 12] }));
      setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: made(pdf, 'glyph under /Font') }));
    },
  ]);
  const counted = t.mock.method(require('../../engine/check/flate-count'), 'flateCount');
  assert.equal(overCap(pdf), 0);
  const names = counted.mock.calls.map((call) => zlib.inflateSync(call.arguments[0]).toString('latin1'));
  // Each glyph procedure and form has one Flate count, which gives the count
  // for its bytes what it held (build issue 139), as the soft mask's group form has one.
  assert.deepEqual(names, ['glyph under /Font', 'group form of the first state', 'in the group form', 'glyph of the first state', "in the first state's font", 'glyph of the second state']);
});

// Build issue 139: function streams and tint transforms are counted by the page cap,
// which rulings 7 and 9 of build issue 104 left out, since pdf.js parses each again for
// each page that uses it. These three tests were build issue 104's that the page cap
// did not count them, turned to their opposite. The tests of
// decode-cap-functions.test.js pin each kind and each repeat.

// What one parse of the function that sampled gives, of size bytes, counts
// to its page: a function's floor, each byte of its stream as a parse's
// decode counts it, its table of two samples, and the five elements of its
// /Domain, /Range and /Size.
const parseBytes = (size) => cap.BYTES_A_FUNCTION + size * cap.BYTES_A_PARSED_BYTE + 2 * cap.BYTES_A_TABLE_SAMPLE + 5 * cap.BYTES_AN_ELEMENT;
// Asserts that a page of 2,000 bytes of content, to which attach(pdf, page,
// ref) adds a sampled function of 4,000 bytes, counts those 2,000 bytes and
// `counted` more: it is read at a cap of exactly both and is over the cap at
// one byte less.
async function countsBeside(attach, counted, what) {
  const pdf = await pdfOf([
    (pdf, page) => {
      page.node.set(PDFName.of('Contents'), flate(pdf, spaces(2000)));
      attach(pdf, page, sampled(pdf, spaces(4000)));
    },
  ]);
  assert.equal(overCap(pdf, { maxDecoded: 2000 + counted }), 0, `${what}, at the cap`);
  assert.equal(overCap(pdf, { maxDecoded: 2000 + counted - 1 }), 1, `${what}, one byte over`);
}
// The four bytes of the group form that a soft mask of these tests names.
const GROUP_FORM = 4;

// A stitching function over the function given, with four elements in its
// /Domain and /Encode.
const stitching = (pdf, fn) => pdf.context.obj({ FunctionType: 3, Domain: [0, 1], Functions: [fn], Bounds: [], Encode: [0, 1] });

test("build issue 139: a function stream is counted by the page cap, its floor, its stream and its table for each parse, so a page of 2,000 bytes that uses one of 4,000 bytes is read at a cap of exactly what both count and is over it at one byte less: a shading's /Function, a stream or an array of them, that of a shading pattern's shading, a graphics state's /TR and its /TR2 that names the stream four times, and a soft mask's /TR", async () => {
  for (const [what, attach, counted] of [
    ["a shading's /Function", (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', axial(pdf, ref)), parseBytes(4000)],
    ["a shading's /Function, an array", (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', axial(pdf, pdf.context.obj([ref]))), parseBytes(4000)],
    ["the /Function of a shading pattern's shading", (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', pdf.context.obj({ PatternType: 2, Shading: axial(pdf, ref) })), parseBytes(4000)],
    ["a graphics state's /TR", (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ Type: 'ExtGState', TR: ref })), parseBytes(4000)],
    ["a graphics state's /TR2, an array", (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ Type: 'ExtGState', TR2: [ref, ref, ref, ref] })), 4 * parseBytes(4000)],
    ["a soft mask's /TR", (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: form(pdf, 'q Q\n'), TR: ref } })), GROUP_FORM + parseBytes(4000)],
  ]) {
    await countsBeside(attach, counted, what);
  }
});

test("build issue 139: a function stream under a stitching function is counted by the page cap, with a floor more for the stitching function, so a page of 2,000 bytes that uses one of 4,000 bytes is read at a cap of exactly what they count and is over it at one byte less: under a shading's /Function, a graphics state's /TR and a soft mask's /TR, the stitching function written there or by a reference", async () => {
  const apart = (pdf, fn) => pdf.context.register(stitching(pdf, fn));
  const stitchedBytes = cap.BYTES_A_FUNCTION + 4 * cap.BYTES_AN_ELEMENT + parseBytes(4000);
  for (const [how, stitched] of [
    ['written there', stitching],
    ['by a reference', apart],
  ]) {
    for (const [what, attach, counted] of [
      ["a shading's /Function", (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', axial(pdf, stitched(pdf, ref))), stitchedBytes],
      ["a graphics state's /TR", (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ Type: 'ExtGState', TR: stitched(pdf, ref) })), stitchedBytes],
      ["a soft mask's /TR", (pdf, page, ref) => setState(pdf, page.node.Resources(), 'GS0', pdf.context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: form(pdf, 'q Q\n'), TR: stitched(pdf, ref) } })), GROUP_FORM + stitchedBytes],
    ]) {
      await countsBeside(attach, counted, `${what}, a stitching function ${how}`);
    }
  }
});

test("build issue 139: a tint transform is counted by the page cap, so a page of 2,000 bytes that uses one of 4,000 bytes is read at a cap of exactly what both count and is over it at one byte less: that of a Separation and of a DeviceN colour space under /ColorSpace, and of a shading's colour space, beside the floor of the shading's own function", async () => {
  const separation = (pdf, fn) => pdf.context.obj(['Separation', 'Spot', 'DeviceGray', fn]);
  const deviceN = (pdf, fn) => pdf.context.obj(['DeviceN', ['Spot', 'Other'], 'DeviceGray', fn]);
  for (const [what, attach, counted] of [
    ['a Separation colour space', (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'ColorSpace', 'CS0', separation(pdf, ref)), parseBytes(4000)],
    ['a DeviceN colour space', (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'ColorSpace', 'CS0', deviceN(pdf, ref)), parseBytes(4000)],
    ["a shading's colour space", (pdf, page, ref) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', pdf.context.obj({ ShadingType: 2, ColorSpace: separation(pdf, ref), Coords: [0, 0, 10, 0], Function: { FunctionType: 2, Domain: [0, 1], N: 1 } })), cap.BYTES_A_FUNCTION + 2 * cap.BYTES_AN_ELEMENT + parseBytes(4000)],
  ]) {
    await countsBeside(attach, counted, what);
  }
});

// Build issue 136: each stream a scan counts, each reading of a stream's references,
// each reader's key set, each filter of a chain under each key set and each
// decode call is charged a floor of steps before its work, so a file of many
// streams of no data is refused as too much work. floorSteps, scannedSteps
// and countedSteps, above, give what the floors charge.

// A one-page PDF whose /Contents lists n streams of no data and no filter,
// objects 4 to n + 3. The page has an empty /Resources of its own, so the
// page cap is charged OWN entries for it and one for each stream listed.
const emptyStreamsPage = (n) =>
  pdfOfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> /Contents [${Array.from({ length: n }, (_, i) => `${i + 4} 0 R`).join(' ')}] >>`,
    ...Array.from({ length: n }, () => ['<< /Length 0 >>', Buffer.alloc(0)]),
  ]);
const MANY = 64;

// Asserts that the stream scan reads bytes at a budget of exactly `most`
// steps and refuses it as too much work at one step less.
async function scanReadsAtExactly(t, bytes, most, what) {
  smallSteps(t, most);
  await cap.refuseStreamsOverCap(bytes, 'floor.pdf');
  cap.limits.stepsMost = most - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'floor.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('floor.pdf', most - 1) }, what);
}

test('build issue 136: each floor of the budget of steps is a whole number of steps above nought, the call floor of each of the seven kinds of decode call among them', () => {
  for (const name of ['STEPS_A_STREAM', 'STEPS_A_READING', 'STEPS_A_KEY_SET', 'STEPS_A_LAYER']) assert.ok(Number.isInteger(cap[name]) && cap[name] > 0, `${name} is ${cap[name]}`);
  assert.deepEqual(Object.keys(cap.STEPS_A_CALL).sort(), ['ascii85', 'asciiHex', 'brotli', 'flate', 'lzw', 'predictor', 'runLength']);
  for (const [kind, steps] of Object.entries(cap.STEPS_A_CALL)) assert.ok(Number.isInteger(steps) && steps > 0, `STEPS_A_CALL.${kind} is ${steps}`);
});

test('build issue 136: a file of 64 streams of no data is refused by the stream scan as too much work, naming the file, at a budget of the floors of 32 of them, with no Flate count made', async (t) => {
  const calls = watchSteps(t);
  const most = scannedSteps(MANY / 2);
  smallSteps(t, most);
  const file = path.join('folder', 'many.pdf');
  await assert.rejects(cap.refuseStreamsOverCap(emptyStreamsPage(MANY), file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('many.pdf', most) });
  assert.equal(calls.length, 0);
});

test('build issue 136: a page of 64 streams of no data is refused by the page cap as too much work, naming the file, at a budget of its entries and the floors of 32 of the streams, with no Flate count made', async (t) => {
  const pdf = await PDFDocument.load(emptyStreamsPage(MANY));
  const calls = watchSteps(t);
  const most = entrySteps(OWN + MANY) + countedSteps(MANY / 2);
  smallSteps(t, most);
  const file = path.join('folder', 'many.pdf');
  assert.throws(() => refuseOverCap(pdf, file), { name: 'Refusal', code: 'too-large', file, message: tooMuchWork('many.pdf', most) });
  assert.equal(calls.length, 0);
});

test('build issue 136: the stream scan reads a file of 64 streams of no data at a budget of exactly a stream floor, a reading floor and a key set floor for each, and refuses it as too much work at one step less', (t) => scanReadsAtExactly(t, emptyStreamsPage(MANY), scannedSteps(MANY)));

test('build issue 136: the page cap reads a page of 64 streams of no data at a budget of exactly its entries and a stream floor and a key set floor for each stream, with one more key set floor for each, of the count for its bytes (build issue 139), and refuses it as too much work at one step less', async (t) => {
  const pdf = await PDFDocument.load(emptyStreamsPage(MANY));
  const most = entrySteps(OWN + MANY) + countedSteps(MANY) + bytesSteps(MANY);
  smallSteps(t, most);
  assert.equal(overCap(pdf), 0);
  cap.limits.stepsMost = most - 1;
  assert.throws(() => refuseOverCap(pdf, 'floor.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('floor.pdf', most - 1) });
});

// Asserts that the page cap reads pdf at a budget of exactly `most` steps and
// refuses it as too much work at one step less.
function pageCapReadsAtExactly(t, pdf, most, what) {
  smallSteps(t, most);
  assert.equal(overCap(pdf), 0, what);
  cap.limits.stepsMost = most - 1;
  assert.throws(() => refuseOverCap(pdf, 'floor.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('floor.pdf', most - 1) }, what);
}

// A file of one stream, object 1, whose data ends at its "endstream" with no
// line end between, so that the stream scan reads of a stream of no data no
// byte, as the page cap does. handMade's stream holds the line end before
// its "endstream".
const bare = (dict, data = Buffer.alloc(0), after = '') => Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n${dict}\nstream\n`, 'latin1'), data, Buffer.from(`endstream\nendobj\n${after}%%EOF\n`, 'latin1')]);

test("build issue 136: a second reading of a stream's references moves the stream scan's charge by exactly the reading floor and the floors of the key set and the one layer that reading reads", async (t) => {
  // Object 9 names the stream's filter, as /FlateDecode or as /Fl, so the
  // stream has as many readings as object 9 has definitions. Neither reading
  // makes a count, since a lone Flate layer of no data cannot pass the cap.
  const file = (definitions) => handMade('<< /Filter 9 0 R /Length 0 >>', Buffer.alloc(0), ['/FlateDecode', '/Fl'].slice(0, definitions).map((d) => `9 0 obj\n${d}\nendobj\n`).join(''));
  const one = scannedSteps(1, 1);
  await scanReadsAtExactly(t, file(1), one, 'one reading');
  await scanReadsAtExactly(t, file(2), one + floorSteps({ readings: 1, keySets: 1, layers: 1 }), 'two readings');
});

test("build issue 136: a second key set, a stream's /F beside its /Filter, moves the stream scan's charge by exactly the key set floor and the floor of the one layer read under it", async (t) => {
  const file = (f) => handMade(`<< /Filter /FlateDecode${f} /Length 0 >>`, Buffer.alloc(0));
  const one = scannedSteps(1, 1);
  await scanReadsAtExactly(t, file(''), one, 'one key set');
  await scanReadsAtExactly(t, file(' /F /FlateDecode'), one + floorSteps({ keySets: 1, layers: 1 }), 'two key sets');
});

test("build issue 136: each filter of a stream's chain is charged a layer floor under each key set, so the stream scan and the page cap read a stream of no data under three image filters, which make no decode call, at a budget of exactly its floors and three layer floors, and refuse it as too much work at one step less, and a second key set moves the stream scan's charge by exactly a key set floor and three layer floors", async (t) => {
  const chain = '[/DCTDecode /DCTDecode /DCTDecode]';
  const file = (f) => handMade(`<< /Filter ${chain}${f} /Length 0 >>`, Buffer.alloc(0));
  await scanReadsAtExactly(t, file(''), scannedSteps(1, 3), 'one key set');
  await scanReadsAtExactly(t, file(` /F ${chain}`), scannedSteps(1, 3) + floorSteps({ keySets: 1, layers: 3 }), 'two key sets');
  const pdf = await PDFDocument.load(pageOf(Buffer.alloc(0), `/Filter ${chain}`));
  // The count for the content's bytes reads the three layers again (build issue 139),
  // and gives none, since an image's filter ends it.
  pageCapReadsAtExactly(t, pdf, entrySteps(PAGE_OF_ENTRIES) + countedSteps(1, 3) + bytesSteps(1, 3), 'the page cap');
});

test('build issue 136: a lone filter by a reference to nothing is charged a layer floor as it is written and one for each of the six filters it is tried as, and the call floor of each of the five of them that is decoded, Flate being too short to count, so the stream scan reads such a stream of no data at a budget of exactly those floors and refuses it as too much work at one step less', async (t) => {
  // pdf-lib's LZW decoder gives bytes of no data, as it reads past the end of
  // it, and each is charged a step as what the layer gives.
  const { PDFContext, PDFRawStream, decodePDFRawStream } = require('pdf-lib');
  const given = decodePDFRawStream(PDFRawStream.of(PDFContext.create().obj({ Filter: 'LZWDecode' }), new Uint8Array(0))).decode().length;
  const decodes = countDecodes(t);
  const work = countWork(t);
  const bytes = bare('<< /Filter 9 0 R /Length 0 >>');
  await scanReadsAtExactly(t, bytes, scannedSteps(1, 7, { brotli: 1, lzw: 1, asciiHex: 1, ascii85: 1, runLength: 1 }) + given * cap.STEPS_A_BYTE.output);
  // Each scan decoded it as each of the four filters pdf-lib decodes, and as
  // Brotli, but for the last call of the scan that was refused.
  assert.equal(decodes() + work().brotli, 2 * 5 - 1);
});

test('build issue 136: the stream scan charges each floor before the work it stands for, so an object stream whose count takes steps is refused as too much work with no Flate count made at a budget one step under its stream floor, then its reading floor, its key set floor, its layer floor and the call floor of its count, and is read with one count at a budget of the five floors and the count, and refused at one step less', async (t) => {
  const data = emptyBlocks(64).data;
  const bytes = handMade(`<< /Type /ObjStm /Filter /FlateDecode /Length ${data.length} >>`, data);
  const calls = watchSteps(t);
  await cap.refuseStreamsOverCap(bytes, 'before.pdf');
  assert.equal(calls.length, 1);
  const counted = calls.splice(0)[0].steps;
  assert.ok(counted > 0, `the count took ${counted} steps`);
  smallSteps(t, cap.limits.stepsMost);
  const floors = [cap.STEPS_A_STREAM, cap.STEPS_A_READING, cap.STEPS_A_KEY_SET, cap.STEPS_A_LAYER, cap.STEPS_A_CALL.flate];
  for (const [i, what] of ['the stream floor', 'the reading floor', 'the key set floor', 'the layer floor', "the count's call floor"].entries()) {
    const most = floors.slice(0, i + 1).reduce((a, b) => a + b) - 1;
    cap.limits.stepsMost = most;
    await assert.rejects(cap.refuseStreamsOverCap(bytes, 'before.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('before.pdf', most) }, what);
    assert.equal(calls.length, 0, `no count before ${what} is charged`);
  }
  const whole = scannedSteps(1, 1, { flate: 1 }) + counted;
  cap.limits.stepsMost = whole;
  await cap.refuseStreamsOverCap(bytes, 'before.pdf');
  assert.equal(calls.length, 1);
  cap.limits.stepsMost = whole - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'before.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('before.pdf', whole - 1) });
});

test('build issue 136: the page cap charges each floor before the work it stands for, so a page whose content takes steps to count is refused as too much work with no Flate count made at a budget of its entries and one step under the stream floor, then the key set floor, the layer floor and the call floor of its count, with that one count made at one step under each of the two floors of the count for its bytes (build issue 139), which makes no Flate count, and is read at a budget of its entries, the six floors and the one count, and refused at one step less', async (t) => {
  const pdf = await PDFDocument.load(pageOf(emptyBlocks(64).data));
  const calls = watchSteps(t);
  assert.equal(overCap(pdf), 0);
  // The stream's one Flate count, which holds its bytes for the count for
  // the content's bytes (build issue 139). It decodes to nothing, so no held byte is
  // charged.
  assert.equal(calls.length, 1);
  assert.equal(heldSteps(calls), 0);
  const [counted] = calls.splice(0).map((c) => c.steps);
  assert.ok(counted > 0, `the count took ${counted} steps`);
  smallSteps(t, cap.limits.stepsMost);
  const entries = entrySteps(PAGE_OF_ENTRIES);
  for (const [most, what] of [
    [entries + cap.STEPS_A_STREAM - 1, 'the stream floor'],
    [entries + countedSteps(1) - 1, 'the key set floor'],
    [entries + countedSteps(1, 1) - 1, 'the layer floor'],
    [entries + countedSteps(1, 1, { flate: 1 }) - 1, "the count's call floor"],
  ]) {
    cap.limits.stepsMost = most;
    assert.throws(() => refuseOverCap(pdf, 'before.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('before.pdf', most) }, what);
    assert.equal(calls.length, 0, `no count before ${what} is charged`);
  }
  // The count for the content's bytes is charged its floors in the same
  // order, with no stream floor, each before the work it stands for, and no
  // call floor, since it is given what the first count held. One step
  // under its layer floor is one step under the whole.
  const first = entries + countedSteps(1, 1, { flate: 1 }) + counted;
  for (const [most, what] of [
    [first + bytesSteps(1) - 1, 'the key set floor of the count for the bytes'],
    [first + bytesSteps(1, 1) - 1, 'the layer floor of the count for the bytes'],
  ]) {
    calls.length = 0;
    cap.limits.stepsMost = most;
    assert.throws(() => refuseOverCap(pdf, 'before.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('before.pdf', most) }, what);
    assert.equal(calls.length, 1, `one count, the stream's own, before ${what} is charged`);
  }
  calls.length = 0;
  cap.limits.stepsMost = first + bytesSteps(1, 1);
  assert.equal(overCap(pdf), 0);
  assert.equal(calls.length, 1);
});

// The layer floor is charged before the layer's parameters are read. Each
// file below names them by a reference, so reading them follows it: the one
// stream's /DecodeParms, and the second entry of a /DecodeParms array, which
// the second layer of a chain reads. The filters are image filters, which
// make no decode call.
const PARMS_BY_REFERENCE = [
  ['its /DecodeParms', '/Filter /DCTDecode /DecodeParms 6 0 R', 1],
  ["the second entry of its /DecodeParms array, the second layer's", '/Filter [/DCTDecode /DCTDecode] /DecodeParms [null 6 0 R]', 2],
];

test("build issue 136: the stream scan charges a layer its floor before it reads the layer's parameters, so a stream that names them by a reference to an object that cannot be read is refused as too much work at a budget one step under that layer's floor, and as one that cannot be read at a budget of the floor, where the reference is followed", async (t) => {
  // Object 6 is a name with a lower-case hex digit in a # escape, which the
  // scan refuses as one that cannot be read when it parses it. The first pass
  // does not parse it, since it is no dictionary.
  for (const [what, filter, layers] of PARMS_BY_REFERENCE) {
    const bytes = bare(`<< ${filter} /Length 0 >>`, Buffer.alloc(0), '6 0 obj\n/P#6e\nendobj\n');
    const most = scannedSteps(1, layers);
    smallSteps(t, most);
    await assert.rejects(cap.refuseStreamsOverCap(bytes, 'parms.pdf'), { name: 'Refusal', code: 'unreadable', message: 'parms.pdf cannot be read as a PDF' }, `${what}, at the floor`);
    cap.limits.stepsMost = most - 1;
    await assert.rejects(cap.refuseStreamsOverCap(bytes, 'parms.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('parms.pdf', most - 1) }, `${what}, one step under the floor`);
  }
});

test("build issue 136: the page cap charges a layer its floor before it reads the layer's parameters, so a page whose content names them by a reference is refused as too much work, the reference not looked up, at a budget of its entries and one step under that layer's floor, and is read, the reference looked up, at a budget of the floor and the floors of the count for the content's bytes (build issue 139)", async (t) => {
  for (const [what, filter, layers] of PARMS_BY_REFERENCE) {
    const pdf = await PDFDocument.load(pageOf(Buffer.alloc(0), filter, '<< /Predictor 12 /Columns 2 >>'));
    const parms = PDFRef.of(6, 0);
    const lookup = t.mock.method(pdf.context, 'lookup');
    // Whether the reference was looked up since the last call.
    const looked = () => {
      const seen = lookup.mock.calls.some((call) => call.arguments[0] === parms);
      lookup.mock.resetCalls();
      return seen;
    };
    const most = entrySteps(PAGE_OF_ENTRIES) + countedSteps(1, layers);
    // The count for the content's bytes reads the layers again (build issue 139).
    smallSteps(t, most + bytesSteps(1, layers));
    assert.equal(overCap(pdf), 0, what);
    assert.equal(looked(), true, `${what}, at the floor`);
    cap.limits.stepsMost = most - 1;
    assert.throws(() => refuseOverCap(pdf, 'parms.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('parms.pdf', most - 1) }, what);
    assert.equal(looked(), false, `${what}, one step under the floor`);
  }
});

// The filter whose one layer makes one decode call of each kind but a Flate
// count and a predictor, which the tests above and below pin, and data of it
// that gives no byte: none, and for LZW its end-of-data code alone, 2 bytes,
// since pdf-lib's LZW decoder gives bytes of no data.
const ONE_CALL = {
  brotli: ['BrotliDecode', Buffer.alloc(0)],
  lzw: ['LZWDecode', lzwOf(Buffer.alloc(0))],
  asciiHex: ['ASCIIHexDecode', Buffer.alloc(0)],
  ascii85: ['ASCII85Decode', Buffer.alloc(0)],
  runLength: ['RunLengthDecode', Buffer.alloc(0)],
};
for (const [kind, [filter, data]] of Object.entries(ONE_CALL)) {
  test(`build issue 136: a layer of ${filter} is charged the call floor of its kind before it is decoded, so the stream scan reads a stream of ${data.length} bytes that gives none under it, with one decode, at a budget of exactly its floors, its layer floor, that call floor and the steps of the bytes it reads, and refuses it as too much work at one step less, with no decode, and the page cap, whose one decode of a page's content holds its bytes for the count for them (build issue 139), reads it with that decode at exactly its charge and the two floors of the count for the bytes, makes the decode and refuses the file at one step less, and makes none at one step under the decode's charge`, async (t) => {
    const decodes = countDecodes(t);
    const work = countWork(t);
    const made = () => decodes() + work().brotli;
    // The call floor and the steps of the bytes read are the last charge, in
    // one, so one step under the whole is one step under it.
    const read = Math.ceil(data.length * cap.STEPS_A_BYTE[kind]);
    const scanned = scannedSteps(1, 1, { [kind]: 1 }) + read;
    assert.equal(scanned, cap.STEPS_A_STREAM + cap.STEPS_A_READING + cap.STEPS_A_KEY_SET + cap.STEPS_A_LAYER + cap.STEPS_A_CALL[kind] + read);
    const bytes = bare(`<< /Filter /${filter} /Length ${data.length} >>`, data);
    smallSteps(t, scanned);
    await cap.refuseStreamsOverCap(bytes, 'call.pdf');
    assert.equal(made(), 1, 'the scan at its charge');
    cap.limits.stepsMost = scanned - 1;
    await assert.rejects(cap.refuseStreamsOverCap(bytes, 'call.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('call.pdf', scanned - 1) });
    assert.equal(made(), 0, 'the scan at one step less');
    const pdf = await PDFDocument.load(pageOf(data, `/Filter /${filter}`));
    // The page cap decodes the layer once, for the stream's count, which
    // holds what it gives for the count for the content's bytes (build issue 139).
    // That count is charged a key set floor and the layer's, and no call
    // floor, since it decodes nothing. One step under the first is under
    // its call floor, and one step under both is under the second's layer
    // floor.
    const first = entrySteps(PAGE_OF_ENTRIES) + countedSteps(1, 1, { [kind]: 1 }) + read;
    const counted = first + bytesSteps(1, 1);
    cap.limits.stepsMost = counted;
    assert.equal(overCap(pdf), 0);
    assert.equal(made(), 1, 'the page cap at its charge');
    cap.limits.stepsMost = counted - 1;
    assert.throws(() => refuseOverCap(pdf, 'call.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('call.pdf', counted - 1) });
    assert.equal(made(), 1, 'the page cap at one step less');
    cap.limits.stepsMost = first - 1;
    assert.throws(() => refuseOverCap(pdf, 'call.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('call.pdf', first - 1) });
    assert.equal(made(), 0, "the page cap at one step under its first count's charge");
  });
}

// 64 PNG rows of a type byte, None, and 2 columns, under two Flate layers with
// the predictor between them, so the first layer holds 192 bytes and the
// predictor gives the second layer 128. They are deflated as a stored block,
// whose count takes the same steps each time.
const PNG_ROWS = Buffer.alloc(3 * 64);
const ROWS_GIVEN = 2 * 64;
const ROWS_DATA = zlib.deflateSync(PNG_ROWS, { level: 0 });
const ROWS_FILTER = '/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 2 >> null]';

test("build issue 136: a predictor undone is charged its call floor before it is undone, so the stream scan reads 64 PNG rows held between two Flate layers, with one predictor undone, at a budget of exactly its floors, its two layers' and its two counts' floors, the predictor's call floor, and the steps of its counts, its two hashes and the predictor by the byte, and refuses it as too much work with none undone at one step under what is charged up to the predictor", async (t) => {
  const rows = PNG_ROWS;
  const given = ROWS_GIVEN;
  const bytes = handMade(`<< ${ROWS_FILTER} /Length ${ROWS_DATA.length} >>`, ROWS_DATA);
  const calls = watchSteps(t);
  const work = countWork(t);
  await cap.refuseStreamsOverCap(bytes, 'rows.pdf');
  assert.equal(work().unpredict, 1);
  assert.equal(calls.length, 2);
  const [first, second] = calls.map((c) => c.steps);
  // What the scan is charged up to the predictor: the stream's floors, its
  // two layers', the first count's floor and its steps, the hash of the 192
  // bytes held, by which the predictor's answer is kept, and the predictor
  // itself, by its call floor and by the byte.
  const predictorSteps = Math.ceil(Math.max(rows.length, given) * cap.STEPS_A_BYTE.predictor);
  const upTo = scannedSteps(1, 2, { flate: 1, predictor: 1 }) + first + hashSteps(rows.length) + predictorSteps;
  // After it the second layer's answer is kept by the hash of the 128 bytes
  // it is given, and its count is charged its floor and its steps.
  const whole = upTo + hashSteps(given) + floorSteps({ calls: { flate: 1 } }) + second;
  smallSteps(t, whole);
  await cap.refuseStreamsOverCap(bytes, 'rows.pdf');
  assert.equal(work().unpredict, 1);
  cap.limits.stepsMost = whole - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'rows.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('rows.pdf', whole - 1) });
  cap.limits.stepsMost = upTo - 1;
  work();
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'rows.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('rows.pdf', upTo - 1) });
  assert.equal(work().unpredict, 0);
});

test("build issue 136: a predictor is charged its call floor before the rows it is given are read for their length, so the stream scan and the page cap refuse 64 PNG rows held between two Flate layers as too much work with no row read at a budget one step under what is charged up to that floor, and with the rows read once at a budget of it", async (t) => {
  const lengths = t.mock.method(require('../../engine/check/predictor'), 'predictedLength');
  // How many times rows themselves were read for their length since the last
  // call. A length alone is asked for without them.
  const read = () => {
    const n = lengths.mock.calls.filter((call) => typeof call.arguments[1] !== 'number').length;
    lengths.mock.resetCalls();
    return n;
  };
  const calls = watchSteps(t);
  // What a scan is charged after its stream's floors up to the predictor's
  // call floor, that floor too: its two layers' floors, the floor and the
  // steps of the first count, the first made since the last call, and the
  // hash of the 192 bytes held, by which the predictor's answer is kept.
  const upTo = () => floorSteps({ layers: 2, calls: { flate: 1, predictor: 1 } }) + calls.splice(0)[0].steps + hashSteps(PNG_ROWS.length);
  const bytes = handMade(`<< ${ROWS_FILTER} /Length ${ROWS_DATA.length} >>`, ROWS_DATA);
  const pdf = await PDFDocument.load(pageOf(ROWS_DATA, ROWS_FILTER));
  await cap.refuseStreamsOverCap(bytes, 'rows.pdf');
  const scanned = scannedSteps(1) + upTo();
  assert.equal(read(), 1, 'the scan at the whole budget');
  assert.equal(overCap(pdf), 0);
  const counted = entrySteps(PAGE_OF_ENTRIES) + countedSteps(1) + upTo();
  assert.equal(read(), 1, 'the page cap at the whole budget');
  const refused = (most) => ({ name: 'Refusal', code: 'too-large', message: tooMuchWork('rows.pdf', most) });
  smallSteps(t, scanned);
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'rows.pdf'), refused(scanned));
  assert.equal(read(), 1, 'the scan at the floor');
  cap.limits.stepsMost = scanned - 1;
  await assert.rejects(cap.refuseStreamsOverCap(bytes, 'rows.pdf'), refused(scanned - 1));
  assert.equal(read(), 0, 'the scan at one step under the floor');
  cap.limits.stepsMost = counted;
  assert.throws(() => refuseOverCap(pdf, 'rows.pdf'), refused(counted));
  assert.equal(read(), 1, 'the page cap at the floor');
  cap.limits.stepsMost = counted - 1;
  assert.throws(() => refuseOverCap(pdf, 'rows.pdf'), refused(counted - 1));
  assert.equal(read(), 0, 'the page cap at one step under the floor');
});

test("build issue 136: a predictor after a layer that no later layer reads, whose length is worked out without its rows, is charged no call floor, so the stream scan reads 64 PNG rows under one Flate layer, with none undone, at a budget of exactly the stream's floors, its layer's floor and the floor and the steps of its one count, and refuses it as too much work at one step less, and the page cap, which reads the operators of a page's content from the rows undone (build issue 139), undoes them once and reads the page at a budget of exactly its entries, those floors and steps, the bytes its one count holds, the hash by which the predictor's answer is kept, the predictor's call floor and its steps by the byte, and the read of the operators, and refuses it at one step less", async (t) => {
  const filter = '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 2 >>';
  // An object stream, since the scan counts a lone Flate layer of every one.
  const bytes = handMade(`<< /Type /ObjStm ${filter} /Length ${ROWS_DATA.length} >>`, ROWS_DATA);
  const pdf = await PDFDocument.load(pageOf(ROWS_DATA, filter));
  const calls = watchSteps(t);
  const work = countWork(t);
  // The steps of the counts made since the last call, which are as many as
  // given.
  const count = (times = 1) => {
    const made = calls.splice(0);
    assert.equal(made.length, times);
    return made.reduce((n, c) => n + c.steps, 0);
  };
  await cap.refuseStreamsOverCap(bytes, 'rows.pdf');
  const scanned = scannedSteps(1, 1, { flate: 1 }) + count();
  assert.equal(work().unpredict, 0, 'the scan at the whole budget');
  assert.equal(overCap(pdf), 0);
  // The page's content is counted as the scan counts the stream, with no
  // row undone, by one Flate count, which holds its 192 bytes. They are a
  // stored block's, which the count copies and charges a step each itself,
  // so the page cap charges nothing more to hold them. The count for the
  // content's bytes, which are read
  // for their operators, is given them and makes no Flate count. In it the
  // predictor is undone, as one before a later layer is: the hash of the
  // 192 bytes held, by which its answer is kept, its call floor, its steps
  // by the byte, and then the search of the 128 bytes it gives, the last
  // charge.
  const held = heldSteps(calls);
  assert.equal(held, 0);
  const undone = hashSteps(PNG_ROWS.length) + Math.ceil(Math.max(PNG_ROWS.length, ROWS_GIVEN) * cap.STEPS_A_BYTE.predictor);
  const counted = entrySteps(PAGE_OF_ENTRIES) + countedSteps(1, 1, { flate: 1 }) + bytesSteps(1, 1, { predictor: 1 }) + count() + held + undone + soughtSteps(ROWS_GIVEN);
  assert.equal(work().unpredict, 1, 'the page cap at the whole budget');
  await scanReadsAtExactly(t, bytes, scanned, 'the scan');
  assert.equal(work().unpredict, 0, 'the scan at its charge and at one step less');
  pageCapReadsAtExactly(t, pdf, counted, 'the page cap');
  // The page cap undid the rows at its charge, and again at one step less,
  // where the read of the operators after them is what does not fit.
  assert.equal(work().unpredict, 2, 'the page cap at its charge and at one step less');
});

test("build issue 136: a predictor whose answer is kept is charged no call floor again, so a second key set that gives it the same rows moves the stream scan's charge for 64 PNG rows held between two Flate layers by exactly a key set floor, two layer floors and the two hashes by which the kept answers are found", async (t) => {
  const file = (second) => handMade(`<< ${ROWS_FILTER}${second} /Length ${ROWS_DATA.length} >>`, ROWS_DATA);
  const calls = watchSteps(t);
  await cap.refuseStreamsOverCap(file(''), 'rows.pdf');
  assert.equal(calls.length, 2);
  // One key set: the stream's floors, its two layers' and its two counts',
  // the counts' steps, the hashes of the 192 bytes the predictor is given
  // and of the 128 it gives, and the predictor by its call floor and by the
  // byte.
  const one = scannedSteps(1, 2, { flate: 2, predictor: 1 }) + calls.reduce((n, c) => n + c.steps, 0) + hashSteps(PNG_ROWS.length) + hashSteps(ROWS_GIVEN) + Math.ceil(Math.max(PNG_ROWS.length, ROWS_GIVEN) * cap.STEPS_A_BYTE.predictor);
  await scanReadsAtExactly(t, file(''), one, 'one key set');
  // pdf.js's keys, /F and /DP, name the same chain and parameters.
  const second = ` ${ROWS_FILTER.replace('/Filter', '/F').replace('/DecodeParms', '/DP')}`;
  await scanReadsAtExactly(t, file(second), one + floorSteps({ keySets: 1, layers: 2 }) + hashSteps(PNG_ROWS.length) + hashSteps(ROWS_GIVEN), 'two key sets');
});

test('build issue 136: a predictor whose held rows give a length past the cap, and which is not undone, is charged its call floor, so the stream scan and the page cap refuse three bytes held between two Flate layers, behind a PNG predictor whose one row is past a cap of 1 MiB, as past the cap at a budget of exactly what is charged up to that floor, and as too much work at one step less', async (t) => {
  const held = Buffer.from([0, 1, 2]);
  const bytes = pageOf(zlib.deflateSync(held, { level: 0 }), '/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 1048577 >> null]');
  const calls = watchSteps(t);
  const work = countWork(t);
  assert.deepEqual(await bothScans(bytes, 'hand.pdf', MIB), OVER_MIB);
  // Each scan made one count, the first layer's, the stream scan before the
  // page cap.
  assert.equal(calls.length, 2);
  // What a scan is charged after its stream's floors up to the predictor's
  // call floor, that floor too, as in the test of its order above.
  const upTo = (count) => floorSteps({ layers: 2, calls: { flate: 1, predictor: 1 } }) + count.steps + hashSteps(held.length);
  const scanned = scannedSteps(1) + upTo(calls[0]);
  const counted = entrySteps(PAGE_OF_ENTRIES) + countedSteps(1) + upTo(calls[1]);
  const refused = (most) => `too-large: ${tooMuchWork('hand.pdf', most)}`;
  smallSteps(t, scanned);
  assert.equal((await bothScans(bytes, 'hand.pdf', MIB)).scan, OVER_MIB.scan);
  cap.limits.stepsMost = scanned - 1;
  assert.equal((await bothScans(bytes, 'hand.pdf', MIB)).scan, refused(scanned - 1));
  cap.limits.stepsMost = counted;
  assert.equal((await bothScans(bytes, 'hand.pdf', MIB)).page, OVER_MIB.page);
  cap.limits.stepsMost = counted - 1;
  assert.equal((await bothScans(bytes, 'hand.pdf', MIB)).page, refused(counted - 1));
  assert.equal(work().unpredict, 0);
});

// Build issue 136, ruling 12 (1): an encrypted file whose streams' floors pass the
// budget of steps is still refused as password-protected.

// A file of n streams of no data, objects 1 to n, and then `after`.
const streamsThen = (n, after) => Buffer.from(`%PDF-1.7\n${Array.from({ length: n }, (_, i) => `${i + 1} 0 obj\n<< /Length 0 >>\nstream\nendstream\nendobj\n`).join('')}${after}%%EOF\n`, 'latin1');
// A cross-reference stream that names an /Encrypt, as object n, with the
// /Type given or none.
const xrefStream = (n, type = '/Type /XRef ') => `${n} 0 obj\n<< ${type}/Size 3 /W [1 1 1] /Encrypt 2 0 R /Length 0 >>\nstream\nendstream\nendobj\n`;
const LOCKED = { name: 'Refusal', code: 'unreadable', message: 'many.pdf is password-protected', file: 'many.pdf', encrypted: true };

test("build issue 136: a file of 64 streams whose floors pass the budget of steps is refused as password-protected, not as too much work, where a trailer names an /Encrypt, and where a cross-reference stream after the streams does, by its /Type or by its /W alone", async (t) => {
  smallSteps(t, floorSteps({ streams: MANY / 2 }));
  const refuse = (after) => cap.refuseStreamsOverCap(streamsThen(MANY, after), 'many.pdf');
  await assert.rejects(refuse('trailer\n<< /Root 1 0 R /Encrypt 2 0 R >>\n'), LOCKED, 'a trailer');
  await assert.rejects(refuse(xrefStream(MANY + 1)), LOCKED, 'a cross-reference stream');
  await assert.rejects(refuse(xrefStream(MANY + 1, '')), LOCKED, 'a cross-reference stream by its /W');
  // The stream on which the floors pass the budget is read for it too.
  await assert.rejects(cap.refuseStreamsOverCap(streamsThen(MANY / 2, xrefStream(MANY / 2 + 1)), 'many.pdf'), LOCKED, 'the stream past the budget');
});

test('build issue 136: a file of 64 streams whose floors pass the budget of steps is still refused as too much work where the bytes "/Encrypt" after them are no /Encrypt of a cross-reference stream: in a string, as the key of a stream that is no cross-reference stream, or in no object', async (t) => {
  const most = floorSteps({ streams: MANY / 2 });
  smallSteps(t, most);
  const work = { name: 'Refusal', code: 'too-large', message: tooMuchWork('many.pdf', most) };
  for (const [what, after] of [
    ['a string', `${MANY + 1} 0 obj\n(/Encrypt 2 0 R)\nendobj\n`],
    ['a stream that is no cross-reference stream', `${MANY + 1} 0 obj\n<< /Encrypt 2 0 R /Length 0 >>\nstream\nendstream\nendobj\n`],
    ['no object', ''],
  ]) {
    await assert.rejects(cap.refuseStreamsOverCap(streamsThen(MANY, after), 'many.pdf'), work, what);
  }
});

test('build issue 136: past the budget of steps the scan does not find an /Encrypt written with a # escape, or one in a dictionary that holds the bytes of an object header before it, so a file of 64 streams with such a cross-reference stream after them is refused as too much work, where the scan at the whole budget refuses it as password-protected', async (t) => {
  // The cross-reference stream, object 65, with its /Encrypt key written with
  // an escape, and with a string that reads as an object header before it.
  const files = [
    ['a # escape', streamsThen(MANY, xrefStream(MANY + 1).replace('/Encrypt', '/#45ncrypt'))],
    ['the bytes of an object header', streamsThen(MANY, xrefStream(MANY + 1, '/Type /XRef /Info (\n9 0 obj\n) '))],
  ];
  for (const [what, bytes] of files) await assert.rejects(cap.refuseStreamsOverCap(bytes, 'many.pdf'), LOCKED, `${what}, at the whole budget`);
  const most = floorSteps({ streams: MANY / 2 });
  smallSteps(t, most);
  for (const [what, bytes] of files) await assert.rejects(cap.refuseStreamsOverCap(bytes, 'many.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('many.pdf', most) }, what);
});

test('build issue 136: past the budget of steps the scan reads at most MOST_SOUGHT objects with the bytes "/Encrypt" for one, so a cross-reference stream that names an /Encrypt after one fewer such objects that name none is found and the file refused as password-protected, and after as many the file is refused as too much work, where the scan at the whole budget refuses it as password-protected', async (t) => {
  assert.ok(Number.isInteger(cap.MOST_SOUGHT) && cap.MOST_SOUGHT > 1, `MOST_SOUGHT is ${cap.MOST_SOUGHT}`);
  // Objects that are each a string of the bytes, after the streams, and then
  // the cross-reference stream.
  const file = (strings) => streamsThen(MANY, `${Array.from({ length: strings }, (_, i) => `${MANY + 1 + i} 0 obj\n(/Encrypt)\nendobj\n`).join('')}${xrefStream(MANY + 1 + strings)}`);
  await assert.rejects(cap.refuseStreamsOverCap(file(cap.MOST_SOUGHT), 'many.pdf'), LOCKED, 'at the whole budget');
  const most = floorSteps({ streams: MANY / 2 });
  smallSteps(t, most);
  await assert.rejects(cap.refuseStreamsOverCap(file(cap.MOST_SOUGHT - 1), 'many.pdf'), LOCKED, 'one fewer');
  await assert.rejects(cap.refuseStreamsOverCap(file(cap.MOST_SOUGHT), 'many.pdf'), { name: 'Refusal', code: 'too-large', message: tooMuchWork('many.pdf', most) }, 'as many');
});

// Build issue 134: a DCT layer's declared frame. pdf.js allocates and decodes the whole
// frame a DCT layer's header declares when it reads the stream as content, so
// the page cap reads that header first, sizes the frame and charges its
// samples.

const { jpeg, segment, DQT, frameHeader, huffman, scanHeader, lzw } = require('./differential');

// A JPEG that is a quantisation table and a frame header alone.
const frameOf = (width, height, comps) => jpeg(DQT, frameHeader(width, height, comps));
// A JPEG of one component with a scan after its frame header: the two tables
// a scan needs, a scan header that names the components given, and the parts
// given after it.
const scanned = (width, height, selectors, ...after) => jpeg(DQT, frameHeader(width, height), huffman(0), huffman(1), scanHeader(selectors), ...after);
// The frame of build issue 95's worst point, 86 bytes that declare 65,535 by 65,535.
const WORST = frameOf(65535, 65535);
const FORM = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] };
const DCT = { Filter: 'DCTDecode' };
// A form of bytes under the stream dictionary entries given.
const formUnder = (pdf, bytes, dict = DCT) => stream(pdf, bytes, { ...FORM, ...dict });
// A page with no content of its own, whose resources name such a form.
const formOf = (bytes, dict) => (pdf, page) => setXObject(pdf, page.node.Resources(), 'Fm0', formUnder(pdf, bytes, dict));
// Asserts that the page cap refuses pdf as one that cannot be read.
const cannotBeRead = (pdf, options, what) => assert.throws(() => refuseOverCap(pdf, path.join('folder', 'frame.pdf'), options), { name: 'Refusal', code: 'unreadable', message: 'frame.pdf cannot be read as a PDF' }, what);
// Asserts that the page cap reads a page whose form is bytes at a cap of
// exactly size, and refuses it as one that cannot be read at one byte less.
async function sizedAs(bytes, size, what, dict) {
  const pdf = await pdfOf([formOf(bytes, dict)]);
  assert.equal(overCap(pdf, { maxDecoded: size }), 0, `${what}, at a cap of its size`);
  cannotBeRead(pdf, { maxDecoded: size - 1 }, `${what}, at a cap of one byte less`);
}
// The least budget of steps at which the page cap reads pdf, found by
// halving. The budget is put back as it was.
function leastSteps(pdf) {
  const was = cap.limits.stepsMost;
  const reads = (most) => {
    cap.limits.stepsMost = most;
    try {
      return overCap(pdf) === 0;
    } catch (error) {
      if (error.code !== 'TOO_MUCH_WORK') throw error;
      return false;
    }
  };
  try {
    let low = 0;
    let high = 2 ** 30;
    assert.ok(reads(high), 'the page cap reads the file at the budget as it ships');
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (reads(mid)) high = mid;
      else low = mid + 1;
    }
    return low;
  } finally {
    cap.limits.stepsMost = was;
  }
}
// A PDF of the pages given, each with the one form of bytes in its resources
// and a content stream that draws it.
async function pagesDrawing(pages, bytes) {
  const source = await PDFDocument.create({ updateMetadata: false });
  const shared = formUnder(source, bytes);
  const content = stream(source, Buffer.from('q /Fm0 Do Q', 'latin1'));
  for (let i = 0; i < pages; i++) {
    const page = source.addPage([200, 200]);
    setXObject(source, page.node.Resources(), 'Fm0', shared);
    page.node.set(PDFName.of('Contents'), content);
  }
  return PDFDocument.load(await source.save(), { updateMetadata: false });
}

// The bytes of a PDF of one page of text, with what attach(pdf, page) adds.
async function textPage(attach = () => {}) {
  const source = await PDFDocument.create({ updateMetadata: false });
  const page = source.addPage([595.28, 841.89]);
  page.drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12 });
  attach(source, page);
  return source.save();
}
// A page of text whose resources name a form of the worst point. The page's
// content does not draw the form, so pdf.js decodes no frame where a test
// runs on code that reads the file.
const worstPage = () => textPage(formOf(WORST));

test("build issue 134: the worst point of build issue 95, a form whose 86 bytes of DCT declare a frame of 65,535 by 65,535, is refused as one that cannot be read, by the page cap, the bundle builder and the check report", async (t) => {
  assert.equal(WORST.length, 86);
  const bytes = await worstPage();
  cannotBeRead(await PDFDocument.load(bytes, { updateMetadata: false }));
  const file = path.join(h.tempDir(t), 'frame.pdf');
  fs.writeFileSync(file, bytes);
  for (const where of ['bundle', 'check']) await assert.rejects(PATHS[where](t, file), { name: 'Refusal', code: 'unreadable', message: 'frame.pdf cannot be read as a PDF', file }, where);
});

test('build issue 134: the exhibit set refuses a body whose form is the worst point as one that cannot be read, before it reads a page of the body', async (t) => {
  const dir = h.tempDir(t);
  const [body, plain, exhibit] = ['frame.pdf', 'plain.pdf', 'exhibit.pdf'].map((name) => path.join(dir, name));
  fs.writeFileSync(body, await worstPage());
  for (const file of [plain, exhibit]) fs.writeFileSync(file, await textPage());
  // Each read of a body page starts with its placed items, counted here.
  const areas = require('../../engine/check/areas');
  const was = areas.placedItems;
  let read = 0;
  areas.placedItems = (...args) => {
    read++;
    return was(...args);
  };
  t.after(() => {
    areas.placedItems = was;
  });
  const inputs = (file) => ({ deponent: 'Test Alpha Kappa', oath: 'sworn', body: { file }, exhibits: [{ file: exhibit, nature: 'Synthetic letter', reference: 'Paragraph 3' }] });
  await assert.rejects(ex.build(ex.newMatter(t), inputs(body)), { name: 'Refusal', code: 'unreadable', message: 'frame.pdf cannot be read as a PDF', file: body });
  assert.equal(read, 0, 'no page of the refused body was read');
  // The same body without the form is read and built.
  await ex.build(ex.newMatter(t), inputs(plain));
  assert.equal(read, 1, 'the one page of a body with no such form was read');
});

test('build issue 134: 1,000 pages that each draw one form of 1,024 by 1,024 and 3 components are refused as too much work, at the budget as it ships', async () => {
  const pdf = await pagesDrawing(1000, frameOf(1024, 1024, [[1, 1], [1, 1], [1, 1]]));
  assert.equal(cap.limits.stepsMost, 2 ** 30);
  assert.throws(() => refuseOverCap(pdf, path.join('folder', 'pages.pdf')), { name: 'Refusal', code: 'too-large', message: tooMuchWork('pages.pdf', 2 ** 30) });
});

test('build issue 134: a frame is charged 336 steps a sample, and each page that reaches a form is charged its frame again', async () => {
  assert.equal(cap.STEPS_A_SAMPLE, 336);
  // Two files alike but for the width of the frame. 8 by 8 allocates one block
  // and one more, 128 samples, and 16 by 8 two blocks and one more, 192.
  for (const pages of [1, 3]) {
    const narrow = leastSteps(await pagesDrawing(pages, frameOf(8, 8)));
    const wide = leastSteps(await pagesDrawing(pages, frameOf(16, 8)));
    assert.equal(wide - narrow, pages * 64 * 336, `${pages} pages`);
  }
});

test('build issue 134: a frame whose size is exactly the cap of 256 MiB is read, and one a block column wider is refused as one that cannot be read', async (t) => {
  // 1,024 block rows of 2,047 blocks and one more, 128 bytes a block: 2 ** 28.
  const atCap = await pdfOf([formOf(frameOf(16376, 8192))]);
  const wider = await pdfOf([formOf(frameOf(16377, 8192))]);
  // At the budget as it ships the frame at the cap is too much work.
  assert.throws(() => refuseOverCap(atCap, path.join('folder', 'frame.pdf')), { name: 'Refusal', code: 'too-large', message: tooMuchWork('frame.pdf', 2 ** 30) });
  smallSteps(t, Infinity);
  assert.equal(overCap(atCap), 0);
  cannotBeRead(wider);
});

test('build issue 134: a frame is sized as pdf.js allocates it, by its sampling factors, in whole blocks and one block column more', async () => {
  const three = [[1, 1], [1, 1], [1, 1]];
  const rows = [
    ['8 by 8: one block row of one block and one more', frameOf(8, 8), 256],
    ['9 by 9: two block rows of two blocks and one more', frameOf(9, 9), 768],
    ['16 by 16 of three components', frameOf(16, 16, three), 2304],
    ['16 by 16, the first of three components sampled 2 by 2', frameOf(16, 16, [[2, 2], [1, 1], [1, 1]]), 1280],
    ['17 by 17, one component sampled 2 by 1 and one 1 by 2', frameOf(17, 17, [[2, 1], [1, 2]]), 2816],
  ];
  for (const [what, bytes, size] of rows) {
    assert.equal(cap.pdfjsFrames(bytes).size, size, what);
    await sizedAs(bytes, size, what);
  }
  assert.equal(cap.pdfjsFrames(frameOf(0, 8)).size, 128, 'no width: one block row of the one block more');
  assert.equal(cap.pdfjsFrames(frameOf(8, 0)).size, 0, 'no lines');
  // What comes before the first SOI is passed over, as pdf.js passes over it.
  await sizedAs(Buffer.concat([Buffer.from('junk', 'latin1'), frameOf(8, 8)]), 256, 'four bytes before the SOI');
});

test("build issue 134: a frame's size counts to its page's decoded total, so a page whose frames pass the cap between them is refused with the cap's words", async () => {
  // 24 by 32: four block rows of three blocks and one more, 2,048 bytes.
  const two = (extra) =>
    pdfOf([
      (pdf, page) => {
        for (const name of ['Fm0', 'Fm1']) setXObject(pdf, page.node.Resources(), name, formUnder(pdf, frameOf(24, 32)));
        if (extra) page.node.set(PDFName.of('Contents'), stream(pdf, Buffer.from(' ', 'latin1')));
      },
    ]);
  assert.equal(overCap(await two(false), CAP), 0);
  const over = await two(true);
  assert.throws(() => refuseOverCap(over, path.join('folder', 'frame.pdf'), CAP), { name: 'Refusal', code: 'too-large', page: 1, message: 'frame.pdf has content on page 1 that decodes to more than 4,096 bytes. Court Bundler stopped rather than read it.' });
});

test('build issue 134: a DCT layer under a layer that decodes reads its frame header from what that layer gives, and under /F as pdf.js reads it', async () => {
  const small = frameOf(8, 8);
  const rows = [
    ['a Flate layer', { Filter: ['FlateDecode', 'DCTDecode'] }, zlib.deflateSync(small)],
    ['an ASCIIHex layer', { Filter: ['ASCIIHexDecode', 'DCTDecode'] }, Buffer.from(`${small.toString('hex')}>`, 'latin1')],
    ['a Brotli layer', { Filter: ['BrotliDecode', 'DCTDecode'] }, zlib.brotliCompressSync(small)],
    ['two Flate layers', { Filter: ['FlateDecode', 'FlateDecode', 'DCTDecode'] }, zlib.deflateSync(zlib.deflateSync(small))],
    ['a name pdf.js passes over', { Filter: ['Bogus', 'DCTDecode'] }, small],
    ['the short name DCT', { Filter: ['FlateDecode', 'DCT'] }, zlib.deflateSync(small)],
    ['/F, which pdf.js reads before /Filter', { F: 'DCTDecode', Filter: 'FlateDecode' }, small],
  ];
  for (const [what, dict, data] of rows) await sizedAs(data, 256, what, dict);
  // Under /F pdf.js inflates this stream and decodes no DCT layer, so the
  // /Filter that pdf-lib alone reads is not sized, though the data is the
  // frame of the worst point.
  assert.equal(overCap(await pdfOf([formOf(WORST, { F: 'FlateDecode', Filter: 'DCTDecode' })]), CAP), 0);
  cannotBeRead(await pdfOf([formOf(zlib.deflateSync(WORST), { Filter: ['FlateDecode', 'DCTDecode'] })]), undefined, 'the worst point under a Flate layer');
});

// Each way a page reaches a stream in which pdf.js decodes a DCT layer when
// it reads the page's text or its annotations, as attach(pdf, page, bytes,
// dict), the stream being bytes under the dictionary entries given.
const DRAWN = [
  ['a form under /XObject', (pdf, page, bytes, dict) => setXObject(pdf, page.node.Resources(), 'Fm0', formUnder(pdf, bytes, dict))],
  ['a form inside a form', (pdf, page, bytes, dict) => setXObject(pdf, page.node.Resources(), 'Fm0', form(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm1', formUnder(pdf, bytes, dict))))],
  ["a Type 3 font's glyph procedure", (pdf, page, bytes, dict) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: stream(pdf, bytes, dict) }))],
  ['a glyph procedure of a Type 3 font that a graphics state names', (pdf, page, bytes, dict) => setResource(pdf, page.node.Resources(), 'ExtGState', 'GS0', pdf.context.obj({ Type: 'ExtGState', Font: [type3(pdf, { a: stream(pdf, bytes, dict) }), 12] }))],
  ["a form that a Type 3 font's /Resources name", (pdf, page, bytes, dict) => setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, {}, resources(pdf, 'XObject', 'Fm1', formUnder(pdf, bytes, dict))))],
  ["an annotation's /N appearance", (pdf, page, bytes, dict) => annotate(pdf, page, pdf.context.obj({ N: formUnder(pdf, bytes, dict) }))],
  ["a state of an annotation's /D appearance", (pdf, page, bytes, dict) => annotate(pdf, page, pdf.context.obj({ D: { On: formUnder(pdf, bytes, dict) } }))],
  ["a form that an appearance's /Resources name", (pdf, page, bytes, dict) => annotate(pdf, page, pdf.context.obj({ N: form(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm1', formUnder(pdf, bytes, dict))) }))],
];
// Each way a page reaches a stream that pdf.js does not read as content on
// the app's path, whatever its filters.
const NOT_DRAWN = [
  ['a tiling pattern', (pdf, page, bytes, dict) => setResource(pdf, page.node.Resources(), 'Pattern', 'P0', stream(pdf, bytes, { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: pdf.context.obj({}), ...dict }))],
  ['a shading stream', (pdf, page, bytes, dict) => setResource(pdf, page.node.Resources(), 'Shading', 'Sh0', stream(pdf, bytes, { ShadingType: 4, ColorSpace: 'DeviceGray', BitsPerCoordinate: 8, BitsPerComponent: 8, BitsPerFlag: 8, Decode: [0, 10, 0, 10, 0, 1], ...dict }))],
  ["a soft mask's group form", (pdf, page, bytes, dict) => setState(pdf, page.node.Resources(), 'GS0', masked(pdf, formUnder(pdf, bytes, dict)))],
];
// A page's own content.
const ownContent = (pdf, page, bytes, dict) => page.node.set(PDFName.of('Contents'), stream(pdf, bytes, dict));
const OVER_DCT = [
  ['a Flate layer', ['DCTDecode', 'FlateDecode']],
  ['an ASCIIHex layer', ['DCTDecode', 'ASCIIHexDecode']],
  ['a name pdf.js passes over and a Flate layer', ['DCTDecode', 'Bogus', 'FlateDecode']],
];

test('build issue 134: a DCT layer is sized in each kind of stream that pdf.js reads as content: a form, a Type 3 glyph procedure and an appearance, those inside them too', async () => {
  for (const [what, attach] of DRAWN) {
    cannotBeRead(await pdfOf([(pdf, page) => attach(pdf, page, WORST, DCT)]), undefined, `${what}, the worst point`);
    cannotBeRead(await pdfOf([(pdf, page) => attach(pdf, page, frameOf(8, 8, []), DCT)]), undefined, `${what}, a frame header of no component`);
    assert.equal(overCap(await pdfOf([(pdf, page) => attach(pdf, page, Buffer.from('q Q\n', 'latin1'), DCT)])), 0, `${what}, no SOI`);
    for (const [over, filter] of OVER_DCT) cannotBeRead(await pdfOf([(pdf, page) => attach(pdf, page, WORST, { Filter: filter })]), undefined, `${what}, ${over} over the DCT layer`);
  }
  // It is sized also where a later image filter of another kind stops pdf.js
  // before it reads the DCT layer, since counting more only refuses sooner.
  cannotBeRead(await pdfOf([formOf(WORST, { Filter: ['DCTDecode', 'JPXDecode'] })]), undefined, 'a JPX layer over the DCT layer of a form');
  // Only a DCT layer is sized, and only where it is the chain's first image
  // filter: the same bytes under a JPX layer, alone or before a DCT layer,
  // are read.
  assert.equal(overCap(await pdfOf([formOf(WORST, { Filter: 'JPXDecode' })])), 0, 'a JPX layer alone');
  assert.equal(overCap(await pdfOf([formOf(WORST, { Filter: ['JPXDecode', 'DCTDecode'] })])), 0, 'a JPX layer before the DCT layer');
});

test("build issue 134: a page's own content is sized only where a layer that pdf.js decodes is outermost, over its DCT layer, since pdf.js passes over a content stream whose outermost filter is an image's, or where a Flate layer comes after its DCT layer, whatever is outermost, since pdf.js decodes the frame as it builds the Flate layer (build issue 139)", async () => {
  for (const [over, filter] of OVER_DCT) cannotBeRead(await pdfOf([(pdf, page) => ownContent(pdf, page, WORST, { Filter: filter })]), undefined, `${over} over the DCT layer`);
  // A Flate layer after the DCT layer reads its first bytes when pdf.js
  // builds it, which decodes the frame, also under an outermost image
  // filter that pdf.js then passes over (build issue 139).
  for (const [what, filter] of [
    ['a JPX layer outermost, over a Flate layer over the DCT layer', ['DCTDecode', 'FlateDecode', 'JPXDecode']],
    ['a second DCT layer outermost, over a Flate layer over the DCT layer', ['DCTDecode', 'FlateDecode', 'DCTDecode']],
  ]) {
    cannotBeRead(await pdfOf([(pdf, page) => ownContent(pdf, page, WORST, { Filter: filter })]), undefined, what);
  }
  const passed = [
    ['the DCT layer alone', WORST, DCT],
    ['the DCT layer over a Flate layer', zlib.deflateSync(WORST), { Filter: ['FlateDecode', 'DCTDecode'] }],
    ['a name pdf.js passes over, over the DCT layer', WORST, { Filter: ['DCTDecode', 'Bogus'] }],
    ['a JPX layer outermost, over the DCT layer with no Flate layer between', WORST, { Filter: ['DCTDecode', 'JPXDecode'] }],
    ['a frame header of no component', frameOf(8, 8, []), DCT],
  ];
  for (const [what, bytes, dict] of passed) assert.equal(overCap(await pdfOf([(pdf, page) => ownContent(pdf, page, bytes, dict)])), 0, what);
  cannotBeRead(await pdfOf([(pdf, page) => ownContent(pdf, page, frameOf(8, 8, []), { Filter: ['DCTDecode', 'FlateDecode'] })]), undefined, 'a frame header of no component, a Flate layer over the DCT layer');
});

test('build issue 134: a DCT layer is not sized in a kind of stream pdf.js does not read as content: a tiling pattern, a shading stream and a soft mask group form', async () => {
  for (const [what, attach] of NOT_DRAWN) {
    assert.equal(overCap(await pdfOf([(pdf, page) => attach(pdf, page, WORST, DCT)])), 0, `${what}, the worst point`);
    assert.equal(overCap(await pdfOf([(pdf, page) => attach(pdf, page, WORST, { Filter: ['DCTDecode', 'FlateDecode'] })])), 0, `${what}, a Flate layer over the DCT layer`);
    assert.equal(overCap(await pdfOf([(pdf, page) => attach(pdf, page, frameOf(8, 8, []), DCT)])), 0, `${what}, a frame header of no component`);
  }
});

test('build issue 134: a stream that a page reaches in two ways is sized where one of them is a kind pdf.js reads as content, on that page and on a later one', async () => {
  // A tiling pattern, which the walk reaches first, that is a glyph procedure too.
  const both = (pdf, page) => {
    const shared = stream(pdf, WORST, { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: pdf.context.obj({}), ...DCT });
    setResource(pdf, page.node.Resources(), 'Pattern', 'P0', shared);
    setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: shared }));
  };
  cannotBeRead(await pdfOf([both]), undefined, 'a pattern and a glyph procedure on one page');
  // The content of the first page, which the second has as a form.
  const source = await PDFDocument.create({ updateMetadata: false });
  const shared = formUnder(source, WORST);
  source.addPage([200, 200]).node.set(PDFName.of('Contents'), shared);
  const alone = await PDFDocument.load(await source.save(), { updateMetadata: false });
  assert.equal(overCap(alone), 0, 'the content of the one page');
  setXObject(source, source.addPage([200, 200]).node.Resources(), 'Fm0', shared);
  cannotBeRead(await PDFDocument.load(await source.save(), { updateMetadata: false }), undefined, 'the content of the first page and a form of the second');
});

test('build issue 134: a DCT layer in which pdf.js allocates nothing, since it finds no SOI or ends its walk before a frame header, is read at size 0, and charged the floors of a layer and no sample', async () => {
  const rows = [
    ['no data', Buffer.alloc(0)],
    ['one byte', Buffer.from([0xff])],
    ['text, with no SOI', Buffer.from('not a JPEG', 'latin1')],
    ['an SOI and an EOI', jpeg()],
    ['tables, then the EOI', jpeg(DQT, huffman(0))],
    ['tables, then the end of the data', jpeg(DQT).subarray(0, -2)],
    ['a scan before the frame header', jpeg(DQT, huffman(0), huffman(1), scanHeader([1]), frameHeader(8, 8))],
    ['a marker pdf.js does not know before the frame header', jpeg(DQT, segment(0xc3, [1, 2]), frameHeader(8, 8))],
    ['a quantisation table of a kind pdf.js does not know', jpeg(segment(0xdb, [0x20, ...new Array(64).fill(1)]), frameHeader(8, 8))],
    ['a 16-bit quantisation table cut short by the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x83, 0x10, 1, 2, 3])],
    ['a Huffman table cut short by the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xc4, 0x00, 0x40, 0x00, 1, 2])],
    ['a restart interval cut short by the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xdd, 0x00, 0x04, 0x00])],
    ['a comment whose length runs past the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0x40, 0x00, 1, 2, 3, 4])],
  ];
  for (const [what, bytes] of rows) {
    assert.deepEqual(cap.pdfjsFrames(bytes), { size: 0, charged: 0 }, what);
    // The form counts its own bytes and nothing more.
    assert.equal(overCap(await pdfOf([formOf(bytes)]), { maxDecoded: bytes.length }), 0, `${what}, at a cap of its own bytes`);
    // It takes the steps of the same bytes under an image filter that is not sized.
    assert.equal(leastSteps(await pdfOf([formOf(bytes)])), leastSteps(await pdfOf([formOf(bytes, { Filter: 'JPXDecode' })])), `${what}, its steps`);
  }
  // The same under a Flate layer, which gives the DCT layer bytes with no SOI.
  const text = Buffer.from('not a JPEG', 'latin1');
  assert.equal(overCap(await pdfOf([formOf(zlib.deflateSync(text), { Filter: ['FlateDecode', 'DCTDecode'] })]), { maxDecoded: zlib.deflateSync(text).length }), 0, 'under a Flate layer');
});

test('build issue 134: a frame header that pdf.js acts on and the page cap cannot size, one with no component, with a component sampled 0 or cut short by the end of its data, is refused as one that cannot be read', async () => {
  const header = jpeg(DQT, frameHeader(8, 8));
  const rows = [
    // pdf.js never ends its scan of a frame with no component, or with none
    // sampled across or down.
    ['a frame header of no component', jpeg(DQT, frameHeader(8, 8, []))],
    ['a component sampled 0 across', jpeg(DQT, frameHeader(8, 8, [[0, 1]]))],
    ['a component sampled 0 down', jpeg(DQT, frameHeader(8, 8, [[1, 0]]))],
    ['the second of two components sampled 0 across', jpeg(DQT, frameHeader(8, 8, [[1, 1], [0, 1]]))],
    ['a frame header of no component, with a scan of none after it', jpeg(DQT, frameHeader(8, 8, []), huffman(0), huffman(1), scanHeader([]))],
    ['a frame header cut short before its lines', header.subarray(0, 76)],
    ['a frame header cut short before its width', header.subarray(0, 79)],
    ['a frame header cut short before its count of components', header.subarray(0, 80)],
    ['a frame header cut short before its component', header.subarray(0, 81)],
  ];
  for (const [what, bytes] of rows) {
    assert.throws(() => cap.pdfjsFrames(bytes), { code: 'UNREADABLE' }, what);
    cannotBeRead(await pdfOf([formOf(bytes)]), undefined, what);
  }
  cannotBeRead(await pdfOf([formOf(zlib.deflateSync(rows[0][1]), { Filter: ['FlateDecode', 'DCTDecode'] })]), undefined, 'a frame header of no component, under a Flate layer');
});

test('build issue 134: a frame that pdf.js may size a second time is counted twice: after a DNL marker with another count of lines, and after an EOI early in a scan', async () => {
  // A scan whose data is a DNL marker for 32 lines: 256 bytes, then 4 block
  // rows of one block and one more, 1,024.
  const dnl = scanned(8, 8, [1], [0xff, 0xdc, 0x00, 0x04, 0x00, 0x20]);
  assert.deepEqual(cap.pdfjsFrames(dnl), { size: 1280, charged: 640 });
  await sizedAs(dnl, 1280, 'a DNL marker in a scan');
  // With no scan pdf.js passes over a DNL marker, and with the frame's own
  // count of lines it sizes nothing again.
  assert.deepEqual(cap.pdfjsFrames(jpeg(DQT, frameHeader(8, 8), [0xff, 0xdc, 0x00, 0x04, 0x00, 0x20])), { size: 256, charged: 128 }, 'a DNL marker and no scan');
  assert.deepEqual(cap.pdfjsFrames(scanned(8, 8, [1], [0xff, 0xdc, 0x00, 0x04, 0x00, 0x08])), { size: 256, charged: 128 }, "a DNL marker for the frame's own lines");
  // An EOI in a scan of 288 lines, 36 block rows: pdf.js sizes the frame again
  // with at most a 36th of its block rows, 8 of them here. 9,216 bytes, then 2,048.
  const early = scanned(8, 288, [1], [0x00]);
  assert.deepEqual(cap.pdfjsFrames(early), { size: 11264, charged: 5632 });
  await sizedAs(early, 11264, 'an EOI in a scan of 288 lines');
  // Under 36 lines no block row is few enough for pdf.js to size the frame again.
  assert.deepEqual(cap.pdfjsFrames(scanned(8, 35, [1], [0x00])), { size: 1280, charged: 640 }, 'an EOI in a scan of 35 lines');
});

test('build issue 134: a frame is charged its samples once for each scan in its data, and its largest component once for each component a scan names where that is more', async () => {
  const three = [[1, 1], [1, 1], [1, 1]];
  const tables = [huffman(0), huffman(1)];
  const rows = [
    ['a frame header alone', frameOf(8, 8), 128],
    ['one scan that names the one component', scanned(8, 8, [1]), 128],
    ['two scans', scanned(8, 8, [1], scanHeader([1])), 256],
    // The second scan's marker is the last two bytes, so its header names none.
    ['two scans, the second cut short after its marker', scanned(8, 8, [1], [0xff, 0xda]).subarray(0, -2), 256],
    ['one scan that names the one component five times', scanned(8, 8, [1, 1, 1, 1, 1]), 640],
    ['three components and one scan that names each', jpeg(DQT, frameHeader(8, 8, three), ...tables, scanHeader([1, 2, 3])), 384],
    ['three components and one scan that names one', jpeg(DQT, frameHeader(8, 8, three), ...tables, scanHeader([2])), 384],
    ['three components and one scan that names one of them five times', jpeg(DQT, frameHeader(8, 8, three), ...tables, scanHeader([2, 2, 2, 2, 2])), 640],
  ];
  for (const [what, bytes, charged] of rows) assert.equal(cap.pdfjsFrames(bytes).charged, charged, what);
  // The budget is charged those samples: four more times the 128 of the frame.
  const once = leastSteps(await pdfOf([formOf(scanned(8, 8, [1]))]));
  const five = leastSteps(await pdfOf([formOf(scanned(8, 8, [1, 1, 1, 1, 1]))]));
  assert.equal(five - once, 4 * 128 * 336);
});

test('build issue 134: a DCT layer after a layer whose predictor pdf.js does not know is given an empty stream, so it is read at size 0, and one after a predictor that gives past the cap leaves the page over the cap', async () => {
  // The frame of the worst point, which is refused where the DCT layer is given it.
  const layers = [
    ['a Flate layer', 'FlateDecode', zlib.deflateSync(WORST)],
    ['an LZW layer', 'LZWDecode', lzw(WORST, 1)],
  ];
  for (const [what, filter, data] of layers) {
    const under = (parms) => pdfOf([formOf(data, { Filter: [filter, 'DCTDecode'], ...(parms ? { DecodeParms: parms } : {}) })]);
    cannotBeRead(await under(null), CAP, `${what} with no predictor`);
    // pdf.js gives an empty stream for a predictor it does not know, 3 here.
    assert.equal(overCap(await under([{ Predictor: 3 }, null]), CAP), 0, `${what} with a predictor pdf.js does not know`);
    // A TIFF predictor whose one row of 5,000 bytes is past the cap of 4,096:
    // the page is over the cap, in the cap's words.
    assert.equal(overCap(await under([{ Predictor: 2, Columns: 5000 }, null]), CAP), 1, `${what} with a predictor past the cap`);
  }
});

// Build issue 140: the depth of a stream or a Type 3 font is the least depth at which
// any route from the page reaches it, and no longer the length of the path
// the walk came by. So streams that share one /Resources are each as deep as
// their nearest route, and a chain of streams each reached only through the
// one before it keeps its length.

// draw, with the n objects it registers numbered in a shuffled order, the
// same on every run, so that the file holds them in another order than the
// one they were made in, since pdf-lib writes a file's objects by their
// numbers. It fails where draw registers more or fewer than n objects.
const shuffledOrder = (n, draw) => (pdf, page) => {
  const { context } = pdf;
  const refs = Array.from({ length: n }, () => context.nextRef());
  let seed = 140;
  for (let i = n - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = Math.floor((seed / 2147483648) * (i + 1));
    [refs[i], refs[j]] = [refs[j], refs[i]];
  }
  context.register = (object) => {
    assert.ok(refs.length > 0, `more than ${n} objects registered`);
    const ref = refs.pop();
    context.assign(ref, object);
    return ref;
  };
  try {
    draw(pdf, page);
  } finally {
    delete context.register;
  }
  assert.equal(refs.length, 0, `${n} objects registered`);
};

// Fills a page whose /Resources, one dictionary by a reference, is also the
// /Resources of what name(pdf, shared, i, res) names in it for each i under
// n, shared being the dictionary and res the reference to it.
const sharing = (n, name) => (pdf, page) => {
  const res = pdf.context.register(pdf.context.obj({}));
  page.node.set(PDFName.of('Resources'), res);
  const shared = pdf.context.lookup(res, PDFDict);
  for (let i = 0; i < n; i++) name(pdf, shared, i, res);
};
// A page of forms that each name the next under their own /Resources, the
// page's own /Resources naming the first of them.
const chainOfForms = (depth) => (pdf, page) => ownResources(pdf, page, resources(pdf, 'XObject', 'Fm0', nestedForms(pdf, depth)));

test('build issue 140: shuffledOrder numbers the forms of a chain in another order than the chain names them in, and gives each a number of its own', async () => {
  const depth = 64;
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const page = pdf.addPage([200, 200]);
  const before = pdf.context.largestObjectNumber;
  shuffledOrder(depth, chainOfForms(depth))(pdf, page);
  const numbers = [];
  for (let res = page.node.Resources(); res; res = pdf.context.lookup(numbers.at(-1)).dict.lookup(PDFName.of('Resources'))) {
    numbers.push(res.lookup(PDFName.of('XObject'), PDFDict).get(PDFName.of('Fm0')));
  }
  const sorted = numbers.map((ref) => ref.objectNumber).sort((a, b) => a - b);
  assert.deepEqual(sorted, Array.from({ length: depth }, (_, i) => before + 1 + i));
  // Made in order, the chain's numbers fall by one from each form to the next.
  const falls = numbers.filter((ref, i) => i > 0 && ref.objectNumber === numbers[i - 1].objectNumber - 1).length;
  assert.ok(falls < depth / 4, `${falls} of ${depth - 1} forms are numbered one under the form before`);
});

test("build issue 140: streams that have the page's own /Resources as their own are each 1 deep, however many they are, so the page cap reads a page of 300 soft masked graphics states whose empty group forms have it, one of 300 empty forms under /XObject that have it, one of 300 Type 3 fonts that have it, and one of 300 Type 3 fonts whose glyph procedures have it, each also with its objects in a shuffled order", async () => {
  const n = 300;
  // Each row ends with the objects it registers for each i.
  for (const [what, name, objects] of [
    ['group forms of soft masked graphics states', (pdf, shared, i, res) => setState(pdf, shared, `GS${i}`, masked(pdf, form(pdf, '', res))), 1],
    ['forms under /XObject', (pdf, shared, i, res) => setXObject(pdf, shared, `Fm${i}`, form(pdf, '', res)), 1],
    ['Type 3 fonts', (pdf, shared, i, res) => setResource(pdf, shared, 'Font', `T${i}`, type3(pdf, { a: glyph(pdf, 'q Q\n') }, res)), 2],
    ['glyph procedures of Type 3 fonts', (pdf, shared, i, res) => setResource(pdf, shared, 'Font', `T${i}`, type3(pdf, { a: withResources(pdf, {}, res) })), 2],
  ]) {
    assert.equal(await pageVerdict(sharing(n, name)), 'read', what);
    assert.equal(await pageVerdict(shuffledOrder(1 + objects * n, sharing(n, name))), 'read', `${what}, shuffled`);
  }
});

test("build issue 140: each form of a page whose forms have the page's own /Resources as their own still counts once to the page's cap: 300 forms of 13 bytes each are under a cap of 4,096 bytes, and 300 of 14 bytes each are over it", async () => {
  const forms = (size) => pdfOf([sharing(300, (pdf, shared, i, res) => setXObject(pdf, shared, `Fm${i}`, form(pdf, spaces(size), res)))]);
  assert.equal(overCap(await forms(13), CAP), 0);
  assert.equal(overCap(await forms(14), CAP), 1);
});

test('build issue 140: a chain of forms each reached only through the one before it keeps its length, whatever order the file holds its objects in: MOST_NESTED forms are read and MOST_NESTED + 1 are refused as a file that cannot be read, with the objects in the order they were made in and in a shuffled order', async () => {
  for (const [depth, verdict] of [[cap.MOST_NESTED, 'read'], [cap.MOST_NESTED + 1, CANNOT_BE_READ]]) {
    assert.equal(await pageVerdict(chainOfForms(depth)), verdict, `${depth} forms`);
    assert.equal(await pageVerdict(shuffledOrder(depth, chainOfForms(depth))), verdict, `${depth} forms, shuffled`);
  }
});

// The first of a chain of `depth` Type 3 fonts and glyph procedures in turn:
// each font has one glyph procedure, whose /Resources name the next font
// under /Font. Where depth is even the last of the chain is a glyph procedure
// with no /Resources, and where it is odd a font with no glyph procedure.
function nestedFonts(pdf, depth) {
  let inner = depth % 2 ? type3(pdf, {}) : null;
  for (let left = depth - (depth % 2); left > 0; left -= 2) {
    inner = type3(pdf, { a: inner ? withResources(pdf, {}, resources(pdf, 'Font', 'T3', inner)) : glyph(pdf, 'q Q\n') });
  }
  return inner;
}

test('build issue 140: a chain of Type 3 fonts and glyph procedures, each font reached only through the glyph procedure before it, keeps its length too: MOST_NESTED of them are read and MOST_NESTED + 1 are refused as a file that cannot be read, with the objects in the order they were made in and in a shuffled order', async () => {
  const chain = (depth) => (pdf, page) => ownResources(pdf, page, resources(pdf, 'Font', 'T3', nestedFonts(pdf, depth)));
  for (const [depth, verdict] of [[cap.MOST_NESTED, 'read'], [cap.MOST_NESTED + 1, CANNOT_BE_READ]]) {
    assert.equal(await pageVerdict(chain(depth)), verdict, `${depth} fonts and glyph procedures`);
    assert.equal(await pageVerdict(shuffledOrder(depth, chain(depth))), verdict, `${depth} fonts and glyph procedures, shuffled`);
  }
});

test("build issue 140: a short route to the last form of a chain shortens no form before it: with the last form also named by the page's own /Resources, a chain of MOST_NESTED + 1 forms is read, whichever of the first and the last the dictionary names first, and a chain of MOST_NESTED + 2 is refused as a file that cannot be read, since the form before the last is MOST_NESTED + 1 deep", async () => {
  const lastAlsoNamed = (depth, lastFirst) => (pdf, page) => {
    const last = form(pdf, 'q Q\n');
    let first = last;
    for (let i = 1; i < depth; i++) first = form(pdf, 'q Q\n', resources(pdf, 'XObject', 'Fm0', first));
    const res = pdf.context.obj({});
    for (const [name, ref] of lastFirst ? [['C', last], ['Fm0', first]] : [['Fm0', first], ['C', last]]) setXObject(pdf, res, name, ref);
    ownResources(pdf, page, res);
  };
  for (const lastFirst of [false, true]) {
    assert.equal(await pageVerdict(lastAlsoNamed(cap.MOST_NESTED + 1, lastFirst)), 'read', `one more than MOST_NESTED, the last named first: ${lastFirst}`);
    assert.equal(await pageVerdict(lastAlsoNamed(cap.MOST_NESTED + 2, lastFirst)), CANNOT_BE_READ, `two more than MOST_NESTED, the last named first: ${lastFirst}`);
  }
});

test("build issue 140: a glyph procedure is as deep as its own nearest route, not one deeper than its font where another route is shorter: one that the page's own /Resources also name as a soft mask's group form, or that an annotation of the page also has as its appearance, is 1 deep, so a chain of MOST_NESTED - 1 forms below its /Resources is read, and with its font as its only route it is 2 deep and the file is refused as one that cannot be read", async () => {
  // A font under /Font of the page's own /Resources, whose glyph procedure
  // has the chain below its /Resources and is given to also.
  const procedure = (also) => (pdf, page) => {
    const g = withResources(pdf, {}, resources(pdf, 'XObject', 'Fm0', nestedForms(pdf, cap.MOST_NESTED - 1)));
    setResource(pdf, page.node.Resources(), 'Font', 'T3', type3(pdf, { a: g }));
    also(pdf, page, g);
  };
  assert.equal(await pageVerdict(procedure(mask)), 'read', "also a soft mask's group form");
  assert.equal(await pageVerdict(procedure((pdf, page, g) => annotate(pdf, page, { N: g }))), 'read', "also an annotation's appearance");
  assert.equal(await pageVerdict(procedure(() => {})), CANNOT_BE_READ, 'through its font only');
});

test("build issue 140: a Type 3 font is as deep as its nearest route, and its glyph procedure one deeper than that: a font named by the last of a chain of MOST_NESTED - 1 forms is MOST_NESTED deep and its glyph procedure one more, so the file is refused as one that cannot be read, and with the font also named by the page's own /Resources it is read", async () => {
  const fontBelow = (also) => (pdf, page) => {
    const font = type3(pdf, { a: glyph(pdf, 'q Q\n') });
    setXObject(pdf, page.node.Resources(), 'Fm0', nestedForms(pdf, cap.MOST_NESTED - 1, resources(pdf, 'Font', 'T3', font)));
    if (also) setResource(pdf, page.node.Resources(), 'Font', 'T3', font);
  };
  assert.equal(await pageVerdict(fontBelow(false)), CANNOT_BE_READ, 'through the chain only');
  assert.equal(await pageVerdict(fontBelow(true)), 'read', "also under /Font of the page's own /Resources");
});

test("build issue 140: a page whose path passes MOST_NESTED is walked once more, nearest first, and each entry of both walks is charged: a page of 300 empty forms that have the page's own /Resources as their own is read at a budget of exactly the entries of the walk depth first as far as the first form past MOST_NESTED, those of the walk nearest first, and the floors of its 300 streams, and refused as too much work at one step less", async (t) => {
  const n = 300;
  const pdf = await pdfOf([sharing(n, (pdf, shared, i, res) => setXObject(pdf, shared, `Fm${i}`, form(pdf, '', res)))]);
  // What one read of the dictionary's /XObject is charged: the key, each
  // form there and the /Subtype of each.
  const forms = 1 + 2 * n;
  // Depth first, the dictionary's /XObject is read once at each depth up to
  // one past MOST_NESTED, where the walk ends at the first form not yet
  // seen, and the /Resources of each form before that one once.
  const depthFirst = (cap.MOST_NESTED + 1) * forms + cap.MOST_NESTED;
  // Nearest first, the page reads the dictionary's six keys, its forms, the
  // /Resources of each form and the /Group of each (build issue 139), and each form
  // then reads the six keys, the forms, all of which it has seen, and the
  // /Group of each again. The walk depth first ends before it reads a
  // /Group or the sixth key.
  const once = KEYS - 1 + forms + n * A_FORM;
  const nearestFirst = once + n + n * once;
  // The page itself, its /Annots and its /Contents make three more.
  // Each form is counted once more for its bytes (build issue 139), at a key set floor.
  pageCapReadsAtExactly(t, pdf, entrySteps(3 + depthFirst + nearestFirst) + countedSteps(n) + bytesSteps(n));
});

test("build issue 140: an error of the walk depth first that is no long path is thrown as itself and starts no second walk: a page whose /Resources throw once when they are first read is not read, and the page cap throws that error", async () => {
  const pdf = await pdfOf([sharing(2, (pdf, shared, i, res) => setXObject(pdf, shared, `Fm${i}`, form(pdf, '', res)))]);
  const res = pdf.getPages()[0].node.Resources();
  const lookup = res.lookup.bind(res);
  const thrown = new Error('thrown once');
  let reads = 0;
  res.lookup = (...args) => {
    if (reads++ === 0) throw thrown;
    return lookup(...args);
  };
  assert.throws(() => overCap(pdf), (error) => error === thrown);
  // The dictionary reads as before from its second read on, so a second walk
  // would have read the page.
  assert.equal(overCap(pdf), 0);
});

test("build issue 140: the walk that goes nearest first adds the streams a page reaches in this order: all that are 1 deep, in the order the walk depth first meets them in, the appearances last, then all that are 2 deep, among them what the /Resources of each of the first name, the /Shading of a pattern that is a stream, and the glyph procedures of each Type 3 font with what the font's /Resources name, and then what a glyph procedure's /Resources name, which is 3 deep", async (t) => {
  // Each stream is the Flate data of its own name, as in the tests of the
  // order of build issues 103 and 104.
  const made = (pdf, name, dict = {}) => stream(pdf, zlib.deflateSync(Buffer.from(name, 'latin1')), { Filter: 'FlateDecode', ...dict });
  const formOf = (pdf, name, res = null) => made(pdf, name, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...(res ? { Resources: res } : {}) });
  const below = (pdf, name) => resources(pdf, 'XObject', 'Fm0', formOf(pdf, name));
  const pdf = await pdfOf([
    (pdf, page) => {
      const res = page.node.Resources();
      setXObject(pdf, res, 'Fm0', formOf(pdf, 'first', below(pdf, 'in the first')));
      setXObject(pdf, res, 'Fm1', formOf(pdf, 'second'));
      // One more than MOST_NESTED forms that share one /Resources, the first
      // of them named by the page too, so the path of the walk depth first
      // passes MOST_NESTED and no form is more than 2 deep. They have no
      // filter, so no count of them is among the counts read below.
      const shared = pdf.context.register(pdf.context.obj({}));
      for (let i = 0; i <= cap.MOST_NESTED; i++) setXObject(pdf, pdf.context.lookup(shared, PDFDict), `Fm${i}`, form(pdf, 'q Q\n', shared));
      setXObject(pdf, res, 'Fm2', pdf.context.lookup(shared, PDFDict).lookup(PDFName.of('XObject'), PDFDict).get(PDFName.of('Fm0')));
      setResource(pdf, res, 'Pattern', 'P0', made(pdf, 'pattern', { PatternType: 1, Shading: made(pdf, "the pattern's shading"), Resources: below(pdf, 'in the pattern') }));
      setResource(pdf, res, 'Pattern', 'P1', pdf.context.obj({ PatternType: 2, Shading: made(pdf, 'shading of a pattern that is a dictionary', { Resources: below(pdf, 'in that shading') }) }));
      // The shading under /Shading is a free-form mesh, and the font the
      // graphics state names has no /Resources of its own, so its glyph
      // procedure may paint the mesh with the page's own /Resources. So the
      // mesh has its bits keys, which the page cap reads there (build issue 139).
      setResource(pdf, res, 'Shading', 'Sh0', made(pdf, 'shading', { ShadingType: 4, ColorSpace: 'DeviceGray', BitsPerCoordinate: 8, BitsPerComponent: 8, BitsPerFlag: 8, Decode: [0, 10, 0, 10, 0, 1], Resources: below(pdf, 'in the shading') }));
      setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: made(pdf, 'glyph a', { Resources: below(pdf, 'in glyph a') }) }, below(pdf, 'in the font')));
      setState(pdf, res, 'GS0', pdf.context.obj({ SMask: { Type: 'Mask', G: formOf(pdf, 'group form', below(pdf, 'in the group form')) }, Font: [type3(pdf, { a: made(pdf, "glyph of the state's font") }), 12] }));
      annotate(pdf, page, { N: formOf(pdf, 'normal', below(pdf, 'in normal')) });
    },
  ]);
  const counted = t.mock.method(require('../../engine/check/flate-count'), 'flateCount');
  assert.equal(overCap(pdf), 0);
  const names = counted.mock.calls.map((call) => zlib.inflateSync(call.arguments[0]).toString('latin1'));
  assert.deepEqual(names, [
    // The mesh that a glyph procedure may paint is read twice when the
    // walk has ended, for its length and for its bytes (build issue 139), before the
    // page's streams are counted. Each form, glyph procedure and
    // appearance has one Flate count, which gives the count for its bytes
    // what it held, as each pattern, shading and soft mask's group form
    // has one.
    'shading',
    'shading',
    'first',
    'second',
    'pattern',
    'shading of a pattern that is a dictionary',
    'shading',
    'group form',
    'normal',
    'in the first',
    'in the pattern',
    "the pattern's shading",
    'in that shading',
    'in the shading',
    'glyph a',
    'in the font',
    'in the group form',
    "glyph of the state's font",
    'in normal',
    'in glyph a',
  ]);
});

test("build issue 140: a form that only the walk nearest first reaches is still read as content, so its DCT layer's frame is sized (build issue 134): among 300 forms that have the page's own /Resources as their own, the last, a frame of 256 bytes, is read at a cap of 256 bytes and refused as one that cannot be read at one byte less", async () => {
  const pdf = await pdfOf([sharing(300, (pdf, shared, i, res) => setXObject(pdf, shared, `Fm${i}`, i === 299 ? formUnder(pdf, frameOf(8, 8), { ...DCT, Resources: res }) : form(pdf, '', res)))]);
  assert.equal(overCap(pdf, { maxDecoded: 256 }), 0);
  cannotBeRead(pdf, { maxDecoded: 255 }, 'at a cap of one byte less');
});

// The parts the walk's runners held while run() ran: for each array that a
// part was pushed to, in the order the arrays first took one, the most parts
// it held. A part is a generator, and each runner keeps the parts it holds
// in an array it pushes to: runToEnd the path it is on, and runNearestFirst
// the parts of the next level.
function partsHeld(run) {
  const { push } = Array.prototype;
  const held = new Map();
  Array.prototype.push = function (...items) {
    const length = push.apply(this, items);
    if (Object.prototype.toString.call(items[0]) === '[object Generator]') held.set(this, Math.max(held.get(this) ?? 0, length));
    return length;
  };
  try {
    run();
  } finally {
    Array.prototype.push = push;
  }
  return [...held.values()];
}

test("build issue 140: the parts one level of the walk nearest first holds are bounded by the streams and Type 3 fonts that level adds, not by the entries it reads: on a page that is walked nearest first, a level holds one part for each stream it adds, one more for the glyph procedures of each Type 3 font it adds, and one more for a pattern stream's /Shading that is a stream not yet reached, and it holds the same parts where the font's /CharProcs names its glyph procedure 1,000 times and the /Pattern names its pattern 1,000 times", async () => {
  // The page's own /Resources name one form, whose /Resources name
  // MOST_NESTED forms that have that dictionary as their own, so the path of
  // the walk depth first passes MOST_NESTED and each of them is 2 deep. fill
  // adds the rest to the page's own /Resources.
  const levels = async (fill) => {
    const pdf = await pdfOf([
      (pdf, page) => {
        const shared = pdf.context.register(pdf.context.obj({}));
        for (let i = 0; i < cap.MOST_NESTED; i++) setXObject(pdf, pdf.context.lookup(shared, PDFDict), `Fm${i}`, form(pdf, '', shared));
        setXObject(pdf, page.node.Resources(), 'Top', form(pdf, '', shared));
        fill(pdf, page.node.Resources());
      },
    ]);
    let over;
    const held = partsHeld(() => (over = overCap(pdf)));
    assert.equal(over, 0);
    return held;
  };
  const many = (n, name, ref) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${name}${i}`, ref]));
  // A Type 3 font whose /CharProcs names one glyph procedure n times.
  const font = (n) => (pdf, res) => setResource(pdf, res, 'Font', 'T3', type3(pdf, many(n, 'g', glyph(pdf, 'q Q\n'))));
  // A /Pattern that names n times one pattern that is a stream, with the
  // /Shading that shadingOf gives, or none.
  const pattern = (n, shadingOf) => (pdf, res) => {
    const made = shadingOf(pdf, res);
    const p = stream(pdf, Buffer.from('q Q\n', 'latin1'), { PatternType: 1, ...(made ? { Shading: made } : {}) });
    for (const [name, ref] of Object.entries(many(n, 'P', p))) setResource(pdf, res, 'Pattern', name, ref);
  };
  const aStream = (pdf) => shading(pdf, '');
  // The first array is the path of the walk depth first, which ends at the
  // first form past MOST_NESTED. The others are the levels of the walk
  // nearest first: the parts that add what is 2 deep, and those that add
  // what is 3 deep. The parts for what is 3 deep are one for the /Resources
  // of each of the MOST_NESTED forms, and one for each other stream that is
  // 2 deep.
  const path = cap.MOST_NESTED + 1;
  for (const [what, fill, second, third] of [
    // One part for the first form's /Resources, one for the font's glyph
    // procedures and one for the font's /Resources.
    ['a font that names its glyph procedure once', font(1), 3, cap.MOST_NESTED + 1],
    ['a font that names its glyph procedure 1,000 times', font(1000), 3, cap.MOST_NESTED + 1],
    // One part for the first form's /Resources, one for the pattern's
    // /Resources and one for its /Shading.
    ['a pattern named once, its /Shading a stream', pattern(1, aStream), 3, cap.MOST_NESTED + 1],
    ['a pattern named 1,000 times, its /Shading a stream', pattern(1000, aStream), 3, cap.MOST_NESTED + 1],
    // No part for a /Shading that is no stream.
    ['a pattern named 1,000 times, with no /Shading', pattern(1000, () => null), 2, cap.MOST_NESTED],
    ['a pattern named 1,000 times, its /Shading a dictionary', pattern(1000, (pdf) => pdf.context.obj({ ShadingType: 2 })), 2, cap.MOST_NESTED],
    // No part for a /Shading that the page reached already, here as a form
    // under /XObject, which is 1 deep and has the part for its own
    // /Resources, as the first form and the pattern have theirs.
    [
      'a pattern named 1,000 times, its /Shading a form the page reached before it',
      pattern(1000, (pdf, res) => {
        const f = form(pdf, '');
        setXObject(pdf, res, 'Before', f);
        return f;
      }),
      3,
      cap.MOST_NESTED,
    ],
  ]) {
    assert.deepEqual(await levels(fill), [path, second, third], what);
  }
});

test("build issue 140: a pattern's /Shading that the walk depth first added before its path passed MOST_NESTED still counts to the page's cap after the walk nearest first: the page is over a cap of 4,096 bytes where the /Shading makes its streams one byte more than the cap, and under it at one byte less", async () => {
  // The pattern is under /Pattern, which the walk reads before /ExtGState,
  // where a soft mask's group form has a /Resources of MOST_NESTED forms that
  // have that dictionary as their own. The pattern itself is 4 bytes and each
  // form none.
  const page = (size) =>
    pdfOf([
      (pdf, page) => {
        const res = page.node.Resources();
        setResource(pdf, res, 'Pattern', 'P0', stream(pdf, Buffer.from('q Q\n', 'latin1'), { PatternType: 1, Shading: shading(pdf, spaces(size)) }));
        const shared = pdf.context.register(pdf.context.obj({}));
        for (let i = 0; i < cap.MOST_NESTED; i++) setXObject(pdf, pdf.context.lookup(shared, PDFDict), `Fm${i}`, form(pdf, '', shared));
        setState(pdf, res, 'GS0', masked(pdf, form(pdf, '', shared)));
      },
    ]);
  assert.equal(overCap(await page(4092), CAP), 0);
  assert.equal(overCap(await page(4093), CAP), 1);
});
