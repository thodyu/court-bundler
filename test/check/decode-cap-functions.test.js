'use strict';

// The page cap's count of what pdf.js parses beside a page's streams (build issue 139):
// functions, their arrays of numbers and the tables of sampled ones, the
// instance, the code and the compile of a PostScript one, tint transforms,
// the lookups and palettes of Indexed colour spaces, the samples and grids
// of shadings and ICC profiles, each as often as pdf.js parses it. Every
// test reads a document pdf-lib loaded through overCap or refuseOverCap, as
// the app does before pdf.js opens the file.

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { PDFDocument, PDFName, PDFNull, PDFOperator, PDFRawStream, PDFRef, PDFString } = require('pdf-lib');
const cap = require('../../engine/check/decode-cap');
const { count } = require('../../engine/check/numbers');
const { stream, setResource, type3, axial, withKept, NOTHING_KEPT } = require('./page-cap-objects');
const { twinIfelse, twinSub, growIf, braces, grown, twiceNamed, rolledUnder, ROLLED, TINT_TRANSFORMS } = require('./ps-codes');

const { overCap, refuseOverCap, MOST_NESTED, BYTES_A_FUNCTION, BYTES_A_TABLE_SAMPLE, BYTES_A_PARSED_BYTE, BYTES_AN_ELEMENT, BYTES_A_PROGRAM, BYTES_A_CODE_BYTE, BYTES_A_NODE, COMPILES_A_PARSE, BYTES_A_POINT, PALETTE_ENTRIES } = cap;

// What the sum for the document counts of each Type 3 font (build issue 139), as
// shipped. Most tests of this file reach a function, a colour space or a
// shading through a Type 3 font, the one place where pdf.js parses it on
// the app's path, at a cap under the floor that one font counts to the sum.
// At the charges as shipped each such document would be refused as one that
// cannot be read for its font alone, whatever the test puts in it, and a
// test that expects that refusal for another cause would pass for the
// font's. So this file stands in no charge for a font, here, once, and puts
// nothing back, since the file's process ends with its tests. A test that
// says it runs at the limits as shipped, or that checks the sum for the
// document on pages with a font, runs under asShipped, with these charges.
// decode-cap-fonts-images.test.js pins the charges themselves.
const KEPT_AS_SHIPPED = cap.limits.kept;
cap.limits.kept = { ...NOTHING_KEPT };
// The body of a test, or a part of one, run with the charges as shipped.
const asShipped = (body) => (t) => withKept(KEPT_AS_SHIPPED, () => body(t));
// What the sum for the document counts as shipped of one Type 3 font of the
// entries given under /CharProcs, each an empty glyph procedure, which has
// no operator and no operand: the font's floor and each entry's charge.
const fontKept = (entries = 1) => KEPT_AS_SHIPPED.font + entries * KEPT_AS_SHIPPED.proc;

// The cap each test stands in, and the options that set it.
const CAP = 2 ** 16;
const SMALL = { maxDecoded: CAP };
// What each byte of a stream that pdf.js decodes at a parse counts.
const EACH = BYTES_A_PARSED_BYTE;
// The size overOnlyPast grows a stream to.
const SIZE = 2 ** 13;
// A size of a stream that pdf.js decodes at a parse, and the options of the
// cap that four parses of a stream of that size count exactly.
const QUARTER = 2 ** 11;
const FOUR_QUARTERS = { maxDecoded: 4 * QUARTER * EACH };

// A function that is a stream of size bytes with no filter, no table and no
// array of numbers, so one parse of it counts a function's floor and EACH
// bytes for each byte of the stream.
const fnOf = (pdf, size) => stream(pdf, Buffer.alloc(size, 0x20), { FunctionType: 0 });
// A function that is a dictionary, with no stream, no table and no array.
const EXPONENTIAL = { FunctionType: 2, N: 1 };
// A sampled function with no data, whose table /Size and /Range ask for.
// Each element of the two counts BYTES_AN_ELEMENT beside the table.
const sampledOf = (pdf, size, range = [0, 1]) => stream(pdf, Buffer.alloc(0), { FunctionType: 0, Range: range, Size: size, BitsPerSample: 8 });
const stitching = (pdf, fns) => pdf.context.obj({ FunctionType: 3, Functions: fns });
const separation = (pdf, fn, alternate = 'DeviceGray') => pdf.context.obj(['Separation', 'Spot', alternate, fn]);
const form = (pdf, dict = {}) => stream(pdf, Buffer.alloc(0), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...dict });
const image = (pdf, dict = {}) => stream(pdf, Buffer.from([0]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8, ...dict });
// What a page counts for the stream of one such image under /XObject, which
// pdf.js fetches (build issue 139): its one byte.
const IMAGE_BYTES = 1;
const glyph = (pdf) => stream(pdf, Buffer.alloc(0));

// A PDF of one page with no content for each attach(pdf, resources, page),
// loaded back as a source is. So a page counts only what the walk reaches.
async function pdfOf(...attaches) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const attach of attaches) {
    const page = pdf.addPage([200, 200]);
    attach(pdf, page.node.Resources(), page);
  }
  return PDFDocument.load(await pdf.save(), { updateMetadata: false });
}

const UNREADABLE = { name: 'Refusal', code: 'unreadable', message: 'x.pdf cannot be read as a PDF' };
const refusedAsUnreadable = (pdf, what, options = SMALL) => assert.throws(() => refuseOverCap(pdf, 'x.pdf', options), UNREADABLE, what);

// Asserts that the page of the document make(size) gives is read where what
// it counts is exactly the cap, and over the cap at one byte more. `fixed` is
// what the page counts beside size, and `each` what each byte of size
// counts: EACH for a stream pdf.js decodes at a parse, and 1 for a stream
// the page only reaches. The cap is what the page counts at SIZE bytes.
async function overOnlyPast(make, fixed, what, each = EACH) {
  const at = { maxDecoded: fixed + SIZE * each };
  assert.equal(overCap(await pdfOf(make(SIZE)), at), 0, `${what}, at the cap`);
  assert.equal(overCap(await pdfOf(make(SIZE + 1)), at), 1, `${what}, one byte over`);
}

// Asserts that the one page of the document counts exactly the bytes given:
// it is read at a cap of that many and over a cap of one fewer.
function countsExactly(pdf, bytes, what) {
  assert.equal(overCap(pdf, { maxDecoded: bytes }), 0, `${what}, at a cap of ${bytes}`);
  assert.equal(overCap(pdf, { maxDecoded: bytes - 1 }), 1, `${what}, at a cap of one byte fewer`);
}

// Each kind alone, where a function stream of size bytes is the one thing
// that grows: the place that names it, how it is attached, and how many
// parses of a function pdf.js makes there, each a floor of BYTES_A_FUNCTION.
const mask = (pdf, more) => pdf.context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: form(pdf), ...more } });
const PLACES = [
  ["a shading's /Function by a reference", (pdf, res, fn) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, fn)), 1],
  ["a shading's /Function, an array written there", (pdf, res, fn) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.obj([fn]))), 1],
  ["a shading's /Function, an array by a reference", (pdf, res, fn) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.register(pdf.context.obj([fn])))), 1],
  ["the /Function of the /Shading of a pattern that is a dictionary", (pdf, res, fn) => setResource(pdf, res, 'Pattern', 'P0', pdf.context.obj({ PatternType: 2, Shading: axial(pdf, fn) })), 1],
  ["the /Function of the /Shading of a pattern that is a stream", (pdf, res, fn) => setResource(pdf, res, 'Pattern', 'P0', stream(pdf, Buffer.alloc(0), { PatternType: 2, Shading: axial(pdf, fn) })), 1],
  ["a stitching function's /Functions, the stitching function written in the shading", (pdf, res, fn) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, stitching(pdf, [fn]))), 2],
  ["a stitching function's /Functions, the stitching function by a reference", (pdf, res, fn) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.register(stitching(pdf, [fn])))), 2],
  ["a graphics state's /TR", (pdf, res, fn) => setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ Type: 'ExtGState', TR: fn })), 1],
  ["a graphics state's /TR2, an array", (pdf, res, fn) => setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ Type: 'ExtGState', TR2: [fn] })), 1],
  ["a soft mask's /TR", (pdf, res, fn) => setResource(pdf, res, 'ExtGState', 'GS0', mask(pdf, { TR: fn })), 1],
  ['the tint transform of a Separation under /ColorSpace', (pdf, res, fn) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, fn)), 1],
  ['the tint transform of a Separation, by a reference to the colour space', (pdf, res, fn) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.register(separation(pdf, fn))), 1],
  ['the tint transform of a DeviceN under /ColorSpace', (pdf, res, fn) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['DeviceN', ['Spot', 'Other'], 'DeviceGray', fn])), 1],
  ["a Separation as a shading's /ColorSpace", (pdf, res, fn) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, EXPONENTIAL, { ColorSpace: separation(pdf, fn) })), 2],
  ["a Separation as a shading's /CS", (pdf, res, fn) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, EXPONENTIAL, { CS: separation(pdf, fn) })), 2],
  // The palette of the Indexed colour space counts a byte an entry for the
  // one name of its base beside the parse.
  ['a Separation as the base of an Indexed colour space', (pdf, res, fn) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Indexed', separation(pdf, fn), 1, PDFNull])), 1, PALETTE_ENTRIES],
  ['a Separation as the base of a Pattern colour space', (pdf, res, fn) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Pattern', separation(pdf, fn)])), 1],
  ["a Separation as another Separation's alternate", (pdf, res, fn) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, EXPONENTIAL, separation(pdf, fn))), 2],
  ["a Separation as the /Alternate of an ICC profile", (pdf, res, fn) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['ICCBased', stream(pdf, Buffer.alloc(0), { N: 1, Alternate: separation(pdf, fn) })])), 1],
  ['a Separation under /ColorSpace that another entry there names', (pdf, res, fn) => {
    setResource(pdf, res, 'ColorSpace', 'CS0', PDFName.of('CS1'));
    setResource(pdf, res, 'ColorSpace', 'CS1', separation(pdf, fn));
  }, 1],
  ["a Separation as the /CS of the /Group of a form under /XObject", (pdf, res, fn) => setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Group: { S: 'Transparency', CS: separation(pdf, fn) } })), 1],
  ["a Separation as the /CS of the /Group of a soft mask's group form", (pdf, res, fn) => setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ SMask: { Type: 'Mask', G: form(pdf, { Group: { S: 'Transparency', CS: separation(pdf, fn) } }) } })), 1],
  // An image counts the byte of its own stream beside the parse, and the
  // byte of its /SMask image's (build issue 139).
  ["a Separation as an image's /ColorSpace", (pdf, res, fn) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { ColorSpace: separation(pdf, fn) })), 1, IMAGE_BYTES],
  ["a Separation as an image's /CS", (pdf, res, fn) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { CS: separation(pdf, fn) })), 1, IMAGE_BYTES],
  ["a Separation as the /ColorSpace of an image's /SMask image", (pdf, res, fn) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { ColorSpace: 'DeviceGray', SMask: image(pdf, { ColorSpace: separation(pdf, fn) }) })), 1, 2 * IMAGE_BYTES],
];

test('build issue 139: a function stream counts to its page, BYTES_A_PARSED_BYTE bytes for each byte of its length, with a floor for each parse of a function, in each place of PLACES that names one, so in each a page is read at exactly the cap and is over it at one byte more', async () => {
  for (const [what, attach, parses, more = 0] of PLACES) {
    await overOnlyPast((size) => (pdf, res) => attach(pdf, res, fnOf(pdf, size)), parses * BYTES_A_FUNCTION + more, what);
  }
});

test("build issue 139: a function is found through a Type 3 font's own /Resources, an appearance's and a form's, as through the page's own", async () => {
  const shaded = (pdf, size) => {
    const res = pdf.context.obj({});
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, fnOf(pdf, size)));
    return res;
  };
  await overOnlyPast((size) => (pdf, res) => setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: glyph(pdf) }, shaded(pdf, size))), BYTES_A_FUNCTION, "a font's /Resources");
  await overOnlyPast((size) => (pdf, res) => setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Resources: shaded(pdf, size) })), BYTES_A_FUNCTION, "a form's /Resources");
  await overOnlyPast((size) => (pdf, res, page) => page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [0, 0, 10, 10], AP: { N: form(pdf, { Resources: shaded(pdf, size) }) } }))), BYTES_A_FUNCTION, "an appearance's /Resources");
});

test("build issue 139: an Indexed colour space's lookup stream counts BYTES_A_PARSED_BYTE bytes for each byte of its whole length for each parse of the colour space, named /Indexed or /I, and an ICC profile counts its length as a stream the page reaches, once, also where the page reaches it as a form too", async () => {
  const indexed = (pdf, lookup) => pdf.context.obj(['Indexed', 'DeviceGray', 255, lookup]);
  const lookup = (pdf, size) => stream(pdf, Buffer.alloc(size, 0x40));
  await overOnlyPast((size) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', indexed(pdf, lookup(pdf, size))), 0, 'a lookup stream');
  // pdf.js reads /I as /Indexed (pdf.worker.mjs line 9681).
  await overOnlyPast((size) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['I', 'DeviceGray', 255, lookup(pdf, size)])), 0, 'a lookup stream of a colour space named /I');
  // The image counts the byte of its own stream beside the lookup (build issue 139).
  await overOnlyPast((size) => (pdf, res) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { ColorSpace: indexed(pdf, lookup(pdf, size)) })), IMAGE_BYTES, "a lookup stream of an image's colour space");
  // Two colour spaces over one lookup parse it twice, and so do one that the
  // content can set by its own name and by the name of an entry that has it
  // as its base.
  const half = 2 * QUARTER;
  for (const [what, attach] of [
    ['two colour spaces over one lookup', (pdf, res, l) => ['CS0', 'CS1'].forEach((name) => setResource(pdf, res, 'ColorSpace', name, indexed(pdf, l)))],
    ['a colour space that another names as its base', (pdf, res, l) => {
      setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Pattern', 'CS1']));
      setResource(pdf, res, 'ColorSpace', 'CS1', indexed(pdf, l));
    }],
  ]) {
    assert.equal(overCap(await pdfOf((pdf, res) => attach(pdf, res, lookup(pdf, half))), FOUR_QUARTERS), 0, `${what}, at the cap`);
    assert.equal(overCap(await pdfOf((pdf, res) => attach(pdf, res, lookup(pdf, half + 1))), FOUR_QUARTERS), 1, `${what}, over the cap`);
  }
  // A lookup written as a string is no stream and counts nothing.
  assert.equal(overCap(await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', indexed(pdf, pdf.context.obj('x'.repeat(CAP + 1))))), SMALL), 0, 'a lookup string');
  const icc = (pdf, size) => pdf.context.obj(['ICCBased', stream(pdf, Buffer.alloc(size), { N: 3 })]);
  await overOnlyPast((size) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', icc(pdf, size)), 0, 'an ICC profile', 1);
  // Two colour spaces over one profile count it once.
  assert.equal(
    overCap(
      await pdfOf((pdf, res) => {
        const profile = icc(pdf, CAP);
        for (const name of ['CS0', 'CS1']) setResource(pdf, res, 'ColorSpace', name, profile);
      }),
      SMALL,
    ),
    0,
    'two colour spaces over one profile',
  );
  // A profile that the page also reaches as a form under /XObject counts as
  // that form alone.
  assert.equal(
    overCap(
      await pdfOf((pdf, res) => {
        const both = stream(pdf, Buffer.alloc(CAP, 0x20), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], N: 3 });
        setResource(pdf, res, 'XObject', 'Fm0', both);
        setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['ICCBased', both]));
      }),
      SMALL,
    ),
    0,
    'a profile that is a form of the page too',
  );
});

test('build issue 139: a name that pdf.js reads as a colour space of its own is never looked up under /ColorSpace, so an entry there of such a name counts once, as the entry it is, also where another entry names it', async () => {
  // pdf.js's own names (ColorSpaceUtils.#parse, pdf.worker.mjs lines 9578 to
  // 9590). CS0 names each, and a lookup stream is under an entry of that name.
  for (const own of ['DeviceGray', 'G', 'DeviceRGB', 'RGB', 'DeviceRGBA', 'DeviceCMYK', 'CMYK', 'Pattern']) {
    const named = (size) => (pdf, res) => {
      setResource(pdf, res, 'ColorSpace', 'CS0', PDFName.of(own));
      setResource(pdf, res, 'ColorSpace', own, pdf.context.obj(['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(size))]));
    };
    await overOnlyPast(named, 0, `/${own}`);
  }
});

test("build issue 139: a sampled function's table counts 16 bytes for each sample that /Size and /Range ask for, whatever its stream holds, and a table that alone is past the cap is refused as one that cannot be read", async () => {
  const tinted = (size, range) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, sampledOf(pdf, size, range)));
  // Beside the table: the function's floor, and the one element of /Size
  // and the two of /Range.
  const beside = BYTES_A_FUNCTION + 3 * BYTES_AN_ELEMENT;
  const fits = Math.floor((CAP - beside) / BYTES_A_TABLE_SAMPLE);
  assert.equal(BYTES_A_TABLE_SAMPLE, 16);
  assert.equal(overCap(await pdfOf(tinted([fits])), SMALL), 0, 'the largest table that fits beside its floor and its arrays');
  assert.equal(overCap(await pdfOf(tinted([fits + 1])), SMALL), 1, 'one sample more');
  // The samples are the product of /Size times the outputs of /Range: two
  // inputs of 650 and 2 with two outputs are 2,600 samples, under the cap,
  // and with three are 3,900, over it with the floor and not alone.
  assert.ok(3900 > fits && 3900 * BYTES_A_TABLE_SAMPLE <= CAP);
  assert.equal(overCap(await pdfOf(tinted([650, 2], [0, 1, 0, 1])), SMALL), 0, 'two inputs and two outputs');
  assert.equal(overCap(await pdfOf(tinted([650, 2], [0, 1, 0, 1, 0, 1])), SMALL), 1, 'a third output');
  // Alone past the cap: unreadable, as a DCT frame is (build issue 134). At the cap it
  // is only over it with its floor.
  const alone = CAP / BYTES_A_TABLE_SAMPLE;
  assert.equal(overCap(await pdfOf(tinted([alone])), SMALL), 1, 'a table of exactly the cap');
  refusedAsUnreadable(await pdfOf(tinted([alone + 1])), 'a table one sample past the cap');
  refusedAsUnreadable(await pdfOf(tinted([2 ** 28])), "the size of cb-139-m's file", {});
});

test('build issue 139: /Size and /Range are read written there, by a reference, and with an element by a reference, a table with neither, or of no sample, counts nothing, one of a /Size below nought takes nothing from what the page counts beside it, and a /Size with an element that is no number is refused as one that cannot be read', async () => {
  const over = [(CAP - BYTES_A_FUNCTION) / BYTES_A_TABLE_SAMPLE + 1];
  const tinted = (dict) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, stream(pdf, Buffer.alloc(0), { FunctionType: 0, Domain: [0, 1], BitsPerSample: 8, ...dict(pdf) })));
  for (const [what, dict] of [
    ['both written there', () => ({ Size: over, Range: [0, 1] })],
    ['/Size by a reference', (pdf) => ({ Size: pdf.context.register(pdf.context.obj(over)), Range: [0, 1] })],
    ['an element of /Size by a reference', (pdf) => ({ Size: [pdf.context.register(pdf.context.obj(over[0]))], Range: [0, 1] })],
    ['/Range by a reference', (pdf) => ({ Size: over, Range: pdf.context.register(pdf.context.obj([0, 1])) })],
  ]) {
    assert.equal(overCap(await pdfOf(tinted(dict)), SMALL), 1, what);
  }
  for (const [what, dict] of [
    ['no /Size', () => ({ Range: [0, 1] })],
    ['a /Size that is a null', () => ({ Size: PDFNull, Range: [0, 1] })],
    ['a /Size by a reference to a null', (pdf) => ({ Size: pdf.context.register(PDFNull), Range: [0, 1] })],
    ['a /Size that is a number', () => ({ Size: over[0], Range: [0, 1] })],
    ['no /Range', () => ({ Size: over })],
    ['a /Range by a reference to a null', (pdf) => ({ Size: over, Range: pdf.context.register(PDFNull) })],
    ['an empty /Range', () => ({ Size: over, Range: [] })],
    ['a /Size of nought', () => ({ Size: [over[0], 0], Range: [0, 1] })],
    ['a /Size below nought', () => ({ Size: [-over[0]], Range: [0, 1] })],
  ]) {
    assert.equal(overCap(await pdfOf(tinted(dict)), SMALL), 0, what);
  }
  // A function whose /Size is below nought counts its floor and no table, so
  // a lookup stream beside it puts the page over the cap where the two pass
  // it.
  const besideALookup = (size) => (pdf, res) => {
    tinted(() => ({ Size: [-over[0]], Range: [0, 1] }))(pdf, res);
    setResource(pdf, res, 'ColorSpace', 'CS1', pdf.context.obj(['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(size))]));
  };
  // The function counts its floor and the five elements of its /Domain,
  // /Size and /Range.
  await overOnlyPast(besideALookup, BYTES_A_FUNCTION + 5 * BYTES_AN_ELEMENT, 'a /Size below nought beside a lookup');
  for (const [what, dict] of [
    ['a name', () => ({ Size: ['Big'], Range: [0, 1] })],
    ['a null', () => ({ Size: [PDFNull], Range: [0, 1] })],
    ['a reference to a null', (pdf) => ({ Size: [pdf.context.register(PDFNull)], Range: [0, 1] })],
    ['a reference to nothing', () => ({ Size: [PDFRef.of(9999)], Range: [0, 1] })],
    ['a string', (pdf) => ({ Size: [pdf.context.obj('9')], Range: [0, 1] })],
  ]) {
    refusedAsUnreadable(await pdfOf(tinted(dict)), `an element of /Size that is ${what}`);
  }
});

// A one-page PDF of the objects given, numbered from 4, written by hand so a
// numeral keeps its digits. Object 3 is the page, whose /Resources is given.
function handMade(resources, objects) {
  const all = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources ${resources} >>`, ...objects];
  let text = '%PDF-1.7\n';
  const offsets = all.map((body, i) => {
    const at = text.length;
    text += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = text.length;
  text += `xref\n0 ${all.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${all.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return PDFDocument.load(Buffer.from(text, 'latin1'), { updateMetadata: false });
}

test('build issue 139: a /Size with a numeral that pdf.js and pdf-lib read as two numbers is refused as one that cannot be read, and the same table with a numeral both read alike is read', async () => {
  const tinted = (size) => handMade('<< /ColorSpace << /CS0 [/Separation /Spot /DeviceGray 4 0 R] >> >>', [`<< /FunctionType 0 /Domain [0 1] /Range [0 1] /Size [${size}] /BitsPerSample 8 /Length 0 >>\nstream\n\nendstream`]);
  assert.equal(overCap(await tinted('2'), SMALL), 0);
  // pdf.js reads 1. and 400 zeros as another number than pdf-lib (build issue 71).
  refusedAsUnreadable(await tinted(`1.${'0'.repeat(400)}`), 'a numeral read two ways');
});

test('build issue 139: a function counts once for each way pdf.js parses it: once for each place a stitching function or an array names it, and once for each way down a chain of them', async () => {
  // A stitching function, written in the shading, over the names given.
  const over = (names) => (size) => (pdf, res) => {
    const fn = fnOf(pdf, size);
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, stitching(pdf, names.map(() => fn))));
  };
  const fits = (parses) => (CAP - (parses + 1) * BYTES_A_FUNCTION) / parses / EACH;
  for (const names of [[1], [1, 2], [1, 2, 3, 4]]) {
    const size = Math.floor(fits(names.length));
    assert.equal(overCap(await pdfOf(over(names)(size)), SMALL), 0, `named ${names.length} times, under the cap`);
    assert.equal(overCap(await pdfOf(over(names)(size + 1)), SMALL), 1, `named ${names.length} times, over the cap`);
  }
  // An array that names one stream three times parses it three times.
  const thrice = (size) => (pdf, res) => {
    const fn = fnOf(pdf, size);
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.obj([fn, fn, fn])));
  };
  const third = Math.floor((CAP / 3 - BYTES_A_FUNCTION) / EACH);
  assert.equal(overCap(await pdfOf(thrice(third)), SMALL), 0, 'an array of three, under the cap');
  assert.equal(overCap(await pdfOf(thrice(third + 1)), SMALL), 1, 'an array of three, over the cap');
});

