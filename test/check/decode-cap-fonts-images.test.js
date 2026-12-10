'use strict';

// The page cap's count of a page's fonts and images (build issue 139): a font's
// streams, an image's streams, an inline image, the fonts of a form field's
// default resources, and what pdf.js keeps for the document of each Type 3
// font and of each image its glyph procedures draw. Every test reads a
// document pdf-lib loaded through overCap, as the app does before pdf.js
// opens the file.

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { PDFBool, PDFName, PDFNull, PDFNumber, PDFRef } = require('pdf-lib');
const cap = require('../../engine/check/decode-cap');
const content = require('../../engine/check/content');
const { stream, register, imageOf, frame, setResource, type3, withKept, NOTHING_KEPT, pdfOf, countsExactly, atBudget, leastBudget, shuffled } = require('./page-cap-objects');
const { pdfjsMakesBI, a85 } = require('./differential');

const { overCap, limits, pdfjsFrames, BYTES_AN_IMAGE_BYTE } = cap;

// What the sum for the document counts more for each draw and each group
// of a form on the glyph path (build issue 139) has its tests in
// decode-cap-draws.test.js. This file stands in no charge for the two,
// here, once, and puts nothing back, since the file's process ends with
// its tests. So each sum a test of this file gives holds the kinds of this
// file alone.
limits.kept = { ...limits.kept, draw: 0, group: 0 };

// What the sum for the document counts of a Type 3 font, for a test of the
// sum, which so fails by an assertion where the page cap holds none.
function keptCharges() {
  assert.ok(limits.kept, 'the page cap holds what the sum for the document counts of a Type 3 font');
  return limits.kept;
}

// The length of the stream that each test of one kind lets put a page over.
const SIZE = 2 ** 12;
const spaces = (n) => Buffer.alloc(n, 0x20);

const fontOf = (pdf, more) => register(pdf, { Type: 'Font', Subtype: 'TrueType', BaseFont: 'Test', ...more });
const formOf = (pdf, bytes) => stream(pdf, bytes, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] });
const annotate = (pdf, page, dict) => page.node.set(PDFName.of('Annots'), pdf.context.obj([register(pdf, { Type: 'Annot', Rect: [0, 0, 10, 10], ...dict })]));

const FRAME = frame(64, 64);
const FRAME_SIZE = pdfjsFrames(FRAME).size;
// Asserts that a document whose one counted stream is FRAME counts its
// frame: it is read at a cap of the frame's size, and at one byte less it
// is refused as unreadable, as a frame that alone is past the cap is (build issue 134).
function framedExactly(pdf, words = '') {
  assert.equal(overCap(pdf, { maxDecoded: FRAME_SIZE }), 0, `${words}: read at a cap of the frame`);
  assert.throws(() => overCap(pdf, { maxDecoded: FRAME_SIZE - 1 }), { code: 'UNREADABLE' }, `${words}: refused at one byte less`);
}

// Each place in which a font names a stream that pdf.js reads when it
// translates the font, as the font's entries around the stream s.
const FONT_PLACES = {
  'its /ToUnicode': (pdf, s) => ({ ToUnicode: s }),
  'its /Encoding': (pdf, s) => ({ Encoding: s }),
  'its /CIDToGIDMap': (pdf, s) => ({ CIDToGIDMap: s }),
  "its descriptor's /FontFile": (pdf, s) => ({ FontDescriptor: register(pdf, { FontFile: s }) }),
  "its descriptor's /FontFile2, the descriptor written in the font": (pdf, s) => ({ FontDescriptor: { FontFile2: s } }),
  "its descriptor's /FontFile3": (pdf, s) => ({ FontDescriptor: register(pdf, { FontFile3: s }) }),
  "its first descendant's /CIDToGIDMap": (pdf, s) => ({ Subtype: 'Type0', DescendantFonts: [register(pdf, { CIDToGIDMap: s })] }),
  "its first descendant's /ToUnicode, the array by a reference": (pdf, s) => ({ Subtype: 'Type0', DescendantFonts: register(pdf, [{ ToUnicode: s }]) }),
  "its first descendant's descriptor's /FontFile2": (pdf, s) => ({ Subtype: 'Type0', DescendantFonts: [register(pdf, { FontDescriptor: register(pdf, { FontFile2: s }) })] }),
  'the descriptor of a descendant written with no array': (pdf, s) => ({ Subtype: 'Type0', DescendantFonts: { FontDescriptor: { FontFile2: s } } }),
};

test('build issue 139: a font under /Font counts each stream pdf.js reads to translate it, in each place a font names one, so a page is read at a cap of exactly the stream and is over it at one byte less', async () => {
  for (const [place, entries] of Object.entries(FONT_PLACES)) {
    const pdf = await pdfOf((d, res) => setResource(d, res, 'Font', 'F0', fontOf(d, entries(d, stream(d, spaces(SIZE))))));
    countsExactly(pdf, SIZE, 1, place);
  }
});

test("build issue 139: a font that a graphics state's /Font names counts its streams as one under /Font does, and a font on the second page alone puts that page over", async () => {
  const state = await pdfOf((d, res) => setResource(d, res, 'ExtGState', 'G0', d.context.obj({ Font: [fontOf(d, { ToUnicode: stream(d, spaces(SIZE)) }), 12] })));
  countsExactly(state, SIZE);
  const second = await pdfOf(
    () => {},
    (d, res) => setResource(d, res, 'Font', 'F0', fontOf(d, { ToUnicode: stream(d, spaces(SIZE)) })),
  );
  countsExactly(second, SIZE, 2);
});

test('build issue 139: a stream counts once for each font dictionary that names it and once for a font dictionary that a page names twice', async () => {
  const twoFonts = await pdfOf((d, res) => {
    const file = stream(d, spaces(SIZE));
    setResource(d, res, 'Font', 'F0', fontOf(d, { FontDescriptor: { FontFile2: file } }));
    setResource(d, res, 'Font', 'F1', fontOf(d, { FontDescriptor: { FontFile2: file }, FirstChar: 1 }));
  });
  countsExactly(twoFonts, 2 * SIZE);
  const twoNames = await pdfOf((d, res) => {
    const font = fontOf(d, { ToUnicode: stream(d, spaces(SIZE)) });
    setResource(d, res, 'Font', 'F0', font);
    setResource(d, res, 'Font', 'F1', font);
    setResource(d, res, 'ExtGState', 'G0', d.context.obj({ Font: [font, 12] }));
  });
  countsExactly(twoNames, SIZE);
});

test('build issue 139: what a font names that is no stream is passed over: a name, a null, a reference to a null, a descriptor that is none, and the streams of a second descendant', async () => {
  const pdf = await pdfOf((d, res) => {
    const second = register(d, { ToUnicode: stream(d, spaces(SIZE)) });
    setResource(d, res, 'Font', 'F0', fontOf(d, { Encoding: 'Identity-H', ToUnicode: PDFNull, CIDToGIDMap: d.context.register(PDFNull), FontDescriptor: PDFNull }));
    setResource(d, res, 'Font', 'F1', fontOf(d, { FontDescriptor: d.context.register(PDFNull), DescendantFonts: [register(d, {}), second] }));
  });
  assert.equal(overCap(pdf, { maxDecoded: 1 }), 0);
});

test("build issue 139: a DCT layer in a font's file counts its frame, as build issue 134 counts one in a stream pdf.js reads", async () => {
  const pdf = await pdfOf((d, res) => setResource(d, res, 'Font', 'F0', fontOf(d, { FontDescriptor: { FontFile2: stream(d, FRAME, { Filter: 'DCTDecode' }) } })));
  assert.ok(FRAME_SIZE > FRAME.length);
  framedExactly(pdf);
  // With no frame counted the page would be read at the length of the data.
  const beside = await pdfOf((d, res) => {
    setResource(d, res, 'Font', 'F0', fontOf(d, { FontDescriptor: { FontFile2: stream(d, FRAME, { Filter: 'DCTDecode' }) } }));
    setResource(d, res, 'Font', 'F1', fontOf(d, { ToUnicode: stream(d, spaces(SIZE)) }));
  });
  countsExactly(beside, FRAME_SIZE + SIZE);
});

// Each stream of an image, as the image's own bytes and entries around the
// stream s, with what the image's own stream counts.
const IMAGE_PLACES = {
  'its data': (pdf, s) => ({ image: s, own: SIZE }),
  'its /SMask': (pdf, s) => ({ image: imageOf(pdf, spaces(1), { SMask: s }), own: 1 + SIZE }),
  'its /Mask': (pdf, s) => ({ image: imageOf(pdf, spaces(1), { Mask: s }), own: 1 + SIZE }),
  "the /JBIG2Globals of its /DecodeParms": (pdf, s) => ({ image: imageOf(pdf, spaces(1), { Filter: 'JBIG2Decode', DecodeParms: { JBIG2Globals: s } }), own: 1 + SIZE }),
  'the /JBIG2Globals of an array of /DecodeParms': (pdf, s) => ({ image: imageOf(pdf, spaces(1), { Filter: ['JBIG2Decode'], DecodeParms: [register(pdf, { JBIG2Globals: s })] }), own: 1 + SIZE }),
  'the /JBIG2Globals of its /DP': (pdf, s) => ({ image: imageOf(pdf, spaces(1), { F: 'JBIG2Decode', DP: { JBIG2Globals: s } }), own: 1 + SIZE }),
  "the /JBIG2Globals of its /SMask's parameters": (pdf, s) => ({ image: imageOf(pdf, spaces(1), { SMask: imageOf(pdf, spaces(1), { Filter: 'JBIG2Decode', DecodeParms: { JBIG2Globals: s } }) }), own: 2 + SIZE }),
};

test('build issue 139: an image under /XObject counts its data, its /SMask, its /Mask and the /JBIG2Globals its parameters name, so a page is read at a cap of exactly them and is over it at one byte less', async () => {
  for (const [place, build] of Object.entries(IMAGE_PLACES)) {
    let own;
    const pdf = await pdfOf((d, res) => {
      const made = build(d, place === 'its data' ? imageOf(d, spaces(SIZE)) : stream(d, spaces(SIZE), place.includes('Mask') && !place.includes('JBIG2') ? { Subtype: 'Image', Width: 1, Height: 1 } : {}));
      own = made.own;
      setResource(d, res, 'XObject', 'Im0', made.image);
    });
    countsExactly(pdf, own, 1, place);
  }
});

test("build issue 139: an image's DCT layer counts its frame where a Flate layer comes after it, since pdf.js decodes the frame as it fetches the image, and not where the DCT layer is the only one", async () => {
  for (const filters of [['DCTDecode', 'FlateDecode'], ['DCTDecode', 'FlateDecode', 'DCTDecode']]) {
    const pdf = await pdfOf((d, res) => setResource(d, res, 'XObject', 'Im0', imageOf(d, FRAME, { Filter: filters })));
    framedExactly(pdf, filters.join(' '));
  }
  const alone = await pdfOf((d, res) => setResource(d, res, 'XObject', 'Im0', imageOf(d, FRAME, { Filter: 'DCTDecode' })));
  countsExactly(alone, FRAME.length);
});

test("build issue 139: a page's own content under a DCT layer, a Flate layer and an outermost image filter counts the DCT layer's frame, since pdf.js decodes it as it builds the Flate layer", async () => {
  for (const outermost of ['CCITTFaxDecode', 'DCTDecode']) {
    const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, FRAME, { Filter: ['DCTDecode', 'FlateDecode', outermost] })));
    framedExactly(pdf, outermost);
  }
});

// A content stream of one inline image under the filters and data given.
const inlineOf = (filter, data, more = '/W 8 /H 8 /CS /G /BPC 8') => Buffer.concat([Buffer.from(`q BI ${more} ${filter} ID `, 'latin1'), data, Buffer.from('\nEI Q\n', 'latin1')]);
const FRAMED_INLINE = inlineOf('/F [/DCT /Fl]', FRAME);
// What a page counts for the glyph procedure's inline image of 8 by 8.
const INLINE_SIZED = 8 * 8 * 4 * BYTES_AN_IMAGE_BYTE;

test('build issue 139: an inline image under /F [/DCT /Fl] counts its frame in each content stream pdf.js reads: a page\'s own, a form, an appearance and a glyph procedure, where its decoded size counts too', async () => {
  const places = {
    "a page's own content": [(d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, FRAMED_INLINE)), 0],
    'a form': [(d, res) => setResource(d, res, 'XObject', 'Fm0', formOf(d, FRAMED_INLINE)), 0],
    'an appearance': [(d, res, page) => annotate(d, page, { Subtype: 'Square', AP: { N: formOf(d, FRAMED_INLINE) } }), 0],
    'a glyph procedure': [(d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, FRAMED_INLINE) })), INLINE_SIZED],
  };
  for (const [place, [attach, sized]] of Object.entries(places)) {
    const pdf = await pdfOf(attach);
    withKept(NOTHING_KEPT, () => countsExactly(pdf, FRAMED_INLINE.length + FRAME_SIZE + sized, 1, place));
  }
});

test('build issue 139: an inline image with a filter counts what its own filters decode to, and one with no filter counts nothing beside its content stream', async () => {
  const deflated = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  const filtered = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, deflated)));
  countsExactly(filtered, deflated.length + SIZE);
  const plain = inlineOf('', Buffer.alloc(64));
  const unfiltered = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, plain)));
  countsExactly(unfiltered, plain.length);
});

test("build issue 139: content.operators gives an inline image's EI where its data lies, from the byte after ID's white space to the last byte pdf.js gives the image, the EOI of one under DCT", () => {
  const [, image] = [...content.operators(FRAMED_INLINE)];
  assert.equal(image.op, 'EI');
  assert.ok(image.data, 'the lexer gives where the data of the inline image lies');
  const data = FRAMED_INLINE.subarray(image.data.start, image.data.end);
  assert.deepEqual(data, FRAME);
  assert.equal([...content.operators(Buffer.from('q 1 EI Q'))].find(({ op }) => op === 'EI').data, undefined);
});

// A word of n bytes that is no operator, as an element of the array that
// the operator TJ takes, so the token the lexer makes of it can be read.
const wordIn = (n) => Buffer.from(`[${'A'.repeat(n)}] TJ`, 'latin1');
const tokenOf = (bytes) => [...content.operators(bytes)][0].args[0][0];

test("build issue 139: content.operators builds of a word that is no operator at most the 128 bytes at which pdf.js's lexer throws, so a word of 128 bytes is given whole and a longer one as its first 128, and the operators after a long word are still read", () => {
  assert.equal(tokenOf(wordIn(128)).op, 'A'.repeat(128));
  assert.equal(tokenOf(wordIn(129)).op, 'A'.repeat(128));
  assert.equal(tokenOf(wordIn(2 ** 16)).op, 'A'.repeat(128));
  // A known operator still ends where one more byte would not make one, at
  // any length of the regular bytes after it.
  assert.deepEqual([...content.operators(Buffer.from(`0 0 1 1 re${'f'.repeat(200)} 5 w`, 'latin1'))].map(({ op }) => op), ['re', ...Array(200).fill('f'), 'w']);
  const after = [...content.operators(Buffer.concat([Buffer.from(`q ${'A'.repeat(2 ** 16)} `, 'latin1'), FRAMED_INLINE]))];
  assert.deepEqual(after.map(({ op }) => op), ['q', 'q', 'EI', 'Q']);
});

// An array of n numbers as the operand of TJ.
const numbersIn = (n) => Buffer.from(`[${'0 '.repeat(n)}] TJ`, 'latin1');
const BUILT = 1024;
const DEEP = 32;

test("build issue 139: content.operators builds at most 1,024 values of the operands of one operator, the elements of their arrays and the entries of their dictionaries together, and gives how many it passed over, so an array at the bound is whole and one past it is cut and counted, and an inline image's dictionary has the bound to itself", () => {
  const [whole] = [...content.operators(numbersIn(BUILT))];
  assert.equal(whole.args[0].length, BUILT);
  assert.equal(whole.passed, undefined);
  const [cut] = [...content.operators(numbersIn(3000))];
  assert.equal(cut.args[0].length, BUILT);
  assert.equal(cut.passed, 3000 - BUILT);
  // Thirty arrays of a hundred numbers in one array share the one bound, and
  // each number is either built or counted.
  const [nested] = [...content.operators(Buffer.from(`[${`[${'0 '.repeat(100)}] `.repeat(30)}] TJ`, 'latin1'))];
  assert.equal(content.leavesOf(nested.args) + nested.passed, 3000);
  assert.ok(content.leavesOf(nested.args) <= BUILT, `${content.leavesOf(nested.args)} numbers built`);
  // The entries of a dictionary count as an array's elements do.
  const entries = Array.from({ length: 2000 }, (_, i) => `/K${i} 0`).join(' ');
  const [marked] = [...content.operators(Buffer.from(`/a << ${entries} >> DP`, 'latin1'))];
  assert.equal(marked.args[1].size, BUILT);
  assert.equal(marked.passed, 2000 - BUILT);
  // Each operator has the bound to itself, and the count is of one operator.
  const [first, second] = [...content.operators(Buffer.concat([numbersIn(BUILT + 1), Buffer.from(' '), numbersIn(BUILT)]))];
  assert.deepEqual([first.passed, second.args[0].length, second.passed], [1, BUILT, undefined]);
  // The operands of one operator share it, the one it takes and one before.
  const [shared] = [...content.operators(Buffer.from(`[${'0 '.repeat(600)}] [${'0 '.repeat(600)}] TJ`, 'latin1'))];
  assert.deepEqual([shared.args[0].length, shared.passed], [BUILT - 600, 1200 - BUILT]);
  // An inline image's dictionary has it to itself, after operands that
  // took it all.
  const [image] = [...content.operators(Buffer.concat([numbersIn(BUILT).subarray(0, -3), Buffer.from(' '), FRAMED_INLINE.subarray(2)]))];
  assert.deepEqual([image.op, image.data.cut], ['EI', false]);
});

test('build issue 139: content.operators keeps of the operands that operators left over only the newest that hold 2,048 values between them, so of three arrays of 1,023 numbers left by three operators the two newest are there for a later operator and the oldest is not', () => {
  const left = (n) => `[${'0 '.repeat(n)}] q `;
  const ops = (bytes) => [...content.operators(Buffer.from(bytes, 'latin1'))].map(({ op }) => op);
  assert.deepEqual(ops(`${left(1023).repeat(3)}TJ TJ TJ`), ['q', 'q', 'q', 'TJ', 'TJ']);
  // Three arrays that hold 2,048 numbers between them are all there.
  assert.deepEqual(ops(`${left(1023)}${left(1023)}${left(2)}TJ TJ TJ`), ['q', 'q', 'q', 'TJ', 'TJ', 'TJ']);
  // An operand taken back from those left over makes room again.
  assert.deepEqual(ops(`${left(1023).repeat(2)}TJ ${left(1023)}TJ TJ`), ['q', 'q', 'TJ', 'q', 'TJ', 'TJ']);
});

test('build issue 139: content.operators builds arrays and dictionaries 32 deep and passes over what lies deeper, counting it, so 100,000 arrays nested end with no error and the operator after them is read', () => {
  const nest = (n, open = '[', close = ']') => Buffer.from(`${open.repeat(n)}5 ${close.repeat(n)} TJ 0 w`, 'latin1');
  const innermost = (v, n) => (n ? innermost(Array.isArray(v) ? v[0] : v.get('a'), n - 1) : v);
  const [built] = [...content.operators(nest(DEEP))];
  assert.equal(innermost(built.args[0], DEEP), 5);
  assert.equal(built.passed, undefined);
  const [deeper] = [...content.operators(nest(DEEP + 1))];
  assert.deepEqual(innermost(deeper.args[0], DEEP), []);
  assert.equal(deeper.passed, 1);
  // What is passed over is counted by the token, so a dictionary's key
  // counts beside its value.
  const [keyed] = [...content.operators(nest(DEEP + 1, '<</a ', '>>'))];
  assert.deepEqual(innermost(keyed.args[0], DEEP), new Map());
  assert.equal(keyed.passed, 2);
  const many = 100000;
  for (const [open, close, passed] of [['[', ']', 1], ['<</a ', '>>', many - DEEP + 1]]) {
    const read = [...content.operators(nest(many, open, close))];
    assert.deepEqual(read.map((found) => [found.op, found.passed]), [['TJ', passed], ['w', undefined]], open);
  }
});