// Stitching functions, each an object that names the next twice, depth of
// them over the leaf given: 2^depth ways to the leaf. `rootFirst` numbers the
// objects from the root down, and otherwise from the leaf up.
function doubling(pdf, leaf, depth, rootFirst = false) {
  const refs = Array.from({ length: depth }, () => pdf.context.nextRef());
  const order = rootFirst ? refs : [...refs].reverse();
  order.forEach((ref, i) => pdf.context.assign(ref, stitching(pdf, i === depth - 1 ? [leaf, leaf] : [order[i + 1], order[i + 1]])));
  return order[0];
}

test('build issue 139: stitching functions that each name the next twice count the function at the end once for each way down to it, whichever end the objects are numbered from, so 3 of them over a function of no stream are under the cap by their floors and 4 are over it', async () => {
  // depth stitching functions and 2^depth ways: 2^(depth + 1) - 1 parses.
  for (const rootFirst of [false, true]) {
    const tinted = (depth, leaf = () => EXPONENTIAL) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, doubling(pdf, leaf(pdf), depth, rootFirst)));
    assert.ok(15 * BYTES_A_FUNCTION <= CAP && 31 * BYTES_A_FUNCTION > CAP);
    assert.equal(overCap(await pdfOf(tinted(3)), SMALL), 0, '3 deep');
    assert.equal(overCap(await pdfOf(tinted(4)), SMALL), 1, '4 deep');
    // 3 deep counts 15 floors, and a stream at the end is counted 8 times.
    const eight = { maxDecoded: 15 * BYTES_A_FUNCTION + 8 * 64 * EACH };
    assert.equal(overCap(await pdfOf(tinted(3, (pdf) => fnOf(pdf, 64))), eight), 0, '3 deep over a stream, at the cap');
    assert.equal(overCap(await pdfOf(tinted(3, (pdf) => fnOf(pdf, 65))), eight), 1, '3 deep over a stream, over the cap');
  }
});

test("build issue 139: cb-139-m's two files that stop the app are refused by the page cap at the cap as it ships: a sampled function of /Size [268435456] as one that cannot be read, and 20 stitching functions that each name the next twice with the words of the cap or of the budget of steps", asShipped(async () => {
  refusedAsUnreadable(await pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: glyph(pdf) }, pdf.context.obj({ ColorSpace: { CS0: separation(pdf, sampledOf(pdf, [268435456])) } })))), 'the table', {});
  const twenty = await pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: glyph(pdf) }, pdf.context.obj({ ColorSpace: { CS0: separation(pdf, doubling(pdf, sampledOf(pdf, [2]), 20)) } }))));
  assert.throws(
    () => refuseOverCap(twenty, 'x.pdf'),
    (error) => error.name === 'Refusal' && error.code === 'too-large' && (error.message === `x.pdf takes more work to read than the ${count(cap.limits.stepsMost)} steps Court Bundler does for one file. Court Bundler stopped rather than read it.` || error.message === `x.pdf has content on page 1 that decodes to more than ${count(cap.MAX_DECODED)} bytes. Court Bundler stopped rather than read it.`),
  );
}));

// A chain of stitching functions, each an object that names the next once,
// length of them, the last over a function of no stream.
function chain(pdf, length) {
  let at = pdf.context.obj(EXPONENTIAL);
  const made = [];
  for (let i = 0; i < length - 1; i++) made.push((at = pdf.context.register(stitching(pdf, [at]))));
  return made;
}

test('build issue 139: a chain of MOST_NESTED functions, each under the one before, is read and one of MOST_NESTED + 1 is refused as one that cannot be read, also where the page names a function in the middle of the chain before the one at its top', async () => {
  const big = { maxDecoded: (MOST_NESTED + 4) * 2 * BYTES_A_FUNCTION };
  for (const [what, attach] of [
    ['from the top', (pdf, res, made) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, made[made.length - 1]))],
    ['the middle first', (pdf, res, made) => {
      setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, made[100]));
      setResource(pdf, res, 'Shading', 'Sh1', axial(pdf, made[made.length - 1]));
    }],
  ]) {
    assert.equal(overCap(await pdfOf((pdf, res) => attach(pdf, res, chain(pdf, MOST_NESTED))), big), 0, `${MOST_NESTED} functions, ${what}`);
    refusedAsUnreadable(await pdfOf((pdf, res) => attach(pdf, res, chain(pdf, MOST_NESTED + 1))), `${MOST_NESTED + 1} functions, ${what}`, big);
  }
});

test('build issue 139: a ring of functions is refused as one that cannot be read: a stitching function that names itself, alone or after another function, and two that name each other', async () => {
  const ring = (fns) => (pdf, res) => {
    const self = pdf.context.nextRef();
    pdf.context.assign(self, stitching(pdf, fns(pdf, self)));
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, self));
  };
  refusedAsUnreadable(await pdfOf(ring((pdf, self) => [self])), 'itself');
  refusedAsUnreadable(await pdfOf(ring((pdf, self) => [EXPONENTIAL, self])), 'another function and then itself');
  refusedAsUnreadable(await pdfOf(ring((pdf, self) => [pdf.context.register(stitching(pdf, [self]))])), 'two that name each other');
});

test('build issue 139: a ring of functions is refused at its first repeat, so it is refused as one that cannot be read within a budget of steps that a walk round it to MOST_NESTED deep would pass', async (t) => {
  const pdf = await pdfOf((pdf, res) => {
    const self = pdf.context.nextRef();
    pdf.context.assign(self, stitching(pdf, [self]));
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, self));
  });
  const shipped = cap.limits.stepsMost;
  t.after(() => {
    cap.limits.stepsMost = shipped;
  });
  // An entry for each level of MOST_NESTED. Each round of the ring reads
  // more than one entry, so a walk that went round it that deep would be
  // refused as too much work first.
  cap.limits.stepsMost = MOST_NESTED * cap.STEPS_AN_ENTRY;
  refusedAsUnreadable(pdf, 'a stitching function that names itself');
});

test('build issue 139: a chain of functions far longer than MOST_NESTED is refused as one that cannot be read before the walk goes down it, and not as an overflow of the stack', async () => {
  const pdf = await pdfOf((pdf, res) => {
    const made = chain(pdf, 100 * MOST_NESTED);
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, made[made.length - 1]));
  });
  refusedAsUnreadable(pdf, `${100 * MOST_NESTED} functions`);
});

test('build issue 139: a chain of MOST_NESTED colour spaces, each the base of the one before, is read and one of MOST_NESTED + 1 is refused as one that cannot be read, and so is an entry of /ColorSpace that names itself', async () => {
  const based = (pdf, length) => {
    let at = pdf.context.obj(['Pattern']);
    for (let i = 1; i < length; i++) at = pdf.context.register(pdf.context.obj(['Pattern', at]));
    return at;
  };
  // pdf.js keeps each base by its reference, so the cap is what the chain's
  // colour spaces count to the sum for the document.
  assert.equal(overCap(await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', based(pdf, MOST_NESTED))), { maxDecoded: MOST_NESTED * cap.BYTES_A_KEPT_SPACE }), 0);
  refusedAsUnreadable(await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', based(pdf, MOST_NESTED + 1))), 'one more');
  refusedAsUnreadable(await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', PDFName.of('CS0'))), 'a name that names itself');
});

// A Type 3 font of n entries under /CharProcs with the /Resources given.
const fontOf = (pdf, n, res, proc = () => glyph(pdf)) => type3(pdf, Object.fromEntries(Array.from({ length: n }, (_, i) => [`g${i}`, proc(i)])), res);

test("build issue 139: what a Type 3 font's /Resources hold counts once for each entry of its /CharProcs that is a stream, one stream under two names too, and once where no entry is a stream, but a function named by a reference counts once for the font", async () => {
  // Two parses of a function stream of half bytes count exactly the cap.
  const half = 2 ** 12;
  const twice = { maxDecoded: 2 * (BYTES_A_FUNCTION + half * EACH) };
  // The function is written in an array in the shading, so pdf.js keeps none
  // of it and parses it for each glyph procedure.
  const written = (size, procs) => (pdf, res) => setResource(pdf, res, 'Font', 'T3', type3(pdf, procs(pdf), pdf.context.obj({ Shading: { Sh0: axial(pdf, pdf.context.obj([fnOf(pdf, size)])) } })));
  const two = (pdf) => ({ a: glyph(pdf), b: glyph(pdf) });
  const shared = (pdf) => {
    const proc = glyph(pdf);
    return { a: proc, b: proc };
  };
  for (const [what, procs] of [['two glyph procedures', two], ['one glyph procedure under two names', shared]]) {
    assert.equal(overCap(await pdfOf(written(half, procs)), twice), 0, `${what}, at the cap`);
    assert.equal(overCap(await pdfOf(written(half + 1, procs)), twice), 1, `${what}, over the cap`);
  }
  // One glyph procedure, and an entry that is no stream beside it: once.
  assert.equal(overCap(await pdfOf(written(half + 1, (pdf) => ({ a: glyph(pdf), b: PDFNull }))), twice), 0, 'an entry that is no stream');
  // No entry that is a stream: once still, and not no times.
  await overOnlyPast((size) => (pdf, res) => setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: PDFNull }, pdf.context.obj({ ColorSpace: { CS0: ['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(size))] } }))), 0, 'a font with no glyph procedure that is a stream');
  // By a reference: once, for two glyph procedures and from two shadings.
  const named = (size) => (pdf, res) => {
    const fn = fnOf(pdf, size);
    setResource(pdf, res, 'Font', 'T3', type3(pdf, two(pdf), pdf.context.obj({ Shading: { Sh0: axial(pdf, fn), Sh1: axial(pdf, fn) } })));
  };
  await overOnlyPast(named, BYTES_A_FUNCTION, 'by a reference');
  // An Indexed lookup counts for each glyph procedure.
  const lookedUp = (size) => (pdf, res) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, 4, pdf.context.obj({ ColorSpace: { CS0: ['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(size))] } })));
  assert.equal(overCap(await pdfOf(lookedUp(QUARTER)), FOUR_QUARTERS), 0, 'a lookup and four glyph procedures, at the cap');
  assert.equal(overCap(await pdfOf(lookedUp(QUARTER + 1)), FOUR_QUARTERS), 1, 'a lookup and four glyph procedures, over the cap');
});

test("build issue 139: a Type 3 font that its own glyph procedure's /Resources name is walked once, so what the font's /Resources hold counts once for its one glyph procedure, and a font with no /Resources that is named so still counts the glyph procedure's dictionary once more for each of its glyph procedures", async () => {
  const looped = (size) => (pdf, res) => {
    const font = pdf.context.nextRef();
    const proc = stream(pdf, Buffer.alloc(0), { Resources: { Font: { T3: font } } });
    pdf.context.assign(font, pdf.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 10, 10], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: { a: proc }, Resources: { ColorSpace: { CS0: ['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(size))] } } }));
    setResource(pdf, res, 'Font', 'T3', font);
  };
  await overOnlyPast(looped, 0, 'a font named by its own glyph procedure');
  // A font with no /Resources of its own that its first glyph procedure's
  // /Resources name still adds its count to that dictionary: a lookup there
  // counts once for the glyph procedure whose /Resources it is and once for
  // each of the font's three glyph procedures.
  const lent = (size, glyphs) => (pdf, res) => {
    const font = pdf.context.nextRef();
    const first = stream(pdf, Buffer.alloc(0), { Resources: { Font: { T3: font }, ColorSpace: { CS0: ['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(size))] } } });
    const procs = Object.fromEntries(Array.from({ length: glyphs }, (_, i) => [`g${i}`, i ? glyph(pdf) : first]));
    pdf.context.assign(font, pdf.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 10, 10], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: procs }));
    setResource(pdf, res, 'Font', 'T3', font);
  };
  assert.equal(overCap(await pdfOf(lent(QUARTER, 3)), FOUR_QUARTERS), 0, 'a font with no /Resources, at the cap');
  assert.equal(overCap(await pdfOf(lent(QUARTER + 1, 3)), FOUR_QUARTERS), 1, 'a font with no /Resources, over the cap');
  assert.equal(overCap(await pdfOf(lent(QUARTER + 1, 2)), FOUR_QUARTERS), 0, 'a font with no /Resources, one glyph procedure fewer');
});

// What may stand where the walk reads a value and is none of what it reads
// there.
const ODD = [
  ['a null', () => PDFNull],
  ['a reference to a null', (pdf) => pdf.context.register(PDFNull)],
  ['a reference to nothing', () => PDFRef.of(9999)],
  ['a name', () => PDFName.of('Odd')],
  ['a number', (pdf) => pdf.context.obj(7)],
  ['an empty dictionary', (pdf) => pdf.context.obj({})],
  ['an empty array', (pdf) => pdf.context.obj([])],
];
// Each value the walk reads for build issue 139, and how the odd thing is put there.
const READ = [
  ['the /ColorSpace of a /Resources', (pdf, res, odd) => res.set(PDFName.of('ColorSpace'), odd)],
  ['an entry of /ColorSpace', (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', odd)],
  ["a colour space's kind", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj([odd, 'DeviceGray']))],
  ["an ICCBased colour space's profile", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['ICCBased', odd]))],
  ["an ICC profile's /Alternate", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['ICCBased', stream(pdf, Buffer.alloc(0), { N: 1, Alternate: odd })]))],
  ["an Indexed colour space's base", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Indexed', odd, 255, PDFNull]))],
  ["an Indexed colour space's lookup", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Indexed', 'DeviceGray', 255, odd]))],
  ["a Pattern colour space's base", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Pattern', odd]))],
  ["a Separation's alternate", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, EXPONENTIAL, odd))],
  ["a Separation's tint transform", (pdf, res, odd) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, odd))],
  ['an entry of /Shading', (pdf, res, odd) => setResource(pdf, res, 'Shading', 'Sh0', odd)],
  ["a pattern's /Shading", (pdf, res, odd) => setResource(pdf, res, 'Pattern', 'P0', pdf.context.obj({ PatternType: 2, Shading: odd }))],
  ["a shading's /Function", (pdf, res, odd) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, odd))],
  ["a shading's /ColorSpace", (pdf, res, odd) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, EXPONENTIAL, { ColorSpace: odd }))],
  ["a function's /Functions", (pdf, res, odd) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.obj({ FunctionType: 3, Domain: [0, 1], Functions: odd })))],
  ['an element of /Functions', (pdf, res, odd) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, stitching(pdf, [odd])))],
  ['an element of an array of functions', (pdf, res, odd) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.obj([odd])))],
  ["a form's /Group", (pdf, res, odd) => setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Group: odd }))],
  ["the /CS of a form's /Group", (pdf, res, odd) => setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Group: { S: 'Transparency', CS: odd } }))],
  ["an image's /ColorSpace", (pdf, res, odd) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { ColorSpace: odd }))],
  ["an image's /SMask", (pdf, res, odd) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { ColorSpace: 'DeviceGray', SMask: odd }))],
  ["a graphics state's /TR", (pdf, res, odd) => setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ Type: 'ExtGState', TR: odd }))],
  ["a soft mask's /TR", (pdf, res, odd) => setResource(pdf, res, 'ExtGState', 'GS0', mask(pdf, { TR: odd }))],
];

test('build issue 139: what stands where the walk reads a colour space, a profile, a lookup, a function, a group or a mask image, and is none of what it reads there, stops no read and puts no page over the cap: a null, a reference to a null or to nothing, a name, a number, an empty dictionary and an empty array, in each place', async () => {
  for (const [where, put] of READ) {
    for (const [what, odd] of ODD) {
      assert.equal(overCap(await pdfOf((pdf, res) => put(pdf, res, odd(pdf))), SMALL), 0, `${what} as ${where}`);
    }
  }
});

test("build issue 139: a Type 3 font with no /Resources of its own has its glyph procedures parsed with the dictionary that names it, so what that dictionary holds counts once for itself and once more for each glyph procedure of the font, under /Font or by a graphics state's /Font", async () => {
  // A lookup of a quarter of the cap: once for the page and three times for
  // the font's three glyph procedures.
  const borrowed = (size, glyphs, name) => (pdf, res) => {
    setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(size))]));
    name(pdf, res, fontOf(pdf, glyphs, null));
  };
  for (const [what, name] of [
    ['under /Font', (pdf, res, font) => setResource(pdf, res, 'Font', 'T3', font)],
    ["by a graphics state's /Font", (pdf, res, font) => setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ Font: [font, 12] }))],
    ['under /Font twice', (pdf, res, font) => ['T3', 'T4'].forEach((key) => setResource(pdf, res, 'Font', key, font))],
  ]) {
    assert.equal(overCap(await pdfOf(borrowed(QUARTER, 3, name)), FOUR_QUARTERS), 0, `${what}, at the cap`);
    assert.equal(overCap(await pdfOf(borrowed(QUARTER + 1, 3, name)), FOUR_QUARTERS), 1, `${what}, over the cap`);
    assert.equal(overCap(await pdfOf(borrowed(QUARTER + 1, 2, name)), FOUR_QUARTERS), 0, `${what}, one glyph procedure fewer`);
  }
  // A font with a /Resources of its own leaves the page's dictionary counted once.
  assert.equal(overCap(await pdfOf((pdf, res) => {
    setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Indexed', 'DeviceGray', 255, stream(pdf, Buffer.alloc(4 * QUARTER))]));
    setResource(pdf, res, 'Font', 'T3', fontOf(pdf, 3, pdf.context.obj({})));
  }), FOUR_QUARTERS), 0, 'a font with its own /Resources');
});

// The least budget of steps at which the page cap reads the document, found
// by halving, with the budget put back after.
function leastSteps(t, pdf, options = {}) {
  const shipped = cap.limits.stepsMost;
  t.after(() => {
    cap.limits.stepsMost = shipped;
  });
  const reads = (most) => {
    cap.limits.stepsMost = most;
    try {
      overCap(pdf, options);
      return true;
    } catch (error) {
      if (error.code !== 'TOO_MUCH_WORK') throw error;
      return false;
    }
  };
  let low = 0;
  let high = shipped;
  assert.ok(reads(high));
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (reads(mid)) high = mid;
    else low = mid;
  }
  cap.limits.stepsMost = shipped;
  return high;
}

test("build issue 139: each sample of a table is charged STEPS_A_TABLE_SAMPLE steps and each parse of a function STEPS_A_FUNCTION, both whole numbers above nought", async (t) => {
  for (const name of ['STEPS_A_FUNCTION', 'STEPS_A_TABLE_SAMPLE']) assert.ok(Number.isInteger(cap[name]) && cap[name] > 0, `${name} is ${cap[name]}`);
  const tabled = (samples) => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, sampledOf(pdf, [samples]))));
  assert.equal(leastSteps(t, await tabled(150)) - leastSteps(t, await tabled(50)), 100 * cap.STEPS_A_TABLE_SAMPLE);
  // A second name for a function of no stream under a stitching function is
  // one more element read and one more parse. The stitching function is a
  // tint transform, which pdf.js evaluates nowhere at its parse.
  const stitched = (names) => pdfOf((pdf, res) => {
    const fn = pdf.context.register(pdf.context.obj(EXPONENTIAL));
    setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, stitching(pdf, names.map(() => fn))));
  });
  assert.equal(leastSteps(t, await stitched([1, 2])) - leastSteps(t, await stitched([1])), cap.STEPS_AN_ENTRY + cap.STEPS_A_FUNCTION);
});

test("build issue 139: each parse of a function stream or a lookup stream is charged the steps of the stream's count again, for each way, each glyph procedure and each page", async (t) => {
  // An empty stream with no filter is charged a stream floor and a key set
  // floor for its count.
  const counted = cap.STEPS_A_STREAM + cap.STEPS_A_KEY_SET;
  const stitched = (names, leaf) => pdfOf((pdf, res) => {
    const fn = leaf(pdf);
    setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, stitching(pdf, names.map(() => fn))));
  });
  const stream0 = (pdf) => fnOf(pdf, 0);
  assert.equal(leastSteps(t, await stitched([1, 2], stream0)) - leastSteps(t, await stitched([1], stream0)), cap.STEPS_AN_ENTRY + cap.STEPS_A_FUNCTION + counted, 'a second way');
  // A second glyph procedure of a font adds its own entries, which the same
  // font with a lookup written as a string shows, and one more parse.
  const glyphs = (n, lookup) => pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, n, pdf.context.obj({ ColorSpace: { CS0: ['Indexed', 'DeviceGray', 255, lookup(pdf)] } }))));
  const aStream = (pdf) => stream(pdf, Buffer.alloc(0));
  const aString = (pdf) => pdf.context.obj('x');
  const second = async (lookup) => leastSteps(t, await glyphs(2, lookup)) - leastSteps(t, await glyphs(1, lookup));
  assert.equal((await second(aStream)) - (await second(aString)), counted, 'a second glyph procedure');
  // A second page with the same /Resources.
  const pages = (n, lookup) => {
    let shared;
    const attach = (pdf, res, page) => {
      shared ||= pdf.context.register(pdf.context.obj({ ColorSpace: { CS0: ['Indexed', 'DeviceGray', 255, lookup(pdf)] } }));
      page.node.set(PDFName.of('Resources'), shared);
    };
    return pdfOf(...Array.from({ length: n }, () => attach));
  };
  const later = async (lookup) => leastSteps(t, await pages(2, lookup)) - leastSteps(t, await pages(1, lookup));
  assert.equal((await later(aStream)) - (await later(aString)), counted, 'a second page');
});

// The costs of a parse that the floor, the stream and the table do not
// price (build issue 139): a function's arrays of numbers, a PostScript function's
// instance and code, an Indexed colour space's palette and a shading's
// samples or grid.

// Each key under which pdf.js reads an array of numbers of a function.
const NUMBER_KEYS = ['Domain', 'Range', 'Size', 'C0', 'C1', 'Bounds', 'Encode', 'Decode'];
const zeros = (n) => Array.from({ length: n }, () => 0);
// A function that is a dictionary with the entries dict(pdf) gives, as the
// tint transform of a Separation under /ColorSpace, which pdf.js parses
// once and evaluates nowhere at its parse.
const tintedBy = (dict) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, pdf.context.obj({ FunctionType: 2, N: 1, ...dict(pdf) })));

test('build issue 139: each element of an array of numbers under /Domain, /Range, /Size, /C0, /C1, /Bounds, /Encode or /Decode of a function counts BYTES_AN_ELEMENT beside the floor, the array written there, by a reference and with its elements by a reference, and counts again for each parse of the function', async () => {
  for (const key of NUMBER_KEYS) {
    for (const [what, value] of [
      ['written there', () => zeros(1000)],
      ['by a reference', (pdf) => pdf.context.register(pdf.context.obj(zeros(1000)))],
      ['with its elements by a reference', (pdf) => {
        const zero = pdf.context.register(pdf.context.obj(0));
        return zeros(1000).map(() => zero);
      }],
    ]) {
      countsExactly(await pdfOf(tintedBy((pdf) => ({ [key]: value(pdf) }))), BYTES_A_FUNCTION + 1000 * BYTES_AN_ELEMENT, `/${key} ${what}`);
    }
  }
  // A stitching function that names one function twice parses it twice.
  const twice = await pdfOf((pdf, res) => {
    const fn = pdf.context.register(pdf.context.obj({ FunctionType: 2, N: 1, C0: zeros(100) }));
    setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, stitching(pdf, [fn, fn])));
  });
  countsExactly(twice, 3 * BYTES_A_FUNCTION + 2 * 100 * BYTES_AN_ELEMENT, 'two parses');
});

test('build issue 139: a key of a function that names no array counts nothing, missing, a null, a reference to a null, a number, a name or an empty array, and an element of an array there that is no number is refused as one that cannot be read, under each of the eight keys', async () => {
  for (const key of NUMBER_KEYS) {
    for (const [what, value] of [
      ['a null', () => PDFNull],
      ['a reference to a null', (pdf) => pdf.context.register(PDFNull)],
      ['a number', (pdf) => pdf.context.obj(7)],
      ['a name', () => PDFName.of('Odd')],
      ['an empty array', (pdf) => pdf.context.obj([])],
    ]) {
      countsExactly(await pdfOf(tintedBy((pdf) => ({ [key]: value(pdf) }))), BYTES_A_FUNCTION, `/${key} that is ${what}`);
    }
    for (const [what, element] of [
      ['a name', () => PDFName.of('Big')],
      ['a null', () => PDFNull],
      ['a reference to a null', (pdf) => pdf.context.register(PDFNull)],
      ['a reference to nothing', () => PDFRef.of(9999)],
      ['a string', () => PDFString.of('9')],
    ]) {
      refusedAsUnreadable(await pdfOf(tintedBy((pdf) => ({ [key]: [0, element(pdf)] }))), `an element of /${key} that is ${what}`);
    }
  }
  countsExactly(await pdfOf(tintedBy(() => ({}))), BYTES_A_FUNCTION, 'none of the keys');
});

test('build issue 139: a numeral in an array of numbers of a function that pdf.js and pdf-lib read as two numbers is refused as one that cannot be read, under each of the eight keys, written in the array or by a reference there, and the same array with a numeral both read alike is read', async () => {
  const tinted = (key, numeral) => handMade('<< /ColorSpace << /CS0 [/Separation /Spot /DeviceGray 4 0 R] >> >>', [`<< /FunctionType 2 /N 1 /${key} [${numeral}] >>`]);
  // The numeral as object 5, which the array names.
  const named = (key, numeral) => handMade('<< /ColorSpace << /CS0 [/Separation /Spot /DeviceGray 4 0 R] >> >>', [`<< /FunctionType 2 /N 1 /${key} [5 0 R] >>`, numeral]);
  const two = `1.${'0'.repeat(400)}`;
  for (const key of NUMBER_KEYS) {
    assert.equal(overCap(await tinted(key, '2'), SMALL), 0, `/${key} read alike`);
    refusedAsUnreadable(await tinted(key, two), `/${key} read two ways`);
    assert.equal(overCap(await named(key, '2'), SMALL), 0, `/${key} by a reference, read alike`);
    refusedAsUnreadable(await named(key, two), `/${key} by a reference, read two ways`);
  }
});

test('build issue 139: each element of an array of numbers of a function is charged as an entry when it is read and STEPS_AN_ELEMENT for each parse of the function, a whole number above nought', async (t) => {
  assert.ok(Number.isInteger(cap.STEPS_AN_ELEMENT) && cap.STEPS_AN_ELEMENT > 0);
  const tinted = (n, names) => pdfOf((pdf, res) => {
    const fn = pdf.context.register(pdf.context.obj({ FunctionType: 2, N: 1, C0: zeros(n) }));
    setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, stitching(pdf, names.map(() => fn))));
  });
  assert.equal(leastSteps(t, await tinted(150, [1])) - leastSteps(t, await tinted(50, [1])), 100 * (cap.STEPS_AN_ENTRY + cap.STEPS_AN_ELEMENT), 'one parse');
  // A second parse reads no element again and is charged for each again.
  assert.equal(leastSteps(t, await tinted(150, [1, 2])) - leastSteps(t, await tinted(50, [1, 2])), 100 * (cap.STEPS_AN_ENTRY + 2 * cap.STEPS_AN_ELEMENT), 'two parses');
});

// A PostScript function, a stream of the code given with no filter.
const postScript = (pdf, code = '', dict = {}) => stream(pdf, Buffer.from(code, 'latin1'), { FunctionType: 4, ...dict });
// What one parse of a PostScript function of no code counts.
const A_PROGRAM = BYTES_A_FUNCTION + BYTES_A_PROGRAM;

test('build issue 139: each parse of a PostScript function counts BYTES_A_PROGRAM beside its floor, its /FunctionType the number 4 written there or by a reference, and a function whose /FunctionType is another number, missing, a null, a reference to a null or to nothing, a name or a string counts none', async () => {
  const tinted = (dict) => (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, stream(pdf, Buffer.alloc(0), dict(pdf))));
  countsExactly(await pdfOf(tinted(() => ({ FunctionType: 4 }))), A_PROGRAM, 'written there');
  countsExactly(await pdfOf(tinted((pdf) => ({ FunctionType: pdf.context.register(pdf.context.obj(4)) }))), A_PROGRAM, 'by a reference');
  for (const [what, dict] of [
    ['the number 0', () => ({ FunctionType: 0 })],
    ['the number 5', () => ({ FunctionType: 5 })],
    ['missing', () => ({})],
    ['a null', () => ({ FunctionType: PDFNull })],
    ['a reference to a null', (pdf) => ({ FunctionType: pdf.context.register(PDFNull) })],
    ['a reference to nothing', () => ({ FunctionType: PDFRef.of(9999) })],
    ['a name', () => ({ FunctionType: PDFName.of('4') })],
    ['a string', () => ({ FunctionType: PDFString.of('4') })],
  ]) {
    countsExactly(await pdfOf(tinted(dict)), BYTES_A_FUNCTION, `a /FunctionType that is ${what}`);
  }
  // Each parse counts one: an array of functions that names one 15 times.
  const many = await pdfOf((pdf, res) => {
    const fn = postScript(pdf);
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.obj(Array.from({ length: 15 }, () => fn))));
  });
  countsExactly(many, 15 * A_PROGRAM, '15 parses');
});

test('build issue 139: a /FunctionType that pdf.js and pdf-lib read as two numbers is refused as one that cannot be read, written there or by a reference, and the same function with a numeral both read as 4 counts a program', async () => {
  const tinted = (numeral, object) => handMade('<< /ColorSpace << /CS0 [/Separation /Spot /DeviceGray 4 0 R] >> >>', [`<< /FunctionType ${numeral} /Length 0 >>\nstream\n\nendstream`, ...(object ? [object] : [])]);
  countsExactly(await tinted('4.0'), A_PROGRAM, 'read alike');
  refusedAsUnreadable(await tinted(`4.${'0'.repeat(400)}`), 'read two ways');
  countsExactly(await tinted('5 0 R', '4.0'), A_PROGRAM, 'by a reference, read alike');
  refusedAsUnreadable(await tinted('5 0 R', `4.${'0'.repeat(400)}`), 'by a reference, read two ways');
});

test("build issue 139: each byte of a PostScript function's code counts BYTES_A_CODE_BYTE beside what its decode counts, and the same stream as a function of another type counts its decode alone", async () => {
  const tinted = (fn) => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, fn(pdf))));
  countsExactly(await tinted((pdf) => postScript(pdf, ' '.repeat(100))), A_PROGRAM + 100 * (EACH + BYTES_A_CODE_BYTE), '100 bytes of code');
  countsExactly(await tinted((pdf) => fnOf(pdf, 100)), BYTES_A_FUNCTION + 100 * EACH, '100 bytes of another function');
});

// A code and what one run of pdf.js's lexer, parser and compile makes of it
// for a function of one input, as ps-compile-count.test.js holds the port's
// counts against pdf.js's own: 10 instructions read, 8 pairs compared, 23
// nodes made, 37 bytes searched by its one comment's skip, 13 visits of the
// tree its one value reaches and, for a function of one output, 13 nodes
// that the compile to WebAssembly emits.
const COUNTED = '{ %a\n dup 0 gt{neg}if dup 0 gt{neg}if }';
const COUNTS = { read: 10, compared: 8, made: 23, searched: 37, visited: 13, emitted: 13 };
// The same bytes with a closing brace for the opening one, which pdf.js's
// parser throws on at its first token: no instruction, pair, node, search,
// visit or node emitted.
const NOT_COMPILED = `}${COUNTED.slice(1)}`;
// The steps one run over COUNTED is charged, for a function of no output,
// for which no node is emitted.
const COUNTED_STEPS = Math.ceil(COUNTS.read * cap.STEPS_AN_INSTRUCTION + COUNTS.compared * cap.STEPS_A_COMPARE + COUNTS.visited * cap.STEPS_A_VISIT + COUNTS.searched / cap.SEARCHED_BYTES_A_STEP);

test("build issue 139: each parse of a function's stream is charged STEPS_A_PARSED_BYTE for each byte beside the steps of its count, and each parse of a PostScript function STEPS_A_PROGRAM, for its code STEPS_A_CODE_BYTE a byte, and COMPILES_A_PARSE times the steps of one compile of its code: STEPS_AN_INSTRUCTION for each instruction read, STEPS_A_COMPARE for each pair compared, STEPS_A_VISIT for each visit of the tree and a step for each SEARCHED_BYTES_A_STEP bytes searched, rounded up. The count's own run is charged those steps once more, once for the function however often it is parsed. Each charge is a whole number above nought", async (t) => {
  for (const name of ['STEPS_A_PARSED_BYTE', 'STEPS_A_PROGRAM', 'STEPS_A_CODE_BYTE', 'STEPS_AN_INSTRUCTION', 'STEPS_A_COMPARE', 'STEPS_A_VISIT', 'STEPS_AN_EMITTED_NODE', 'BYTES_AN_EMITTED_NODE', 'SEARCHED_BYTES_A_STEP', 'COMPILES_A_PARSE']) assert.ok(Number.isInteger(cap[name]) && cap[name] > 0, `${name} is ${cap[name]}`);
  // What a second parse of the function leaf(pdf) gives is charged: a
  // stitching function that names it twice against one that names it once.
  const second = async (leaf) => {
    const stitched = (names) => pdfOf((pdf, res) => {
      const fn = leaf(pdf);
      setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, stitching(pdf, names.map(() => fn))));
    });
    return leastSteps(t, await stitched([1, 2])) - leastSteps(t, await stitched([1]));
  };
  const n = 1001;
  const empty = await second((pdf) => fnOf(pdf, 0));
  const plain = await second((pdf) => fnOf(pdf, n));
  assert.equal(plain - empty, n * cap.STEPS_A_PARSED_BYTE, 'the bytes of a stream with no filter');
  assert.equal((await second((pdf) => postScript(pdf))) - empty, cap.STEPS_A_PROGRAM, 'a program of no code');
  // The same bytes as PostScript code that pdf.js's parser throws on.
  assert.equal((await second((pdf) => postScript(pdf, ' '.repeat(n)))) - plain, cap.STEPS_A_PROGRAM + n * cap.STEPS_A_CODE_BYTE, 'a program of code that is not compiled');
  // Code that is compiled. The searched bytes are no whole number of steps,
  // so they show the rounding up.
  assert.ok(!Number.isInteger(COUNTS.searched / cap.SEARCHED_BYTES_A_STEP));
  const notCompiled = await second((pdf) => postScript(pdf, NOT_COMPILED, { Domain: [0, 1] }));
  assert.equal((await second((pdf) => postScript(pdf, COUNTED, { Domain: [0, 1] }))) - notCompiled, COMPILES_A_PARSE * COUNTED_STEPS, 'the compiles of a second parse');
  // One parse of each: the count's own run beside the compiles of a parse.
  const once = (code) => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, postScript(pdf, code, { Domain: [0, 1] }))));
  assert.equal(leastSteps(t, await once(COUNTED)) - leastSteps(t, await once(NOT_COMPILED)), (1 + COMPILES_A_PARSE) * COUNTED_STEPS, "the count's own run and the compiles of one parse");
});

// pdf.js asks a PostScript function for its code as a stream gives it
// (pdf.worker.mjs line 37999), which a dictionary cannot, so it compiles
// nothing there.
test('build issue 139: a function whose /FunctionType is 4 and that is a dictionary with no stream is read, and counts its floor, its instance and its elements and no compile, written there or by a reference', async () => {
  const dict = { FunctionType: 4, Domain: [0, 1], Range: [0, 1] };
  const tinted = (fn) => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, fn(pdf))));
  countsExactly(await tinted(() => dict), A_PROGRAM + 4 * BYTES_AN_ELEMENT, 'written there');
  countsExactly(await tinted((pdf) => pdf.context.register(pdf.context.obj(dict))), A_PROGRAM + 4 * BYTES_AN_ELEMENT, 'by a reference');
});

test('build issue 139: each node that one compile of a PostScript function\'s code makes counts BYTES_A_NODE, COMPILES_A_PARSE times for each parse, for a function of half as many inputs as its /Domain has elements, rounded down, the /Domain written there or by a reference, and of no input where it is missing, a null or a reference to a null', async () => {
  const tinted = (code, dict) => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, postScript(pdf, code, dict(pdf)))));
  const beside = (code, elements) => A_PROGRAM + code.length * (EACH + BYTES_A_CODE_BYTE) + elements * BYTES_AN_ELEMENT;
  countsExactly(await tinted(COUNTED, () => ({ Domain: [0, 1] })), beside(COUNTED, 2) + COMPILES_A_PARSE * COUNTS.made * BYTES_A_NODE, 'one input');
  countsExactly(await tinted(NOT_COMPILED, () => ({ Domain: [0, 1] })), beside(NOT_COMPILED, 2), 'code that is not compiled');
  // { pop pop } makes a program, a block and two operators, and a node for
  // each input: with two inputs both pops are read, and with none or one
  // the compile gives up.
  const POPS = '{ pop pop }';
  for (const [what, dict, elements, inputs] of [
    ['four elements', () => ({ Domain: [0, 1, 0, 1] }), 4, 2],
    ['four elements by a reference', (pdf) => ({ Domain: pdf.context.register(pdf.context.obj([0, 1, 0, 1])) }), 4, 2],
    ['five elements', () => ({ Domain: [0, 1, 0, 1, 0] }), 5, 2],
    ['three elements', () => ({ Domain: [0, 1, 0] }), 3, 1],
    ['one element', () => ({ Domain: [0] }), 1, 0],
    ['no /Domain', () => ({}), 0, 0],
    ['a /Domain that is a null', () => ({ Domain: PDFNull }), 0, 0],
    ['a /Domain that is a reference to a null', (pdf) => ({ Domain: pdf.context.register(PDFNull) }), 0, 0],
  ]) {
    countsExactly(await tinted(POPS, dict), beside(POPS, elements) + COMPILES_A_PARSE * (4 + inputs) * BYTES_A_NODE, what);
  }
  // The code is read a character for each byte, as pdf.js reads it: the
  // bytes C3 A9, one character in UTF-8, are two bytes that start no token,
  // each read as a number. A program, a block, two numbers, the input and
  // two constants.
  const TWO_BYTES = '{ Ã© }';
  countsExactly(await tinted(TWO_BYTES, () => ({ Domain: [0, 1] })), beside(TWO_BYTES, 2) + COMPILES_A_PARSE * 7 * BYTES_A_NODE, 'two bytes that are one character in UTF-8');
  // Each parse counts them: an array of functions that names one 15 times.
  const many = await pdfOf((pdf, res) => {
    const fn = postScript(pdf, COUNTED, { Domain: [0, 1] });
    setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, pdf.context.obj(Array.from({ length: 15 }, () => fn))));
  });
  countsExactly(many, 15 * (beside(COUNTED, 2) + COMPILES_A_PARSE * COUNTS.made * BYTES_A_NODE), '15 parses');
});

test("build issue 139: each node that pdf.js's compile to WebAssembly emits for a PostScript function counts BYTES_AN_EMITTED_NODE and is charged STEPS_AN_EMITTED_NODE, COMPILES_A_PARSE times for each parse and its steps once more for the count's own run, for a function of half as many outputs as its /Range has elements, rounded down, the /Range written there or by a reference. None is emitted where the function has no /Range, or a /Range of more outputs than its code leaves values, or code that is not compiled", async (t) => {
  const tinted = (code, dict) => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, postScript(pdf, code, dict(pdf)))));
  const beside = (code, elements, made) => A_PROGRAM + code.length * (EACH + BYTES_A_CODE_BYTE) + elements * BYTES_AN_ELEMENT + COMPILES_A_PARSE * made * BYTES_A_NODE;
  for (const [what, dict, elements, emitted] of [
    ['one output', () => ({ Domain: [0, 1], Range: [0, 1] }), 4, COUNTS.emitted],
    ['one output, the /Range by a reference', (pdf) => ({ Domain: [0, 1], Range: pdf.context.register(pdf.context.obj([0, 1])) }), 4, COUNTS.emitted],
    ['a /Range of three elements', () => ({ Domain: [0, 1], Range: [0, 1, 0] }), 5, COUNTS.emitted],
    ['a /Range of one element', () => ({ Domain: [0, 1], Range: [0] }), 3, 0],
    ['two outputs, where the code leaves one value', () => ({ Domain: [0, 1], Range: [0, 1, 0, 1] }), 6, 0],
    ['no /Range', () => ({ Domain: [0, 1] }), 2, 0],
    ['a /Range that is a null', () => ({ Domain: [0, 1], Range: PDFNull }), 2, 0],
    ['a /Range that is a reference to a null', (pdf) => ({ Domain: [0, 1], Range: pdf.context.register(PDFNull) }), 2, 0],
  ]) {
    countsExactly(await tinted(COUNTED, dict), beside(COUNTED, elements, COUNTS.made) + COMPILES_A_PARSE * emitted * cap.BYTES_AN_EMITTED_NODE, what);
  }
  countsExactly(await tinted(NOT_COMPILED, () => ({ Domain: [0, 1], Range: [0, 1] })), beside(NOT_COMPILED, 4, 0), 'code that is not compiled');
  // { dup dup } makes a program, a block, two operators and the input, and
  // leaves the input three times: pdf.js compiles the first values of the
  // stack, as many as the function has outputs, each one node.
  const DUPS = '{ dup dup }';
  for (const outputs of [1, 2, 3]) {
    countsExactly(await tinted(DUPS, () => ({ Domain: [0, 1], Range: Array.from({ length: outputs }, () => [0, 1]).flat() })), beside(DUPS, 2 + 2 * outputs, 5) + COMPILES_A_PARSE * outputs * cap.BYTES_AN_EMITTED_NODE, `${outputs} outputs of three values`);
  }
  countsExactly(await tinted(DUPS, () => ({ Domain: [0, 1], Range: [0, 1, 0, 1, 0, 1, 0, 1] })), beside(DUPS, 10, 5), 'four outputs of three values');
  // The steps: the count's own run and the compiles of one parse, against
  // the same function with code that is not compiled.
  const dict = () => ({ Domain: [0, 1], Range: [0, 1] });
  assert.equal(leastSteps(t, await tinted(COUNTED, dict)) - leastSteps(t, await tinted(NOT_COMPILED, dict)), (1 + COMPILES_A_PARSE) * (COUNTED_STEPS + COUNTS.emitted * cap.STEPS_AN_EMITTED_NODE));
});