test('build issue 139: a glyph procedure counts to the sum for the document each operand of an array longer than the lexer builds, so three fonts of one array of 3,000 numbers are read at a cap of exactly the three and refused at one byte less', async () => {
  const { font, proc, operator, operand } = keptCharges();
  const own = (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, numbersIn(3000)) }));
  keepsExactly(await pdfOf(own, own, own), 3 * (font + proc + operator + 3000 * operand), 'a font a page');
});

test('build issue 139: an inline image whose dictionary holds more values than the lexer builds is refused as unreadable, since a filter among those passed over would not be counted, and one whose dictionary is at the bound counts its frame', async () => {
  // The image's own five keys and the two filters make seven values.
  const keys = (n) => Array.from({ length: n }, (_, i) => `/K${i} 0`).join(' ');
  const page = (n) => pdfOf((d, res, p) => p.node.set(PDFName.of('Contents'), stream(d, inlineOf('/F [/DCT /Fl]', FRAME, `${keys(n)} /W 8 /H 8 /CS /G /BPC 8`))));
  const atBound = await page(BUILT - 7);
  assert.equal(overCap(atBound), 0);
  assert.throws(() => overCap(atBound, { maxDecoded: FRAME_SIZE - 1 }), { code: 'UNREADABLE' }, 'its frame is counted');
  const past = await page(BUILT - 6);
  assert.throws(() => overCap(past), { code: 'UNREADABLE' });
  const deep = await pdfOf((d, res, p) => p.node.set(PDFName.of('Contents'), stream(d, inlineOf(`/DP ${'['.repeat(DEEP)}<</JBIG2Globals 5>>${']'.repeat(DEEP)}`, FRAME))));
  assert.throws(() => overCap(deep), { code: 'UNREADABLE' }, 'a value nested deeper than the lexer builds');
});

// The steps of the search for BI in the n bytes of a content stream.
const soughtSteps = (n) => Math.ceil(n * cap.STEPS_A_SOUGHT_BYTE);
// Sets a page's /Contents to an array of a stream of each of the parts, a
// part that is no Buffer set there as it is.
const contentsOf = (d, page, parts) => page.node.set(PDFName.of('Contents'), d.context.obj(parts.map((part) => (Buffer.isBuffer(part) ? stream(d, part) : part))));

test('build issue 139: a content stream that is no glyph procedure is charged the search for BI by the byte, and where its dictionary names no form the read of its operators only where its bytes hold BI, in a string too, so a page of text is read at a budget of exactly its entries, its floors and the search, and one more with (BI) in it only at the read of its operators beside them', async () => {
  assert.ok(cap.STEPS_A_SOUGHT_BYTE > 0, `STEPS_A_SOUGHT_BYTE is ${cap.STEPS_A_SOUGHT_BYTE}`);
  const text = Buffer.from('q Q\n'.repeat(1000), 'latin1');
  const named = Buffer.concat([text, Buffer.from('(BI) Tj\n', 'latin1')]);
  const walked = 9 * cap.STEPS_AN_ENTRY + cap.STEPS_A_STREAM + 2 * cap.STEPS_A_KEY_SET;
  for (const [what, bytes, read] of [
    ['no BI', text, 0],
    ['BI in a string', named, Math.ceil(named.length * cap.STEPS_A_LEXED_BYTE)],
  ]) {
    const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, bytes)));
    const most = walked + soughtSteps(bytes.length) + read;
    atBudget(most, () => assert.equal(overCap(pdf), 0, what));
    atBudget(most - 1, () => assert.throws(() => overCap(pdf), { code: 'TOO_MUCH_WORK' }, what));
  }
});

// The steps a page whose /Contents is one stream with no filter is charged
// before the search: the page, read for its /Resources, that dictionary's
// six keys, the page's /Annots and its /Contents, then the stream's floor
// and the key set floors of its two counts.
const WALKED_ALONE = 9 * cap.STEPS_AN_ENTRY + cap.STEPS_A_STREAM + 2 * cap.STEPS_A_KEY_SET;
// Asserts that a page whose content is bytes is read at a budget of exactly
// WALKED_ALONE, the search and more steps, and refused at one step less.
async function searchedExactly(bytes, more, words) {
  const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, bytes)));
  const most = WALKED_ALONE + soughtSteps(bytes.length) + more;
  atBudget(most, () => assert.equal(overCap(pdf), 0, words));
  atBudget(most - 1, () => assert.throws(() => overCap(pdf), { code: 'TOO_MUCH_WORK' }, words));
}

test("build issue 139: the search passes over a BI where pdf.js's lexer could start no word, as in EXHIBIT, so a page of such text is charged the search alone, and only one such BI for each 256 bytes and one more, so a stream with more of them is read for its operators", async () => {
  const lexed = (bytes) => Math.ceil(bytes.length * cap.STEPS_A_LEXED_BYTE);
  const text = Buffer.from(`(EXHIBIT) Tj\n${'q Q\n'.repeat(64)}`.repeat(10), 'latin1');
  await searchedExactly(text, 0, 'EXHIBIT once in each 269 bytes');
  const padded = (inside) => Buffer.from(`${'zBI '.repeat(inside)}${'q Q\n'.repeat(64 - inside)}`, 'latin1');
  assert.equal(padded(2).length, 256);
  await searchedExactly(padded(2), 0, 'two in 256 bytes');
  await searchedExactly(padded(3), lexed(padded(3)), 'three in 256 bytes');
});

test("build issue 139: the search passes over a BI straight after a %, which pdf.js's lexer reads with the rest of its line as a comment, so a page with such a comment is charged the search alone", async () => {
  const text = Buffer.from(`%BI is no operator here\n${'q Q\n'.repeat(64)}`, 'latin1');
  assert.equal(await pdfjsMakesBI(text), false, 'pdf.js makes no inline image of the comment');
  await searchedExactly(text, 0, 'a comment that starts with BI');
});

test("build issue 139: the search takes a BI to start a word wherever pdf.js's lexer could start one, so an inline image counts what its filter decodes to at the start of a stream, and after white space, a delimiter, a number, a byte that is no ASCII character and a word the lexer knows", async () => {
  const image = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE))).subarray('q '.length);
  for (const before of ['', '\n', '(a)', '<41>', '[]', '/a ', '1', '.5', 'q', 'true', 'null', 'W*', 'EMC', '\x80']) {
    const bytes = Buffer.concat([Buffer.from(before, 'latin1'), image]);
    const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, bytes)));
    countsExactly(pdf, bytes.length + SIZE, 1, `after ${JSON.stringify(before)}`);
  }
});

test('build issue 139: the search gives one frozen object for each answer, whether the bytes hold BI with their first and their last byte, so two streams with the same answer hold the same object, and each of the 131,072 answers differs from every other and says what its own bytes hold', () => {
  const sought = (bytes) => cap.soughtIn(Buffer.from(bytes), { left: Infinity });
  const B = 0x42;
  const I = 0x49;
  const SPACE = 0x20;
  const given = new Map();
  for (const holds of [false, true]) {
    for (let first = 0; first < 256; first++) {
      for (let last = 0; last < 256; last++) {
        const middle = holds ? [SPACE, B, I, SPACE] : [SPACE];
        const answer = sought([first, ...middle, last]);
        if (answer.holds !== holds || answer.first !== first || answer.last !== last) assert.deepEqual(answer, { holds, first, last });
        if (given.has(answer)) assert.fail(`${JSON.stringify({ holds, first, last })} is given the object of ${given.get(answer)}`);
        given.set(answer, JSON.stringify({ holds, first, last }));
        // Other bytes between the same two, with the same answer.
        if (sought([first, ...middle, SPACE, last]) !== answer) assert.fail(`${given.get(answer)} is given a second object`);
        if (!Object.isFrozen(answer)) assert.fail(`${given.get(answer)} is not frozen`);
      }
    }
  }
  assert.equal(given.size, 2 * 256 * 256);
  const none = sought([]);
  assert.deepEqual(none, { holds: false });
  assert.equal(sought([]), none, 'no bytes: one object');
  assert.ok(Object.isFrozen(none), 'no bytes: frozen');
  assert.deepEqual(sought([B]), { holds: false, first: B, last: B });
});

test("build issue 139: wherever pdf.js's own lexer makes the word BI the search says the bytes hold it, with each byte before the BI and each byte after it, after each word the lexer knows, and in BIG, and it passes over the BI of EXHIBIT, where pdf.js makes none", async () => {
  const sought = (bytes) => cap.soughtIn(bytes, { left: Infinity }).holds;
  const B = 0x42;
  const I = 0x49;
  const cases = [];
  for (let b = 0; b < 256; b++) {
    for (const first of [0x20, 0x7a]) cases.push(Buffer.from([first, b, B, I, 0x20]), Buffer.from([first, B, I, b]), Buffer.from([first, b, B, I, b]));
  }
  assert.ok(content.KNOWN, 'content.js gives the words its lexer knows');
  for (const word of content.KNOWN) cases.push(Buffer.from(` ${word}BI `, 'latin1'), Buffer.from(`z${word}BI `, 'latin1'));
  for (const text of ['BI', '1BI', '1.BI', '-BI', '+BI', '.BI', '1eBI', 'q qBI', 'EIBI', 'zEIBI', '/NameBI', '<41>BI', '(a)BI', '[BI]', '<<BI>>', '%c\nBI', 'q)BI', '(BI) Tj']) cases.push(Buffer.from(text, 'latin1'));
  let made = 0;
  let passedOver = 0;
  for (const bytes of cases) {
    const makes = await pdfjsMakesBI(bytes);
    const holds = sought(bytes);
    if (makes) assert.ok(holds, `pdf.js makes BI of ${JSON.stringify(bytes.toString('latin1'))}`);
    made += makes ? 1 : 0;
    passedOver += holds ? 0 : 1;
  }
  assert.ok(made > 256 && passedOver > 256, `pdf.js made BI of ${made} of the cases and the search passed over ${passedOver}`);
  for (const [text, makes] of [
    ['BIG', true],
    [' BIG', true],
    ['qBIG', true],
    ['EXHIBIT', false],
    ['[(EXHIBIT)] TJ', false],
    ['LIABILITY', false],
  ]) {
    const bytes = Buffer.from(text, 'latin1');
    assert.equal(await pdfjsMakesBI(bytes), makes, `pdf.js on ${text}`);
    assert.equal(sought(bytes), makes, `the search on ${text}`);
  }
});

test("build issue 139: across the join of two streams an inline image counts wherever pdf.js's own lexer makes the word BI of the joined bytes, and nothing counts where it makes none, at each place the join may cut the bytes before the image's dictionary", async () => {
  const image = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE))).subarray('q '.length);
  for (const [before, makes] of [
    ['', true],
    ['q', true],
    ['1', true],
    ['(a)', true],
    ['z', false],
    ['EXHI', false],
  ]) {
    const bytes = Buffer.concat([Buffer.from(before, 'latin1'), image]);
    assert.equal(await pdfjsMakesBI(bytes), makes, `pdf.js after ${JSON.stringify(before)}`);
    for (let cut = 0; cut <= before.length + 'BI '.length; cut++) {
      const pdf = await pdfOf((d, res, page) => contentsOf(d, page, [bytes.subarray(0, cut), bytes.subarray(cut)]));
      countsExactly(pdf, bytes.length + (makes ? SIZE : 0), 1, `after ${JSON.stringify(before)}, cut at ${cut}`);
    }
  }
});

test("build issue 139: the streams of a page's /Contents array are read for inline images as pdf.js reads them, joined byte for byte, so an inline image counts what its filter decodes to where a B ends one stream and an I starts the next, with an empty stream and a null between them too, where a comment that one stream leaves open hides the next one's string, and where the join cuts the image's data in two", async () => {
  const whole = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  const cutAt = (i) => [whole.subarray(0, i), whole.subarray(i)];
  const shapes = {
    'a B that ends one stream and an I that starts the next': cutAt('q B'.length),
    'an empty stream and a null between the B and the I': [whole.subarray(0, 3), Buffer.alloc(0), PDFNull, whole.subarray(3)],
    'a comment that the first stream leaves open': [Buffer.from('q %', 'latin1'), Buffer.concat([Buffer.from('(\n', 'latin1'), whole.subarray(2)])],
    "the image's data cut in two": cutAt(whole.length - 20),
    'the same stream twice, a B at its end and an I at its start': [Buffer.concat([whole.subarray(3), Buffer.from('q B', 'latin1')])],
  };
  for (const [what, parts] of Object.entries(shapes)) {
    const twice = what.startsWith('the same stream twice');
    const pdf = await pdfOf((d, res, page) => {
      if (!twice) return contentsOf(d, page, parts);
      const s = stream(d, parts[0]);
      return contentsOf(d, page, [s, s]);
    });
    const bytes = parts.filter(Buffer.isBuffer).reduce((sum, part) => sum + part.length, 0);
    countsExactly(pdf, (twice ? 2 : 1) * bytes + SIZE, 1, what);
  }
});

test("build issue 139: the streams of a /Contents array with no BI in them or across a join are not read for their operators, so two streams of text are read at a budget under the read of their operators, and the same bytes with a B that ends the first and an I that starts the second are refused there as too much work", async () => {
  const text = Buffer.from('q Q\n'.repeat(25000), 'latin1');
  const under = Math.ceil(text.length * cap.STEPS_A_LEXED_BYTE);
  const plain = await pdfOf((d, res, page) => contentsOf(d, page, [text, text]));
  const joined = await pdfOf((d, res, page) => contentsOf(d, page, [Buffer.concat([text, Buffer.from('B', 'latin1')]), Buffer.concat([Buffer.from('I ', 'latin1'), text])]));
  atBudget(under, () => {
    assert.doesNotThrow(() => overCap(plain), 'two streams of text');
    assert.equal(overCap(plain), 0);
    assert.throws(() => overCap(joined), { code: 'TOO_MUCH_WORK' });
  });
});

test('build issue 139: a stream that one page reads alone and another joined in a /Contents array counts its inline image once for each page, whichever page comes first', async () => {
  const deflated = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  const text = Buffer.from('q Q\n', 'latin1');
  let s;
  const alone = (d, res, page) => page.node.set(PDFName.of('Contents'), (s ||= stream(d, deflated)));
  const joined = (d, res, page) => contentsOf(d, page, [(s ||= stream(d, deflated)), text]);
  countsExactly(await pdfOf(alone, joined), deflated.length + text.length + SIZE, 2, 'alone first');
  s = null;
  // The second page counts a form of 100 bytes too, so it is the larger.
  const aloneWithForm = (d, res, page) => {
    alone(d, res, page);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(100)));
  };
  const joinedWithNothing = (d, res, page) => contentsOf(d, page, [(s ||= stream(d, deflated)), Buffer.alloc(0)]);
  countsExactly(await pdfOf(joinedWithNothing, aloneWithForm), deflated.length + SIZE + 100, 2, 'joined first');
});


test("build issue 139: the frame of an inline image that a joined read finds is charged its steps once for each page that reads it, so a page that the join makes the image on is refused at half the budget of the same bytes in one stream, and a stream read alone on one page and joined on the next is read at two and a half times that budget, which three charges of the frame are past", async () => {
  const one = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, FRAMED_INLINE)));
  const least = leastBudget(one);
  // The budget of the one stream holds the steps of the frame, so the
  // budgets below are of the frame and not of the floors alone.
  const frameSteps = pdfjsFrames(FRAME).charged * cap.STEPS_A_SAMPLE;
  assert.ok(frameSteps > 0, `the steps of the frame are ${frameSteps}`);
  assert.ok(least > frameSteps, `the least budget of the one stream, ${least}, holds the ${frameSteps} steps of its frame`);
  const joined = await pdfOf((d, res, page) => contentsOf(d, page, [FRAMED_INLINE.subarray(0, 3), FRAMED_INLINE.subarray(3)]));
  atBudget(Math.floor(least / 2), () => assert.throws(() => overCap(joined), { code: 'TOO_MUCH_WORK' }, 'the frame the join makes'));
  atBudget(2 * least, () => assert.equal(overCap(joined), 0));
  let s;
  const alone = (d, res, page) => page.node.set(PDFName.of('Contents'), (s ||= stream(d, FRAMED_INLINE)));
  const beside = (d, res, page) => contentsOf(d, page, [(s ||= stream(d, FRAMED_INLINE)), Buffer.alloc(0)]);
  const both = await pdfOf(alone, beside);
  atBudget(Math.floor(2.5 * least), () => assert.equal(overCap(both), 0, 'two charges of the frame'));
  atBudget(Math.floor(1.5 * least), () => assert.throws(() => overCap(both), { code: 'TOO_MUCH_WORK' }, 'one charge of the frame'));
});

test('build issue 139: a stream with no BI that one page draws as a form and a later page reads as a glyph procedure counts its operators and operands to the sum for the document, since a glyph procedure is always read', async () => {
  const { font, proc, operator, operand } = keptCharges();
  let s;
  const bytes = Buffer.from('0 g 1 2 m n');
  const asForm = (d, res) => setResource(d, res, 'XObject', 'Fm0', (s ||= formOf(d, bytes)));
  const asGlyph = (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: (s ||= formOf(d, bytes)) }));
  // Two operators that build no path, g and n, and four operands: 0, 1, 2
  // and the operator m, which builds a path.
  const sum = font + proc + 2 * operator + 4 * operand;
  const pdf = await pdfOf(asForm, asGlyph);
  assert.equal(overCap(pdf, { maxDecoded: sum }), 0);
  assert.throws(() => overCap(pdf, { maxDecoded: sum - 1 }), { code: 'UNREADABLE' });
});

test('build issue 139: each inline image is charged an entry beside the bytes read, one with no filter and no dictionary too, so a page of 100 of them is read at a budget of exactly its entries, its floors, its bytes, 100 entries more and the 99 times pdf.js judges an EI by the bytes after it, and refused as too much work at one step less', async (t) => {
  const bare = Buffer.from('BI ID x EI\n'.repeat(100), 'latin1');
  const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, bare)));
  // The page, read for its /Resources, that dictionary's six keys, the
  // page's /Annots and its /Contents, then the stream's floor and the key
  // set floors of its two counts.
  const walked = 9 * cap.STEPS_AN_ENTRY + cap.STEPS_A_STREAM + 2 * cap.STEPS_A_KEY_SET;
  // pdf.js reads the bytes after the EI of each image but the last as
  // content, to judge that the EI ends the image. The last EI ends the stream.
  const most = walked + soughtSteps(bare.length) + Math.ceil(bare.length * cap.STEPS_A_LEXED_BYTE) + 100 * cap.STEPS_AN_ENTRY + 99 * cap.STEPS_A_JUDGED_EI;
  const before = limits.stepsMost;
  t.after(() => {
    limits.stepsMost = before;
  });
  limits.stepsMost = most;
  assert.equal(overCap(pdf), 0);
  limits.stepsMost = most - 1;
  assert.throws(() => overCap(pdf), { code: 'TOO_MUCH_WORK' });
});

test('build issue 139: an inline image after a word longer than any pdf.js reads is still counted, since the page cap reads on where pdf.js stops', async () => {
  const long = Buffer.concat([Buffer.from(`${'A'.repeat(2 ** 12)} `, 'latin1'), FRAMED_INLINE]);
  const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, long)));
  countsExactly(pdf, long.length + FRAME_SIZE);
});