// The words of the refusal of a file that takes more work than the budget
// of steps.
const TOO_MUCH_WORK = { name: 'Refusal', code: 'too-large', message: `x.pdf takes more work to read than the ${count(cap.limits.stepsMost)} steps Court Bundler does for one file. Court Bundler stopped rather than read it.` };

// A one-page PDF whose text can set a Type 3 font, the code given the tint
// transform of a Separation that the font's /Resources names, as the app's
// path reaches a function.
const fontTinted = (code, dict = { Domain: [0, 1], Range: [0, 1] }) => pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: glyph(pdf) }, pdf.context.obj({ ColorSpace: { CS0: separation(pdf, postScript(pdf, code, dict)) } }))));

test("build issue 139: cb-139a2's PostScript function of 256 KiB of ifs four deep puts its page over the cap at the limits as shipped, by the nodes its compile makes, and under a cap that no node passes it takes too much work, by the pairs its compile compares. The same code of 64 KiB is read", asShipped(async () => {
  const unit = `${'dup 0 gt{'.repeat(4)}neg${'}if'.repeat(4)} `;
  const nested = (bytes) => `{ ${unit.repeat(Math.floor(bytes / unit.length))}}`;
  const whole = await fontTinted(nested(2 ** 18));
  assert.equal(overCap(whole), 1);
  assert.throws(() => refuseOverCap(whole, 'x.pdf'), TOO_LARGE);
  // What the code counts by the byte is a small part of the cap.
  assert.ok(2 ** 18 * (EACH + BYTES_A_CODE_BYTE) < cap.limits.maxDecoded / 10);
  assert.throws(() => overCap(whole, { maxDecoded: 2 ** 40 }), { code: 'TOO_MUCH_WORK' });
  // What the code is charged by the byte is a small part of the budget.
  assert.ok(2 ** 18 * (cap.STEPS_A_PARSED_BYTE + cap.STEPS_A_CODE_BYTE) < cap.limits.stepsMost / 10);
  assert.equal(overCap(await fontTinted(nested(2 ** 16))), 0);
}));

// The refusal of a file as too large, for too much work or for a page over
// its cap.
const TOO_LARGE = { name: 'Refusal', code: 'too-large' };

test('build issue 139: the three shapes of PostScript code whose compile by pdf.js doubles with each operator are refused at the limits as shipped, each in a file of under 2,000 bytes whose code is under 1,200: two equal trees of 28 nodes and of 60 under an ifelse and two of 28 taken from each other, as too much work, and 20, 22 and 60 ifs that each leave the stack longer, as too large. The same shapes of 12 nodes and of 8 ifs are read', asShipped(async () => {
  for (const [what, code, refusal] of [
    ['two equal trees of 28 under an ifelse', twinIfelse(28), TOO_MUCH_WORK],
    ['two equal trees of 60 under an ifelse', twinIfelse(60), TOO_MUCH_WORK],
    ['two equal trees of 28 taken from each other', twinSub(28), TOO_MUCH_WORK],
    ['20 ifs that each leave the stack longer', growIf(20), TOO_LARGE],
    ['22 ifs that each leave the stack longer', growIf(22), TOO_LARGE],
    ['60 ifs that each leave the stack longer', growIf(60), TOO_LARGE],
  ]) {
    assert.ok(code.length < 1200, what);
    const pdf = await fontTinted(code);
    assert.ok((await pdf.save()).length < 2000, what);
    assert.throws(() => refuseOverCap(pdf, 'x.pdf'), refusal, what);
  }
  for (const [what, code] of [['two equal trees of 12 under an ifelse', twinIfelse(12)], ['two equal trees of 12 taken from each other', twinSub(12)], ['8 ifs that each leave the stack longer', growIf(8)]]) assert.equal(overCap(await fontTinted(code)), 0, what);
}));

test("build issue 139: the two shapes of PostScript code whose compile to WebAssembly by pdf.js emits far more nodes than its tree holds are refused as too large at the limits as shipped, by the nodes emitted: 20 booleans that each name the one before twice, in under 600 bytes of code, and 25 ifs that each roll 97 values under a condition on a chain of 1,000 operators. Under a cap that no node passes each takes too much work. The same shapes of 12 booleans, and of 3 ifs under a chain of 20, are read, and 13 booleans are refused as too large", asShipped(async () => {
  const rolledDict = { Domain: [0, 1], Range: Array.from({ length: ROLLED + 1 }, () => [0, 1]).flat() };
  for (const [what, code, dict] of [
    ['20 booleans that each name the one before twice', twiceNamed(20), undefined],
    ['13 booleans that each name the one before twice', twiceNamed(13), undefined],
    ['25 ifs under a chain of 1,000 operators', rolledUnder(1000, 25), rolledDict],
  ]) {
    const pdf = await fontTinted(code, dict);
    assert.equal(overCap(pdf), 1, what);
    assert.throws(() => refuseOverCap(pdf, 'x.pdf'), TOO_LARGE, what);
    if (!what.startsWith('13')) assert.throws(() => overCap(pdf, { maxDecoded: 2 ** 50 }), { code: 'TOO_MUCH_WORK' }, what);
  }
  assert.ok(twiceNamed(20).length < 600);
  // The nodes the tree of the 20 booleans holds are a small part of the cap.
  assert.equal(overCap(await fontTinted(twiceNamed(20), { Domain: [0, 1] })), 0, '20 booleans of a function of no output, for which pdf.js compiles none');
  assert.equal(overCap(await fontTinted(twiceNamed(12))), 0, '12 booleans');
  assert.equal(overCap(await fontTinted(rolledUnder(20, 3), rolledDict)), 0, '3 ifs under a chain of 20');
}));

test("build issue 139: one PostScript function of 10 booleans that each name the one before twice, which pdf.js compiles again for each page whose font names it, takes too much work at the limits as shipped where the fonts of 400 pages name it, by the nodes its compile emits, and is read where those of 40 pages do", asShipped(async () => {
  // pages pages, each with a Type 3 font of its own whose /Resources name
  // the one function as the tint transform of a Separation.
  const named = (pages) => {
    let fn;
    const attach = (pdf, res) => {
      fn = fn || postScript(pdf, twiceNamed(10), { Domain: [0, 1], Range: [0, 1] });
      setResource(pdf, res, 'Font', 'T3', type3(pdf, { a: glyph(pdf) }, pdf.context.obj({ ColorSpace: { CS0: separation(pdf, fn) } })));
    };
    return pdfOf(...Array.from({ length: pages }, () => attach));
  };
  const onMany = await named(400);
  assert.throws(() => refuseOverCap(onMany, 'x.pdf'), TOO_MUCH_WORK);
  assert.equal(overCap(await named(40)), 0);
}));

test('build issue 139: tint transforms of the shapes spot colours use are read at the limits as shipped, each for less than a hundredth of a hundredth of the budget of steps beside what a PostScript function of its length with no code to compile takes', asShipped(async (t) => {
  for (const [what, inputs, code] of TINT_TRANSFORMS) {
    const dict = { Domain: Array.from({ length: inputs }, () => [0, 1]).flat(), Range: [0, 1, 0, 1, 0, 1, 0, 1] };
    const pdf = await fontTinted(code, dict);
    assert.equal(overCap(pdf), 0, what);
    refuseOverCap(pdf, 'x.pdf');
    const compiled = leastSteps(t, pdf) - leastSteps(t, await fontTinted(`}${code.slice(1)}`, dict));
    assert.ok(compiled > 0 && compiled < cap.limits.stepsMost / 10000, `${what}: ${compiled} steps`);
  }
}));

test("build issue 139: a PostScript function with a number that pdf.js's lexer never moves on from, a sign or a point with no digit after it or a number that is not finite, is refused as too much work at the limits as shipped, where the same sign before the code's opening brace or after its closing brace, on which pdf.js's parser ends, is read", asShipped(async () => {
  for (const code of ['{ + }', '{ - }', '{ . }', '{ 1e999 }', '{ 1 exch sub +}', '{ dup 0 gt { - } if }']) {
    const pdf = await fontTinted(code);
    assert.throws(() => refuseOverCap(pdf, 'x.pdf'), TOO_MUCH_WORK, code);
  }
  for (const code of ['+ { 1 exch sub }', '{ 1 exch sub } +', '{ 1 exch sub } 1e999', '{ +1 exch sub -.5 add 1e99 mul }']) assert.equal(overCap(await fontTinted(code)), 0, code);
}));

test("build issue 139: PostScript code of comments that each end at a line feed, with no carriage return in the code, is refused as too much work at the limits as shipped by the bytes pdf.js's comment skip searches alone, where its bytes are charged under a fifth of the budget. A sixteenth as many of the same comments are read, and so are as many comments that each end at a carriage return and a line feed, where each search ends at once", asShipped(async () => {
  const comments = 2 ** 19;
  // Each comment's search for a carriage return goes to the end of the code.
  const searched = comments ** 2;
  assert.ok((1 + COMPILES_A_PARSE) * (searched / cap.SEARCHED_BYTES_A_STEP) > cap.limits.stepsMost, 'the searches alone pass the budget');
  const code = `{ ${'%\n'.repeat(comments)}}`;
  assert.ok(code.length * (cap.STEPS_A_PARSED_BYTE + cap.STEPS_A_CODE_BYTE) < cap.limits.stepsMost / 5);
  const pdf = await fontTinted(code);
  assert.throws(() => refuseOverCap(pdf, 'x.pdf'), TOO_MUCH_WORK);
  // The bytes searched grow with the square of the comments.
  assert.equal(overCap(await fontTinted(`{ ${'%\n'.repeat(comments / 16)}}`)), 0, 'a sixteenth as many comments');
  // pdf.js searches forward from each comment for both line ends, so with
  // both next to each comment no search goes on to the end of the code.
  assert.equal(overCap(await fontTinted(`{ ${'%\r\n'.repeat(comments)}}`)), 0, 'both line ends after each comment');
}));

test('build issue 139: a PostScript function whose blocks nest MOST_NESTED deep is read, and one more deep is refused as one that cannot be read, by the braces of its code and by ifs that each leave the stack longer', async () => {
  assert.equal(overCap(await fontTinted(braces(MOST_NESTED))), 0);
  refusedAsUnreadable(await fontTinted(braces(MOST_NESTED + 1)), 'braces one deeper', {});
  assert.equal(overCap(await fontTinted(grown(MOST_NESTED - 1))), 0);
  refusedAsUnreadable(await fontTinted(grown(MOST_NESTED)), 'ifs one deeper', {});
});

// A one-page PDF written by hand whose one colour space is a Separation
// over the function given as a dictionary's entries and its stream's data.
const tintedByHand = (entries, data) => handMade('<< /ColorSpace << /CS0 [/Separation /Spot /DeviceGray 4 0 R] >> >>', [`<< /FunctionType 4 /Domain [0 1] /Range [0 1] ${entries} /Length ${data.length} >>\nstream\n${data.toString('latin1')}\nendstream`]);
const hex = (text) => Buffer.from(`${Buffer.from(text, 'latin1').toString('hex')}>`, 'latin1');
// The text as LZW codes of 9 bits each, a clear code first, each byte a
// code of its own, and the end code last.
function lzw(text) {
  const codes = [256, ...Buffer.from(text, 'latin1'), 257];
  const bits = codes.map((code) => code.toString(2).padStart(9, '0')).join('');
  return Buffer.from(bits.padEnd(Math.ceil(bits.length / 8) * 8, '0').match(/.{8}/g).map((byte) => parseInt(byte, 2)));
}
// Code pdf.js's lexer never moves on from, and code it compiles at once.
const ENDLESS = '{ + }';
const PLAIN = '{ 1 exch sub }';

test("build issue 139: a PostScript function's code is counted as pdf.js reads the stream: through each layer of its filters, a predictor undone, under /F before /Filter, and as it is under a filter that pdf.js passes over", async () => {
  const refused = async (what, entries, data) => {
    const pdf = await tintedByHand(entries, data);
    assert.throws(() => refuseOverCap(pdf, 'x.pdf'), TOO_MUCH_WORK, what);
  };
  const read = async (what, entries, data) => assert.equal(overCap(await tintedByHand(entries, data)), 0, what);
  await refused('no filter', '', Buffer.from(ENDLESS));
  await read('no filter, plain code', '', Buffer.from(PLAIN));
  await refused('an empty array of filters', '/Filter []', Buffer.from(ENDLESS));
  await refused('a /Filter that is a null', '/Filter null', Buffer.from(ENDLESS));
  await refused('Flate', '/Filter /FlateDecode', zlib.deflateSync(Buffer.from(ENDLESS)));
  // The deflated bytes read as code are no code at all.
  await read('Flate over plain code', '/Filter /FlateDecode', zlib.deflateSync(Buffer.from(PLAIN)));
  await refused('ASCIIHex over Flate', '/Filter [/ASCIIHexDecode /FlateDecode]', hex(zlib.deflateSync(Buffer.from(ENDLESS)).toString('latin1')));
  await refused('Flate over ASCIIHex', '/Filter [/FlateDecode /ASCIIHexDecode]', zlib.deflateSync(hex(ENDLESS)));
  await refused('Brotli', '/Filter /BrotliDecode', zlib.brotliCompressSync(Buffer.from(ENDLESS)));
  await refused('LZW', '/Filter /LZWDecode', lzw(ENDLESS));
  // A PNG predictor of one column: each row is a byte of no filter and a
  // byte of the code.
  const rows = (text) => Buffer.from([...Buffer.from(text, 'latin1')].flatMap((b) => [0, b]));
  await refused('a predictor', '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 1 >>', zlib.deflateSync(rows(ENDLESS)));
  await read('a predictor, plain code', '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 1 >>', zlib.deflateSync(rows(PLAIN)));
  // pdf.js passes the data on under /Crypt and under a name it does not know.
  await refused('/Crypt', '/Filter /Crypt', Buffer.from(ENDLESS));
  await refused('a name pdf.js does not know after ASCIIHex', '/Filter [/ASCIIHexDecode /NoSuchDecode]', hex(ENDLESS));
  // A stream that pdf-lib made of operators and has not written yet is no
  // raw stream, and is read by the bytes pdf-lib would write for it.
  const made = await PDFDocument.create({ updateMetadata: false });
  const unwritten = made.context.contentStream([PDFOperator.of(ENDLESS)], { FunctionType: 4 });
  assert.ok(!(unwritten instanceof PDFRawStream));
  setResource(made, made.addPage([200, 200]).node.Resources(), 'ColorSpace', 'CS0', separation(made, made.context.register(unwritten)));
  assert.throws(() => overCap(made), { code: 'TOO_MUCH_WORK' }, 'a stream pdf-lib has not written');
  // pdf.js takes /F where it is there, and pdf-lib /Filter alone.
  await refused('/F with no /Filter', '/F /ASCIIHexDecode', hex(ENDLESS));
  await read('/F over code that is endless as it is written', '/F /ASCIIHexDecode', Buffer.from(`${ENDLESS}>`));
  await refused('/F beside a /Filter', '/F /ASCIIHexDecode /Filter /FlateDecode', hex(ENDLESS));
  await read('/F beside a /Filter under which the code is endless', '/F /ASCIIHexDecode /Filter /FlateDecode', zlib.deflateSync(Buffer.from(ENDLESS)));
});

test("build issue 139: a PostScript function whose code the page cap cannot read as pdf.js reads it is refused as one that cannot be read: under each image's filter, alone and after a layer that decodes, under a filter that is no name, a filter by a reference to nothing and a predictor pdf.js refuses. The same stream as a sampled function is read", async () => {
  const cannot = async (what, entries, data = Buffer.from(PLAIN)) => {
    refusedAsUnreadable(await tintedByHand(entries, data), what, {});
    const sampled = await handMade('<< /ColorSpace << /CS0 [/Separation /Spot /DeviceGray 4 0 R] >> >>', [`<< /FunctionType 0 /Domain [0 1] /Range [0 1] /Size [2] /BitsPerSample 8 ${entries} /Length ${data.length} >>\nstream\n${data.toString('latin1')}\nendstream`]);
    assert.equal(overCap(sampled), 0, `${what}, as a sampled function`);
  };
  for (const name of ['DCTDecode', 'DCT', 'JPXDecode', 'JPX', 'CCITTFaxDecode', 'CCF', 'JBIG2Decode']) {
    await cannot(`/${name}`, `/Filter /${name}`);
    await cannot(`/${name} under /F`, `/F /${name}`);
    await cannot(`/${name} after ASCIIHex`, `/Filter [/ASCIIHexDecode /${name}]`, hex(PLAIN));
    await cannot(`/${name} before ASCIIHex`, `/Filter [/${name} /ASCIIHexDecode]`, hex(PLAIN));
  }
  await cannot('a filter that is a number', '/Filter 7');
  await cannot('a filter that is a number in an array', '/Filter [/ASCIIHexDecode 7]', hex(PLAIN));
  await cannot('a filter by a reference to nothing', '/Filter 99 0 R');
  await cannot('a predictor pdf.js refuses', '/Filter /FlateDecode /DecodeParms << /Predictor 3 >>', zlib.deflateSync(Buffer.from(PLAIN)));
});

test("build issue 139: the code of a PostScript function whose bytes alone put the page over its cap is not read: the page is over its cap, where at a cap of one byte more the code is read and the file takes too much work", async () => {
  const code = `${ENDLESS}${' '.repeat(95)}`;
  const tinted = () => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, postScript(pdf, code))));
  const bytes = A_PROGRAM + code.length * (EACH + BYTES_A_CODE_BYTE);
  assert.equal(overCap(await tinted(), { maxDecoded: bytes - 1 }), 1);
  const atOneMore = await tinted();
  assert.throws(() => overCap(atOneMore, { maxDecoded: bytes }), { code: 'TOO_MUCH_WORK' });
});

// A DeviceN colour space of n names over the alternate given, with the tint
// transform given or none.
const deviceN = (pdf, n, fn = PDFNull, alternate = 'DeviceGray') => pdf.context.obj(['DeviceN', Array.from({ length: n }, (_, i) => `N${i}`), alternate, fn]);
const indexedOver = (pdf, base) => pdf.context.obj(['Indexed', base, 255, PDFNull]);

test('build issue 139: each parse of an Indexed colour space counts a byte for each name of its base at each of 256 entries, the base a DeviceN, its names written there or by a reference, and one name where they are a null or a reference to a null, a Separation, a name that leads to one or an ICC profile whose /Alternate is one, and a base with no names, a base that is an ICC profile written as a dictionary with no stream, and a DeviceN with no Indexed colour space over it, each count nothing', async () => {
  const over = (base) => pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', indexedOver(pdf, base(pdf, res))));
  assert.equal(PALETTE_ENTRIES, 256);
  countsExactly(await over((pdf) => deviceN(pdf, 100)), 100 * PALETTE_ENTRIES, 'a DeviceN of 100 names');
  countsExactly(await over((pdf) => pdf.context.obj(['DeviceN', pdf.context.register(pdf.context.obj(Array.from({ length: 100 }, (_, i) => `N${i}`))), 'DeviceGray', PDFNull])), 100 * PALETTE_ENTRIES, 'its names by a reference');
  // pdf.js takes names that are no array as one name (pdf.worker.mjs line
  // 9690).
  countsExactly(await over((pdf) => pdf.context.obj(['DeviceN', PDFNull, 'DeviceGray', PDFNull])), PALETTE_ENTRIES, 'its names a null');
  countsExactly(await over((pdf) => pdf.context.obj(['DeviceN', pdf.context.register(PDFNull), 'DeviceGray', PDFNull])), PALETTE_ENTRIES, 'its names a reference to a null');
  countsExactly(await over((pdf) => separation(pdf, PDFNull)), PALETTE_ENTRIES, 'a Separation');
  countsExactly(await over((pdf, res) => {
    setResource(pdf, res, 'ColorSpace', 'CS1', deviceN(pdf, 100));
    return PDFName.of('CS1');
  }), 100 * PALETTE_ENTRIES, 'a name that leads to a DeviceN');
  countsExactly(await over((pdf) => pdf.context.obj(['ICCBased', stream(pdf, Buffer.alloc(0), { N: 100, Alternate: deviceN(pdf, 100) })])), 100 * PALETTE_ENTRIES, "an ICC profile's /Alternate");
  const nothing = { maxDecoded: 0 };
  for (const [what, base] of [
    ['/DeviceRGB', () => PDFName.of('DeviceRGB')],
    ['a Pattern over a DeviceN', (pdf) => pdf.context.obj(['Pattern', deviceN(pdf, 100)])],
    ['a Lab colour space', (pdf) => pdf.context.obj(['Lab', { WhitePoint: [1, 1, 1] }])],
    ['an ICC profile that is a dictionary with an /Alternate', (pdf) => pdf.context.obj(['ICCBased', { N: 100, Alternate: deviceN(pdf, 100) }])],
    ['a null', () => PDFNull],
  ]) {
    assert.equal(overCap(await over(base), nothing), 0, `a base that is ${what}`);
  }
  assert.equal(overCap(await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', deviceN(pdf, 100))), nothing), 0, 'a DeviceN alone');
  // The palette of an Indexed colour space under another counts once, for
  // the one whose base has the names.
  countsExactly(await over((pdf) => indexedOver(pdf, deviceN(pdf, 100))), 100 * PALETTE_ENTRIES, 'an Indexed colour space as the base of another');
});

test('build issue 139: each parse of an Indexed colour space is charged, at each of 256 entries, STEPS_A_COMPONENT for each name of its base and STEPS_A_RUN for each unit of one evaluation of the tint transform and of one conversion by the alternate, each a whole number above nought, an ICC profile that is a stream giving what its /Alternate gives and one that is no stream nothing', async (t) => {
  for (const name of ['STEPS_A_COMPONENT', 'STEPS_A_RUN']) assert.ok(Number.isInteger(cap[name]) && cap[name] > 0, `${name} is ${cap[name]}`);
  const least = async (base, indexed = true) => leastSteps(t, await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', indexed ? indexedOver(pdf, base(pdf)) : base(pdf))));
  const element = cap.STEPS_AN_ENTRY + cap.STEPS_AN_ELEMENT;
  // The names are counted and not read, so 100 more are no entry more.
  assert.equal((await least((pdf) => deviceN(pdf, 200))) - (await least((pdf) => deviceN(pdf, 100))), 100 * PALETTE_ENTRIES * cap.STEPS_A_COMPONENT, 'names');
  // 100 more elements of /C0 are 100 more units of one evaluation.
  const exponential = (n) => (pdf) => separation(pdf, pdf.context.register(pdf.context.obj({ FunctionType: 2, N: 1, C0: zeros(n) })));
  assert.equal((await least(exponential(150))) - (await least(exponential(50))), 100 * (element + PALETTE_ENTRIES * cap.STEPS_A_RUN), 'the elements of a tint transform');
  assert.equal((await least(exponential(150), false)) - (await least(exponential(50), false)), 100 * element, 'the same with no Indexed colour space over it');
  // The names of the alternate are units of the conversion.
  const alternate = (n) => (pdf) => separation(pdf, PDFNull, deviceN(pdf, n));
  assert.equal((await least(alternate(200))) - (await least(alternate(100))), 100 * PALETTE_ENTRIES * cap.STEPS_A_RUN, "the names of a Separation's alternate");
  // The tint transform of the alternate is evaluated too.
  const under = (n) => (pdf) => separation(pdf, PDFNull, exponential(n)(pdf));
  assert.equal((await least(under(150))) - (await least(under(50))), 100 * (element + PALETTE_ENTRIES * cap.STEPS_A_RUN), "the tint transform of a Separation's alternate");
  // An ICC profile gives the names and the units of its /Alternate, and one
  // that is no stream gives none.
  const profiled = (alt, profile = (pdf, dict) => stream(pdf, Buffer.alloc(0), dict)) => (pdf) => pdf.context.obj(['ICCBased', profile(pdf, { N: 1, Alternate: alt(pdf) })]);
  assert.equal((await least(profiled((pdf) => deviceN(pdf, 200)))) - (await least(profiled((pdf) => deviceN(pdf, 100)))), 100 * PALETTE_ENTRIES * cap.STEPS_A_COMPONENT, "the names of an ICC profile's /Alternate");
  assert.equal((await least(profiled(alternate(200)))) - (await least(profiled(alternate(100)))), 100 * PALETTE_ENTRIES * cap.STEPS_A_RUN, "the units of an ICC profile's /Alternate");
  const noStream = (pdf, dict) => pdf.context.obj(dict);
  assert.equal((await least(profiled((pdf) => deviceN(pdf, 200), noStream))) - (await least(profiled((pdf) => deviceN(pdf, 100), noStream))), 0, 'an ICC profile that is no stream');
});

test('build issue 139: the units of one evaluation of a function are 1, each element of its arrays, each byte of the code of a PostScript function, the corners a sampled function reads times its outputs, half of an odd count of elements of /Domain or /Range rounded up, and for /Functions each of them and the units of the one with the most', async (t) => {
  // The units show in what an Indexed colour space over a Separation is
  // charged for its 256 entries, against the same Separation alone.
  const charged = async (fn) => {
    const least = async (indexed) => leastSteps(t, await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', indexed ? indexedOver(pdf, separation(pdf, fn(pdf))) : separation(pdf, fn(pdf)))));
    // Beside the units: the names' element read, the base's one name at
    // each entry, and the elements the Indexed colour space reads.
    return (await least(true)) - (await least(false));
  };
  const dict = (entries) => (pdf) => pdf.context.register(pdf.context.obj({ FunctionType: 2, N: 1, ...entries }));
  const one = await charged(dict({}));
  const units = async (fn) => ((await charged(fn)) - one) / (PALETTE_ENTRIES * cap.STEPS_A_RUN);
  assert.equal(await units(dict({ C0: zeros(7), Bounds: zeros(5) })), 12, 'the elements of two arrays');
  assert.equal(await units((pdf) => postScript(pdf, ' '.repeat(40))), 40, 'the bytes of code');
  // No /Domain is no input, and one corner for each of the 3 outputs.
  assert.equal(await units(dict({ Range: zeros(6) })), 6 + 3, 'no input and 3 outputs');
  assert.equal(await units(dict({ Domain: zeros(4), Range: zeros(6) })), 10 + 2 ** 2 * 3, '2 inputs and 3 outputs');
  // Half of an odd count of elements is rounded up.
  assert.equal(await units(dict({ Domain: zeros(3), Range: zeros(6) })), 9 + 2 ** 2 * 3, 'a /Domain of 3 elements, 2 inputs');
  assert.equal(await units(dict({ Domain: zeros(4), Range: zeros(5) })), 9 + 2 ** 2 * 3, 'a /Range of 5 elements, 3 outputs');
  assert.equal(await units(dict({ Domain: zeros(16), Range: zeros(2) })), 18 + 2 ** 8, '8 inputs');
  assert.equal(await units(dict({ Domain: zeros(18), Range: zeros(2) })), 20 + 10, '9 inputs, a simplex');
  // A stitching function: itself, each of its two functions, and the one
  // with the most units, whichever is named first.
  const small = dict({ C0: zeros(3) });
  const big = dict({ C0: zeros(30) });
  for (const [what, fns] of [['the larger first', [big, small]], ['the larger last', [small, big]]]) {
    assert.equal(await units((pdf) => stitching(pdf, fns.map((fn) => fn(pdf)))), 2 + 1 + 30, what);
  }
});

// A function based shading, a dictionary, with the entries given.
const shaded = (pdf, dict = {}) => pdf.context.obj({ ShadingType: 1, ColorSpace: 'DeviceGray', ...dict });
const MOST_POINTS = (cap.MOST_GRID_STEPS + 1) ** 2;

test('build issue 139: each parse of a function based shading counts BYTES_A_POINT for each point of the grid pdf.js sizes from its /Domain and /Matrix, each side rounded up and held between 1 and 512 steps, read written there and by a reference, in a shading that is a dictionary, a stream or the /Shading of a pattern', async () => {
  const under = (dict, attach = (pdf, res, shading) => setResource(pdf, res, 'Shading', 'Sh0', shading)) => pdfOf((pdf, res) => attach(pdf, res, shaded(pdf, dict(pdf))));
  assert.equal(cap.MOST_GRID_STEPS, 512);
  for (const [what, dict, points] of [
    ['neither, a square of 1 by 1', () => ({}), 2 * 2],
    ['a /Matrix that scales and moves', () => ({ Matrix: [10, 0, 0, 20, 5, 5] }), 11 * 21],
    ['a /Domain and a /Matrix', () => ({ Domain: [0, 3, 0, 2], Matrix: [10, 0, 0, 10, 0, 0] }), 31 * 21],
    ['sides that are no whole number', () => ({ Domain: [0, 1.5, 0, 0.25] }), 3 * 2],
    ['a quarter turn', () => ({ Domain: [0, 2, 0, 1], Matrix: [0, 10, -10, 0, 0, 0] }), 11 * 21],
    ['a turn of 45 degrees', () => ({ Matrix: [7, 7, -7, 7, 0, 0] }), 15 * 15],
    // In each of these two rows each of the four corners of the rectangle
    // sets one side of the box. The second row turns the other way, so the
    // other end of each side sets it, and neither side of its /Domain
    // starts at 0, so the terms that every row above it multiplies by 0
    // count too.
    ['a turn and a shear over a /Domain of unequal sides', () => ({ Domain: [0, 10, 0, 30], Matrix: [1, -2, 3, 4, 0, 0] }), 101 * 141],
    ['the same the other way, over a /Domain with no side that starts at 0', () => ({ Domain: [-10, -2, 5, 30], Matrix: [1, 2, -3, 4, 0, 0] }), 84 * 117],
    ['one side past 512 steps', () => ({ Matrix: [1000, 0, 0, 3, 0, 0] }), 513 * 4],
    ['a /Domain of no width', () => ({ Domain: [1, 1, 0, 1] }), 2 * 2],
    ['both by a reference', (pdf) => ({ Domain: pdf.context.register(pdf.context.obj([0, 3, 0, 2])), Matrix: pdf.context.register(pdf.context.obj([10, 0, 0, 10, 0, 0])) }), 31 * 21],
    ['an element of each by a reference', (pdf) => ({ Domain: [0, pdf.context.register(pdf.context.obj(3)), 0, 2], Matrix: [pdf.context.register(pdf.context.obj(10)), 0, 0, 10, 0, 0] }), 31 * 21],
  ]) {
    countsExactly(await under(dict), points * BYTES_A_POINT, what);
  }
  const grid = () => ({ Matrix: [10, 0, 0, 10, 0, 0] });
  countsExactly(await pdfOf((pdf, res) => setResource(pdf, res, 'Shading', 'Sh0', stream(pdf, Buffer.alloc(0), { ShadingType: 1, ColorSpace: 'DeviceGray', ...grid() }))), 121 * BYTES_A_POINT, 'a shading that is a stream');
  countsExactly(await under(grid, (pdf, res, shading) => setResource(pdf, res, 'Pattern', 'P0', pdf.context.obj({ PatternType: 2, Shading: shading }))), 121 * BYTES_A_POINT, "a pattern's /Shading");
});

test('build issue 139: a /Domain or a /Matrix of a function based shading that is no array is taken as pdf.js takes it, a square of 1 by 1 and no change, and one that is an array of another length, or with an element that is no number, counts the most points a grid has', async () => {
  const under = (dict) => pdfOf((pdf, res) => setResource(pdf, res, 'Shading', 'Sh0', shaded(pdf, dict(pdf))));
  for (const [what, value] of [
    ['a null', () => PDFNull],
    ['a reference to a null', (pdf) => pdf.context.register(PDFNull)],
    ['a number', (pdf) => pdf.context.obj(7)],
    ['a name', () => PDFName.of('Odd')],
  ]) {
    countsExactly(await under((pdf) => ({ Domain: value(pdf), Matrix: [10, 0, 0, 10, 0, 0] })), 121 * BYTES_A_POINT, `a /Domain that is ${what}`);
    countsExactly(await under((pdf) => ({ Domain: [0, 10, 0, 10], Matrix: value(pdf) })), 121 * BYTES_A_POINT, `a /Matrix that is ${what}`);
  }
  for (const [what, dict] of [
    ['a /Domain of 3 numbers', () => ({ Domain: [0, 1, 0] })],
    ['a /Domain of 5 numbers', () => ({ Domain: [0, 1, 0, 1, 0] })],
    ['an empty /Domain', () => ({ Domain: [] })],
    ['a /Matrix of 5 numbers', () => ({ Matrix: [1, 0, 0, 1, 0] })],
    ['a /Matrix of 7 numbers', () => ({ Matrix: [1, 0, 0, 1, 0, 0, 0] })],
    ['a /Domain with a name', () => ({ Domain: [0, 1, 0, PDFName.of('One')] })],
    ['a /Domain with a null', () => ({ Domain: [0, 1, 0, PDFNull] })],
    ['a /Matrix with a reference to a null', (pdf) => ({ Matrix: [1, 0, 0, 1, 0, pdf.context.register(PDFNull)] })],
    ['a /Matrix with a reference to nothing', () => ({ Matrix: [1, 0, 0, 1, 0, PDFRef.of(9999)] })],
  ]) {
    countsExactly(await under(dict), MOST_POINTS * BYTES_A_POINT, what);
  }
});

test('build issue 139: a shading whose /ShadingType is 1, written there or by a reference, counts its grid, one of type 2, 3 or 4 counts no point, and so does one whose /ShadingType is missing, a null, a reference to a null or a name', async () => {
  const under = (type) => pdfOf((pdf, res) => setResource(pdf, res, 'Shading', 'Sh0', pdf.context.obj({ ColorSpace: 'DeviceGray', Matrix: [10, 0, 0, 10, 0, 0], ...type(pdf) })));
  countsExactly(await under(() => ({ ShadingType: 1 })), 121 * BYTES_A_POINT, 'written there');
  countsExactly(await under((pdf) => ({ ShadingType: pdf.context.register(pdf.context.obj(1)) })), 121 * BYTES_A_POINT, 'by a reference');
  for (const [what, type] of [
    ['2', () => ({ ShadingType: 2 })],
    ['3', () => ({ ShadingType: 3 })],
    ['4', () => ({ ShadingType: 4 })],
    ['missing', () => ({})],
    ['a null', () => ({ ShadingType: PDFNull })],
    ['a reference to a null', (pdf) => ({ ShadingType: pdf.context.register(PDFNull) })],
    ['a name', () => ({ ShadingType: PDFName.of('1') })],
  ]) {
    assert.equal(overCap(await under(type), { maxDecoded: 0 }), 0, `a /ShadingType that is ${what}`);
  }
});

test('build issue 139: a /ShadingType, and a numeral of the /Domain or the /Matrix of a function based shading, that pdf.js and pdf-lib read as two numbers is refused as one that cannot be read, written there or by a reference, and the same shading with numerals both read alike is read', async () => {
  const two = `1.${'0'.repeat(400)}`;
  // object is the numeral of object 4, where one of the three names it.
  const under = (type, domain, matrix, object) => handMade(`<< /Shading << /Sh0 << /ShadingType ${type} /ColorSpace /DeviceGray /Domain [0 ${domain} 0 1] /Matrix [${matrix} 0 0 1 0 0] >> >> >>`, object ? [object] : []);
  countsExactly(await under('1', '1', '1'), 4 * BYTES_A_POINT, 'read alike');
  refusedAsUnreadable(await under(two, '1', '1'), 'a /ShadingType read two ways');
  refusedAsUnreadable(await under('1', two, '1'), 'a /Domain read two ways');
  refusedAsUnreadable(await under('1', '1', two), 'a /Matrix read two ways');
  for (const [what, by] of [['/ShadingType', (ref) => [ref, '1', '1']], ['/Domain', (ref) => ['1', ref, '1']], ['/Matrix', (ref) => ['1', '1', ref]]]) {
    countsExactly(await under(...by('4 0 R'), '1'), 4 * BYTES_A_POINT, `${what} by a reference, read alike`);
    refusedAsUnreadable(await under(...by('4 0 R'), two), `${what} by a reference, read two ways`);
  }
});

test('build issue 139: a function based shading whose /Domain and /Matrix give its grid a side that is no number counts the most points a grid has', async (t) => {
  // pdf.js and pdf-lib read this numeral alike, and its square overflows. So
  // the first corner of the domain under the matrix is the square less the
  // square, which is no number.
  const n = '77960890901697951021021196189201279058203146218808402286203091719627997909195923342716233128944187508405367712250955810761257630923257261902515731638942801';
  assert.ok(Number.isNaN(Number(n) ** 2 - Number(n) ** 2));
  // pdf-lib warns of each numeral it reads that is so large.
  t.mock.method(console, 'warn', () => {});
  const pdf = await handMade(`<< /Shading << /Sh0 << /ShadingType 1 /ColorSpace /DeviceGray /Domain [${n} 0 ${n} 0] /Matrix [${n} 0 -${n} 1 0 0] >> >> >>`, []);
  countsExactly(pdf, MOST_POINTS * BYTES_A_POINT, 'a corner that is no number');
});

test('build issue 139: each parse of an axial or a radial shading is charged STEPS_A_RUN for each unit of one evaluation of its function and one conversion of its colour at each of 840 samples, and a function based shading STEPS_A_POINT and those units at each point of its grid', async (t) => {
  for (const name of ['STEPS_A_POINT', 'AXIAL_SAMPLES']) assert.ok(Number.isInteger(cap[name]) && cap[name] > 0, `${name} is ${cap[name]}`);
  assert.equal(cap.AXIAL_SAMPLES, 840);
  const least = async (dict) => leastSteps(t, await pdfOf((pdf, res) => setResource(pdf, res, 'Shading', 'Sh0', pdf.context.obj({ ColorSpace: 'DeviceGray', ...dict(pdf) }))));
  // A function of n elements under /C0: 1 + n units an evaluation.
  const fn = (pdf, n) => pdf.context.register(pdf.context.obj({ FunctionType: 2, N: 1, C0: zeros(n) }));
  const element = cap.STEPS_AN_ENTRY + cap.STEPS_AN_ELEMENT;
  const grid = [10, 0, 0, 10, 0, 0];
  for (const [what, type, each] of [
    ['axial', { ShadingType: 2 }, cap.AXIAL_SAMPLES * cap.STEPS_A_RUN],
    ['radial', { ShadingType: 3 }, cap.AXIAL_SAMPLES * cap.STEPS_A_RUN],
    ['function based', { ShadingType: 1, Matrix: grid }, 121 * cap.STEPS_A_RUN],
    ['a mesh', { ShadingType: 4 }, 0],
  ]) {
    assert.equal((await least((pdf) => ({ ...type, Function: fn(pdf, 150) }))) - (await least((pdf) => ({ ...type, Function: fn(pdf, 50) }))), 100 * (element + each), `${what}, 100 more units of the function`);
    // The names of the shading's colour space are units too, under /CS
    // and under /ColorSpace.
    for (const key of ['CS', 'ColorSpace']) {
      assert.equal((await least((pdf) => ({ ...type, [key]: deviceN(pdf, 200) }))) - (await least((pdf) => ({ ...type, [key]: deviceN(pdf, 100) }))), 100 * each, `${what}, 100 more names under /${key}`);
    }
  }
  // The functions of an array are each evaluated, so their units add up,
  // and the units of the tint transform of the shading's colour space are
  // units of the conversion.
  const axialEach = cap.AXIAL_SAMPLES * cap.STEPS_A_RUN;
  assert.equal((await least((pdf) => ({ ShadingType: 2, Function: [fn(pdf, 50), fn(pdf, 150)] }))) - (await least((pdf) => ({ ShadingType: 2, Function: [fn(pdf, 50), fn(pdf, 50)] }))), 100 * (element + axialEach), 'an array of two functions');
  assert.equal((await least((pdf) => ({ ShadingType: 2, ColorSpace: separation(pdf, fn(pdf, 150)) }))) - (await least((pdf) => ({ ShadingType: 2, ColorSpace: separation(pdf, fn(pdf, 50)) }))), 100 * (element + axialEach), "the tint transform of the shading's colour space");
  // 11 more points of a grid, each charged STEPS_A_POINT and the 51 units.
  const wider = [11, 0, 0, 10, 0, 0];
  assert.equal((await least((pdf) => ({ ShadingType: 1, Matrix: wider, Function: fn(pdf, 50) }))) - (await least((pdf) => ({ ShadingType: 1, Matrix: grid, Function: fn(pdf, 50) }))), 11 * (cap.STEPS_A_POINT + 51 * cap.STEPS_A_RUN), '11 more points');
});

test("build issue 139: the files that the reports timed past build issue 34's aims are refused at the limits as shipped, whichever end the objects of a chain are numbered from, and a file of the same kind that is within them is read", asShipped(async () => {
  const inFont = (resources, glyphs = 1) => pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, glyphs, pdf.context.obj(resources(pdf)))));
  const tooLarge = (pdf, what) => assert.throws(() => refuseOverCap(pdf, 'x.pdf'), (error) => error.name === 'Refusal' && error.code === 'too-large', what);
  for (const rootFirst of [false, true]) {
    // cb-139a-2: 14 stitching functions that each name the next twice,
    // over a PostScript function and over an exponential function whose
    // /C0 and /C1 hold 1,000 numbers each.
    tooLarge(await inFont((pdf) => ({ ColorSpace: { CS0: separation(pdf, doubling(pdf, postScript(pdf, '{ 1 exch sub }', { Domain: [0, 1], Range: [0, 1] }), 14, rootFirst)) } })), '16,384 parses of a PostScript function');
    tooLarge(await inFont((pdf) => ({ ColorSpace: { CS0: separation(pdf, doubling(pdf, pdf.context.register(pdf.context.obj({ FunctionType: 2, Domain: [0, 1], C0: zeros(1000), C1: zeros(1000), N: 1 })), 14, rootFirst)) } })), '16,384 parses of long arrays');
    assert.equal(overCap(await inFont((pdf) => ({ ColorSpace: { CS0: separation(pdf, doubling(pdf, postScript(pdf, '{ 1 exch sub }', { Domain: [0, 1], Range: [0, 1] }), 10, rootFirst)) } }))), 0, '1,024 parses of a PostScript function');
  }
  // cb-139a-2 and cb-139a2: an Indexed colour space over a DeviceN of
  // 100,000 names, set by each glyph procedure of a font.
  const named = (glyphs) => inFont((pdf) => ({ ColorSpace: { CS0: indexedOver(pdf, deviceN(pdf, 100000, pdf.context.register(pdf.context.obj(EXPONENTIAL)))) } }), glyphs);
  tooLarge(await named(16), '16 parses of a palette of 100,000 names');
  assert.equal(overCap(await named(4)), 0, '4 parses of a palette of 100,000 names');
  // review-139a: glyph procedures that each paint a function based shading
  // of 513 by 513 points.
  const painted = (glyphs) => inFont((pdf) => ({ Shading: { Sh0: shaded(pdf, { ColorSpace: 'DeviceRGB', Domain: [0, 1, 0, 1], Matrix: [1000, 0, 0, 1000, 0, 0], Function: stream(pdf, Buffer.from([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]), { FunctionType: 0, Domain: [0, 1, 0, 1], Range: [0, 1, 0, 1, 0, 1], Size: [2, 2], BitsPerSample: 8 }) }) } }), glyphs);
  tooLarge(await painted(100), '100 grids of the most points');
  assert.equal(overCap(await painted(4)), 0, '4 grids of the most points');
}));

test("build issue 139: cb-139a-3's lookup of 64 MiB in one Flate layer is over the cap on a page whose font parses it 4 times, and takes too much work on 20 pages that each parse it once, at the limits as shipped, and 4 such pages are read", async () => {
  const data = zlib.deflateSync(Buffer.alloc(2 ** 26 - 2 ** 16));
  // pages pages that share one /Resources, with spaces Indexed colour
  // spaces over the one lookup.
  const sharing = (pages, spaces) => {
    let shared;
    const attach = (pdf, res, page) => {
      if (!shared) {
        const lookup = stream(pdf, data, { Filter: 'FlateDecode' });
        shared = pdf.context.register(pdf.context.obj({ ColorSpace: Object.fromEntries(Array.from({ length: spaces }, (_, i) => [`CS${i}`, ['Indexed', 'DeviceRGB', 255, lookup]])) }));
      }
      page.node.set(PDFName.of('Resources'), shared);
    };
    return pdfOf(...Array.from({ length: pages }, () => attach));
  };
  const fourTimes = await sharing(1, 4);
  const twentyPages = await sharing(20, 1);
  assert.throws(() => refuseOverCap(fourTimes, 'x.pdf'), { name: 'Refusal', code: 'too-large', message: `x.pdf has content on page 1 that decodes to more than ${count(cap.MAX_DECODED)} bytes. Court Bundler stopped rather than read it.` });
  assert.throws(() => refuseOverCap(twentyPages, 'x.pdf'), TOO_MUCH_WORK);
  assert.equal(overCap(await sharing(4, 1)), 0);
});

// What pdf.js keeps for the document (build issue 139): the sum across pages.

// A Separation that is an object of its own, over a sampled function of the
// samples given with no data, and what pdf.js keeps of one parse of it: the
// function's floor, the three elements of its /Range and /Size and its table.
const keptSpace = (pdf, samples) => pdf.context.register(separation(pdf, sampledOf(pdf, [samples])));
const keptOf = (samples) => BYTES_A_FUNCTION + 3 * BYTES_AN_ELEMENT + samples * BYTES_A_TABLE_SAMPLE;
const SAMPLES = 1000;
// What each colour space pdf.js keeps counts to the sum beside its functions.
const A_SPACE = cap.BYTES_A_KEPT_SPACE;
const KEPT = keptOf(SAMPLES);
// The places at which pdf.js keeps a colour space it is handed by a
// reference, each as attach(pdf, resources, the colour space as written).
const KEEPING = [
  ["a shading's /ColorSpace", (pdf, res, cs) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, EXPONENTIAL, { ColorSpace: cs }))],
  ["a shading's /CS", (pdf, res, cs) => setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, EXPONENTIAL, { CS: cs }))],
  ["an image's /ColorSpace", (pdf, res, cs) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { ColorSpace: cs }))],
  ["an image's /CS", (pdf, res, cs) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { CS: cs }))],
  ["the /ColorSpace of an image's /SMask image", (pdf, res, cs) => setResource(pdf, res, 'XObject', 'Im0', image(pdf, { ColorSpace: 'DeviceGray', SMask: image(pdf, { ColorSpace: cs }) }))],
  ['the /CS of the /Group of a form under /XObject', (pdf, res, cs) => setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Group: { S: 'Transparency', CS: cs } }))],
  ["the /CS of the /Group of a soft mask's group form", (pdf, res, cs) => setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ SMask: { Type: 'Mask', G: form(pdf, { Group: { S: 'Transparency', CS: cs } }) } }))],
  ['the base of an Indexed colour space', (pdf, res, cs) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Indexed', cs, 1, PDFNull]))],
  ['the base of a Pattern colour space', (pdf, res, cs) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['Pattern', cs]))],
  ["another Separation's alternate", (pdf, res, cs) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, EXPONENTIAL, cs))],
  ['the /Alternate of an ICC profile', (pdf, res, cs) => setResource(pdf, res, 'ColorSpace', 'CS0', pdf.context.obj(['ICCBased', stream(pdf, Buffer.alloc(0), { N: 1, Alternate: cs })]))],
];
// A document of the pages given, each attached by place with the colour
// space that space(pdf) gives.
const pagesOf = (pages, place, space) => pdfOf(...Array.from({ length: pages }, () => (pdf, res) => place(pdf, res, space(pdf))));