test("build issue 139: a form field whose /Parent leads back to itself, at once or by a second field, ends the climb for its default resources with none, so the page is read and counts the AcroForm's font alone", async () => {
  for (const [words, ring] of [
    ['a field that is its own /Parent', 1],
    ["two fields that are each the other's /Parent", 2],
  ]) {
    const pdf = await pdfOf((d, res, page) => {
      const refs = Array.from({ length: ring }, () => d.context.nextRef());
      refs.forEach((ref, k) => d.context.assign(ref, d.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 10, 10], Parent: refs[(k + 1) % ring] })));
      page.node.set(PDFName.of('Annots'), d.context.obj([refs[0]]));
      d.catalog.set(PDFName.of('AcroForm'), d.context.obj({ DR: { Font: { F0: fontOf(d, { ToUnicode: stream(d, spaces(SIZE)) }) } } }));
    });
    countsExactly(pdf, SIZE, 1, words);
  }
});

test("build issue 139: a form field's annotation counts the fonts of its default resources, its own /DR, one a field above it holds and the AcroForm's, and an annotation that is no form field counts none", async () => {
  const procFont = (d) => type3(d, { a: stream(d, spaces(SIZE)) });
  const cases = {
    'its own /DR': [(d, res, page) => annotate(d, page, { Subtype: 'Widget', DR: { Font: { F0: procFont(d) } } }), SIZE],
    "the /DR of a field above it": [(d, res, page) => annotate(d, page, { Subtype: 'Widget', Parent: register(d, { Parent: register(d, { DR: { Font: { F0: fontOf(d, { ToUnicode: stream(d, spaces(SIZE)) }) } } }) }) }), SIZE],
    "the AcroForm's /DR": [
      (d, res, page) => {
        d.catalog.set(PDFName.of('AcroForm'), d.context.obj({ DR: { Font: { F0: procFont(d) } } }));
        annotate(d, page, { Subtype: 'Widget' });
      },
      SIZE,
    ],
  };
  for (const [place, [attach, count]] of Object.entries(cases)) {
    const pdf = await pdfOf(attach);
    withKept(NOTHING_KEPT, () => countsExactly(pdf, count, 1, place));
  }
  const noField = await pdfOf((d, res, page) => {
    d.catalog.set(PDFName.of('AcroForm'), d.context.obj({ DR: { Font: { F0: procFont(d) } } }));
    annotate(d, page, { Subtype: 'Square', DR: { Font: { F0: procFont(d) } } });
  });
  withKept(NOTHING_KEPT, () => assert.equal(overCap(noField, { maxDecoded: 1 }), 0));
});

const UNREADABLE = { code: 'UNREADABLE' };
// Asserts that the sum for the document is exactly sum: the document is
// read at a cap of sum and refused as unreadable at one byte less.
function keepsExactly(pdf, sum, words = '') {
  assert.equal(overCap(pdf, { maxDecoded: sum }), 0, `${words}: read at a cap of ${sum}`);
  assert.throws(() => overCap(pdf, { maxDecoded: sum - 1 }), UNREADABLE, `${words}: refused at a cap of ${sum - 1}`);
}

test('build issue 139: each Type 3 font counts to the sum for the document its floor, each entry of its /CharProcs and each operator and operand of its glyph procedures, so three pages with a font each are read at a cap of exactly the three and refused at one byte less, and a font that three pages share counts once', async () => {
  const { font, proc, operator, operand } = keptCharges();
  const own = (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from('0 g 1 2 m n')) }));
  // Two operators that build no path, g and n, and four operands: 0, 1, 2
  // and the operator m, which builds a path.
  const one = font + proc + 2 * operator + 4 * operand;
  keepsExactly(await pdfOf(own, own, own), 3 * one, 'a font a page');
  // A page after the first holds what the pages before kept beside its own
  // count, the 11 bytes of the glyph procedure.
  let shared;
  const same = (d, res) => setResource(d, res, 'Font', 'T3', (shared ||= type3(d, { a: stream(d, Buffer.from('0 g 1 2 m n')) })));
  keepsExactly(await pdfOf(same, same, same), one + 11, 'one font');
  const twoNames = await pdfOf((d, res) => {
    const glyph = stream(d, Buffer.from('n'));
    setResource(d, res, 'Font', 'T3', type3(d, { a: glyph, b: glyph }));
  });
  keepsExactly(twoNames, font + 2 * proc + 2 * operator, 'two names of one glyph procedure');
});

test("build issue 139: an image that a glyph procedure draws counts its decoded size to the sum for the document, once for each font whose glyph procedures draw it, from the font's own /Resources or from the dictionary that lends itself to a font with none, and an image that no glyph procedure draws counts nothing", async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 64;
  const rgba = SIDE * SIDE * 4;
  const picture = (d, more = {}) => imageOf(d, spaces(1), { Width: SIDE, Height: SIDE, ...more });
  const draws = (d) => stream(d, Buffer.from('/Im0 Do'));
  // One operator, Do, and one operand, its name.
  const drawing = font + proc + operator + operand;
  const own = (image) => (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: draws(d) }, { XObject: { Im0: image(d) } }));
  keepsExactly(await pdfOf(own(picture), own(picture)), 2 * (drawing + rgba * imageByte), 'an image a font');
  let shared;
  const sharing = own((d) => (shared ||= picture(d)));
  keepsExactly(await pdfOf(sharing, sharing), 2 * (drawing + rgba * imageByte), 'one image object for two fonts');
  // A glyph procedure that draws more names than the page cap keeps of one
  // content stream is taken to draw every image its dictionary names, and
  // one that draws that many names and not the image draws none.
  const names = (n) => Array.from({ length: n }, (_, i) => `/N${i} Do`).join(' ');
  const naming = (n) => pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from(names(n))) }, { XObject: { Im0: picture(d) } })));
  keepsExactly(await naming(1024), font + proc + 1024 * (operator + operand), 'as many names as are kept, none of them the image');
  keepsExactly(await naming(1025), font + proc + 1025 * (operator + operand) + rgba * imageByte, 'one name more than are kept');
  const twice = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: draws(d), b: draws(d) }, { XObject: { Im0: picture(d) } })));
  keepsExactly(twice, font + 2 * (proc + operator + operand) + rgba * imageByte, 'two glyph procedures that draw one image');
  const lent = await pdfOf((d, res) => {
    setResource(d, res, 'Font', 'T3', type3(d, { a: draws(d) }));
    setResource(d, res, 'XObject', 'Im0', picture(d));
    setResource(d, res, 'XObject', 'Im1', picture(d, { Width: 8 * SIDE }));
  });
  keepsExactly(lent, drawing + rgba * imageByte, 'a font with no /Resources, and an image beside it that nothing draws');
  const mask = await pdfOf(own((d) => picture(d, { ImageMask: true })));
  keepsExactly(mask, drawing + (SIDE / 8) * SIDE * imageByte, 'an image mask, at one bit a pixel');
  const masked = await pdfOf(own((d) => picture(d, { SMask: imageOf(d, spaces(1), { Width: 2 * SIDE, Height: SIDE }) })));
  keepsExactly(masked, drawing + 2 * rgba * imageByte, 'an image at the width of its /SMask');
});

test("build issue 139: an image that a glyph procedure draws counts to its page each byte of its decoded size BYTES_AN_IMAGE_BYTE times, with its stream once as pdf.js fetches it and once as it reads it, and so does a glyph procedure's inline image", async () => {
  assert.ok(BYTES_AN_IMAGE_BYTE > 0, `BYTES_AN_IMAGE_BYTE is ${BYTES_AN_IMAGE_BYTE}`);
  const SIDE = 16;
  const glyph = Buffer.from('/Im0 Do');
  const drawn = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, glyph) }, { XObject: { Im0: imageOf(d, spaces(3), { Width: SIDE, Height: SIDE }) } })));
  withKept(NOTHING_KEPT, () => countsExactly(drawn, glyph.length + 3 + 3 + SIDE * SIDE * 4 * BYTES_AN_IMAGE_BYTE));
  const undrawn = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from('n')) }, { XObject: { Im0: imageOf(d, spaces(3), { Width: SIDE, Height: SIDE }) } })));
  withKept(NOTHING_KEPT, () => countsExactly(undrawn, 1 + 3));
});

// A document of as many pages as given, each made by attach(pdf, resources).
const eachPage = (pages, attach) => pdfOf(...Array.from({ length: pages }, () => attach));

// Asserts that the pages are refused as a file that cannot be read at the
// cap and the charges as shipped, and are read with nothing kept of a Type 3
// font, so each page is within its own cap and only the sum for the
// document refuses them.
function refusedByTheSumAlone(pdf, words) {
  assert.throws(() => overCap(pdf), UNREADABLE, `${words}: refused`);
  withKept(NOTHING_KEPT, () => assert.equal(overCap(pdf), 0, `${words}: read with nothing kept`));
}

// Asserts that only the sum for the document refuses pages that attach
// makes, at the cap and the charges as shipped. Each page keeps kept bytes
// and counts page bytes to its own cap. pdf.js holds what it kept of the
// pages before a page while it reads that page, so a document needs of the
// cap what all its pages but the last keep and the last page's own count,
// or what all its pages keep where that is more. The fewest pages that need
// more than the cap are refused by the sum alone, and one page fewer is
// read.
async function onlyTheSumRefuses(attach, kept, page, words) {
  const needs = (n) => Math.max(n * kept, (n - 1) * kept + page);
  let pages = 2;
  while (needs(pages) <= limits.maxDecoded) pages++;
  refusedByTheSumAlone(await eachPage(pages, attach), `${words}, ${pages} pages`);
  assert.equal(overCap(await eachPage(pages - 1, attach)), 0, `${words}, ${pages - 1} pages: read`);
}

test('build issue 139: pages that each set a Type 3 font of their own, each page within its own cap, are refused as a file that cannot be read at the cap and the charges as shipped from the fewest pages whose fonts the sum for the document holds past the cap, and are read with one page fewer', async () => {
  const { font, proc, operator, operand } = keptCharges();
  const glyph = Buffer.from('0 g 1 2 m n');
  // Two operators that build no path, g and n, and four operands: 0, 1, 2
  // and the operator m, which builds a path.
  await onlyTheSumRefuses((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, glyph) })), font + proc + 2 * operator + 4 * operand, glyph.length, 'a font a page');
});

test("build issue 139: pages whose fonts each have a glyph procedure that draws an image of the font's own, each page within its own cap, are refused as a file that cannot be read at the cap and the charges as shipped from the fewest pages whose images the sum for the document holds past the cap, and are read with one page fewer: an image XObject, an inline image, and the image of 2,000 by 2,000 under Flate of build issue 177's limit 13, of which 30 pages and 100 pages are refused too", async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 1000;
  const rgba = SIDE * SIDE * 4;
  const fontOver = (glyph, res) => (d, holder) => setResource(d, holder, 'Font', 'T3', type3(d, { a: stream(d, glyph) }, res && res(d)));
  // One operator, Do, and one operand, its name. The image's stream of one
  // byte counts once as pdf.js fetches it and once as it reads it.
  const draws = Buffer.from('/Im0 Do');
  const drawn = fontOver(draws, (d) => ({ XObject: { Im0: imageOf(d, spaces(1), { Width: SIDE, Height: SIDE }) } }));
  await onlyTheSumRefuses(drawn, font + proc + operator + operand + rgba * imageByte, draws.length + 2 + rgba * BYTES_AN_IMAGE_BYTE, 'an image a page');
  // Three operators, q, EI and Q, and the five values of the image's
  // dictionary. The page counts what the image's filter decodes to.
  const inline = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIDE * SIDE * 3)), `/W ${SIDE} /H ${SIDE} /CS /RGB /BPC 8`);
  await onlyTheSumRefuses(fontOver(inline), font + proc + 3 * operator + 5 * operand + rgba * imageByte, inline.length + SIDE * SIDE * 3 + rgba * BYTES_AN_IMAGE_BYTE, 'an inline image a page');
  // The shape of build issue 177's limit 13: five operators, d0, q, cm, Do and Q, and
  // nine operands. The image's stream decodes to three bytes a pixel.
  const WIDE = 2000;
  const paints = Buffer.from('1000 0 d0 q 1000 0 0 1000 0 0 cm /Im0 Do Q');
  const zeros = zlib.deflateSync(Buffer.alloc(WIDE * WIDE * 3));
  const painted = fontOver(paints, (d) => ({ XObject: { Im0: imageOf(d, zeros, { Width: WIDE, Height: WIDE, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode' }) } }));
  await onlyTheSumRefuses(painted, font + proc + 5 * operator + 9 * operand + WIDE * WIDE * 4 * imageByte, paints.length + 2 * WIDE * WIDE * 3 + WIDE * WIDE * 4 * BYTES_AN_IMAGE_BYTE, "limit 13's image a page");
  for (const pages of [30, 100]) refusedByTheSumAlone(await eachPage(pages, painted), `limit 13's image a page, ${pages} pages`);
});

// What a glyph procedure reaches beside the names it draws (build issue 139): a tiling
// pattern of the content and the /Resources given, which it paints with by
// scn or SCN, and a graphics state whose soft mask's group form is the
// stream given, which it sets by gs. With NO_RESOURCES for the /Resources
// the stream has no such entry.
const NO_RESOURCES = null;
const resourcesOf = (resources) => (resources === NO_RESOURCES ? {} : { Resources: resources });
const tileOf = (d, bytes, resources = {}, more = {}) => stream(d, bytes, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, ...resourcesOf(resources), ...more });
const groupOf = (d, bytes, resources = {}, more = {}) => stream(d, bytes, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...resourcesOf(resources), ...more });
const maskedBy = (d, group) => d.context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: group } });
// A page whose Type 3 font has the one glyph procedure given and the
// /Resources that resources(d) makes, or none.
const glyphWith = (glyph, resources) => (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from(glyph)) }, resources && resources(d)));
// The two routes, each as the glyph procedure that takes it and the
// /Resources that lead a font by it to a stream of the content and the
// /Resources given.
const ROUTES = {
  'a tiling pattern that scn names': ['/P0 scn', (d, bytes, resources, more) => ({ Pattern: { P0: tileOf(d, bytes, resources, more) } })],
  'the group form of a soft mask that gs sets': ['/G0 gs', (d, bytes, resources, more) => ({ ExtGState: { G0: maskedBy(d, groupOf(d, bytes, resources, more)) } })],
};

test('build issue 139: a glyph procedure counts to the sum the image that the last operand of a Do names, so a Do after an operand too many counts the image and its one operand, and a Do whose name stands before a number counts the one operand and no image', async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 64;
  const rgba = SIDE * SIDE * 4;
  const drawing = (d) => ({ XObject: { Im0: imageOf(d, spaces(1), { Width: SIDE, Height: SIDE }) } });
  // One operator and the one operand it keeps.
  const naming = font + proc + operator + operand;
  // pdf.js takes the first operands off an operator that has too many
  // (EvaluatorPreprocessor.read, pdf.worker.mjs lines 37970 to 37973), so
  // the one Do keeps is its last, as content.operators gives it.
  for (const [words, glyph, sum] of [
    ['a Do with its one operand', '/Im0 Do', naming + rgba * imageByte],
    ['a Do after an operand too many', '1 /Im0 Do', naming + rgba * imageByte],
    ['a Do whose name stands before a number', '/Im0 1 Do', naming],
  ]) {
    keepsExactly(await pdfOf(glyphWith(glyph, drawing)), sum, words);
  }
});

test("build issue 139: an image that a tiling pattern or a soft mask's group form draws counts its decoded size to the sum for the document where a glyph procedure paints with the pattern by scn or SCN or sets the graphics state by gs, from the font's own /Resources or from the dictionary that lends itself to a font with none, and through a pattern, a group form and a form under the first, and counts nothing where no glyph procedure names the pattern or the graphics state, or names it by another operator", async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 64;
  const rgba = SIDE * SIDE * 4;
  const picture = (d, more = {}) => imageOf(d, spaces(1), { Width: SIDE, Height: SIDE, ...more });
  const drawing = (d) => ({ XObject: { Im0: picture(d) } });
  const draws = Buffer.from('/Im0 Do');
  // One operator and one operand, its name.
  const naming = font + proc + operator + operand;
  // What pdf.js keeps for the font of one parse of a stream that the
  // glyph procedure reaches and that holds one operator with its name.
  const listed = operator + operand;
  const tiled = (d) => ({ Pattern: { P0: tileOf(d, draws, drawing(d)) } });
  const stated = (d) => ({ ExtGState: { G0: maskedBy(d, groupOf(d, draws, drawing(d))) } });
  const under = (d) => ({ Pattern: { P1: tileOf(d, draws, drawing(d)) }, ExtGState: { G1: maskedBy(d, groupOf(d, draws, drawing(d))) }, XObject: { Fm1: groupOf(d, draws, drawing(d)) } });
  for (const [words, glyph, resources, sum] of [
    ['a pattern that scn names', '/P0 scn', tiled, naming + listed + rgba * imageByte],
    ['a pattern that SCN names', '/P0 SCN', tiled, naming + listed + rgba * imageByte],
    ["a pattern that scn names after a colour's numbers", '0.5 0.25 /P0 scn', tiled, naming + 2 * operand + listed + rgba * imageByte],
    ['a graphics state that gs names', '/G0 gs', stated, naming + listed + rgba * imageByte],
    ['a pattern that no operator names', 'n', tiled, font + proc + operator],
    ['a graphics state that no operator names', 'n', stated, font + proc + operator],
    ['a pattern that sh names', '/P0 sh', tiled, naming],
    ['a pattern that Do names', '/P0 Do', tiled, naming],
    ['a pattern that gs names', '/P0 gs', tiled, naming],
    ['a pattern that scn names before a number', '/P0 1 scn', tiled, naming + operand],
    ['a graphics state that scn names', '/G0 scn', stated, naming],
    ['a graphics state that Do names', '/G0 Do', stated, naming],
    // The stream reached holds three operators with a name each, and each
    // of the three streams under it one.
    ['a pattern that a pattern paints with, a graphics state it sets and a form it draws', '/P0 scn', (d) => ({ Pattern: { P0: tileOf(d, Buffer.from('/P1 scn /G1 gs /Fm1 Do'), under(d)) } }), naming + 6 * listed + 3 * rgba * imageByte],
    ['the same three under a group form', '/G0 gs', (d) => ({ ExtGState: { G0: maskedBy(d, groupOf(d, Buffer.from('/P1 scn /G1 gs /Fm1 Do'), under(d))) } }), naming + 6 * listed + 3 * rgba * imageByte],
    ['a pattern that is a dictionary', '/P0 scn', (d) => ({ Pattern: { P0: { PatternType: 2 } }, XObject: { Im0: picture(d) } }), naming],
    ['a graphics state with no soft mask', '/G0 gs', (d) => ({ ExtGState: { G0: { Type: 'ExtGState' } }, XObject: { Im0: picture(d) } }), naming],
    ['a graphics state whose soft mask is the name None', '/G0 gs', (d) => ({ ExtGState: { G0: { SMask: 'None' } }, XObject: { Im0: picture(d) } }), naming],
  ]) {
    keepsExactly(await pdfOf(glyphWith(glyph, resources)), sum, words);
  }
  const lent = await pdfOf((d, res) => {
    glyphWith('/P0 scn /G0 gs')(d, res);
    // The pattern holds each key by which a pattern names what it reaches,
    // so it takes nothing from the page's own /Resources (ruling 61).
    setResource(d, res, 'Pattern', 'P0', tileOf(d, draws, { ...drawing(d), Pattern: {}, ExtGState: {} }));
    setResource(d, res, 'ExtGState', 'G0', maskedBy(d, groupOf(d, draws, { XObject: { Im0: picture(d, { Width: 2 * SIDE }) } })));
    setResource(d, res, 'Pattern', 'P1', tileOf(d, draws, { XObject: { Im0: picture(d, { Width: 8 * SIDE }) } }));
    setResource(d, res, 'ExtGState', 'G1', maskedBy(d, groupOf(d, draws, { XObject: { Im0: picture(d, { Width: 8 * SIDE }) } })));
  });
  keepsExactly(lent, font + proc + 2 * (operator + operand) + 2 * listed + 3 * rgba * imageByte, 'a font with no /Resources, and a pattern and a graphics state beside it that nothing names');
});