test('build issue 139: a colour space that pdf.js keeps for the document counts to one sum for the document, its functions and BYTES_A_KEPT_SPACE for itself, at each place where pdf.js is handed it by a reference: three pages that each keep one of their own are read at a cap of exactly what two of them keep and the third counts, the document is refused as one that cannot be read at a cap of one byte fewer, and two such pages are read there', async () => {
  assert.ok(Number.isInteger(A_SPACE) && A_SPACE > 0, `BYTES_A_KEPT_SPACE is ${A_SPACE}`);
  for (const [what, place] of KEEPING) {
    await sumsEachPage((pages) => pagesOf(pages, place, (pdf) => keptSpace(pdf, SAMPLES)), KEPT + A_SPACE, what);
  }
});

test('build issue 139: a colour space that pdf.js does not keep counts to each page alone: three pages that each hold one of their own, written at a keeping place with no reference or named by a reference under /ColorSpace, are read at a cap that one page fills', async () => {
  const [, shaded] = KEEPING[0];
  const page = { maxDecoded: BYTES_A_FUNCTION + KEPT };
  assert.equal(overCap(await pagesOf(3, shaded, (pdf) => separation(pdf, sampledOf(pdf, [SAMPLES]))), page), 0, 'written in the shading');
  refusedAsUnreadable(await pagesOf(3, shaded, (pdf) => keptSpace(pdf, SAMPLES)), 'the same by a reference', page);
  const named = (pdf, res, cs) => setResource(pdf, res, 'ColorSpace', 'CS0', cs);
  assert.equal(overCap(await pagesOf(3, named, (pdf) => keptSpace(pdf, SAMPLES)), { maxDecoded: KEPT }), 0, 'an entry of /ColorSpace by a reference');
});

test('build issue 139: a colour space that many pages name by one reference counts once for the document, and so does a part by a reference of colour spaces that are each kept, where a part written in each of them counts with each', async () => {
  const [, shaded] = KEEPING[0];
  const page = { maxDecoded: BYTES_A_FUNCTION + KEPT };
  const shared = async (pages, space) => {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    const cs = space(pdf);
    for (let i = 0; i < pages; i++) shaded(pdf, pdf.addPage([200, 200]).node.Resources(), cs());
    return PDFDocument.load(await pdf.save(), { updateMetadata: false });
  };
  const one = (pdf) => {
    const cs = keptSpace(pdf, SAMPLES);
    return () => cs;
  };
  // Each page after the first needs what the first kept and its own count,
  // however many pages there are. Kept once for each page, the third page
  // would need what two keep.
  const once = KEPT + A_SPACE + page.maxDecoded;
  assert.equal(overCap(await shared(3, one), { maxDecoded: once }), 0, 'one reference on three pages');
  refusedAsUnreadable(await shared(3, one), 'the same, one byte over', { maxDecoded: once - 1 });
  // Each page keeps a Pattern colour space of its own, which holds no
  // function, over the one part.
  const overOnePart = (pdf) => {
    const part = keptSpace(pdf, SAMPLES);
    return () => pdf.context.register(pdf.context.obj(['Pattern', part]));
  };
  const overOne = 2 * A_SPACE + once;
  assert.equal(overCap(await shared(3, overOnePart), { maxDecoded: overOne }), 0, 'three kept colour spaces over one part by a reference');
  refusedAsUnreadable(await shared(3, overOnePart), 'the same, one byte over', { maxDecoded: overOne - 1 });
  const each = (pages) => shared(pages, (pdf) => () => pdf.context.register(pdf.context.obj(['Pattern', separation(pdf, sampledOf(pdf, [SAMPLES]))])));
  await sumsEachPage(each, KEPT + A_SPACE, 'three kept colour spaces with a part written in each');
});

test('build issue 139: a kept colour space that is a name counts each time it is met, since what it names is looked up under the /ColorSpace in force, and what stands where a kept colour space is read, a null, a reference to a null or to nothing, counts nothing', async () => {
  const named = async (pages) => {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    const name = pdf.context.register(PDFName.of('CS0'));
    for (let i = 0; i < pages; i++) {
      const res = pdf.addPage([200, 200]).node.Resources();
      setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, sampledOf(pdf, [SAMPLES])));
      setResource(pdf, res, 'Shading', 'Sh0', axial(pdf, EXPONENTIAL, { ColorSpace: name }));
    }
    return PDFDocument.load(await pdf.save(), { updateMetadata: false });
  };
  await sumsEachPage(named, KEPT + A_SPACE, 'one reference to a name on each page');
  const [, shaded] = KEEPING[0];
  for (const [what, space] of [
    ['a null', () => PDFNull],
    ['a reference to a null', (made) => made.context.register(PDFNull)],
    ['a reference to nothing', () => PDFRef.of(9999)],
  ]) {
    assert.equal(overCap(await pagesOf(3, shaded, space), { maxDecoded: BYTES_A_FUNCTION }), 0, what);
  }
});

// The bytes the one page of a document counts: the least cap it is read at.
// With pageAlone it is the least cap the page is not over, also where what
// the page keeps for the document is then more than that cap, which the
// page cap refuses as a file that cannot be read.
function bytesOf(pdf, pageAlone = false) {
  const within = (most) => {
    try {
      return overCap(pdf, { maxDecoded: most }) === 0;
    } catch (error) {
      if (!pageAlone || error.code !== 'UNREADABLE') throw error;
      return true;
    }
  };
  let [under, at] = [-1, 2 ** 30];
  while (at - under > 1) {
    const mid = Math.floor((under + at) / 2);
    if (within(mid)) at = mid;
    else under = mid;
  }
  return at;
}

test("build issue 139: what pdf.js keeps of a function is what one parse of it counts, less the decode of a stream that is no PostScript code and less the second compile of a PostScript function's code", async () => {
  const [, shaded] = KEEPING[0];
  // A sampled function over a stream of 1,000 bytes: its floor is kept and
  // its stream's decode is not.
  const decoded = (pages) => pagesOf(pages, shaded, (pdf) => pdf.context.register(separation(pdf, fnOf(pdf, 1000))));
  await sumsEachPage(decoded, BYTES_A_FUNCTION + A_SPACE, 'a floor on each page');
  // A PostScript function: one parse counts its floor, its four elements,
  // its instance, its code by the byte as a stream and as code, and two
  // compiles. All but one compile is kept.
  const code = TINT_TRANSFORMS[3][2];
  const program = (pdf) => postScript(pdf, code, { Domain: [0, 1], Range: [0, 1] });
  const parse = bytesOf(await pdfOf((pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, program(pdf)))));
  const compile = (parse - BYTES_A_FUNCTION - 4 * BYTES_AN_ELEMENT - BYTES_A_PROGRAM - code.length * (EACH + BYTES_A_CODE_BYTE)) / COMPILES_A_PARSE;
  assert.ok(compile > 0 && Number.isInteger(compile), `one compile of the code counts ${compile} bytes`);
  const kept = parse - compile * (COMPILES_A_PARSE - 1);
  const compiled = (pages) => pagesOf(pages, shaded, (pdf) => pdf.context.register(separation(pdf, program(pdf))));
  await sumsEachPage(compiled, kept + A_SPACE, 'a program on each page');
});

test('build issue 139: a function under a stitching function is kept with it, once for each way down to it, and a kept colour space with no function counts BYTES_A_KEPT_SPACE alone, of whatever kind it is, where one written with no reference and a reference to a name of a colour space of pdf.js keep nothing', async () => {
  const [, shaded] = KEEPING[0];
  const stitched = (pages) => pagesOf(pages, shaded, (pdf) => {
    const leaf = pdf.context.register(pdf.context.obj(EXPONENTIAL));
    return pdf.context.register(separation(pdf, stitching(pdf, [leaf, leaf])));
  });
  // The stitching function and its two parses of the leaf, on each page.
  await sumsEachPage(stitched, 3 * BYTES_A_FUNCTION + A_SPACE, 'three floors on each page');
  // The shading's own function is all a page counts, and is not kept.
  for (const [what, space] of [
    ['an Indexed colour space over DeviceRGB', ['Indexed', 'DeviceRGB', 1, PDFNull]],
    ['a Pattern colour space', ['Pattern']],
    ['a CalGray colour space', ['CalGray', { WhitePoint: [1, 1, 1] }]],
  ]) {
    await sumsEachPage((pages) => pagesOf(pages, shaded, (pdf) => pdf.context.register(pdf.context.obj(space))), A_SPACE, `${what} by a reference`, 5);
    assert.equal(overCap(await pagesOf(5, shaded, (pdf) => pdf.context.obj(space)), { maxDecoded: BYTES_A_FUNCTION }), 0, `${what} written in the shading`);
  }
  assert.equal(overCap(await pagesOf(5, shaded, (pdf) => pdf.context.register(PDFName.of('DeviceRGB'))), { maxDecoded: BYTES_A_FUNCTION }), 0, 'a reference to the name DeviceRGB');
});

test('build issue 139: a kept colour space counts to the sum each function of a tint transform that is an array of functions, and the functions of an alternate that is written in it with no reference', async () => {
  const [, shaded] = KEEPING[0];
  // Two sampled functions in an array where the tint transform stands.
  const listed = (pages) => pagesOf(pages, shaded, (pdf) => pdf.context.register(pdf.context.obj(['Separation', 'Spot', 'DeviceGray', [sampledOf(pdf, [SAMPLES]), sampledOf(pdf, [SAMPLES])]])));
  await sumsEachPage(listed, 2 * KEPT + A_SPACE, 'two functions in an array on each page');
  // A Separation over an exponential function, a floor, whose alternate is
  // a Separation written in it over a sampled function.
  const nested = (pages) => pagesOf(pages, shaded, (pdf) => pdf.context.register(separation(pdf, EXPONENTIAL, separation(pdf, sampledOf(pdf, [SAMPLES])))));
  await sumsEachPage(nested, BYTES_A_FUNCTION + KEPT + A_SPACE, 'a tint transform and an alternate with one of its own on each page');
});

test("build issue 139: what pdf.js kept for the document of the pages before a page counts with that page's own count to the one cap: two pages that each keep a colour space and a third that keeps nothing are read at a cap of exactly what the two keep and the third counts and refused as a file that cannot be read at one byte fewer, the same holds for a shading a font sent, with what pdf.js keeps of the two fonts beside it (build issue 139), and the same pages with the third first need only what the largest of them counts", asShipped(async () => {
  const [, shaded] = KEEPING[0];
  // A page that keeps nothing: a Separation written under /ColorSpace over
  // a table of 4,000 samples, which counts more than a keeping page does.
  const big = (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, sampledOf(pdf, [4000])));
  const keeping = (pdf, res) => shaded(pdf, res, keptSpace(pdf, SAMPLES));
  const last = keptOf(4000);
  const before = 2 * (KEPT + A_SPACE);
  assert.ok(last > before, 'the third page alone counts more than the two before it keep');
  assert.equal(overCap(await pdfOf(keeping, keeping, big), { maxDecoded: before + last }), 0, 'at the cap');
  refusedAsUnreadable(await pdfOf(keeping, keeping, big), 'one byte over', { maxDecoded: before + last - 1 });
  assert.equal(overCap(await pdfOf(big, keeping, keeping), { maxDecoded: last }), 0, 'the page that keeps nothing first');
  // A function based shading that the one glyph procedure of a font of the
  // page's own may paint. Each of the two pages keeps its font too, at the
  // charges as shipped (build issue 139), so the page that keeps nothing holds a
  // table of more samples here, to count more than the two before it send.
  const sending = (pdf, res) => setResource(pdf, res, 'Font', 'T3', fontShading(pdf, gridded(pdf)));
  const sent = 2 * (GRID_POINTS * BYTES_A_KEPT_POINT + fontKept());
  const bigger = (pdf, res) => setResource(pdf, res, 'ColorSpace', 'CS0', separation(pdf, sampledOf(pdf, [12000])));
  const most = keptOf(12000);
  assert.ok(most > sent, 'the third page alone counts more than the two before it send');
  assert.equal(overCap(await pdfOf(sending, sending, bigger), { maxDecoded: sent + most }), 0, 'two pages that send a shading, at the cap');
  refusedAsUnreadable(await pdfOf(sending, sending, bigger), 'the same, one byte over', { maxDecoded: sent + most - 1 });
  assert.equal(overCap(await pdfOf(bigger, sending, sending), { maxDecoded: most }), 0, 'the page that sends nothing first');
}));

// A mesh shading, of /ShadingType 4 to 7, on its page.

const { BYTES_A_VERTEX, BYTES_A_KEPT_POINT, PATCH_POINTS } = cap;
// The three bits keys of a mesh, a byte for each value.
const BITS = { BitsPerFlag: 8, BitsPerCoordinate: 8, BitsPerComponent: 8 };
// A mesh shading that is a stream of the bytes given, each of them nought
// where a count is given, with the entries of dict beside or in place of
// its own, and without the keys of dict that are undefined.
function meshed(pdf, type, bytes, dict = {}) {
  const entries = { ShadingType: type, ColorSpace: 'DeviceGray', Decode: [0, 1, 0, 1, 0, 1], ...BITS, ...(type === 5 ? { VerticesPerRow: 2 } : {}), ...dict };
  for (const key of Object.keys(entries)) if (entries[key] === undefined) delete entries[key];
  return stream(pdf, typeof bytes === 'number' ? Buffer.alloc(bytes) : bytes, entries);
}
// A resources dictionary that holds the shading given under /Shading.
const holding = (pdf, shading) => pdf.context.obj({ Shading: { Sh0: shading } });
// A page whose one Type 3 font, of one glyph procedure, holds the shading
// in its own /Resources, where a glyph procedure may paint it, so pdf.js
// may parse it once.
const underShading = (shading) => pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, 1, holding(pdf, shading(pdf)))));
// What a page counts for a mesh of length bytes and the points given: the
// stream as the page reaches it, one decode of it at a parse, and the points.
const meshBytes = (length, points) => length * (1 + EACH) + points * BYTES_A_VERTEX;

test('build issue 139: each parse of a mesh shading counts its stream as pdf.js decodes it and BYTES_A_VERTEX for each point pdf.js can make of it: a vertex of a free-form mesh for each run of whole bytes that hold a flag and a point, one of a lattice for the bits of a point and 7 past the end, and PATCH_POINTS for each patch of a Coons or a tensor mesh, of a flag and 8 or 12 points, and for 7 patches past the end', async () => {
  assert.equal(PATCH_POINTS, 16 + 21 * 21);
  assert.ok(Number.isInteger(BYTES_A_VERTEX) && BYTES_A_VERTEX > 0, `BYTES_A_VERTEX is ${BYTES_A_VERTEX}`);
  for (const [what, type, bytes, dict, points] of [
    ['a free-form mesh of 3 bytes a vertex', 4, 120, {}, 40],
    ['the same with a part of a vertex at its end', 4, 121, {}, 41],
    ['a free-form mesh whose flag and point fit in one byte', 4, 120, { BitsPerFlag: 2, BitsPerCoordinate: 1, BitsPerComponent: 1 }, 120],
    ['a free-form mesh whose flag and point take 9 bits', 4, 120, { BitsPerFlag: 1, BitsPerCoordinate: 4 }, 60],
    ['a free-form mesh of coordinates of 32 bits', 4, 120, { BitsPerCoordinate: 32 }, 14],
    ['a lattice of 16 bits a point', 5, 120, {}, 60 + 7],
    ['a lattice of 6 bits a point', 5, 120, { BitsPerCoordinate: 3 }, 160 + 7],
    ['a lattice of 62 bits a point, a part of a vertex at its end', 5, 120, { BitsPerCoordinate: 31 }, 16 + 7],
    ['a Coons mesh, a patch of 136 bits at the least', 6, 120, {}, (8 + 7) * PATCH_POINTS],
    ['a Coons mesh, a patch of 17 bits at the least', 6, 17, { BitsPerFlag: 1, BitsPerCoordinate: 1 }, (8 + 7) * PATCH_POINTS],
    ['a tensor mesh, a patch of 200 bits at the least', 7, 120, {}, (5 + 7) * PATCH_POINTS],
    ['a tensor mesh, a patch of 27 bits at the least', 7, 27, { BitsPerFlag: 3, BitsPerCoordinate: 1 }, (8 + 7) * PATCH_POINTS],
  ]) {
    countsExactly(await underShading((pdf) => meshed(pdf, type, bytes, dict)), meshBytes(bytes, points), what);
  }
  // The keys by a reference, the mesh under a Flate layer, counted by what
  // the layer gives, and the mesh as the /Shading of a pattern.
  const byReference = (pdf) => Object.fromEntries(Object.keys(BITS).map((key) => [key, pdf.context.register(pdf.context.obj(8))]));
  countsExactly(await underShading((pdf) => meshed(pdf, 4, 120, byReference(pdf))), meshBytes(120, 40), 'each bits key by a reference');
  countsExactly(await underShading((pdf) => meshed(pdf, 4, zlib.deflateSync(Buffer.alloc(120)), { Filter: 'FlateDecode' })), meshBytes(120, 40), 'under a Flate layer');
  countsExactly(await pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, 1, pdf.context.obj({ Pattern: { P0: { PatternType: 2, Shading: meshed(pdf, 4, 120) } } })))), meshBytes(120, 40), "a pattern's /Shading");
  // A mesh of no data makes no point, and one that is a dictionary is
  // never read.
  for (const type of [4, 5, 6, 7]) {
    assert.equal(overCap(await underShading((pdf) => meshed(pdf, type, 0)), { maxDecoded: 0 }), 0, `a mesh of type ${type} with no data`);
    assert.equal(overCap(await underShading((pdf) => pdf.context.obj({ ShadingType: type, ColorSpace: 'DeviceGray' })), { maxDecoded: 0 }), 0, `a mesh of type ${type} that is a dictionary`);
  }
});

// What stands under a bits key that pdf.js's reader would read no bits by,
// or more than it reads at once.
const NO_BITS = [
  ['missing', () => undefined],
  ['a null', () => PDFNull],
  ['a reference to a null', (pdf) => pdf.context.register(PDFNull)],
  ['a name', () => PDFName.of('Eight')],
  ['nought', (pdf) => pdf.context.obj(0)],
  ['less than nought', (pdf) => pdf.context.obj(-8)],
  ['no whole number', (pdf) => pdf.context.obj(7.5)],
  ['33', (pdf) => pdf.context.obj(33)],
];

test('build issue 139: a mesh shading with a bits key that is no whole number from 1 to 32, of the keys pdf.js reads for its type, is refused as one that cannot be read, the key missing, a null, a reference to a null, a name, nought, less than nought, a fraction or 33, and one with each key at 1 or at 32, or by a reference to a number, is read', async () => {
  const keysOf = (type) => (type === 5 ? ['BitsPerCoordinate', 'BitsPerComponent'] : Object.keys(BITS));
  for (const type of [4, 5, 6, 7]) {
    for (const key of keysOf(type)) {
      for (const [what, value] of NO_BITS) {
        refusedAsUnreadable(await underShading((pdf) => meshed(pdf, type, 120, { [key]: value(pdf) })), `type ${type}, /${key} ${what}`);
      }
      // 32 bits a coordinate of a lattice is refused for another reason.
      for (const n of type === 5 && key === 'BitsPerCoordinate' ? [1, 31] : [1, 32]) {
        assert.equal(overCap(await underShading((pdf) => meshed(pdf, type, 120, { [key]: n }))), 0, `type ${type}, /${key} ${n}`);
        assert.equal(overCap(await underShading((pdf) => meshed(pdf, type, 120, { [key]: pdf.context.register(pdf.context.obj(n)) }))), 0, `type ${type}, /${key} ${n} by a reference`);
      }
    }
  }
  // A lattice has no flags, so pdf.js reads no /BitsPerFlag of it.
  for (const [what, value] of NO_BITS) {
    assert.equal(overCap(await underShading((pdf) => meshed(pdf, 5, 120, { BitsPerFlag: value(pdf) }))), 0, `a lattice whose /BitsPerFlag is ${what}`);
  }
});

test("build issue 139: cb-139a3's mesh that pdf.js never ends on, a free-form mesh of no bits a vertex over 8 bytes with no filter, is refused as one that cannot be read at the limits as shipped", asShipped(async () => {
  const pdf = await underShading((made) => meshed(made, 4, 8, { BitsPerFlag: 0, BitsPerCoordinate: 0, BitsPerComponent: 0 }));
  assert.throws(() => refuseOverCap(pdf, 'x.pdf'), UNREADABLE);
}));

test('build issue 139: a mesh that pdf.js can read without end though each bits key is in range is refused as one that cannot be read: a Coons or a tensor mesh whose /BitsPerFlag is 2 and whose /BitsPerComponent is odd, and a lattice whose /BitsPerCoordinate is 32, and the meshes one step from each are read', async () => {
  const under = (type, dict) => underShading((pdf) => meshed(pdf, type, 120, dict));
  for (const type of [6, 7]) {
    for (const odd of [1, 3, 31]) refusedAsUnreadable(await under(type, { BitsPerFlag: 2, BitsPerComponent: odd }), `type ${type}, a flag of 2 bits and a component of ${odd}`);
    for (const [flag, component] of [[2, 2], [2, 8], [2, 32], [1, 1], [3, 1], [4, 3], [8, 31]]) {
      assert.equal(overCap(await under(type, { BitsPerFlag: flag, BitsPerComponent: component })), 0, `type ${type}, a flag of ${flag} bits and a component of ${component}`);
    }
  }
  refusedAsUnreadable(await under(5, { BitsPerCoordinate: 32 }), 'a lattice of coordinates of 32 bits');
  refusedAsUnreadable(await under(5, { BitsPerCoordinate: 32, BitsPerComponent: 32 }), 'a lattice of coordinates and components of 32 bits');
  assert.equal(overCap(await under(5, { BitsPerCoordinate: 31, BitsPerComponent: 32 })), 0, 'a lattice of coordinates of 31 bits');
  // A free-form mesh lets the rest of a byte go after each vertex, and a
  // lattice has no flag, so neither is refused for the other's reason.
  assert.equal(overCap(await under(4, { BitsPerFlag: 2, BitsPerComponent: 1 })), 0, 'a free-form mesh, a flag of 2 bits and a component of 1');
  assert.equal(overCap(await under(4, { BitsPerCoordinate: 32, BitsPerComponent: 32 })), 0, 'a free-form mesh of coordinates of 32 bits');
  assert.equal(overCap(await under(5, { BitsPerFlag: 2, BitsPerComponent: 1 })), 0, 'a lattice with a /BitsPerFlag of 2 and a component of 1 bit');
  for (const type of [6, 7]) assert.equal(overCap(await under(type, { BitsPerCoordinate: 32 })), 0, `type ${type}, coordinates of 32 bits`);
});

test("build issue 139: a mesh shading whose bytes the page cap cannot read as pdf.js reads them is refused as one that cannot be read, under an image's filter, alone or after a layer that decodes, and a mesh whose stream alone puts its page over the cap is not read: its page is over the cap, also where a bits key of it is nought", async () => {
  const under = (dict, bytes = Buffer.alloc(120)) => underShading((pdf) => meshed(pdf, 4, bytes, dict));
  refusedAsUnreadable(await under({ Filter: 'DCTDecode' }), "under an image's filter");
  refusedAsUnreadable(await under({ Filter: ['FlateDecode', 'DCTDecode'] }, zlib.deflateSync(Buffer.alloc(120))), "under an image's filter after a Flate layer");
  // One decode of 120 bytes at a parse counts EACH times 120. At a cap
  // under that the page is over it, whatever the mesh's keys.
  const over = { maxDecoded: 120 * EACH - 1 };
  assert.equal(overCap(await under({}), over), 1, 'a mesh whose one decode is past the cap');
  assert.equal(overCap(await under({ BitsPerCoordinate: 0 }), over), 1, 'the same with a bits key of nought');
  refusedAsUnreadable(await under({ BitsPerCoordinate: 0 }), 'the same at a cap its one decode is within', { maxDecoded: 120 * EACH });
});

test('build issue 139: each parse of a mesh shading is charged STEPS_A_VERTEX for each point, and STEPS_A_RUN for each unit of one evaluation of its function and one conversion of its colour at each vertex of a free-form mesh or a lattice and at 4 colours a patch', async (t) => {
  assert.ok(Number.isInteger(cap.STEPS_A_VERTEX) && cap.STEPS_A_VERTEX > 0, `STEPS_A_VERTEX is ${cap.STEPS_A_VERTEX}`);
  const least = async (type, dict) => leastSteps(t, await underShading((pdf) => meshed(pdf, type, 120, dict(pdf))));
  // The same stream at 4 bits a coordinate is 60 vertices of a free-form
  // mesh, 20 more than at 8 bits, and 120 of a lattice, 60 more.
  assert.equal((await least(4, () => ({ BitsPerCoordinate: 4 }))) - (await least(4, () => ({}))), 20 * cap.STEPS_A_VERTEX, '20 more vertices of a free-form mesh');
  assert.equal((await least(5, () => ({ BitsPerCoordinate: 4 }))) - (await least(5, () => ({}))), 60 * cap.STEPS_A_VERTEX, '60 more vertices of a lattice');
  // 8 patches at 8 bits a coordinate and 14 at 4, each with those past the
  // end too.
  assert.equal((await least(6, () => ({ BitsPerCoordinate: 4 }))) - (await least(6, () => ({}))), 6 * PATCH_POINTS * cap.STEPS_A_VERTEX, '6 more patches of a Coons mesh');
  // A function of n elements under /C0 is 1 + n units an evaluation, and
  // each name of a DeviceN is a unit of the conversion.
  const fn = (pdf, n) => pdf.context.register(pdf.context.obj({ FunctionType: 2, N: 1, C0: zeros(n) }));
  const element = cap.STEPS_AN_ENTRY + cap.STEPS_AN_ELEMENT;
  for (const [what, type, colours] of [['a free-form mesh', 4, 40], ['a lattice', 5, 67], ['a Coons mesh', 6, 15 * 4], ['a tensor mesh', 7, 12 * 4]]) {
    assert.equal((await least(type, (pdf) => ({ Function: fn(pdf, 150) }))) - (await least(type, (pdf) => ({ Function: fn(pdf, 50) }))), 100 * (element + colours * cap.STEPS_A_RUN), `${what}, 100 more units of its function`);
    assert.equal((await least(type, (pdf) => ({ ColorSpace: deviceN(pdf, 200) }))) - (await least(type, (pdf) => ({ ColorSpace: deviceN(pdf, 100) }))), 100 * colours * cap.STEPS_A_RUN, `${what}, 100 more names of its colour space`);
  }
});

test("build issue 139: each parse of a mesh shading is charged the steps of its stream's count again and STEPS_A_PARSED_BYTE for each byte, so a second glyph procedure of the font adds them beside the mesh's points", async (t) => {
  // A second glyph procedure adds its own entries, which the same font
  // shows with the same stream under a /ShadingType that pdf.js makes no
  // shading of, and one more parse of the mesh: 120 bytes with no filter,
  // 40 vertices, in DeviceGray with no /Function, so no unit at a colour.
  const glyphs = (n, dict) => pdfOf((pdf, res) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, n, holding(pdf, meshed(pdf, 4, 120, dict)))));
  const second = async (dict) => leastSteps(t, await glyphs(2, dict)) - leastSteps(t, await glyphs(1, dict));
  const counted = cap.STEPS_A_STREAM + cap.STEPS_A_KEY_SET;
  assert.equal((await second({})) - (await second({ ShadingType: 8 })), counted + 120 * cap.STEPS_A_PARSED_BYTE + 40 * cap.STEPS_A_VERTEX, 'a second glyph procedure');
});

test("build issue 139: a second Type 3 font whose own /Resources name a mesh stream that the first font names adds the steps of its stream's count again and of the mesh's points, and no more, so the stream is read for its points once for the document", async (t) => {
  // The same difference as the test of a second glyph procedure, with a
  // font of its own for the second parse, since a glyph procedure's
  // parses of a mesh are one door and a font's own /Resources another.
  const fonts = (n, dict) => pdfOf((pdf, res) => {
    const one = meshed(pdf, 4, 120, dict);
    for (let i = 0; i < n; i++) setResource(pdf, res, 'Font', `T${i}`, fontOf(pdf, 1, holding(pdf, one)));
  });
  const second = async (dict) => leastSteps(t, await fonts(2, dict)) - leastSteps(t, await fonts(1, dict));
  const counted = cap.STEPS_A_STREAM + cap.STEPS_A_KEY_SET;
  assert.equal((await second({})) - (await second({ ShadingType: 8 })), counted + 120 * cap.STEPS_A_PARSED_BYTE + 40 * cap.STEPS_A_VERTEX, 'a second font');
});

test("build issue 139: cb-139a3's meshes that pdf.js took past build issue 34's memory aim on one page put their page over the cap at the limits as shipped: a free-form mesh of 1,000,000 vertices of a byte each, and Coons and tensor meshes of 2,000 patches, and meshes of a hundredth of each are read", asShipped(async () => {
  const small = { BitsPerFlag: 2, BitsPerCoordinate: 1, BitsPerComponent: 1 };
  const flate = (bytes) => zlib.deflateSync(Buffer.alloc(bytes));
  for (const [what, type, bytes, dict] of [
    ['1,000,000 vertices', 4, 1000000, small],
    ['2,000 patches of 29 bytes', 6, 2000 * 29, {}],
    ['2,000 patches of 37 bytes', 7, 2000 * 37, {}],
  ]) {
    assert.equal(overCap(await underShading((pdf) => meshed(pdf, type, flate(bytes), { ...dict, Filter: 'FlateDecode' }))), 1, what);
    assert.equal(overCap(await underShading((pdf) => meshed(pdf, type, flate(bytes / 100), { ...dict, Filter: 'FlateDecode' }))), 0, `a hundredth of ${what}`);
  }
}));

// Where pdf.js parses a mesh on the app's path (build issue 139): in a glyph procedure
// of a Type 3 font, and nowhere else.

// A Coons mesh of 2,000 patches of 29 bytes under a Flate layer, a lattice
// of 32 bits a coordinate, and both under the /ShadingType given in place
// of their own.
const PATCHES = 2000 * 29;
const coons = (pdf, dict = {}) => meshed(pdf, 6, zlib.deflateSync(Buffer.alloc(PATCHES)), { Filter: 'FlateDecode', ...dict });
const wideLattice = (pdf, dict = {}) => meshed(pdf, 5, 120, { BitsPerCoordinate: 32, ...dict });
const coonsAndLattice = (pdf, dict) => pdf.context.obj({ Sh0: coons(pdf, dict), Sh1: wideLattice(pdf, dict) });

test("build issue 139: a mesh shading that only a page's own content reaches counts as any shading stream does and is not read for its bits: a page whose own /Resources hold a Coons mesh of 2,000 patches and a lattice of 32 bits a coordinate is read at the limits as shipped, counts the lengths of the two streams alone, and takes the steps that the same streams take under a /ShadingType that pdf.js makes no shading of", async (t) => {
  const own = (dict) => pdfOf((pdf, res) => res.set(PDFName.of('Shading'), coonsAndLattice(pdf, dict)));
  const pdf = await own();
  assert.doesNotThrow(() => refuseOverCap(pdf, 'x.pdf'));
  countsExactly(pdf, PATCHES + 120, 'the two streams');
  assert.equal(leastSteps(t, pdf), leastSteps(t, await own({ ShadingType: 8 })), 'the steps of the same streams as no mesh');
});

// The dictionaries that only the glyph procedures of a Type 3 font are
// read with, the font's own /Resources and what they name, each as
// attach(pdf, resources, page, shading) puts the shading there, with how
// many content streams pdf.js reads with the dictionary.
const annotated = (pdf, page, resources) => page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [0, 0, 10, 10], AP: { N: form(pdf, { Resources: resources }) } })));
const ownFont = (pdf, res, resources, n = 1) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, n, pdf.context.obj(resources)));
// Names in the page's own /Resources a Type 3 font of n glyph procedures
// with no /Resources of its own, so the page's own dictionary lends itself
// to the font.
const bareFont = (pdf, res, n = 1) => setResource(pdf, res, 'Font', 'Bare', fontOf(pdf, n, null));
const PAINTED = [
  ["a Type 3 font's own /Resources, the font of three glyph procedures", (pdf, res, page, sh) => ownFont(pdf, res, { Shading: { Sh0: sh } }, 3), 3],
  ["a Type 3 font's own /Resources that name a font of two glyph procedures with no /Resources of its own", (pdf, res, page, sh) => ownFont(pdf, res, { Shading: { Sh0: sh }, Font: { Bare: fontOf(pdf, 2, null) } }), 3],
  ["the /Resources of a form that the font's own /Resources name, the font of three glyph procedures", (pdf, res, page, sh) => ownFont(pdf, res, { XObject: { Fm0: form(pdf, { Resources: holding(pdf, sh) }) } }, 3), 1],
  ["the same form where the page's own /Resources name it too, and name a font with no /Resources of its own before the font that has one", (pdf, res, page, sh) => {
    const drawn = form(pdf, { Resources: holding(pdf, sh) });
    bareFont(pdf, res);
    setResource(pdf, res, 'XObject', 'Fm0', drawn);
    ownFont(pdf, res, { XObject: { Fm0: drawn } });
  }, 1],
  ['the same where the page names the font that has a /Resources first', (pdf, res, page, sh) => {
    const drawn = form(pdf, { Resources: holding(pdf, sh) });
    ownFont(pdf, res, { XObject: { Fm0: drawn } });
    setResource(pdf, res, 'XObject', 'Fm0', drawn);
    bareFont(pdf, res);
  }, 1],
  ['the same form where the page names it too, so the walk reaches it from the page first', (pdf, res, page, sh) => {
    const drawn = form(pdf, { Resources: holding(pdf, sh) });
    setResource(pdf, res, 'XObject', 'Fm0', drawn);
    ownFont(pdf, res, { XObject: { Fm0: drawn } });
  }, 1],
  ['the /Resources of a form that such a form names', (pdf, res, page, sh) => ownFont(pdf, res, { XObject: { Fm0: form(pdf, { Resources: { XObject: { Fm1: form(pdf, { Resources: holding(pdf, sh) }) } } }) } }), 1],
  ["the /Resources of a pattern that is a stream, which the font's own name", (pdf, res, page, sh) => ownFont(pdf, res, { Pattern: { P0: stream(pdf, Buffer.alloc(0), { PatternType: 1, Resources: holding(pdf, sh) }) } }), 1],
  ["the /Resources of a soft mask's group form, which the font's own name", (pdf, res, page, sh) => ownFont(pdf, res, { ExtGState: { GS0: { Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: form(pdf, { Resources: holding(pdf, sh) }) } } } }), 1],
];
// The dictionaries that only the content of a page, a form or an
// appearance is read with, though the page has a Type 3 font, and those of
// streams pdf.js reads no content of with their own /Resources.
const NOT_PAINTED = [
  ["the page's own /Resources beside a font with a /Resources of its own", (pdf, res, page, sh) => {
    ownFont(pdf, res, {});
    setResource(pdf, res, 'Shading', 'Sh0', sh);
  }],
  ['the /Resources of a form the page names, beside such a font', (pdf, res, page, sh) => {
    ownFont(pdf, res, {});
    setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Resources: holding(pdf, sh) }));
  }],
  ["an appearance's /Resources with no font", (pdf, res, page, sh) => annotated(pdf, page, holding(pdf, sh))],
  ["an appearance's /Resources where the page's own name a font with no /Resources", (pdf, res, page, sh) => {
    setResource(pdf, res, 'Font', 'T3', fontOf(pdf, 1, null));
    annotated(pdf, page, holding(pdf, sh));
  }],
  ["a glyph procedure's own /Resources, which pdf.js does not read it with", (pdf, res, page, sh) => setResource(pdf, res, 'Font', 'T3', fontOf(pdf, 1, pdf.context.obj({}), () => stream(pdf, Buffer.alloc(0), { Resources: holding(pdf, sh) })))],
  ["the /Resources of a shading stream that the font's own /Resources name", (pdf, res, page, sh) => ownFont(pdf, res, { Shading: { Sh0: stream(pdf, Buffer.alloc(0), { ShadingType: 2, ColorSpace: 'DeviceGray', Resources: holding(pdf, sh) }) } })],
];
const placed = (attach, shading) => pdfOf((pdf, res, page) => attach(pdf, res, page, shading(pdf)));
// What one parse of a free-form mesh of 120 bytes, 40 vertices, counts.
const A_PARSE = 120 * EACH + 40 * BYTES_A_VERTEX;

test("build issue 139: a mesh shading is counted, and refused for its bits, in each dictionary that only the glyph procedures of a Type 3 font are read with, once for each content stream pdf.js reads with that dictionary: the font's own /Resources, also where they name a font with no /Resources of its own, and the /Resources of each form, pattern stream and group form of a soft mask under them, also where a dictionary that lends itself to a font with no /Resources names the form too", async () => {
  for (const [what, attach, times] of PAINTED) {
    refusedAsUnreadable(await placed(attach, wideLattice), `a lattice of 32 bits a coordinate in ${what}`);
    countsExactly(await placed(attach, (pdf) => meshed(pdf, 4, 120)), 120 + times * A_PARSE, `a free-form mesh in ${what}`);
  }
});