test('build issue 139: an image that a pattern draws counts to the sum once for the font, where two of its glyph procedures paint with the pattern, where a glyph procedure draws the image too, and where three pages set the font', async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 64;
  const rgba = SIDE * SIDE * 4;
  const draws = Buffer.from('/Im0 Do');
  const paints = Buffer.from('/P0 scn');
  const tiled = (d, image = imageOf(d, spaces(1), { Width: SIDE, Height: SIDE })) => ({ Pattern: { P0: tileOf(d, draws, { XObject: { Im0: image } }) }, XObject: { Im0: image } });
  // What pdf.js keeps for the font of one parse of the pattern: its one
  // operator and that operator's name. Each glyph procedure that paints
  // with the pattern parses it once.
  const listed = operator + operand;
  const twice = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, paints), b: stream(d, paints) }, tiled(d))));
  keepsExactly(twice, font + 2 * (proc + operator + operand) + 2 * listed + rgba * imageByte, 'two glyph procedures that paint with one pattern');
  const both = await pdfOf(glyphWith('/P0 scn /Im0 Do', tiled));
  keepsExactly(both, font + proc + 2 * (operator + operand) + listed + rgba * imageByte, 'a glyph procedure that draws the image its pattern draws');
  // A page after the first holds what the pages before kept beside its own
  // count: the glyph procedure, the pattern's content, the image's stream
  // of one byte once as fetched and once as read, and its decoded size.
  let shared;
  const same = (d, res) => setResource(d, res, 'Font', 'T3', (shared ||= type3(d, { a: stream(d, paints) }, tiled(d))));
  keepsExactly(await pdfOf(same, same, same), font + proc + operator + operand + listed + rgba * imageByte + paints.length + draws.length + 2 + rgba * BYTES_AN_IMAGE_BYTE, 'one font on three pages');
});

test('build issue 139: a glyph procedure that paints with more pattern names, or sets more graphics state names, than the page cap keeps of one content stream is taken to name every pattern or every graphics state of its dictionary, and one that holds that many names of one kind names no more of another kind than it holds', async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 64;
  const rgba = SIDE * SIDE * 4;
  const draws = Buffer.from('/Im0 Do');
  const drawing = (d, width = SIDE) => ({ XObject: { Im0: imageOf(d, spaces(1), { Width: width, Height: SIDE }) } });
  // The pattern holds each key by which a pattern names what it reaches,
  // so it takes nothing from the font's own /Resources (ruling 61).
  const all = (d) => ({ Pattern: { P0: tileOf(d, draws, { ...drawing(d), Pattern: {}, ExtGState: {} }) }, ExtGState: { G0: maskedBy(d, groupOf(d, draws, drawing(d, 2 * SIDE))) }, XObject: { Fm0: groupOf(d, draws, drawing(d, 4 * SIDE)) } });
  const names = (n, op) => Array.from({ length: n }, (_, i) => `/N${i} ${op}`).join(' ');
  // What pdf.js keeps for the font of one parse of a stream reached: its
  // one operator and that operator's name. A glyph procedure with more
  // names than are kept parses a pattern once, since pdf.js keeps a
  // pattern for the parse that paints with it, and a group form or a form
  // once for each of its operators of the kind (drawnBy).
  const listed = operator + operand;
  for (const [op, widths, parses] of [
    ['scn', 1, 1],
    ['SCN', 1, 1],
    ['gs', 2, 1025],
    ['Do', 4, 1025],
  ]) {
    keepsExactly(await pdfOf(glyphWith(names(1024, op), all)), font + proc + 1024 * (operator + operand), `as many names as are kept by ${op}, none of them in the dictionary`);
    keepsExactly(await pdfOf(glyphWith(names(1025, op), all)), font + proc + 1025 * (operator + operand) + parses * listed + widths * rgba * imageByte, `one name more than are kept by ${op}`);
  }
  // 512 names by scn and 513 by SCN are 1,025 pattern names between them.
  keepsExactly(await pdfOf(glyphWith(`${names(512, 'scn')} ${names(513, 'SCN').replaceAll('/N', '/M')}`, all)), font + proc + 1025 * (operator + operand) + listed + rgba * imageByte, 'one pattern name more than are kept, by scn and SCN between them');
});

test("build issue 139: a tiling pattern that a glyph procedure paints with, and the group form of a soft mask it sets, count to the page as content that pdf.js reads: the stream once, the frame of its DCT layer, what an inline image's filter decodes to with the image's decoded size, and each image it draws with its stream once as fetched and once as read and its decoded size, and one that no glyph procedure names counts its stream alone", async () => {
  const SIDE = 16;
  const sized = SIDE * SIDE * 4 * BYTES_AN_IMAGE_BYTE;
  const draws = Buffer.from('/Im0 Do');
  const drawing = (d) => ({ XObject: { Im0: imageOf(d, spaces(3), { Width: SIDE, Height: SIDE }) } });
  const inline = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  assert.ok(FRAME_SIZE > FRAME.length);
  for (const [route, [glyph, leads]] of Object.entries(ROUTES)) {
    for (const [words, bytes, resources, more, named, unnamed] of [
      ['draws an image', draws, drawing, {}, draws.length + 3 + 3 + sized, draws.length + 3],
      ['holds an inline image under Flate', inline, () => ({}), {}, inline.length + SIZE + INLINE_SIZED, inline.length],
      ['holds an inline image under Flate and, in /Resources of its own, each key that names what it reaches', inline, () => ({ XObject: {}, Pattern: {}, ExtGState: {} }), {}, inline.length + SIZE + INLINE_SIZED, inline.length],
      ['is under a DCT layer', FRAME, () => ({}), { Filter: 'DCTDecode' }, FRAME_SIZE, FRAME.length],
    ]) {
      const reached = await pdfOf(glyphWith(glyph, (d) => leads(d, bytes, resources(d), more)));
      withKept(NOTHING_KEPT, () => countsExactly(reached, glyph.length + named, 1, `${route}, which ${words}`));
      const beside = await pdfOf(glyphWith('n', (d) => leads(d, bytes, resources(d), more)));
      withKept(NOTHING_KEPT, () => countsExactly(beside, 1 + unnamed, 1, `${route} of a glyph procedure that names nothing, which ${words}`));
    }
  }
});

test("build issue 139: a tiling pattern, and the group form of a soft mask, that the glyph procedures of two fonts on one page reach counts to the page as content once for each of the two, since pdf.js parses it in each, and its inline image's decoded size once for each font", async () => {
  const inline = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  for (const [route, [glyph, leads]] of Object.entries(ROUTES)) {
    const pdf = await pdfOf((d, res) => {
      const resources = leads(d, inline);
      for (const name of ['T3', 'T4']) setResource(d, res, 'Font', name, type3(d, { a: stream(d, Buffer.from(glyph)) }, resources));
    });
    withKept(NOTHING_KEPT, () => countsExactly(pdf, 2 * glyph.length + 2 * (inline.length + SIZE) + 2 * INLINE_SIZED, 1, route));
  }
});

test("build issue 139: a glyph procedure whose Flate layer pdf.js's own loop and zlib read as other bytes offers no bytes, so the page cap reads no operator of it and takes it to draw nothing, to paint with no pattern and to set no graphics state", async () => {
  const { font, proc } = keptCharges();
  const { readAhead } = require('../../fixtures/lib/flate-shapes');
  const naming = Buffer.from(' /Im0 Do /P0 scn /G0 gs');
  const data = readAhead(naming, 1);
  // zlib reads the two literals of the first block and then the operators.
  assert.ok(zlib.inflateSync(data).subarray(2).equals(naming), 'zlib reads the three operators');
  const draws = Buffer.from('/Im0 Do');
  const drawing = (d) => ({ XObject: { Im0: imageOf(d, spaces(1), { Width: 64, Height: 64 }) } });
  const pdf = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, data, { Filter: 'FlateDecode' }) }, { ...drawing(d), Pattern: { P0: tileOf(d, draws, drawing(d)) }, ExtGState: { G0: maskedBy(d, groupOf(d, draws, drawing(d))) } })));
  keepsExactly(pdf, font + proc, 'a glyph procedure that offers no bytes');
});

// The resources in force (build issue 139). pdf.js reads a form and a group form that
// has no /Resources with the dictionary in force, and a tiling pattern with
// its own /Resources and that dictionary merged key by key. So a stream
// that a glyph procedure reaches may draw an image that only the font's own
// /Resources name. Each stream below draws /Im0 and names no image itself.
test("build issue 139: a form or a group form with no /Resources of its own, and a tiling pattern whose own /Resources lack /XObject, /Pattern or /ExtGState, that a glyph procedure reaches is taken to draw every image, and to reach every form, pattern and graphics state, that the dictionary in force names under that key, and one with the key of its own takes nothing from the dictionary in force under it", async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 64;
  const rgba = SIDE * SIDE * 4;
  const picture = (d, widths = 1) => imageOf(d, spaces(1), { Width: widths * SIDE, Height: SIDE });
  const draws = Buffer.from('/Im0 Do');
  // One operator and one operand, its name.
  const naming = font + proc + operator + operand;
  // What a font's own /Resources name beside the stream reached: an image
  // one wide and a form that draws one eight wide, a pattern that draws
  // one two wide and a graphics state whose group form draws one four
  // wide.
  const beside = (d) => ({ XObject: { Im0: picture(d), Fm1: groupOf(d, draws, { XObject: { Im0: picture(d, 8) } }) }, Pattern: { P1: tileOf(d, draws, { XObject: { Im0: picture(d, 2) } }) }, ExtGState: { G1: maskedBy(d, groupOf(d, draws, { XObject: { Im0: picture(d, 4) } })) } });
  const merged = (d, more) => {
    const all = beside(d);
    for (const [key, value] of Object.entries(more)) Object.assign(all[key], value);
    return all;
  };
  const NOTHING = { XObject: {}, Pattern: {}, ExtGState: {} };
  const lacking = (key) => Object.fromEntries(Object.entries(NOTHING).filter(([k]) => k !== key));
  // What pdf.js keeps for the font of one parse of the stream reached: its
  // one operator and that operator's name. Its Do names an image, so it
  // leads to no parse of the streams that it is taken to reach for their
  // images, and the font keeps nothing of those.
  const listed = operator + operand;
  for (const [words, glyph, resources, widths, parses = 1] of [
    ['a form with no /Resources', '/Fm0 Do', (d) => merged(d, { XObject: { Fm0: groupOf(d, draws, NO_RESOURCES) } }), 15],
    ['a form whose /Resources is a name', '/Fm0 Do', (d) => merged(d, { XObject: { Fm0: groupOf(d, draws, 'None') } }), 15],
    ['a form with /Resources of its own that name nothing', '/Fm0 Do', (d) => merged(d, { XObject: { Fm0: groupOf(d, draws) } }), 0],
    ['a form with no /Resources that no glyph procedure draws', '/Fm9 Do', (d) => merged(d, { XObject: { Fm0: groupOf(d, draws, NO_RESOURCES) } }), 0, 0],
    ['a group form with no /Resources', '/G0 gs', (d) => merged(d, { ExtGState: { G0: maskedBy(d, groupOf(d, draws, NO_RESOURCES)) } }), 15],
    ['a group form with /Resources of its own that name nothing', '/G0 gs', (d) => merged(d, { ExtGState: { G0: maskedBy(d, groupOf(d, draws)) } }), 0],
    ['a pattern with no /Resources', '/P0 scn', (d) => merged(d, { Pattern: { P0: tileOf(d, draws, NO_RESOURCES) } }), 15],
    ['a pattern whose /Resources hold none of the three keys', '/P0 scn', (d) => merged(d, { Pattern: { P0: tileOf(d, draws, { ProcSet: ['PDF'] }) } }), 15],
    ['a pattern whose /Resources hold the three keys', '/P0 scn', (d) => merged(d, { Pattern: { P0: tileOf(d, draws, NOTHING) } }), 0],
    ['a pattern whose /Resources lack /XObject alone', '/P0 scn', (d) => merged(d, { Pattern: { P0: tileOf(d, draws, lacking('XObject')) } }), 9],
    ['a pattern whose /Resources lack /Pattern alone', '/P0 scn', (d) => merged(d, { Pattern: { P0: tileOf(d, draws, lacking('Pattern')) } }), 2],
    ['a pattern whose /Resources lack /ExtGState alone', '/P0 scn', (d) => merged(d, { Pattern: { P0: tileOf(d, draws, lacking('ExtGState')) } }), 4],
  ]) {
    keepsExactly(await pdfOf(glyphWith(glyph, resources)), naming + parses * listed + widths * rgba * imageByte, words);
  }
  // A font with no /Resources is read with the page's own, so a form with
  // none that its glyph procedure draws takes every image of the page.
  const lent = await pdfOf((d, res) => {
    glyphWith('/Fm0 Do')(d, res);
    setResource(d, res, 'XObject', 'Fm0', groupOf(d, draws, NO_RESOURCES));
    setResource(d, res, 'XObject', 'Im0', picture(d));
    setResource(d, res, 'XObject', 'Im1', picture(d, 2));
  });
  keepsExactly(lent, naming + listed + 3 * rgba * imageByte, 'a font with no /Resources that draws a form with none');
  // A font with no /Resources that the page and an annotation's appearance
  // both name is read with either dictionary. The form with none takes the
  // pattern of the dictionary that names it and not the other's, whichever
  // of the two holds it: the page's pattern draws an image two wide and the
  // appearance's one four wide. It is so too where the glyph procedure
  // draws more names than are kept, and so every form of either, once for
  // each of its Do operators.
  const names = Array.from({ length: 1025 }, (_, i) => `/N${i} Do`).join(' ');
  for (const [glyphOf, counted, how] of [
    ['/Fm0 Do', naming + listed, 'drawn by its name'],
    [names, font + proc + 1025 * (operator + operand) + 1025 * listed, 'with more names than are kept'],
  ]) {
    for (const [holder, widths] of [
      ['the page', 2],
      ['the appearance', 4],
    ]) {
      const lentTwice = await pdfOf((d, res, page) => {
        const lentTo = type3(d, { a: stream(d, Buffer.from(glyphOf)) });
        const bare = groupOf(d, draws, NO_RESOURCES);
        setResource(d, res, 'Font', 'T3', lentTo);
        setResource(d, res, 'Pattern', 'P1', tileOf(d, draws, { XObject: { Im0: picture(d, 2) } }));
        if (holder === 'the page') setResource(d, res, 'XObject', 'Fm0', bare);
        const held = { Font: { T3: lentTo }, Pattern: { P2: tileOf(d, draws, { XObject: { Im0: picture(d, 4) } }) }, XObject: holder === 'the page' ? {} : { Fm0: bare } };
        annotate(d, page, { Subtype: 'Square', AP: { N: groupOf(d, Buffer.from('n'), held) } });
      });
      keepsExactly(lentTwice, counted + widths * rgba * imageByte, `a font with no /Resources that two dictionaries name, the form with none in the /Resources of ${holder}, ${how}`);
    }
  }

  // A pattern that such a stream takes from the dictionary in force is
  // content that pdf.js reads, so an inline image in it counts what its
  // filter decodes to and its decoded size.
  const inline = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  const glyph = Buffer.from('/Fm0 Do');
  for (const [words, resources, sought] of [
    ['with no /Resources', NO_RESOURCES, SIZE + INLINE_SIZED],
    ['with /Resources of its own', {}, 0],
  ]) {
    const taken = await pdfOf(glyphWith(glyph, (d) => ({ XObject: { Fm0: groupOf(d, draws, resources) }, Pattern: { P1: tileOf(d, inline) } })));
    withKept(NOTHING_KEPT, () => countsExactly(taken, glyph.length + draws.length + inline.length + sought, 1, `a pattern beside a form ${words}`));
  }
});

test("build issue 139: a stream two levels under a glyph procedure takes the dictionary in force from the level between: a form with no /Resources under a form with its own takes that form's and not the font's, and one under a pattern takes, key by key, the pattern's own where the pattern holds the key and what the pattern was read with where it lacks it", async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const SIDE = 64;
  const rgba = SIDE * SIDE * 4;
  const picture = (d, widths = 1) => imageOf(d, spaces(1), { Width: widths * SIDE, Height: SIDE });
  const draws = Buffer.from('/Im0 Do');
  const naming = font + proc + operator + operand;
  // What pdf.js keeps for the font of one parse of each stream on the way
  // down: its one operator and that operator's name.
  const listed = operator + operand;
  const bare = (d) => groupOf(d, draws, NO_RESOURCES);
  const stated = (d, widths) => ({ G1: maskedBy(d, groupOf(d, draws, { XObject: { Im0: picture(d, widths) } })) });
  const underForm = await pdfOf(glyphWith('/Fm0 Do', (d) => ({ XObject: { Fm0: groupOf(d, Buffer.from('/Fm1 Do'), { XObject: { Fm1: bare(d), Im0: picture(d) } }), Im0: picture(d, 8) }, ExtGState: stated(d, 16) })));
  keepsExactly(underForm, naming + 2 * listed + rgba * imageByte, 'under a form with /Resources of its own');
  // The pattern holds /XObject and /Pattern and lacks /ExtGState, so the
  // form under it takes the pattern's image, one wide, and the font's
  // graphics state, four wide, and not the font's image, eight wide.
  const underPattern = await pdfOf(glyphWith('/P0 scn', (d) => ({ Pattern: { P0: tileOf(d, Buffer.from('/Fm1 Do'), { XObject: { Fm1: bare(d), Im0: picture(d) }, Pattern: {} }) }, XObject: { Im0: picture(d, 8) }, ExtGState: stated(d, 4) })));
  keepsExactly(underPattern, naming + 2 * listed + 5 * rgba * imageByte, 'under a pattern that lacks /ExtGState');
  // Two patterns down: the first lacks /XObject and holds a second, which
  // lacks /ExtGState, so the form under the second takes the font's image
  // by the first and the first's graphics state by the second.
  const second = (d) => tileOf(d, Buffer.from('/Fm1 Do'), { XObject: { Fm1: bare(d) }, Pattern: {} });
  const twoDown = await pdfOf(glyphWith('/P0 scn', (d) => ({ Pattern: { P0: tileOf(d, Buffer.from('/P1 scn'), { Pattern: { P1: second(d) }, ExtGState: stated(d, 2) }) }, XObject: { Im0: picture(d) }, ExtGState: stated(d, 16) })));
  keepsExactly(twoDown, naming + 3 * listed + 3 * rgba * imageByte, 'under two patterns');
});

test("build issue 139: what a form that a glyph procedure draws is taken to draw is found from what the walk recorded and charged nothing more, so a font whose glyph procedure draws a form that names 5 images, or 9, needs the same steps more of the budget than the same font whose glyph procedure draws no such form: one entry, the read of the operators of the form with the one draw that leads to it, the read of the form's own dictionary for a font written there, and the lookup of its /Group", async () => {
  for (const images of [5, 9]) {
    const each = Array.from({ length: images }, (_, i) => `Im${i}`);
    // The glyph procedure draws each image itself, so the form adds none
    // to what the font draws, and the lookup of its /Subtype is the one
    // entry. The count of the draws (drawnBy) reads the operators of the
    // form, one byte, from one more count of it, and charges the draw
    // that leads to the form as an entry. It reads the form's own
    // dictionary for a font written there, which is three entries more:
    // its /Resources, and the /Font and the /ExtGState of that. The
    // lookup of the form's /Group, for what pdf.js keeps of the draw
    // (repaintedBy), is one entry more.
    const fontThatDraws = (form) =>
      glyphWith(`${each.map((name) => `/${name} Do`).join(' ')} /${form} Do`, (d) => {
        const named = Object.fromEntries(each.map((name) => [name, imageOf(d, spaces(1))]));
        return { XObject: { ...named, Fm0: groupOf(d, Buffer.from('n'), { XObject: named }) } };
      });
    const drawn = leastBudget(await pdfOf(fontThatDraws('Fm0')));
    const undrawn = leastBudget(await pdfOf(fontThatDraws('Fm9')));
    assert.equal(drawn - undrawn, 6 * cap.STEPS_AN_ENTRY + cap.STEPS_A_KEY_SET + Math.ceil(cap.STEPS_A_LEXED_BYTE), `a form that names ${images} images`);
  }
});

test("build issue 139: the four files of ruling 61, one page whose Type 3 font's own /Resources name an image of 6,000 by 6,000 under Flate that its glyph procedure never draws, are over the cap as shipped where the glyph procedure draws a form with no /Resources that draws the image, paints with a pattern with none or with one that lacks /XObject, or sets a graphics state whose group form has none, and are read where the stream has /Resources of its own that name nothing", async () => {
  keptCharges();
  const WIDE = 6000;
  const zeros = zlib.deflateSync(Buffer.alloc(WIDE * WIDE * 3));
  const image = (d) => imageOf(d, zeros, { Width: WIDE, Height: WIDE, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode' });
  const draws = Buffer.from('q 10 0 0 10 0 0 cm /Im0 Do Q\n');
  const NOTHING = { XObject: {}, Pattern: {}, ExtGState: {} };
  for (const [words, glyph, reached] of [
    ['a form', '/Fm0 Do', (d, resources) => ({ XObject: { Fm0: groupOf(d, draws, resources) } })],
    ['a pattern', '/Pattern cs /P0 scn 0 0 10 10 re f', (d, resources) => ({ Pattern: { P0: tileOf(d, draws, resources) } })],
    ['a group form', '/G0 gs 0 0 10 10 re f', (d, resources) => ({ ExtGState: { G0: maskedBy(d, groupOf(d, draws, resources)) } })],
  ]) {
    const with_ = (resources) =>
      pdfOf(
        glyphWith(`10 0 d0 ${glyph}`, (d) => {
          const all = reached(d, resources);
          all.XObject = { ...all.XObject, Im0: image(d) };
          return all;
        }),
      );
    assert.equal(overCap(await with_(NO_RESOURCES)), 1, `${words} with no /Resources: page 1 is over the cap`);
    assert.equal(overCap(await with_(NOTHING)), 0, `${words} with /Resources of its own: read`);
    if (words === 'a pattern') assert.equal(overCap(await with_({ ProcSet: ['PDF'] })), 1, 'a pattern whose /Resources lack /XObject: page 1 is over the cap');
  }
});

test('build issue 139: an inline image whose dictionary holds a reference is refused as unreadable in a tiling pattern that a glyph procedure paints with, in the group form of a soft mask it sets, and in a pattern under either, and is read where no glyph procedure names the pattern or the graphics state', async () => {
  const referring = inlineOf('/F 1 0 R', zlib.deflateSync(Buffer.alloc(SIZE)));
  for (const [route, [glyph, leads]] of Object.entries(ROUTES)) {
    const places = {
      [route]: (d) => leads(d, referring),
      [`a pattern under ${route}`]: (d) => leads(d, Buffer.from('/P1 scn'), { Pattern: { P1: tileOf(d, referring) } }),
    };
    for (const [place, resources] of Object.entries(places)) {
      const reached = await pdfOf(glyphWith(glyph, resources));
      withKept(NOTHING_KEPT, () => assert.throws(() => overCap(reached), UNREADABLE, place));
      const beside = await pdfOf(glyphWith('n', resources));
      withKept(NOTHING_KEPT, () => assert.equal(overCap(beside), 0, `${place}, of a glyph procedure that names nothing`));
    }
  }
});

test("build issue 139: the probe's file of ruling 60, one page whose Type 3 font has a glyph procedure that paints with a tiling pattern that draws an image of 6,000 by 6,000 under Flate, is over the cap as shipped, and so is the same image under the group form of a soft mask that the glyph procedure sets, and each is read where the glyph procedure paints a square", async () => {
  keptCharges();
  const WIDE = 6000;
  const zeros = zlib.deflateSync(Buffer.alloc(WIDE * WIDE * 3));
  const drawing = (d) => ({ XObject: { Im0: imageOf(d, zeros, { Width: WIDE, Height: WIDE, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode' }) } });
  const draws = Buffer.from('q 10 0 0 10 0 0 cm /Im0 Do Q\n');
  for (const [route, [glyph, leads]] of Object.entries(ROUTES)) {
    const painted = await pdfOf(glyphWith(`10 0 d0 /Pattern cs ${glyph} 0 0 10 10 re f`, (d) => leads(d, draws, drawing(d))));
    assert.equal(overCap(painted), 1, `${route}: page 1 is over the cap`);
    const square = await pdfOf(glyphWith('10 0 d0 0 0 10 10 re f', (d) => leads(d, draws, drawing(d))));
    assert.equal(overCap(square), 0, `${route}, with a glyph procedure that paints a square: read`);
  }
});

// The three routes by which a glyph procedure reaches a stream that pdf.js
// reads as content for it: the two of ROUTES and a form that Do draws.
const REACHES = {
  ...ROUTES,
  'a form that Do draws': ['/Fm0 Do', (d, bytes, resources, more) => ({ XObject: { Fm0: groupOf(d, bytes, resources, more) } })],
};
// A content stream of one inline image of 8 by 8 with no filter, and the
// decoded size of that image.
const PLAIN_INLINE = inlineOf('', Buffer.alloc(64));
const PLAIN_SIZED = 8 * 8 * 4;
// What pdf.js keeps for a font of one parse of that stream where a glyph
// procedure of the font reaches it, beside the image: its three operators,
// q, EI and Q, and the four values of the image's dictionary.
const plainListed = ({ operator, operand }) => 3 * operator + 4 * operand;

test("build issue 139: an inline image in a stream that a glyph procedure reaches counts its decoded size to the sum for the document, as the glyph procedure's own does: in a tiling pattern it paints with, in the group form of a soft mask it sets and in a form it draws, in a pattern, a group form and a form under each of those, and in a form that only the resources in force lead to, and it counts nothing where no glyph procedure names the stream", async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  // One operator and one operand, its name.
  const naming = font + proc + operator + operand;
  // The decoded size of the image and what is kept of its stream's
  // operators, for one parse of the stream.
  const inlines = PLAIN_SIZED * imageByte + plainListed({ operator, operand });
  const under = (d) => ({ Pattern: { P1: tileOf(d, PLAIN_INLINE) }, ExtGState: { G1: maskedBy(d, groupOf(d, PLAIN_INLINE)) }, XObject: { Fm1: groupOf(d, PLAIN_INLINE) } });
  const EACH_KEY = { XObject: {}, Pattern: {}, ExtGState: {} };
  for (const [route, [glyph, leads]] of Object.entries(REACHES)) {
    keepsExactly(await pdfOf(glyphWith(glyph, (d) => leads(d, PLAIN_INLINE))), naming + inlines, route);
    keepsExactly(await pdfOf(glyphWith('n', (d) => leads(d, PLAIN_INLINE))), font + proc + operator, `${route}, of a glyph procedure that names nothing`);
    // The stream reached holds three operators with a name each.
    keepsExactly(await pdfOf(glyphWith(glyph, (d) => leads(d, Buffer.from('/P1 scn /G1 gs /Fm1 Do'), under(d)))), naming + 3 * (operator + operand) + 3 * inlines, `a pattern, a group form and a form under ${route}`);
    // The stream itself holds no inline image. The font's own /Resources
    // name a second form that holds one, which no operator the page cap
    // reads draws, so only the resources in force lead to it (ruling 61).
    const beside = (resources) =>
      pdfOf(
        glyphWith(glyph, (d) => {
          const all = leads(d, Buffer.from('n'), resources);
          all.XObject = { ...all.XObject, Fm1: groupOf(d, PLAIN_INLINE) };
          return all;
        }),
      );
    // The stream reached is parsed once and holds the one operator n. No
    // operator leads to the second form, so nothing is kept of its
    // operators, and its image counts where the resources in force lead to
    // it.
    keepsExactly(await beside(NO_RESOURCES), naming + operator + PLAIN_SIZED * imageByte, `a form beside ${route} with no /Resources`);
    keepsExactly(await beside(EACH_KEY), naming + operator, `a form beside ${route} with each key in /Resources of its own`);
  }
});

test('build issue 139: an inline image in a stream that a glyph procedure reaches counts to the sum once for each parse of the stream: twice where two glyph procedures of the font reach it, once where one reaches a pattern by two names and where three pages set the font, and once for each of two fonts that reach it, and its decoded size counts to the page twice where two glyph procedures reach the stream, which itself counts once for each of the two', async () => {
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const naming = font + proc + operator + operand;
  // The decoded size of the image and what is kept of its stream's
  // operators, for one parse of the stream.
  const inlines = PLAIN_SIZED * imageByte + plainListed({ operator, operand });
  for (const [route, [glyph, leads]] of Object.entries(REACHES)) {
    const twice = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from(glyph)), b: stream(d, Buffer.from(glyph)) }, leads(d, PLAIN_INLINE))));
    keepsExactly(twice, font + 2 * (proc + operator + operand) + 2 * inlines, `two glyph procedures that reach ${route}`);
    // The page counts the two glyph procedures, and the stream and the
    // decoded size of its inline image once for each of the two, since
    // pdf.js parses the stream in each and builds the image at each
    // parse (drawnBy, repaintedBy).
    withKept(NOTHING_KEPT, () => countsExactly(twice, 2 * glyph.length + 2 * PLAIN_INLINE.length + 2 * PLAIN_SIZED * BYTES_AN_IMAGE_BYTE, 1, `two glyph procedures that reach ${route}, to the page`));
    // A page after the first holds what the pages before kept beside its
    // own count: the glyph procedure, the stream it reaches and the decoded
    // size of the inline image.
    let shared;
    const same = (d, res) => setResource(d, res, 'Font', 'T3', (shared ||= type3(d, { a: stream(d, Buffer.from(glyph)) }, leads(d, PLAIN_INLINE))));
    keepsExactly(await pdfOf(same, same, same), naming + inlines + glyph.length + PLAIN_INLINE.length + PLAIN_SIZED * BYTES_AN_IMAGE_BYTE, `one font on three pages that reaches ${route}`);
    const fonts = await pdfOf((d, res) => {
      const resources = leads(d, PLAIN_INLINE);
      for (const name of ['T3', 'T4']) setResource(d, res, 'Font', name, type3(d, { a: stream(d, Buffer.from(glyph)) }, resources));
    });
    keepsExactly(fonts, 2 * (naming + inlines), `two fonts that reach ${route}`);
  }
  const names = await pdfOf(
    glyphWith('/P0 scn /P1 scn', (d) => {
      const tile = tileOf(d, PLAIN_INLINE);
      return { Pattern: { P0: tile, P1: tile } };
    }),
  );
  // pdf.js keeps a pattern by its reference for the parse that paints with
  // it, so the two names make one parse of the pattern.
  keepsExactly(names, font + proc + 2 * (operator + operand) + inlines, 'one pattern under two names');
});

test('build issue 139: an inline image in a form that a glyph procedure draws counts to the page each byte of its decoded size BYTES_AN_IMAGE_BYTE times beside what its filter decodes to, and so does one in a form under that form, and one in a form that no glyph procedure draws counts what its filter decodes to alone', async () => {
  const inline = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  const [glyph, leads] = REACHES['a form that Do draws'];
  const drawn = await pdfOf(glyphWith(glyph, (d) => leads(d, inline)));
  withKept(NOTHING_KEPT, () => countsExactly(drawn, glyph.length + inline.length + SIZE + INLINE_SIZED, 1, 'a form that a glyph procedure draws'));
  const undrawn = await pdfOf(glyphWith('n', (d) => leads(d, inline)));
  withKept(NOTHING_KEPT, () => countsExactly(undrawn, 1 + inline.length + SIZE, 1, 'a form that no glyph procedure draws'));
  const below = Buffer.from('/Fm1 Do');
  const nested = await pdfOf(glyphWith(glyph, (d) => leads(d, below, { XObject: { Fm1: groupOf(d, inline) } })));
  withKept(NOTHING_KEPT, () => countsExactly(nested, glyph.length + below.length + inline.length + SIZE + INLINE_SIZED, 1, 'a form under a form that a glyph procedure draws'));
});

test("build issue 139: a stream that a glyph procedure reaches whose Flate layer pdf.js's own loop and zlib read as other bytes offers no bytes, so the page cap reads no operator of it and counts no inline image of it to the sum, in a tiling pattern, a group form and a form", async () => {
  const { font, proc, operator, operand } = keptCharges();
  const { readAhead } = require('../../fixtures/lib/flate-shapes');
  const data = readAhead(PLAIN_INLINE, 1);
  // zlib reads the two literals of the first block and then the image.
  assert.ok(zlib.inflateSync(data).subarray(2).equals(PLAIN_INLINE), 'zlib reads the inline image');
  for (const [route, [glyph, leads]] of Object.entries(REACHES)) {
    keepsExactly(await pdfOf(glyphWith(glyph, (d) => leads(d, data, {}, { Filter: 'FlateDecode' }))), font + proc + operator + operand, route);
  }
});

test('build issue 139: the three files of ruling 63, one page whose Type 3 font has a glyph procedure that reaches a stream with an inline image of 6,000 by 6,000 under Flate, are over the cap as shipped where the stream is a tiling pattern it paints with, the group form of a soft mask it sets or a form it draws, and each is read where the image is 8 by 8', async () => {
  keptCharges();
  const holding = (side) => Buffer.concat([Buffer.from(`q 10 0 0 10 0 0 cm BI /W ${side} /H ${side} /CS /RGB /BPC 8 /F /Fl ID `, 'latin1'), zlib.deflateSync(Buffer.alloc(side * side * 3)), Buffer.from('\nEI Q', 'latin1')]);
  const wide = holding(6000);
  const small = holding(8);
  for (const [route, [glyph, leads]] of Object.entries(REACHES)) {
    const reaching = (bytes) => pdfOf(glyphWith(`10 0 d0 /Pattern cs ${glyph} 0 0 10 10 re f`, (d) => leads(d, bytes)));
    assert.equal(overCap(await reaching(wide)), 1, `${route}, 6,000 by 6,000: page 1 is over the cap`);
    assert.equal(overCap(await reaching(small)), 0, `${route}, 8 by 8: read`);
  }
});

// A Type 0 font over what its /DescendantFonts holds, below, with any entry
// of more beside or in place of its own. pdf.js takes such a font by the
// /Subtype of its first descendant (preEvaluateFont, pdf.worker.mjs lines
// 42741 to 42755), so over a Type 3 font it reads the glyph procedures and
// the /Resources of the Type 0 dictionary itself.
const compositeOf = (d, below, more = {}) => register(d, { Type: 'Font', Subtype: 'Type0', BaseFont: 'Test', Encoding: 'Identity-H', DescendantFonts: below, ...more });
const BELOW_TYPE3 = { Type: 'Font', Subtype: 'Type3' };
const BELOW_CID = { Type: 'Font', Subtype: 'CIDFontType2' };
const nameBy = (d, name) => d.context.register(PDFName.of(name));
const nullBy = (d) => d.context.register(PDFNull);

test("build issue 139: the review's file of ruling 66, one page whose Type 0 font has a Type 3 font as its first descendant and holds a glyph procedure that draws an image of 8,000 by 8,000 under Flate, is refused as a file that cannot be read at the caps as shipped, and the same file is read where the first descendant is a CIDFont", async () => {
  const WIDE = 8000;
  const zeros = zlib.deflateSync(Buffer.alloc(WIDE * WIDE * 3));
  const over = (below) =>
    pdfOf((d, res) => {
      const drawn = { XObject: { Im0: imageOf(d, zeros, { Width: WIDE, Height: WIDE, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode' }) } };
      const procs = { a: stream(d, Buffer.from('1000 0 0 0 750 750 d1 q 10 0 0 10 0 0 cm /Im0 Do Q')) };
      const first = register(d, { ...below, FontBBox: [0, 0, 750, 750], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: procs, FirstChar: 97, LastChar: 97, Widths: [1000] });
      setResource(d, res, 'Font', 'T0', compositeOf(d, [first], { CharProcs: procs, Resources: drawn }));
    });
  const type3Below = await over(BELOW_TYPE3);
  assert.throws(() => overCap(type3Below), UNREADABLE, 'over a Type 3 font: refused');
  assert.equal(overCap(await over(BELOW_CID)), 0, 'over a CIDFont: read');
});

test("build issue 139: a Type 0 font is refused by its first descendant as pdf.js reads each value on the way to it: the font's /Subtype, its /DescendantFonts, the first element of that array and the descendant's /Subtype, each written there, by a reference, as a null and by a reference to a null, and a descendant that is no array's first element", async () => {
  const REFUSED = true;
  const READ = false;
  const rows = {
    'a descendant by a reference in the array': [(d) => compositeOf(d, [register(d, BELOW_TYPE3)]), REFUSED],
    'a descendant written in the array': [(d) => compositeOf(d, [BELOW_TYPE3]), REFUSED],
    'a first element that is a null, before a Type 3 font': [(d) => compositeOf(d, [PDFNull, register(d, BELOW_TYPE3)]), READ],
    'a first element by a reference to a null, before a Type 3 font': [(d) => compositeOf(d, [nullBy(d), register(d, BELOW_TYPE3)]), READ],
    'a CIDFont first and a Type 3 font second': [(d) => compositeOf(d, [register(d, BELOW_CID), register(d, BELOW_TYPE3)]), READ],
    'a first element that is a stream whose dictionary says /Type3, which is no font to pdf.js': [(d) => compositeOf(d, [stream(d, Buffer.from('n'), BELOW_TYPE3)]), READ],
    'the array by a reference': [(d) => compositeOf(d, register(d, [register(d, BELOW_TYPE3)])), REFUSED],
    'a descendant written with no array': [(d) => compositeOf(d, BELOW_TYPE3), REFUSED],
    'a descendant by a reference with no array': [(d) => compositeOf(d, register(d, BELOW_TYPE3)), REFUSED],
    'a /DescendantFonts that is a null': [(d) => compositeOf(d, PDFNull), READ],
    'a /DescendantFonts by a reference to a null': [(d) => compositeOf(d, nullBy(d)), READ],
    "the descendant's /Subtype by a reference": [(d) => compositeOf(d, [register(d, { Subtype: nameBy(d, 'Type3') })]), REFUSED],
    "a descendant's /Subtype that is a null": [(d) => compositeOf(d, [register(d, { Subtype: PDFNull })]), READ],
    "a descendant's /Subtype by a reference to a null": [(d) => compositeOf(d, [register(d, { Subtype: nullBy(d) })]), READ],
    "a descendant's /Subtype by a reference to /CIDFontType2": [(d) => compositeOf(d, [register(d, { Subtype: nameBy(d, 'CIDFontType2') })]), READ],
    "the font's /Subtype by a reference": [(d) => compositeOf(d, [register(d, BELOW_TYPE3)], { Subtype: nameBy(d, 'Type0') }), REFUSED],
    "a font's /Subtype that is a null": [(d) => compositeOf(d, [register(d, BELOW_TYPE3)], { Subtype: PDFNull }), READ],
    "a font's /Subtype by a reference to a null": [(d) => compositeOf(d, [register(d, BELOW_TYPE3)], { Subtype: nullBy(d) }), READ],
    'a TrueType font that names a Type 3 font as its descendant': [(d) => compositeOf(d, [register(d, BELOW_TYPE3)], { Subtype: 'TrueType' }), READ],
    'a Type 3 font that names a Type 3 font as its descendant': [(d) => compositeOf(d, [register(d, BELOW_TYPE3)], { Subtype: 'Type3', CharProcs: {} }), READ],
  };
  // Every row is run before any is judged, so a failure names each row that
  // differs: the page that is over, or the code of what was thrown.
  const got = {};
  const expected = {};
  for (const [words, [font, refused]] of Object.entries(rows)) {
    const pdf = await pdfOf((d, res) => setResource(d, res, 'Font', 'F0', font(d)));
    expected[words] = refused ? UNREADABLE.code : 0;
    try {
      got[words] = overCap(pdf);
    } catch (error) {
      got[words] = error.code || error;
    }
  }
  assert.deepEqual(got, expected);
});

test("build issue 139: a Type 0 font whose first descendant is a Type 3 font is refused as unreadable in each place the walk reads a font, under /Font of a page, of a form and of a Type 3 font's own /Resources, as the font of a graphics state and under /Font of a form field's default resources, on the second page too, and is read in each place over a CIDFont", async () => {
  const places = {
    "a page's /Font": (font) => (d, res) => setResource(d, res, 'Font', 'F0', font(d)),
    "a form's /Font": (font) => (d, res) => setResource(d, res, 'XObject', 'X0', stream(d, Buffer.from('n'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: { Font: { F0: font(d) } } })),
    "the /Font of a Type 3 font's own /Resources": (font) => (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from('n')) }, { Font: { F0: font(d) } })),
    "a graphics state's /Font": (font) => (d, res) => setResource(d, res, 'ExtGState', 'G0', d.context.obj({ Font: [font(d), 12] })),
    "a form field's /DR": (font) => (d, res, page) => annotate(d, page, { Subtype: 'Widget', DR: { Font: { F0: font(d) } } }),
  };
  for (const [place, attach] of Object.entries(places)) {
    const refused = await pdfOf(attach((d) => compositeOf(d, [register(d, BELOW_TYPE3)])));
    assert.throws(() => overCap(refused), UNREADABLE, `${place}, over a Type 3 font: refused`);
    const second = await pdfOf(
      () => {},
      attach((d) => compositeOf(d, [register(d, BELOW_TYPE3)])),
    );
    assert.throws(() => overCap(second), UNREADABLE, `${place} of the second page, over a Type 3 font: refused`);
    const read = await pdfOf(attach((d) => compositeOf(d, [register(d, BELOW_CID)])));
    assert.equal(overCap(read), 0, `${place}, over a CIDFont: read`);
  }
});

test("build issue 139: the 6,693 pages of build issue 177's limit 12, each with a Type 3 font of its own whose one glyph procedure sets a Separation over a PostScript tint transform, each page within its own cap, are refused as a file that cannot be read at the cap and the charges as shipped, by what the sum for the document holds of their fonts alone", async () => {
  keptCharges();
  const TINT = '{ dup 0 lt { pop 0 } { dup 1 gt { pop 1 } if } ifelse dup 0.15 mul exch dup 1.0 mul exch dup 0.9 mul exch 0.05 mul }';
  const spot = (d, res) => {
    const tint = stream(d, Buffer.from(TINT), { FunctionType: 4, Domain: [0, 1], Range: [0, 1, 0, 1, 0, 1, 0, 1] });
    setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from('1000 0 d0 /CS0 cs 0.5 scn 0 0 100 100 re f')) }, { ColorSpace: { CS0: ['Separation', 'Spot', 'DeviceCMYK', tint] } }));
  };
  refusedByTheSumAlone(await eachPage(6693, spot), 'a font a page');
});