// The dictionaries that lend themselves to a Type 3 font with no /Resources
// of its own, and are no font's own, and the /Resources of what such a
// dictionary names. A glyph procedure of the font may paint a mesh there,
// and so may the content of the page, the form or the appearance, and the
// page cap does not read which. A row's third, where it has one, is how
// many glyph procedures its one font has, where that is not one.
const LENT = [
  ["the page's own /Resources, which name a font of three glyph procedures with no /Resources of its own", (pdf, res, page, sh) => {
    bareFont(pdf, res, 3);
    setResource(pdf, res, 'Shading', 'Sh0', sh);
  }, 3],
  ["the page's own /Resources, in which a graphics state names such a font", (pdf, res, page, sh) => {
    setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ Type: 'ExtGState', Font: [fontOf(pdf, 1, null), 12] }));
    setResource(pdf, res, 'Shading', 'Sh0', sh);
  }],
  ["an appearance's /Resources, which name such a font", (pdf, res, page, sh) => annotated(pdf, page, { Font: { T3: fontOf(pdf, 1, null) }, Shading: { Sh0: sh } })],
  ["a form's /Resources, which name such a font", (pdf, res, page, sh) => setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Resources: { Font: { T3: fontOf(pdf, 1, null) }, Shading: { Sh0: sh } } }))],
  ['the /Resources of a form that such a dictionary names', (pdf, res, page, sh) => {
    bareFont(pdf, res);
    setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Resources: holding(pdf, sh) }));
  }],
  ['the /Resources of a form that such a form names', (pdf, res, page, sh) => {
    bareFont(pdf, res);
    setResource(pdf, res, 'XObject', 'Fm0', form(pdf, { Resources: { XObject: { Fm1: form(pdf, { Resources: holding(pdf, sh) }) } } }));
  }],
  ['the /Resources of a pattern that is a stream, which such a dictionary names', (pdf, res, page, sh) => {
    bareFont(pdf, res);
    setResource(pdf, res, 'Pattern', 'P0', stream(pdf, Buffer.alloc(0), { PatternType: 1, Resources: holding(pdf, sh) }));
  }],
  ["the /Resources of a soft mask's group form, which such a dictionary names", (pdf, res, page, sh) => {
    bareFont(pdf, res);
    setResource(pdf, res, 'ExtGState', 'GS0', pdf.context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: form(pdf, { Resources: holding(pdf, sh) }) } }));
  }],
];
// The meshes that the page cap refuses as pdf.js would read them without
// end, or as it cannot read their bytes as pdf.js reads them.
const REFUSED_MESHES = [
  ['a free-form mesh of no bits a vertex', (pdf) => meshed(pdf, 4, 8, { BitsPerFlag: 0, BitsPerCoordinate: 0, BitsPerComponent: 0 })],
  ['a free-form mesh with no /BitsPerCoordinate', (pdf) => meshed(pdf, 4, 120, { BitsPerCoordinate: undefined })],
  ['a lattice of 32 bits a coordinate', wideLattice],
  ['a Coons mesh of a flag of 2 bits and a component of 1 bit', (pdf) => meshed(pdf, 6, 120, { BitsPerFlag: 2, BitsPerComponent: 1 })],
  ["a free-form mesh under an image's filter", (pdf) => meshed(pdf, 4, 120, { Filter: 'DCTDecode' })],
];

test("build issue 139: a mesh shading in a dictionary that only lends itself to a Type 3 font with no /Resources of its own, the page's, an appearance's or a form's, or in the /Resources of a form, a pattern stream or a group form under one, counts its stream alone, as in a dictionary no glyph procedure is read with, and is still refused as one that cannot be read where pdf.js would read it without end or the page cap cannot read its bytes", async () => {
  for (const [what, attach] of LENT) {
    countsExactly(await placed(attach, (pdf) => meshed(pdf, 4, 120)), 120, `a free-form mesh in ${what}`);
    for (const [which, mesh] of REFUSED_MESHES) refusedAsUnreadable(await placed(attach, mesh), `${which} in ${what}`);
  }
});

test("build issue 139: a mesh shading in a dictionary that only lends itself to a Type 3 font with no /Resources of its own is read for its bits whatever one parse of it would count, where its stream alone is within the page's cap, and is not read where its stream alone puts the page over the cap", async () => {
  const [, attach] = LENT[0];
  const nought = (pdf) => meshed(pdf, 4, 120, { BitsPerCoordinate: 0 });
  // One decode of 120 bytes at a parse counts EACH times 120, which is past
  // these caps, and the stream as the page reaches it counts 120.
  assert.ok(EACH > 1);
  refusedAsUnreadable(await placed(attach, nought), 'a bits key of nought, at a cap of the stream alone', { maxDecoded: 120 });
  assert.equal(overCap(await placed(attach, (pdf) => meshed(pdf, 4, 120)), { maxDecoded: 120 }), 0, 'the same mesh with each bits key in range');
  assert.equal(overCap(await placed(attach, nought), { maxDecoded: 119 }), 1, 'a bits key of nought, the stream alone past the cap');
});

// A page as a plotting library writes one: Type 3 fonts with no /Resources
// of their own, whose glyph procedures paint no shading, and in the page's
// own /Resources a free-form mesh of a flag of 8 bits, coordinates of 32
// and components of 8 in DeviceRGB, 12 bytes a vertex, under a Flate layer.
const plotted = (vertices, fonts, glyphs) => pdfOf((pdf, res) => {
  for (let f = 0; f < fonts; f++) setResource(pdf, res, 'Font', `T${f}`, fontOf(pdf, glyphs, null));
  setResource(pdf, res, 'Shading', 'Sh0', meshed(pdf, 4, zlib.deflateSync(Buffer.alloc(12 * vertices)), { Filter: 'FlateDecode', ColorSpace: 'DeviceRGB', BitsPerCoordinate: 32, Decode: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1] }));
});

for (const [what, vertices, fonts, glyphs] of [
  ['one Type 3 font of 60 glyph procedures with no /Resources of its own beside a mesh of 4,800 vertices in the page\'s own /Resources', 4800, 1, 60],
  ['5 such fonts of 30 glyph procedures beside a mesh of 120,000 vertices', 120000, 5, 30],
]) {
  test(`build issue 139: cb-139a3-3's page as a plotting library writes one is read at the limits as shipped, and counts the length of its mesh's stream alone: ${what}`, async () => {
    const pdf = await plotted(vertices, fonts, glyphs);
    asShipped(() => assert.doesNotThrow(() => refuseOverCap(pdf, 'x.pdf')))();
    // The page's own count, at a cap that may be under the floor of one font
    // in the sum, so with no charge to the sum for the fonts.
    countsExactly(pdf, 12 * vertices, what);
  });
}

test("build issue 139: a page as a plotting library writes one whose mesh has no /BitsPerComponent is refused as one that cannot be read at the limits as shipped", asShipped(async () => {
  const pdf = await pdfOf((made, res) => {
    setResource(made, res, 'Font', 'T0', fontOf(made, 60, null));
    setResource(made, res, 'Shading', 'Sh0', meshed(made, 4, zlib.deflateSync(Buffer.alloc(12 * 4800)), { Filter: 'FlateDecode', ColorSpace: 'DeviceRGB', BitsPerCoordinate: 32, BitsPerComponent: undefined }));
  });
  assert.throws(() => refuseOverCap(pdf, 'x.pdf'), UNREADABLE);
}));

test("build issue 139: a mesh shading in a dictionary that no glyph procedure is read with counts its stream alone and is not refused for its bits, on a page with a Type 3 font too: the page's own /Resources, a form's and an appearance's beside a font with a /Resources of its own, a glyph procedure's own and a shading stream's, and pages that each hold such a mesh and a font of their own keep nothing in the sum for the document", async () => {
  for (const [what, attach] of NOT_PAINTED) {
    assert.equal(overCap(await placed(attach, wideLattice), SMALL), 0, `a lattice of 32 bits a coordinate in ${what}`);
    countsExactly(await placed(attach, (pdf) => meshed(pdf, 4, 120)), 120, `a free-form mesh in ${what}`);
  }
  // Each page counts the 120 bytes of its mesh, which is less than one font
  // keeps, so the document needs what pdf.js keeps of the four pages' fonts,
  // at the charges as shipped (build issue 139), and no more. Four pages would keep
  // more than that between them if a mesh no glyph procedure paints were
  // summed.
  assert.ok(40 * BYTES_A_KEPT_POINT > 0 && fontKept() > 120);
  const [, attach] = NOT_PAINTED[0];
  const four = await eachPage(4, (pdf, res, i) => attach(pdf, res, null, meshed(pdf, 4, 120)));
  asShipped(() => {
    assert.equal(overCap(four, { maxDecoded: 4 * fontKept() }), 0, 'four pages, at a cap of their fonts');
    refusedAsUnreadable(four, 'four pages, one byte under their fonts', { maxDecoded: 4 * fontKept() - 1 });
  })();
});

test('build issue 139: the count of a mesh that a glyph procedure may paint does not lean on the route or the order of the walk: one /Resources that two forms under the font share counts once for each form, a form whose /Resources name the form itself ends, and a mesh at the end of a chain of forms longer than MOST_NESTED is counted and refused in the walk that goes nearest first', async () => {
  // Two forms under the font's own /Resources share one dictionary, which
  // pdf.js reads each form's content with.
  const shared = (pdf, res, page, sh) => {
    const both = pdf.context.register(holding(pdf, sh));
    ownFont(pdf, res, { XObject: { Fm0: form(pdf, { Resources: both }), Fm1: form(pdf, { Resources: both }) } });
  };
  countsExactly(await placed(shared, (pdf) => meshed(pdf, 4, 120)), 120 + 2 * A_PARSE, 'one dictionary under two forms');
  // A form whose own /Resources name it again.
  const ring = (pdf, res, page, sh) => {
    const own = pdf.context.obj({ Shading: { Sh0: sh } });
    const drawn = form(pdf, { Resources: own });
    own.set(PDFName.of('XObject'), pdf.context.obj({ Fm0: drawn }));
    ownFont(pdf, res, { XObject: { Fm0: drawn } });
  };
  countsExactly(await placed(ring, (pdf) => meshed(pdf, 4, 120)), 120 + A_PARSE, 'a form that names itself');
  refusedAsUnreadable(await placed(ring, wideLattice), 'a lattice of 32 bits a coordinate in a form that names itself');
  // A chain of MOST_NESTED + 1 forms, each named by the one before and by
  // the page, the first of them by the font's own /Resources too. The walk
  // depth first passes MOST_NESTED on its way down the chain, and the walk
  // nearest first finds each form 1 deep.
  const chained = (pdf, res, page, sh) => {
    const forms = [form(pdf, { Resources: holding(pdf, sh) })];
    for (let i = 0; i < MOST_NESTED; i++) forms.unshift(form(pdf, { Resources: { XObject: { Next: forms[0] } } }));
    // The page names the first of the chain first, so the walk depth first
    // goes down the whole chain from it.
    forms.forEach((drawn, i) => setResource(pdf, res, 'XObject', `Fm${i}`, drawn));
    ownFont(pdf, res, { XObject: { Fm0: forms[0] } });
  };
  countsExactly(await placed(chained, (pdf) => meshed(pdf, 4, 120)), 120 + A_PARSE, 'a mesh at the end of a chain of forms');
  refusedAsUnreadable(await placed(chained, wideLattice), 'a lattice of 32 bits a coordinate at the end of a chain of forms');
});

// What pdf.js keeps for the document of the shadings that glyph procedures
// send out (build issue 139): the meshes' part of the sum across pages.

// A function based shading of a grid of 11 by 11 points.
const GRID_POINTS = 121;
const gridded = (pdf) => shaded(pdf, { Matrix: [10, 0, 0, 10, 0, 0] });
// The shadings whose points pdf.js keeps, each with its points.
const SENT = [
  ['a function based shading', gridded, GRID_POINTS],
  ['a free-form mesh', (pdf) => meshed(pdf, 4, 120), 40],
  ['a lattice', (pdf) => meshed(pdf, 5, 120), 67],
  ['a Coons mesh', (pdf) => meshed(pdf, 6, 120), 15 * PATCH_POINTS],
  ['a tensor mesh', (pdf) => meshed(pdf, 7, 120), 12 * PATCH_POINTS],
];
// A Type 3 font of n glyph procedures whose own /Resources hold the shading.
const fontShading = (pdf, shading, n = 1) => fontOf(pdf, n, pdf.context.obj({ Shading: { Sh0: shading } }));
// A document of pages, each given by attach(pdf, resources, i).
const eachPage = (pages, attach) => pdfOf(...Array.from({ length: pages }, (_, i) => (pdf, res) => attach(pdf, res, i)));
// Asserts that the sum of a document of the pages make gives holds kept
// bytes for each page. pdf.js holds what it kept of the pages before a page
// while it reads that page, so the document needs of the cap what all its
// pages but the last keep and the last page's own count, or what all its
// pages keep where that is more. It is read at a cap of exactly that,
// refused as one that cannot be read at one byte fewer, and read there with
// a page fewer. once is what the sum holds once for the document beside
// what each page keeps, from the first page on: what pdf.js keeps of a
// Type 3 font that the pages share (build issue 139).
async function sumsEachPage(make, kept, what, pages = 3, once = 0) {
  const page = bytesOf(await make(1), true);
  const most = once + Math.max(pages * kept, (pages - 1) * kept + page);
  assert.equal(overCap(await make(pages), { maxDecoded: most }), 0, `${what}: ${pages} pages, at the cap`);
  refusedAsUnreadable(await make(pages), `${what}: ${pages} pages, one byte over`, { maxDecoded: most - 1 });
  assert.equal(overCap(await make(pages - 1), { maxDecoded: most - 1 }), 0, `${what}: one page fewer`);
}

test('build issue 139: the shadings that the glyph procedures of a Type 3 font may send out count to the sum for the document, BYTES_A_KEPT_POINT for each point of a function based shading or a mesh, once for each glyph procedure of the font: pages that each have a font of their own are read where their shadings and what pdf.js keeps of their fonts (build issue 139) are exactly the cap between them, the document is refused as one that cannot be read at a cap of one byte fewer, and one page fewer is read there', asShipped(async () => {
  assert.ok(Number.isInteger(BYTES_A_KEPT_POINT) && BYTES_A_KEPT_POINT > 0, `BYTES_A_KEPT_POINT is ${BYTES_A_KEPT_POINT}`);
  // Each page keeps its shading's points and its own font, at the charges
  // as shipped: the font's floor and the charge of each of its entries.
  for (const [what, shading, points] of SENT) {
    await sumsEachPage((pages) => eachPage(pages, (pdf, res) => setResource(pdf, res, 'Font', 'T3', fontShading(pdf, shading(pdf)))), points * BYTES_A_KEPT_POINT + fontKept(), what);
    await sumsEachPage((pages) => eachPage(pages, (pdf, res) => setResource(pdf, res, 'Font', 'T3', fontShading(pdf, shading(pdf), 3))), 3 * points * BYTES_A_KEPT_POINT + fontKept(3), `${what}, three glyph procedures`);
  }
  // An axial shading keeps nothing that counts, so 40 pages keep their 40
  // fonts alone.
  const axials = await eachPage(40, (pdf, res) => setResource(pdf, res, 'Font', 'T3', fontShading(pdf, axial(pdf, EXPONENTIAL))));
  assert.equal(overCap(axials, { maxDecoded: 40 * fontKept() }), 0, '40 pages that each send an axial shading, at a cap of their fonts');
  refusedAsUnreadable(axials, 'the same, one byte under their fonts', { maxDecoded: 40 * fontKept() - 1 });
}));

test('build issue 139: the shadings of pages that reach no Type 3 font count to each page alone, and so do those of pages that share one Type 3 font with a /Resources of its own after the first of them, since pdf.js parses the glyph procedures of a font once for the document, and keeps the font once (build issue 139)', asShipped(async () => {
  for (const [what, shading, points] of SENT) {
    const kept = points * BYTES_A_KEPT_POINT;
    const loose = (pages) => eachPage(pages, (pdf, res) => setResource(pdf, res, 'Shading', 'Sh0', shading(pdf)));
    const page = bytesOf(await loose(1));
    const pages = Math.ceil(page / kept) + 1;
    assert.equal(overCap(await loose(pages), { maxDecoded: page }), 0, `${what} on ${pages} pages with no font`);
    // One font for every page, made with the first page. A page counts
    // more with the font than with none where the shading is a mesh, which
    // is counted only where a glyph procedure may paint it.
    const shared = async (count) => {
      let font;
      return eachPage(count, (pdf, res) => setResource(pdf, res, 'Font', 'T3', (font ??= fontShading(pdf, shading(pdf)))));
    };
    // Each page after the first needs what the first sent, what pdf.js
    // keeps of the one font, at the charges as shipped, and its own count.
    // Sent again by each page, the fourth would need what three send, and
    // the font kept for each page, what three fonts keep.
    const withFont = bytesOf(await shared(1), true);
    const once = kept + fontKept();
    assert.equal(overCap(await shared(4), { maxDecoded: once + withFont }), 0, `${what} in a font that 4 pages share`);
    refusedAsUnreadable(await shared(4), `${what} in a font that 4 pages share, one byte over`, { maxDecoded: once + withFont - 1 });
  }
}));

test('build issue 139: a Type 3 font with no /Resources of its own sends the shadings of the dictionary it is set from, which the page cap does not know, so the shadings of each page that reaches such a font count to the sum, also where the pages share the font, and a page that reaches a font with a /Resources of its own for the first time counts its shadings after pages that reached other fonts, each font kept once for the document beside them (build issue 139)', asShipped(async () => {
  const [what, shading, points] = SENT[0];
  const kept = points * BYTES_A_KEPT_POINT;
  // The font has one glyph procedure, so the page's own dictionary is read
  // once for the page and once more for the glyph procedure.
  let bare;
  const lent = (pages) => {
    bare = undefined;
    return eachPage(pages, (pdf, res) => {
      setResource(pdf, res, 'Font', 'T3', (bare ??= fontOf(pdf, 1, null)));
      setResource(pdf, res, 'Shading', 'Sh0', shading(pdf));
    });
  };
  // The pages share the one font, which pdf.js keeps once for the document,
  // at the charges as shipped.
  await sumsEachPage(lent, 2 * kept, `${what} beside a shared font with no /Resources`, 3, fontKept());
  // Five pages share one font with a /Resources of its own, which holds
  // nothing, and then each page has a font of its own. Each page's own
  // dictionary holds the shading. The first page reaches the shared font
  // for the first time, so its shading counts to the sum, the four after it
  // add nothing, and each page with a new font adds its own.
  let first;
  const late = (fresh) => {
    first = undefined;
    return eachPage(5 + fresh, (pdf, res, i) => {
      setResource(pdf, res, 'Font', 'T3', i < 5 ? (first ??= fontOf(pdf, 1, pdf.context.obj({}))) : fontOf(pdf, 1, pdf.context.obj({})));
      setResource(pdf, res, 'Shading', 'Sh0', shading(pdf));
    });
  };
  // The last page needs what the first page and the first of the two new
  // fonts' pages sent, what pdf.js keeps of the shared font and of the
  // first new one, at the charges as shipped, and its own count. The
  // document needs what the three pages that send a shading sent and what
  // pdf.js keeps of the three fonts, where that is more. Had each of the
  // four pages after the first sent its shading too, either would be more.
  const page = bytesOf(await pdfOf((pdf, res) => setResource(pdf, res, 'Shading', 'Sh0', shading(pdf))));
  const aPage = kept + fontKept();
  const most = Math.max(3 * aPage, 2 * aPage + page);
  assert.equal(overCap(await late(2), { maxDecoded: most }), 0, 'five pages that share a font and two with a new one each, at the cap');
  refusedAsUnreadable(await late(2), 'the same, one byte over', { maxDecoded: most - 1 });
}));

test('build issue 139: a mesh in a dictionary that only lends itself to a Type 3 font with no /Resources of its own, or under one, counts nothing to the sum for the document, each kind of mesh on four pages, where a function based shading beside the mesh still counts its points for each page, so the sum holds what pdf.js keeps of the pages\' fonts alone (build issue 139)', asShipped(async () => {
  for (const [what, shading, points] of SENT.slice(1)) {
    // Each page counts the 120 bytes of its mesh alone, which is less than
    // one font keeps, so the document needs what pdf.js keeps of the four
    // pages' fonts, each page's its own, at the charges as shipped, and no
    // more. Four pages would keep more than that between them if the mesh
    // were summed.
    assert.ok(points * BYTES_A_KEPT_POINT > 0 && fontKept() > 120);
    for (const [where, attach, glyphs = 1] of LENT) {
      const pages = await pdfOf(...Array.from({ length: 4 }, () => (pdf, res, page) => attach(pdf, res, page, shading(pdf))));
      assert.equal(overCap(pages, { maxDecoded: 4 * fontKept(glyphs) }), 0, `${what} in ${where}, on four pages, at a cap of their fonts`);
      refusedAsUnreadable(pages, `${what} in ${where}, on four pages, one byte under their fonts`, { maxDecoded: 4 * fontKept(glyphs) - 1 });
    }
  }
  // The page's own dictionary is read once for the page and once more for
  // the font's one glyph procedure, so the grid's points are kept twice,
  // beside each page's own font.
  const both = (pages) => eachPage(pages, (pdf, res) => {
    bareFont(pdf, res);
    setResource(pdf, res, 'Shading', 'Sh0', gridded(pdf));
    setResource(pdf, res, 'Shading', 'Sh1', meshed(pdf, 4, 120));
  });
  await sumsEachPage(both, 2 * GRID_POINTS * BYTES_A_KEPT_POINT + fontKept(), 'a function based shading and a free-form mesh beside a font with no /Resources');
}));

test("build issue 139: cb-139a2's 8 grids of 513 by 513 points on each of 2 pages, each page's font with 8 glyph procedures, are refused as a file that cannot be read at the limits as shipped, where one such page is read", asShipped(async () => {
  const most = (pdf) => shaded(pdf, { Matrix: [512, 0, 0, 512, 0, 0] });
  const grids = (pages) => eachPage(pages, (pdf, res) => setResource(pdf, res, 'Font', 'T3', fontShading(pdf, most(pdf), 8)));
  assert.equal(overCap(await grids(1)), 0, 'one page');
  const two = await grids(2);
  assert.throws(() => refuseOverCap(two, 'x.pdf'), UNREADABLE);
}));

test('build issue 139: the kinds that the page cap did not count before the fonts and images of build issue 139 count their length now: a font file of 2 MiB and an image of 2 MiB each put their page over a cap of 64 KiB, and each page is read at a cap of exactly the stream and is over it at one byte less', async () => {
  const big = Buffer.alloc(2 ** 21);
  for (const [what, attach] of [
    ['a font file', (pdf, res) => setResource(pdf, res, 'Font', 'F0', pdf.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Abc', FontDescriptor: { Type: 'FontDescriptor', FontName: 'Abc', FontFile2: stream(pdf, big) } }))],
    ['an image', (pdf, res) => setResource(pdf, res, 'XObject', 'Im0', stream(pdf, big, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: 'DeviceGray' }))],
  ]) {
    const pdf = await pdfOf(attach);
    assert.equal(overCap(pdf, SMALL), 1, `${what}, at a cap of 64 KiB`);
    countsExactly(pdf, big.length, what);
  }
});