// A document of pages that all set one Type 3 font whose /CharProcs holds
// names names, each of the one glyph procedure of the bytes given.
const sharedBy = (names, bytes, pages = 1) => {
  let font;
  const set = (d, res) => {
    if (!font) {
      const glyph = stream(d, bytes);
      font = type3(d, Object.fromEntries(Array.from({ length: names }, (_, k) => [k ? `g${k}` : 'a', glyph])));
    }
    setResource(d, res, 'Font', 'T3', font);
  };
  return pdfOf(...Array.from({ length: pages }, () => set));
};

test('build issue 139: a glyph procedure of 1 MiB that 1,000 names of a /CharProcs share is refused as too much work, since pdf.js reads it once for each name', async () => {
  const pdf = await sharedBy(1000, spaces(2 ** 20));
  assert.throws(() => overCap(pdf), { code: 'TOO_MUCH_WORK' });
});

test('build issue 139: each name of a /CharProcs after the first that names a glyph procedure the font has counted is charged the read of its bytes once more, and a font that two pages set is charged so once for the document, and each such name is charged the steps the count of the glyph procedure took once more on each page', async () => {
  const glyph = Buffer.concat([spaces(SIZE), Buffer.from('n', 'latin1')]);
  const lexed = Math.ceil(glyph.length * cap.STEPS_A_LEXED_BYTE);
  // What the count of the glyph procedure took over the count of an empty
  // one: the search of its bytes for BI.
  const took = soughtSteps(glyph.length);
  // What one more name costs a font over what it costs one whose glyph
  // procedure is empty, which takes the steps of the walk out.
  const more = async (names, pages = 1) => {
    const [full, less, empty, emptyLess] = await Promise.all([sharedBy(names, glyph, pages), sharedBy(names - 1, glyph, pages), sharedBy(names, Buffer.alloc(0), pages), sharedBy(names - 1, Buffer.alloc(0), pages)]);
    return leastBudget(full) - leastBudget(less) - (leastBudget(empty) - leastBudget(emptyLess));
  };
  assert.equal(await more(2), lexed + took, 'the second name');
  assert.equal(await more(3), lexed + took, 'the third name');
  assert.equal(await more(2, 2), lexed + 2 * took, 'two pages that set the font');
  // Two names of two glyph procedures are each read once.
  const apart = (bytes) => pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, bytes), g1: stream(d, bytes) })));
  const one = (bytes) => pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, bytes) })));
  const [two, single, twoEmpty, singleEmpty] = await Promise.all([apart(glyph), one(glyph), apart(Buffer.alloc(0)), one(Buffer.alloc(0))]);
  const own = leastBudget(single) - leastBudget(singleEmpty);
  assert.equal(leastBudget(two) - leastBudget(twoEmpty), 2 * own, 'two glyph procedures');
});

test('build issue 139: a second name of a glyph procedure that offers no bytes is charged the read of no byte, since the page cap read none of its operators, so the second name costs its font what it costs a font whose glyph procedure is empty, and the steps that the count of the glyph procedure took over the count of an empty one', async () => {
  const { font, proc } = keptCharges();
  const { readAhead } = require('../../fixtures/lib/flate-shapes');
  const body = Buffer.from(' 0 0 10 10 re f');
  const data = readAhead(body, 1);
  // zlib reads the two literals of the first block and then the operators.
  assert.ok(zlib.inflateSync(data).subarray(2).equals(body), 'zlib reads the two operators');
  // A second page of content comes after the font's page, so the budget
  // found holds steps that are spent after the second name is charged.
  const namedBy = (names, bytes, dict) =>
    pdfOf(
      (d, res) => {
        const glyph = stream(d, bytes, dict);
        setResource(d, res, 'Font', 'T3', type3(d, Object.fromEntries(Array.from({ length: names }, (_, k) => [k ? `g${k}` : 'a', glyph]))));
      },
      (d, res, page) => contentsOf(d, page, [spaces(SIZE)]),
    );
  const [two, one, twoEmpty, oneEmpty] = await Promise.all([namedBy(2, data, { Filter: 'FlateDecode' }), namedBy(1, data, { Filter: 'FlateDecode' }), namedBy(2, Buffer.alloc(0)), namedBy(1, Buffer.alloc(0))]);
  const alone = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, data, { Filter: 'FlateDecode' }) })));
  keepsExactly(alone, font + proc, 'the glyph procedure offers no bytes, so no operator of it counts');
  const second = leastBudget(twoEmpty) - leastBudget(oneEmpty);
  assert.ok(second > 0, 'a second name costs the walk steps');
  // The second name is charged the steps of the one count once more
  // (drawnBy), which the font of one name shows over the empty one.
  const took = leastBudget(one) - leastBudget(oneEmpty);
  assert.ok(took > 0, 'the count of the Flate layer takes steps');
  assert.equal(leastBudget(two) - leastBudget(one), second + took);
});

test('build issue 139: the lexer counts the bytes of each string it passes as they are written, a literal string and a hex string, in an array, in a dictionary and past the values it builds, and gives the same operators with the count as without', () => {
  for (const [what, text, shown] of [
    ['a literal string', '(abc) Tj', 5],
    ['brackets inside and an escaped one', '(a(b)c\\)d) Tj', 10],
    ['a hex string', '<616263> Tj', 8],
    ['strings in an array', '[(ab) 1 <63>] TJ', 8],
    ['a string in a dictionary', '/a << /b (xyz) >> DP', 5],
    ['a literal string with no end', '(abc', 4],
    ['a hex string with no end', '<6162', 5],
    ['the operand of an operator pdf.js does not know', '(abc) zz', 5],
    ['no string', '1 0 0 1 0 0 cm << /a 1 >> /b gs', 0],
    ['a bracket in the data of an inline image', 'BI /W 1 /H 1 ID (((( EI Q', 0],
    ['more strings than the lexer builds', `[${'(a) '.repeat(BUILT + 10)}] TJ`, 3 * (BUILT + 10)],
  ]) {
    const bytes = Buffer.from(text, 'latin1');
    const counts = { shown: 0 };
    const counted = [...content.operators(bytes, counts)];
    assert.equal(counts.shown, shown, what);
    assert.deepEqual(counted, [...content.operators(bytes)], what);
  }
});

// The sum for the document of one Type 3 font whose one glyph procedure
// holds the operators, operands and bytes of strings given.
const keptOf = ({ operators, operands, shown }) => {
  const { font, proc, operator, operand, shownByte } = keptCharges();
  return font + proc + operators * operator + operands * operand + shown * shownByte;
};

test('build issue 139: each byte of a string in a glyph procedure counts to the sum for the document, so 20 fonts that each show 400 strings of 1,000 bytes that all differ are read at a cap of exactly their sum and refused at one byte less', async () => {
  assert.ok(keptCharges().shownByte > 0, `the charge for a byte of a string is ${keptCharges().shownByte}`);
  const glyphOf = (k) => Buffer.from(`BT /F0 1 Tf ${Array.from({ length: 400 }, (_, s) => `(${String(k * 400 + s).padStart(8, '0')}${'a'.repeat(992)})Tj `).join('')}ET`, 'latin1');
  const pdf = await pdfOf(...Array.from({ length: 20 }, (_, k) => (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, glyphOf(k)) }))));
  // BT, Tf, each Tj and ET, the two operands of Tf and the string of each
  // Tj, and each string as written, its 1,000 bytes between two brackets.
  keepsExactly(pdf, 20 * keptOf({ operators: 403, operands: 402, shown: 400 * 1002 }));
});

test("build issue 139: a string counts its bytes to the sum only in a glyph procedure: one of a literal string and a hex string counts both, and a page's own content with a string counts its length alone", async () => {
  assert.ok(keptCharges().shownByte > 0, `the charge for a byte of a string is ${keptCharges().shownByte}`);
  const glyph = await pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, Buffer.from('(abc) Tj <6162> Tj', 'latin1')) })));
  keepsExactly(glyph, keptOf({ operators: 2, operands: 2, shown: 5 + 6 }));
  const text = Buffer.from('(abc) Tj', 'latin1');
  const own = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, text)));
  countsExactly(own, text.length);
});


test("build issue 139: each kind counts the same whatever order the file holds its objects in: a font's stream, an image's streams, an inline image in a form and in an appearance, a form field's font, and what a glyph procedure draws, to its page and to the sum for the document", async () => {
  const SIDE = 16;
  const draws = Buffer.from('/Im0 Do');
  const drawing = (d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, draws) }, { XObject: { Im0: imageOf(d, spaces(3), { Width: SIDE, Height: SIDE }) } }));
  const cases = {
    "a font's file, its descriptor an object of its own": [(d, res) => setResource(d, res, 'Font', 'F0', fontOf(d, { FontDescriptor: register(d, { FontFile2: stream(d, spaces(SIZE)) }) })), SIZE],
    "a descendant font's /CIDToGIDMap and its descriptor's file": [
      (d, res) => setResource(d, res, 'Font', 'F0', fontOf(d, { Subtype: 'Type0', DescendantFonts: [register(d, { CIDToGIDMap: stream(d, spaces(SIZE)), FontDescriptor: register(d, { FontFile2: stream(d, spaces(SIZE)) }) })] })),
      2 * SIZE,
    ],
    'an image with an /SMask and a /Mask': [(d, res) => setResource(d, res, 'XObject', 'Im0', imageOf(d, spaces(SIZE), { SMask: imageOf(d, spaces(SIZE)), Mask: imageOf(d, spaces(SIZE)) })), 3 * SIZE],
    'an inline image in a form that a form draws': [(d, res) => setResource(d, res, 'XObject', 'Fm0', stream(d, Buffer.from('/Fm1 Do'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: { XObject: { Fm1: formOf(d, FRAMED_INLINE) } } })), 7 + FRAMED_INLINE.length + FRAME_SIZE],
    'an inline image in an appearance': [(d, res, page) => annotate(d, page, { Subtype: 'Square', AP: { N: formOf(d, FRAMED_INLINE) } }), FRAMED_INLINE.length + FRAME_SIZE],
    "a form field's font": [(d, res, page) => annotate(d, page, { Subtype: 'Widget', Parent: register(d, { DR: { Font: { F0: fontOf(d, { ToUnicode: stream(d, spaces(SIZE)) }) } } }) }), SIZE],
    'a glyph procedure with an inline image': [(d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, FRAMED_INLINE) })), FRAMED_INLINE.length + FRAME_SIZE + INLINE_SIZED],
    'an image that a glyph procedure draws': [drawing, draws.length + 3 + 3 + SIDE * SIDE * 4 * BYTES_AN_IMAGE_BYTE],
  };
  // An inline image in each stream that a glyph procedure reaches: the
  // glyph procedure, the stream, what the image's filter decodes to and the
  // image's decoded size.
  const inline = inlineOf('/F /Fl', zlib.deflateSync(Buffer.alloc(SIZE)));
  for (const [route, [glyph, leads]] of Object.entries(REACHES)) cases[`an inline image in ${route}`] = [glyphWith(glyph, (d) => leads(d, inline)), glyph.length + inline.length + SIZE + INLINE_SIZED];
  for (const [place, [attach, count]] of Object.entries(cases)) {
    const inOrder = await pdfOf(attach);
    const mixed = await pdfOf(shuffled(attach));
    withKept(NOTHING_KEPT, () => {
      countsExactly(inOrder, count, 1, place);
      countsExactly(mixed, count, 1, `${place}, shuffled`);
    });
  }
  // The sum for the document of two pages with a font each: one operator,
  // Do, its one operand, and the decoded size of the image.
  const { font, proc, operator, operand, imageByte } = keptCharges();
  const sum = 2 * (font + proc + operator + operand + SIDE * SIDE * 4 * imageByte);
  keepsExactly(await pdfOf(drawing, drawing), sum, 'two fonts that each draw an image');
  keepsExactly(await pdfOf(shuffled(drawing), shuffled(drawing)), sum, 'two fonts that each draw an image, shuffled');
  // The same of two pages whose fonts each reach a stream with an inline
  // image of 8 by 8, with what is kept of that stream's operators.
  for (const [route, [glyph, leads]] of Object.entries(REACHES)) {
    const reaching = glyphWith(glyph, (d) => leads(d, PLAIN_INLINE));
    const reached = 2 * (font + proc + operator + operand + PLAIN_SIZED * imageByte + plainListed({ operator, operand }));
    keepsExactly(await pdfOf(reaching, reaching), reached, `two fonts that each reach ${route} with an inline image`);
    keepsExactly(await pdfOf(shuffled(reaching), shuffled(reaching)), reached, `two fonts that each reach ${route} with an inline image, shuffled`);
  }
});

const latin = (text) => Buffer.from(text, 'latin1');
// A PDF of one page with the bytes given as its own content, and one whose
// page has a Type 3 font with them as its glyph procedure.
const ownContentOf = (bytes) => pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, bytes)));
const glyphOf = (bytes) => pdfOf((d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, bytes) })));

test('build issue 139: an inline image under DCT whose data ends, with its content stream, at a marker that has a length, which pdf.js reads without end, is refused as unreadable, in a page\'s own content and in a glyph procedure, and one with a byte more is read', async () => {
  const endless = Buffer.concat([latin('q BI /W 8 /H 8 /CS /G /BPC 8 /F /DCT ID '), Buffer.from([0xff, 0xd8, 0xff, 0xc0])]);
  assert.equal([...content.operators(endless)].at(-1).data.endless, true);
  for (const [place, of] of Object.entries({ "a page's own content": ownContentOf, 'a glyph procedure': glyphOf })) {
    const [refused, read] = [await of(endless), await of(Buffer.concat([endless, latin('\n')]))];
    assert.throws(() => overCap(refused), { code: 'UNREADABLE' }, place);
    assert.equal(overCap(read), 0, `${place}, with a byte after the marker`);
  }
});

test('build issue 139: a BI inside an array or a dictionary operand, or where the value of an inline image\'s own dictionary starts, of which pdf.js makes an image that no operator paints, is refused as unreadable, and one inside a string or where a dictionary\'s key would be is read', async () => {
  const image = 'BI /W 8 /H 8 /CS /G /BPC 8 ID abcd\nEI';
  const refused = {
    'an array': `q [ ${image} ] 0 d Q`,
    'an array at the end of the stream': `q [ ${image} ]`,
    'a dictionary': `/P << /K ${image} >> DP`,
    'an array 40 deep': `q ${'['.repeat(40)} ${image} ${']'.repeat(40)} 0 d Q`,
    "an inline image's own dictionary": `q BI /W ${image} /H 8 ID abcd\nEI Q`,
  };
  for (const [where, text] of Object.entries(refused)) {
    const [own, glyph] = [await ownContentOf(latin(text)), await glyphOf(latin(text))];
    assert.throws(() => overCap(own), { code: 'UNREADABLE' }, where);
    assert.throws(() => overCap(glyph), { code: 'UNREADABLE' }, `${where}, in a glyph procedure`);
  }
  const read = {
    'a string': `q [ (${image}) ] TJ Q ${image}`,
    "where a dictionary's key would be": `/P << ${image} >> DP ${image}`,
  };
  for (const [where, text] of Object.entries(read)) assert.equal(overCap(await ownContentOf(latin(text))), 0, where);
});

test("build issue 139: an inline image whose filter's end marker is missing is charged STEPS_A_REREAD_BYTE for each byte from the start of its data to the end of the stream, which pdf.js reads in search of the marker and then again, and each EI whose following bytes pdf.js reads as content is charged STEPS_A_JUDGED_EI, so 860 images with no marker in 1 MiB, and one image of 400,000 such EI, are refused as too much work, and each is read at half its charge", async () => {
  assert.ok(cap.STEPS_A_REREAD_BYTE > 0, `STEPS_A_REREAD_BYTE is ${cap.STEPS_A_REREAD_BYTE}`);
  assert.ok(cap.STEPS_A_JUDGED_EI > 0, `STEPS_A_JUDGED_EI is ${cap.STEPS_A_JUDGED_EI}`);
  const dataOf = (bytes) => [...content.operators(bytes)].find((o) => o.data).data;
  const after = `\nEI Q\n${'q Q\n'.repeat(100)}`;
  // Two streams of one length under /AHx, one with the marker and one with
  // a space in its place, which pdf.js ends at the EI, where it judges the
  // bytes after once.
  const marked = latin(`q BI /W 2 /H 1 /CS /G /BPC 8 /F /AHx ID 6162>${after}`);
  const unmarked = latin(`q BI /W 2 /H 1 /CS /G /BPC 8 /F /AHx ID 6162 ${after}`);
  assert.deepEqual([dataOf(marked).reread, dataOf(marked).judged], [0, 0]);
  const { start, end, reread, judged } = dataOf(unmarked);
  assert.deepEqual([end - start, reread, judged], [5, unmarked.length - start, 1]);
  assert.equal(leastBudget(await ownContentOf(unmarked)) - leastBudget(await ownContentOf(marked)), Math.ceil(reread * cap.STEPS_A_REREAD_BYTE) + cap.STEPS_A_JUDGED_EI, 'the marker missing');
  // Two streams of one length with no filter, one with an EI in its data
  // before words pdf.js does not know.
  const plain = latin(`q BI /W 11 /H 1 /CS /G /BPC 8 ID ab xx zz yy${after}`);
  const inside = latin(`q BI /W 11 /H 1 /CS /G /BPC 8 ID ab EI zz yy${after}`);
  assert.deepEqual([dataOf(plain).judged, dataOf(inside).judged, dataOf(inside).end - dataOf(inside).start], [1, 2, 11]);
  assert.equal(leastBudget(await ownContentOf(inside)) - leastBudget(await ownContentOf(plain)), cap.STEPS_A_JUDGED_EI, 'an EI in the data');
  // Each of the 860 images is read to the end of a stream of 1 MiB. Both
  // streams are past the budget at these charges and within it at half of
  // either, so a charge set lower reads one of them.
  const many = Buffer.concat([latin('BI /W 2 /H 1 /CS /G /BPC 8 /F /AHx ID 6162\nEI Q\n'.repeat(860)), spaces(2 ** 20), latin('q Q\n')]);
  const judgedMost = Buffer.concat([latin('q BI ID '), Buffer.alloc(3 * 400000, 'EI '), latin('\nEI Q\n')]);
  const rereadAll = [...content.operators(many)].reduce((sum, { data }) => sum + (data ? data.reread : 0), 0);
  const charged = (stream) => Math.ceil(stream.length * (cap.STEPS_A_LEXED_BYTE + cap.STEPS_A_SOUGHT_BYTE)) + 860 * 2 * (cap.STEPS_A_STREAM + 4 * cap.STEPS_AN_ENTRY);
  assert.ok((rereadAll * cap.STEPS_A_REREAD_BYTE) / 2 + charged(many) < limits.stepsMost, 'the images with no marker are within the budget at half the charge');
  assert.ok((400000 * cap.STEPS_A_JUDGED_EI) / 2 + charged(judgedMost) < limits.stepsMost, 'the EI of one image are within the budget at half the charge');
  for (const of of [ownContentOf, glyphOf]) {
    const [first, second] = [await of(many), await of(judgedMost)];
    assert.throws(() => overCap(first), { code: 'TOO_MUCH_WORK' }, 'the marker missing from 860 images');
    assert.throws(() => overCap(second), { code: 'TOO_MUCH_WORK' }, '400,000 EI in the data of one image');
  }
});

test("build issue 139: the lexer reads a brace, a closing bracket where a dictionary's value starts and the byte after ID as pdf.js does, and keeps none of them among an operator's operands, and counts the bytes of a string that the byte after ID starts", () => {
  const read = (text, counts) => [...content.operators(latin(text), counts)].map(({ op, args }) => [op, args]);
  assert.deepEqual(read('[ } 1 { ] 0 d'), [['d', [[1], 0]]]);
  assert.deepEqual(read('/P << /A >> /B 2 >> DP'), [['DP', [{ name: 'P' }, new Map([['B', 2]])]]]);
  assert.deepEqual(read('/P << 5 /A 1 /B } /C 3 >> DP'), [['DP', [{ name: 'P' }, new Map([['A', 1], ['C', 3]])]]]);
  // The string is the "(" after ID and the four bytes after the image.
  const counts = { shown: 0, nested: false };
  assert.deepEqual(read('BI /F /AHx ID(61>\nEI q Q) Tj', counts).map(([op]) => op), ['EI', 'Tj']);
  assert.deepEqual({ shown: counts.shown, nested: counts.nested }, { shown: 5, nested: false });
});

// The Flate counts made since the last call of what this gives, in order:
// the data each was given, whether it held its bytes, the length and the
// steps it gave, and how many bytes it said it copied. The module's own
// count is put back after t.
function flateCounts(t) {
  const counts = t.mock.method(require('../../engine/check/flate-count'), 'flateCount');
  return () => {
    const made = counts.mock.calls.map(({ arguments: [data, , options = {}], result }) => ({ data, hold: Boolean(options.hold), length: result.length, steps: result.steps, copied: result.copied }));
    counts.mock.resetCalls();
    return made;
  };
}
// What the page cap is charged for n bytes that a Flate count holds for the
// search for BI and did not copy.
const heldSteps = (n) => Math.ceil(n * cap.STEPS_A_HELD_BYTE);
// A content stream of one inline image under /AHx that decodes to SIZE
// bytes, and what a page counts for the image, the longer of its layers,
// which are its data with their end marker. A page counts it only where
// the stream's bytes are sought.
const HEX_INLINE = inlineOf('/F /AHx', latin(`${'00'.repeat(SIZE)}>`));
const HEX_COUNTED = 2 * SIZE + 1;

test("build issue 139: a content stream under Flate is decoded once, by its one count, which holds the bytes of its last layer for the search for BI, so an inline image in it counts what its filter decodes to after one Flate count of the stream, in a page's own content, a form, an appearance and a glyph procedure", async (t) => {
  const made = flateCounts(t);
  const deflated = zlib.deflateSync(HEX_INLINE);
  const flated = (d, more = {}) => stream(d, deflated, { Filter: 'FlateDecode', ...more });
  const form = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] };
  const places = {
    "a page's own content": [(d, res, page) => page.node.set(PDFName.of('Contents'), flated(d)), 0],
    'a form': [(d, res) => setResource(d, res, 'XObject', 'Fm0', flated(d, form)), 0],
    'an appearance': [(d, res, page) => annotate(d, page, { Subtype: 'Square', AP: { N: flated(d, form) } }), 0],
    'a glyph procedure': [(d, res) => setResource(d, res, 'Font', 'T3', type3(d, { a: flated(d) })), INLINE_SIZED],
  };
  for (const [place, [attach, sized]] of Object.entries(places)) {
    const pdf = await pdfOf(attach);
    const count = HEX_INLINE.length + HEX_COUNTED + sized;
    made();
    withKept(NOTHING_KEPT, () => assert.equal(overCap(pdf, { maxDecoded: count }), 0, `${place}: read at a cap of ${count}`));
    assert.deepEqual(made().filter(({ data }) => deflated.equals(data)).map(({ hold }) => hold), [true], `${place}: one Flate count of the stream, which holds its bytes`);
    withKept(NOTHING_KEPT, () => assert.equal(overCap(pdf, { maxDecoded: count - 1 }), 1, `${place}: over a cap of ${count - 1}`));
  }
});

test("build issue 139: the one count of a content stream holds the bytes of the last layer that decodes under each chain of filters, and the count for the stream's bytes takes each Flate layer from what the one count kept, so a page's own content makes as many Flate counts as main's one count of it makes: one under Flate, with a predictor too, after an ASCII85 layer and before a name pdf.js passes over or an image's filter, two under two Flate layers, and under the keys of both readers one for each reader's keys, the first of which holds nothing", async (t) => {
  const made = flateCounts(t);
  const deflated = zlib.deflateSync(HEX_INLINE);
  // The stream's bytes, with spaces to a whole row after them, as PNG rows
  // of 16 columns, each of the type None.
  const whole = Buffer.concat([HEX_INLINE, spaces((16 - (HEX_INLINE.length % 16)) % 16)]);
  const rows = Buffer.concat(Array.from({ length: whole.length / 16 }, (_, r) => Buffer.concat([Buffer.from([0]), whole.subarray(r * 16, r * 16 + 16)])));
  const both = { F: 'FlateDecode' };
  // Each chain: the stream's data, its dictionary, whether each Flate count
  // of main's one count of the stream holds its bytes now, and whether the
  // bytes are sought, so that the inline image counts.
  const chains = {
    'a Flate layer': [deflated, { Filter: 'FlateDecode' }, [true], true],
    'a Flate layer with a predictor': [zlib.deflateSync(rows), { Filter: 'FlateDecode', DecodeParms: { Predictor: 10, Columns: 16 } }, [true], true],
    'a Flate layer after an ASCII85 layer': [latin(a85(deflated)), { Filter: ['ASCII85Decode', 'FlateDecode'] }, [true], true],
    'a Flate layer before a name pdf.js passes over': [deflated, { Filter: ['FlateDecode', 'Bogus'] }, [true], true],
    "a Flate layer before an image's filter": [deflated, { Filter: ['FlateDecode', 'CCITTFaxDecode'] }, [true], false],
    'two Flate layers': [zlib.deflateSync(deflated), { Filter: ['FlateDecode', 'FlateDecode'] }, [true, true], true],
    'a Flate layer under the keys of both readers': [deflated, { Filter: 'FlateDecode', ...both }, [false, true], true],
    'two Flate layers under the keys of both readers': [zlib.deflateSync(deflated), { Filter: ['FlateDecode', 'FlateDecode'], F: ['FlateDecode', 'FlateDecode'] }, [true, false, true, true], true],
  };
  for (const [chain, [data, dict, holds, sought]] of Object.entries(chains)) {
    const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, data, dict)));
    const count = Math.max(data.length, HEX_INLINE.length, chain.includes('predictor') ? rows.length : 0) + (sought ? HEX_COUNTED : 0);
    made();
    assert.equal(overCap(pdf, { maxDecoded: count }), 0, `${chain}: read at a cap of ${count}`);
    assert.deepEqual(made().map(({ hold }) => hold), holds, `${chain}: the Flate counts, and which hold their bytes`);
    assert.equal(overCap(pdf, { maxDecoded: count - 1 }), 1, `${chain}: over a cap of ${count - 1}`);
  }
});

test("build issue 139: where pdf.js's own loop and zlib read a content stream's Flate layer as other bytes, its one count holds both readings, keeps its verdict and offers no bytes, so the stream is counted as the longer reading with two Flate counts and no more, and an inline image in the bytes zlib reads counts nothing", async (t) => {
  const { readAhead } = require('../../fixtures/lib/flate-shapes');
  const data = readAhead(HEX_INLINE, 1);
  const longer = zlib.inflateSync(data);
  assert.equal(longer.length, HEX_INLINE.length + 2);
  assert.ok(await pdfjsMakesBI(longer), 'pdf.js would make an inline image of the bytes zlib reads');
  const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, data, { Filter: 'FlateDecode' })));
  const made = flateCounts(t);
  assert.equal(overCap(pdf, { maxDecoded: longer.length }), 0);
  const counts = made();
  assert.deepEqual(counts.map(({ hold }) => hold), [true, true], 'the two readings, each held');
  assert.ok(counts[0].length < longer.length && counts[1].length === longer.length, `the readings give ${counts[0].length} and ${counts[1].length} bytes`);
  assert.equal(overCap(pdf, { maxDecoded: longer.length - 1 }), 1);
});

test('build issue 139: a Flate count that holds a content stream\'s bytes for the search is charged STEPS_A_HELD_BYTE for each byte it holds that it did not copy from a match, since the count charges a copied byte a step itself, and the count for the bytes is charged its key set floor and its layer floor and no decode, so a page of text under Flate is read at a budget of exactly its entries, the floors of its one count and of its one Flate count, that count\'s steps, the few literals held, those two floors and the search, and refused at one step less', async (t) => {
  assert.ok(cap.STEPS_A_HELD_BYTE > 0, `STEPS_A_HELD_BYTE is ${cap.STEPS_A_HELD_BYTE}`);
  const line = 'q Q\n';
  const text = latin(line.repeat(1000));
  const pdf = await pdfOf((d, res, page) => page.node.set(PDFName.of('Contents'), stream(d, zlib.deflateSync(text), { Filter: 'FlateDecode' })));
  // A Flate count's steps hang on the counts before it, which leave the
  // fixed code tables with the entries they found, so the page is read
  // twice before the count whose steps the budget is made of.
  overCap(pdf);
  overCap(pdf);
  const made = flateCounts(t);
  assert.equal(overCap(pdf), 0);
  const counts = made();
  assert.deepEqual(counts.map(({ hold, length }) => [hold, length]), [[true, text.length]]);
  // The first line is literals, with a byte or so more as zlib writes it,
  // and all after them is copied from the line before.
  assert.ok(Number.isInteger(counts[0].copied), `the count says it copied ${counts[0].copied} bytes`);
  const literals = text.length - counts[0].copied;
  assert.ok(literals >= line.length && literals <= 2 * line.length, `${literals} literals of ${text.length} bytes`);
  // A budget that holds the charge for the literals alone.
  const most = WALKED_ALONE + 2 * cap.STEPS_A_LAYER + cap.STEPS_A_CALL.flate + counts[0].steps + heldSteps(literals) + soughtSteps(text.length);
  atBudget(most, () => assert.equal(overCap(pdf), 0, `read at ${most} steps`));
  atBudget(most - 1, () => assert.throws(() => overCap(pdf), { code: 'TOO_MUCH_WORK' }, `refused at ${most - 1} steps`));
});

test('build issue 139: flateCount gives how many bytes a held count copied from a match or a stored block, each of which it charges a step, and nought for a count that holds nothing, and gives the same length, bytes, read and steps as it gives without that: the bytes zlib gives, the length and the read of the count that holds nothing, and that count\'s steps and a step for each copied byte', () => {
  const { flateCount } = require('../../engine/check/flate-count');
  const text = latin('BT /F1 12 Tf 72 700 Td (the quick brown fox jumps over the lazy dog) Tj ET\n'.repeat(40));
  const mixed = Buffer.from(Array.from({ length: 4096 }, (_, i) => 0x41 + ((i * 7919) % 26)));
  // Each shape: its data, and the least and the most of its bytes that a
  // held count copies.
  const shapes = {
    'literals alone, under Huffman codes only': [zlib.deflateSync(mixed, { strategy: zlib.constants.Z_HUFFMAN_ONLY }), 0, 0],
    'stored blocks alone': [zlib.deflateSync(mixed, { level: 0 }), mixed.length, mixed.length],
    'one byte repeated, a literal or a few and then matches': [zlib.deflateSync(spaces(1000)), 990, 999],
    'text, of literals and matches': [zlib.deflateSync(text), 1, text.length - 1],
    'no bytes': [zlib.deflateSync(Buffer.alloc(0)), 0, 0],
  };
  for (const [shape, [data, least, most]] of Object.entries(shapes)) {
    for (const zlibBits of [false, true]) {
      const what = `${shape}${zlibBits ? ', the bits read as zlib reads them' : ''}`;
      // A count's steps hang on the counts before it, which leave the fixed
      // code tables with the entries they found, so the data is counted
      // until its steps stay the same, and once more after the held count.
      let bare = flateCount(data, cap.MAX_DECODED, { zlibBits });
      for (let was = -1; was !== bare.steps; ) {
        was = bare.steps;
        bare = flateCount(data, cap.MAX_DECODED, { zlibBits });
      }
      const held = flateCount(data, cap.MAX_DECODED, { hold: true, zlibBits });
      assert.equal(flateCount(data, cap.MAX_DECODED, { zlibBits }).steps, bare.steps, `${what}: the steps of a count that holds nothing, after the held count`);
      assert.deepEqual(Object.keys(held).sort(), ['bytes', 'copied', 'length', 'read', 'split', 'steps'], `${what}: what a count gives`);
      assert.equal(bare.copied, 0, `${what}: a count that holds nothing copies nothing`);
      assert.equal(bare.bytes, null, what);
      assert.ok(Number.isInteger(held.copied) && held.copied >= least && held.copied <= most, `${what}: copied ${held.copied} of ${held.length} bytes, against ${least} to ${most}`);
      assert.ok(zlib.inflateSync(data).equals(Buffer.from(held.bytes)), `${what}: the bytes held`);
      assert.deepEqual([held.length, held.read, held.split], [bare.length, bare.read, bare.split], `${what}: the length, the read and the split`);
      assert.equal(held.steps, bare.steps + held.copied, `${what}: the steps`);
    }
  }
});

// Each value the page cap reads for a font, an image, a form field or a
// glyph procedure (build issue 139), in each form the code that reads it can meet it
// in. A page counts what the value leads to where it is written directly or
// by a reference, and passes it over, with no error, where it is a null or
// a reference to a null.
//
// Each page has own content of BESIDE bytes, so a page that passes the
// value over still counts something, and nothing is kept of a Type 3 font,
// so a page counts only what the walk reaches.
const BESIDE = 5;
const counted = (d) => stream(d, spaces(SIZE));
// A font, as it is written, whose /ToUnicode is a stream of SIZE bytes.
const fontWith = (d) => ({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Test', ToUnicode: counted(d) });
const inFont = (more) => (d, res, page, v) => setResource(d, res, 'Font', 'F0', fontOf(d, more(v)));
const inImage = (more) => (d, res, page, v) => setResource(d, res, 'XObject', 'Im0', imageOf(d, spaces(1), more(v)));
const inField = (dict) => (d, res, page, v) => annotate(d, page, dict(v, d));
// An image of EDGE by EDGE that a glyph procedure draws by DRAWS, with what
// its page counts for it: the glyph procedure, the image's stream of three
// bytes once as pdf.js fetches it and once as it reads it, and its decoded
// size.
const EDGE = 16;
const DRAWS = Buffer.from('/Im0 Do');
const drawnCounts = (sized) => DRAWS.length + 3 + 3 + sized * BYTES_AN_IMAGE_BYTE;
const DRAWN = drawnCounts(EDGE * EDGE * 4);
const picture = (d, more = {}) => imageOf(d, spaces(3), { Width: EDGE, Height: EDGE, ...more });
const inNamed = (glyph, resources) => (d, res, page, v) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, glyph) }, resources(v, d)));
const inDrawn = (resources) => inNamed(DRAWS, resources);
// A tiling pattern and a group form that each draw that image by DRAWS, for
// a glyph procedure that paints with the pattern by PAINTS or sets the
// group form's graphics state by SETS. Its page counts the glyph procedure
// and, for the pattern or the group form, what DRAWN holds.
const PAINTS = Buffer.from('/P0 scn');
const SETS = Buffer.from('/G0 gs');
const tile = (d) => tileOf(d, DRAWS, { XObject: { Im0: picture(d) } });
const group = (d) => groupOf(d, DRAWS, { XObject: { Im0: picture(d) } });

// what, how the value is placed on a page, the value as it is written, what
// the page counts with it beside its own content, and what without it.
const READS = [
  ['a font under /Font of a /Resources', (d, res, page, v) => setResource(d, res, 'Font', 'F0', v), fontWith, SIZE, 0],
  ["a graphics state's /Font", (d, res, page, v) => setResource(d, res, 'ExtGState', 'G0', d.context.obj({ Font: v })), (d) => [fontWith(d), 12], SIZE, 0],
  ["the font that a graphics state's /Font names", (d, res, page, v) => setResource(d, res, 'ExtGState', 'G0', d.context.obj({ Font: [v, 12] })), fontWith, SIZE, 0],
  ["a font under /Font of a form field's /DR", inField((v) => ({ Subtype: 'Widget', DR: { Font: { F0: v } } })), fontWith, SIZE, 0],
  ["the /Font of a form field's /DR", inField((v) => ({ Subtype: 'Widget', DR: { Font: v } })), (d) => ({ F0: fontWith(d) }), SIZE, 0],
  ["a form field's /DR", inField((v) => ({ Subtype: 'Widget', DR: v })), (d) => ({ Font: { F0: fontWith(d) } }), SIZE, 0],
  ["a form field's /Parent", inField((v) => ({ Subtype: 'Widget', Parent: v })), (d) => ({ DR: { Font: { F0: fontWith(d) } } }), SIZE, 0],
  ["the /Subtype of a form field's annotation", inField((v, d) => ({ Subtype: v, DR: { Font: { F0: fontWith(d) } } })), () => PDFName.of('Widget'), SIZE, 0],
  [
    "the catalog's /AcroForm",
    (d, res, page, v) => {
      d.catalog.set(PDFName.of('AcroForm'), v);
      annotate(d, page, { Subtype: 'Widget' });
    },
    (d) => ({ DR: { Font: { F0: fontWith(d) } } }),
    SIZE,
    0,
  ],
  [
    "the AcroForm's /DR",
    (d, res, page, v) => {
      d.catalog.set(PDFName.of('AcroForm'), d.context.obj({ DR: v }));
      annotate(d, page, { Subtype: 'Widget' });
    },
    (d) => ({ Font: { F0: fontWith(d) } }),
    SIZE,
    0,
  ],
  ["a font's /DescendantFonts", inFont((v) => ({ Subtype: 'Type0', DescendantFonts: v })), (d) => [{ CIDToGIDMap: counted(d) }], SIZE, 0],
  ["a font's first descendant", inFont((v) => ({ Subtype: 'Type0', DescendantFonts: [v] })), (d) => ({ CIDToGIDMap: counted(d) }), SIZE, 0],
  ["a font's /FontDescriptor", inFont((v) => ({ FontDescriptor: v })), (d) => ({ FontFile2: counted(d) }), SIZE, 0],
  ["an image's /DecodeParms", inImage((v) => ({ Filter: 'JBIG2Decode', DecodeParms: v })), (d) => ({ JBIG2Globals: counted(d) }), 1 + SIZE, 1],
  ["an element of an image's array of /DecodeParms", inImage((v) => ({ Filter: ['JBIG2Decode'], DecodeParms: [v] })), (d) => ({ JBIG2Globals: counted(d) }), 1 + SIZE, 1],
  [
    'the /Subtype of an image under /XObject',
    (d, res, page, v) => setResource(d, res, 'XObject', 'Im0', stream(d, spaces(1), { Type: 'XObject', Subtype: v, Width: 1, Height: 1, SMask: stream(d, spaces(SIZE), { Subtype: 'Image', Width: 1, Height: 1 }) })),
    () => PDFName.of('Image'),
    1 + SIZE,
    0,
  ],
  ["the /XObject of a Type 3 font's own /Resources", inDrawn((v) => ({ XObject: v })), (d) => ({ Im0: picture(d) }), DRAWN, DRAWS.length],
  ['the /Subtype of what a glyph procedure draws', inDrawn((v, d) => ({ XObject: { Im0: stream(d, spaces(3), { Type: 'XObject', Subtype: v, Width: EDGE, Height: EDGE, BitsPerComponent: 8 }) } })), () => PDFName.of('Image'), DRAWN, DRAWS.length],
  ['the width of an image that a glyph procedure draws', inDrawn((v, d) => ({ XObject: { Im0: picture(d, { Width: v }) } })), () => PDFNumber.of(EDGE), DRAWN, drawnCounts(0)],
  ['the /ImageMask of an image that a glyph procedure draws', inDrawn((v, d) => ({ XObject: { Im0: picture(d, { ImageMask: v }) } })), () => PDFBool.True, drawnCounts((EDGE / 8) * EDGE), DRAWN],
  ["the /Pattern of a Type 3 font's own /Resources, for a glyph procedure that paints with a pattern", inNamed(PAINTS, (v) => ({ Pattern: v })), (d) => ({ P0: tile(d) }), PAINTS.length + DRAWN, PAINTS.length],
  ["the /ExtGState of a Type 3 font's own /Resources, for a glyph procedure that sets a graphics state", inNamed(SETS, (v) => ({ ExtGState: v })), (d) => ({ G0: { SMask: { G: group(d) } } }), SETS.length + DRAWN, SETS.length],
  ['the graphics state that a glyph procedure sets by its name', inNamed(SETS, (v) => ({ ExtGState: { G0: v } })), (d) => ({ SMask: { G: group(d) } }), SETS.length + DRAWN, SETS.length],
  ['the /SMask of a graphics state that a glyph procedure sets', inNamed(SETS, (v) => ({ ExtGState: { G0: { SMask: v } } })), (d) => ({ G: group(d) }), SETS.length + DRAWN, SETS.length],
];
// The same for a value that the page cap reads as a stream, which a file
// holds by a reference alone: what a reference to the stream counts, and
// what the page counts where a name is written there.
const STREAMS_READ = [
  ["a font's /ToUnicode", inFont((v) => ({ ToUnicode: v })), counted, SIZE, 0],
  ["a font descriptor's /FontFile2", inFont((v) => ({ FontDescriptor: { FontFile2: v } })), counted, SIZE, 0],
  ["an image's /SMask", inImage((v) => ({ SMask: v })), (d) => stream(d, spaces(SIZE), { Subtype: 'Image', Width: 1, Height: 1 }), 1 + SIZE, 1],
  ["the /JBIG2Globals of an image's /DecodeParms", inImage((v) => ({ Filter: 'JBIG2Decode', DecodeParms: { JBIG2Globals: v } })), counted, 1 + SIZE, 1],
  ['a glyph procedure under /CharProcs', (d, res, page, v) => setResource(d, res, 'Font', 'T3', type3(d, { a: v })), counted, SIZE, 0],
  ['the image that a glyph procedure draws by its name', inDrawn((v) => ({ XObject: { Im0: v } })), picture, DRAWN, DRAWS.length],
  // The image takes the width of its /SMask, twice its own, and the mask's
  // stream of one byte counts once as fetched and once as read.
  ['the /SMask of an image that a glyph procedure draws', inDrawn((v, d) => ({ XObject: { Im0: picture(d, { SMask: v }) } })), (d) => imageOf(d, spaces(1), { Width: 2 * EDGE, Height: EDGE }), drawnCounts(2 * EDGE * EDGE * 4) + 2, DRAWN],
  ['the pattern that a glyph procedure paints with by its name', inNamed(PAINTS, (v) => ({ Pattern: { P0: v } })), tile, PAINTS.length + DRAWN, PAINTS.length],
  ['the /G of the soft mask of a graphics state that a glyph procedure sets', inNamed(SETS, (v) => ({ ExtGState: { G0: { SMask: { G: v } } } })), group, SETS.length + DRAWN, SETS.length],
];
const A_NULL = { 'as a null': () => PDFNull, 'by a reference to a null': (d) => d.context.register(PDFNull) };
const VALUE_FORMS = { 'written directly': (d, value) => d.context.obj(value), 'by a reference': (d, value) => register(d, value), ...A_NULL };
const STREAM_FORMS = { 'by a reference': (d, value) => value, 'as a name written in its place': () => PDFName.of('None'), ...A_NULL };
const LEADS = new Set(['written directly', 'by a reference']);

for (const [reads, forms, leads] of [
  [READS, VALUE_FORMS, LEADS],
  [STREAMS_READ, STREAM_FORMS, new Set(['by a reference'])],
]) {
  for (const [what, place, value, counts, without] of reads) {
    for (const [form, placed] of Object.entries(forms)) {
      test(`build issue 139: the page cap reads ${what} ${form}, and counts ${leads.has(form) ? 'what it leads to' : 'the page without it, with no error'}`, async () => {
        const pdf = await pdfOf((d, res, page) => {
          page.node.set(PDFName.of('Contents'), stream(d, spaces(BESIDE)));
          place(d, res, page, placed(d, value(d)));
        });
        withKept(NOTHING_KEPT, () => countsExactly(pdf, BESIDE + (leads.has(form) ? counts : without), 1, `${what} ${form}`));
      });
    }
  }
}

// Each value by which the page cap finds the dictionary that a stream a
// glyph procedure reaches is read with (build issue 139, the resources in force), in
// the same four forms. Where the value is a dictionary, written directly or
// by a reference, the stream draws by it, and the image that the font's own
// /Resources name counts as fetched alone. Where it is a null or a
// reference to a null, the stream is taken to draw by the dictionary in
// force, the font's, so that image counts once more as read, with its
// decoded size. Each row: what, the glyph procedure, the font's own
// /Resources around the value, the value, and the bytes of a second stream
// that the font's own /Resources name.
const DRAWS_FORM = Buffer.from('/Fm0 Do');
const KEYS_HELD = { XObject: {}, Pattern: {}, ExtGState: {} };
const FORCE_READS = [
  ['the /Resources of a form that a glyph procedure draws', DRAWS_FORM, (v, d) => ({ XObject: { Fm0: groupOf(d, DRAWS, v), Im0: picture(d) } }), {}, 0],
  ['the /Resources of the group form of a soft mask that a glyph procedure sets', SETS, (v, d) => ({ ExtGState: { G0: maskedBy(d, groupOf(d, DRAWS, v)) }, XObject: { Im0: picture(d) } }), {}, 0],
  ['the /Resources of a pattern that a glyph procedure paints with', PAINTS, (v, d) => ({ Pattern: { P0: tileOf(d, DRAWS, v) }, XObject: { Im0: picture(d) } }), KEYS_HELD, 0],
  ["the /XObject of a pattern's /Resources", PAINTS, (v, d) => ({ Pattern: { P0: tileOf(d, DRAWS, { ...KEYS_HELD, XObject: v }) }, XObject: { Im0: picture(d) } }), {}, 0],
  ["the /Pattern of a pattern's /Resources", PAINTS, (v, d) => ({ Pattern: { P0: tileOf(d, DRAWS, { ...KEYS_HELD, Pattern: v }), P1: tile(d) } }), {}, DRAWS.length],
  ["the /ExtGState of a pattern's /Resources", PAINTS, (v, d) => ({ Pattern: { P0: tileOf(d, DRAWS, { ...KEYS_HELD, ExtGState: v }) }, ExtGState: { G1: maskedBy(d, group(d)) } }), {}, DRAWS.length],
];
// A name written where the dictionary is meant is no dictionary, so the
// stream is taken to draw by the dictionary in force there too.
const FORCE_FORMS = { ...VALUE_FORMS, 'as a name written in its place': () => PDFName.of('None') };
for (const [what, glyph, resources, value, second] of FORCE_READS) {
  for (const [form, placed] of Object.entries(FORCE_FORMS)) {
    const own = LEADS.has(form);
    test(`build issue 139: the page cap reads ${what} ${form}, and takes the stream to draw ${own ? 'by it and nothing by the dictionary in force' : 'by the dictionary in force, with no error'}`, async () => {
      const pdf = await pdfOf((d, res, page) => {
        page.node.set(PDFName.of('Contents'), stream(d, spaces(BESIDE)));
        setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, glyph) }, resources(placed(d, value), d)));
      });
      const alone = BESIDE + glyph.length + DRAWS.length + second + 3;
      withKept(NOTHING_KEPT, () => countsExactly(pdf, own ? alone : alone + 3 + EDGE * EDGE * 4 * BYTES_AN_IMAGE_BYTE, 1, `${what} ${form}`));
    });
  }
}

// Each value of an inline image's own dictionary that the page cap reads
// (build issue 139), in the same four forms. pdf.js's parser makes a reference of an
// integer, an integer and an R where it reads a value of a content stream,
// an inline image's dictionary among them, and looks it up in the file, so
// a filter or a size may lie outside the content stream. The page cap looks
// none up: an inline image whose dictionary holds a reference is refused as
// a file that cannot be read, whatever the reference leads to. A value
// written directly counts, and one written as a null counts as pdf.js reads
// the image with a null there. With nothing kept of a Type 3 font, a glyph
// procedure's image counts its decoded size beside that.
const DEFLATED = zlib.deflateSync(Buffer.alloc(SIZE));
const NOTHING = 'nothing beside its content stream';
// Each content stream that pdf.js reads, as what places the bytes given on
// a page.
const INLINE_PLACES = {
  "a page's own content": (d, res, page, bytes) => page.node.set(PDFName.of('Contents'), stream(d, bytes)),
  'a glyph procedure': (d, res, page, bytes) => setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, bytes) })),
  'a form': (d, res, page, bytes) => setResource(d, res, 'XObject', 'Fm0', formOf(d, bytes)),
  'an appearance': (d, res, page, bytes) => annotate(d, page, { Subtype: 'Square', AP: { N: formOf(d, bytes) } }),
};
// The key, the content stream with v written for its value, the value
// written directly, the object that a reference to a value leads to, and
// for each form that is read what the image counts beside its content
// stream, with the words for it, in a page's own content and then in a
// glyph procedure.
const INLINE_READS = [
  [
    '/F',
    (v) => inlineOf(`/F ${v}`, DEFLATED),
    '/Fl',
    () => PDFName.of('Fl'),
    {
      'written directly': [
        [SIZE, 'what its filter decodes to'],
        [SIZE + INLINE_SIZED, 'what its filter decodes to and its decoded size'],
      ],
      'as a null': [
        [DEFLATED.length, 'its data as they are written'],
        [DEFLATED.length + INLINE_SIZED, 'its data as they are written and its decoded size'],
      ],
    },
  ],
  [
    '/W',
    (v) => inlineOf('', latin('abcd'), `/W ${v} /H 8 /CS /G /BPC 8`),
    '8',
    () => PDFNumber.of(8),
    {
      'written directly': [
        [0, NOTHING],
        [INLINE_SIZED, 'its decoded size'],
      ],
      'as a null': [
        [0, NOTHING],
        [0, NOTHING],
      ],
    },
  ],
  [
    '/IM',
    (v) => inlineOf('', latin('abcd'), `/W 8 /H 8 /IM ${v}`),
    'true',
    () => PDFBool.True,
    {
      'written directly': [
        [0, NOTHING],
        [8 * BYTES_AN_IMAGE_BYTE, 'the size of a mask of one bit a pixel'],
      ],
      'as a null': [
        [0, NOTHING],
        [INLINE_SIZED, 'its decoded size as an image that is no mask'],
      ],
    },
  ],
];
// A reference as a content stream writes it.
const writtenRef = (ref) => `${ref.objectNumber} ${ref.generationNumber} R`;
// What a form writes for the value in the content stream, and the reference
// it writes, if any: to a new object of the document that holds value().
const INLINE_FORMS = {
  'written directly': (d, direct) => [direct],
  'as a null': () => ['null'],
  'by a reference': (d, direct, value) => {
    const ref = d.context.register(value());
    return [writtenRef(ref), ref, String(value())];
  },
  'by a reference to a null': (d) => {
    const ref = d.context.register(PDFNull);
    return [writtenRef(ref), ref, 'null'];
  },
};
// Asserts that pdf holds at the reference given the object written as
// holds, so that a test of a reference reads a file that has it.
const holdsAt = (pdf, ref, holds) => assert.equal(String(pdf.context.indirectObjects.get(PDFRef.of(ref.objectNumber, ref.generationNumber))), holds, `the file holds ${holds} at ${writtenRef(ref)}`);

for (const [key, of, direct, value, counts] of INLINE_READS) {
  for (const [at, place] of ["a page's own content", 'a glyph procedure'].entries()) {
    for (const [form, written] of Object.entries(INLINE_FORMS)) {
      const read = counts[form] && counts[form][at];
      test(`build issue 139: the page cap reads the ${key} of an inline image in ${place} ${form}, and ${read ? `counts ${read[1]}` : 'refuses the file as unreadable'}`, async () => {
        let bytes, ref, holds;
        const pdf = await pdfOf((d, res, page) => {
          let text;
          [text, ref, holds] = written(d, direct, value);
          bytes = of(text);
          INLINE_PLACES[place](d, res, page, bytes);
        });
        if (read) return withKept(NOTHING_KEPT, () => countsExactly(pdf, bytes.length + read[0], 1, `${key} ${form}`));
        holdsAt(pdf, ref, holds);
        withKept(NOTHING_KEPT, () => assert.throws(() => overCap(pdf), { code: 'UNREADABLE' }, `${key} ${form}`));
      });
    }
  }
}

// Each place inside an inline image's dictionary where pdf.js's parser
// reads a value, as the dictionary with r written there.
const REFERENCE_HOLDERS = {
  'for a value of its own': (r) => `/W 8 /H 8 /CS /G /BPC 8 /F ${r}`,
  'in an array': (r) => `/W 8 /H 8 /CS /G /BPC 8 /F [${r}]`,
  'after another element of an array': (r) => `/W 8 /H 8 /CS /G /BPC 8 /F [/AHx ${r}]`,
  'for a value of a dictionary': (r) => `/W 8 /H 8 /CS /G /BPC 8 /F /Fl /DP << /Predictor ${r} >>`,
  'in an array in a dictionary in an array': (r) => `/W 8 /H 8 /CS /G /BPC 8 /F [/Fl] /DP [<< /K [${r}] >>]`,
};
for (const [where, dict] of Object.entries(REFERENCE_HOLDERS)) {
  test(`build issue 139: an inline image whose dictionary holds a reference ${where} is refused as unreadable in a page's own content, a glyph procedure, a form and an appearance, and the same image with a number there is read`, async () => {
    for (const [place, attach] of Object.entries(INLINE_PLACES)) {
      let ref;
      const refused = await pdfOf((d, res, page) => {
        ref = d.context.register(PDFName.of('Fl'));
        attach(d, res, page, inlineOf('', DEFLATED, dict(writtenRef(ref))));
      });
      holdsAt(refused, ref, '/Fl');
      assert.throws(() => overCap(refused), { code: 'UNREADABLE' }, place);
      const read = await pdfOf((d, res, page) => attach(d, res, page, inlineOf('', DEFLATED, dict('1'))));
      assert.equal(overCap(read), 0, `${place}, with a number there`);
    }
  });
}

test("build issue 139: content.operators says of an inline image's data whether its dictionary holds a reference, which is an R straight after two integers as pdf.js's lexer reads them, and says so of no other R and of no reference outside the dictionary", () => {
  const images = (text) => [...content.operators(latin(text))].filter(({ op }) => op === 'EI').map(({ data }) => data.referred);
  const referred = (dict) => images(`q BI ${dict} ID abcd\nEI Q`)[0];
  const holds = [
    '/W 8 /H 8 /F 9 0 R',
    '/F 9 0 R /W 8 /H 8',
    '/F [9 0 R]',
    '/F [/Fl 9 0 R /AHx]',
    '/DP << /K 9 0 R >>',
    '/DP << /K 9 0 R /J 1 >>',
    '/DP [<< /K [[9 0 R]] >>]',
    // A number with a sign, a point and no fraction, or a zero fraction is
    // an integer to pdf.js, which makes a reference of each.
    '/K -9 0 R',
    '/K 9. 0 R',
    '/K 9.0 +0 R',
    // The last two of three integers make the reference.
    '/K [1 2 3 R]',
    '/K 9%\n0%\nR',
    // pdf.js passes these three over as keys that are no names and makes
    // no reference of them. The image is refused all the same.
    '/DP << /K /N 9 0 R >>',
  ];
  for (const dict of holds) assert.equal(referred(dict), true, dict);
  const holdsNone = [
    '/W 8 /H 8 /F /Fl',
    '/K [R]',
    '/K [9 R]',
    '/K [9.5 0 R]',
    '/K [9 0.5 R]',
    '/K [9 0 /R]',
    '/K [9 0 (R)]',
    '/K [9 0 RG]',
    '/K [9 0 r]',
    '/K [9 0 null R]',
    '/K [9 [0] R]',
    '/K [[9 0] R]',
    '/K [9 0] /J [R]',
    '/DP << /K 9 /J 0 R >>',
    '/DP << /K 9 0 >> /J [R]',
  ];
  for (const dict of holdsNone) assert.equal(referred(dict), false, dict);
  const image = 'BI /W 8 /H 8 ID abcd\nEI';
  assert.deepEqual(images(`[9 0 R] TJ ${image}`), [false], 'a reference in the operands of an operator before the image');
  assert.deepEqual(images(`[9 0 R] ${image}`), [false], 'a reference in an operand that no operator has taken');
  assert.deepEqual(images(`9 0 ${image}`), [false], 'two integers before the BI');
  assert.deepEqual(images(`BI /W 8 /H 8 /F 9 0 R ID abcd\nEI ${image} [9 0 R] TJ ${image}`), [true, false, false], 'each image says it of its own dictionary alone');
});

test("build issue 139: an inline image is read where the R in its dictionary follows no two integers, and where a reference stands in an operand before it, in a page's own content and in a glyph procedure", async () => {
  const read = ['q BI /W 8 /H 8 /CS /G /BPC 8 /K [9 R] ID abcd\nEI Q', 'q BI /W 8 /H 8 /CS /G /BPC 8 /K [9.5 0 R] ID abcd\nEI Q', 'q [9 0 R] TJ BI /W 8 /H 8 /CS /G /BPC 8 ID abcd\nEI Q'];
  for (const text of read) {
    assert.equal(overCap(await ownContentOf(latin(text))), 0, text);
    assert.equal(overCap(await glyphOf(latin(text))), 0, `${text}, in a glyph procedure`);
  }
});
