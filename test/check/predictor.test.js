'use strict';

// The port of pdf.js's predictor (predictor.js), through unpredict, and the
// layers of a stream's filters, through streamBytes, against pdf.js itself.
// Each stream is given to pdf.js as an embedded file under its filters with
// their /DecodeParms, whose bytes pdf.js decodes through its own Parser.filter
// and PredictorStream (getAttachmentContent).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { PDFContext, PDFDocument, PDFName, PDFObjectParser, PDFRawStream, PDFRef } = require('pdf-lib');
const predictor = require('../../engine/check/predictor');
const { streamBytes, unpredict, OVER_CAP } = require('../../engine/check/content');
const { openPdf, closePdf } = require('../../engine/check/pdf');
const { rowsOf, lzw } = require('./differential');

// A PDF holding each row's data as an embedded file under its /Filter, written
// as the row gives it, ASCIIHex or Flate alone or in an array of one, or coded
// by the row itself, with the row's /DecodeParms, named by its index. more
// holds the bodies of other objects, numbered from 4, for a row to name by
// reference. stream(i) is the number of row i's stream.
function attached(rows, more = []) {
  const name = (i) => String(i).padStart(6, '0');
  const base = 4 + more.length;
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [${rows.map((_, i) => `(${name(i)}) ${base + 2 * i} 0 R`).join(' ')}] >> >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
    ...more,
  ];
  rows.forEach(({ parms, data, filter = '/FlateDecode', coded = filter.includes('ASCIIHexDecode') ? Buffer.from(`${data.toString('hex')}>`, 'latin1') : zlib.deflateSync(data) }, i) => {
    objects.push(`<< /Type /Filespec /F (${name(i)}) /EF << /F ${base + 1 + 2 * i} 0 R >> >>`, [`<< /Type /EmbeddedFile /Filter ${filter} /DecodeParms ${parms} /Length ${coded.length} >>`, coded]);
  });
  const parts = [Buffer.from('%PDF-1.7\n', 'latin1')];
  const offsets = [];
  let at = parts[0].length;
  const add = (b) => {
    parts.push(b);
    at += b.length;
  };
  objects.forEach((o, i) => {
    offsets.push(at);
    if (typeof o === 'string') return add(Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1'));
    add(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o[0]}\nstream\n`, 'latin1'), o[1], Buffer.from('\nendstream\nendobj\n', 'latin1')]));
  });
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  add(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
  return { pdf: Buffer.concat(parts), name, stream: (i) => base + 1 + 2 * i };
}

// The bytes pdf.js decodes each row's data to, or null where it throws.
async function pdfjsDecodes(rows, more = [], { pdf, name } = attached(rows, more)) {
  const doc = await openPdf({ data: pdf });
  try {
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      try {
        out.push(Buffer.from(await doc.getAttachmentContent(name(i))));
      } catch {
        out.push(null);
      }
    }
    return out;
  } finally {
    await closePdf(doc);
  }
}

// What each reader gives of each row's stream in the one PDF: pdfjs, pdf.js's
// own bytes, null where it throws, and ours(i, budget), the paint check's
// bytes of row i's stream as pdf-lib loads it, taken from the budget given.
async function bothRead(rows, more = []) {
  const made = attached(rows, more);
  const lib = await PDFDocument.load(made.pdf, { updateMetadata: false });
  const pdfjs = await pdfjsDecodes(rows, more, made);
  return { pdfjs, ours: (i, budget = { cap: 2 ** 20, left: 2 ** 20 }) => Buffer.from(streamBytes(lib.context.lookup(PDFRef.of(made.stream(i))), budget)) };
}

// A stream dictionary with the /DecodeParms written in parms, under the filter
// given, as pdf-lib reads it.
const dictOf = (parms, filter = '/FlateDecode') => PDFObjectParser.forBytes(Buffer.from(`<< /Filter ${filter} /DecodeParms ${parms} >>`, 'latin1'), PDFContext.create()).parseObject();

// The shape of the predictor the /DecodeParms written in parms set, read as
// unpredict reads it.
function shapeOf(parms) {
  const dict = PDFObjectParser.forBytes(Buffer.from(parms, 'latin1'), PDFContext.create()).parseObject();
  return predictor.predictorOf(Object.fromEntries(predictor.KEYS.map((k) => [k, predictor.parameterOf(dict.context.lookup(dict.get(PDFName.of(k), true)))])));
}

// n bytes that are the same for each seed.
function bytesOf(n, seed) {
  const out = Buffer.alloc(n);
  for (let at = 0, k = 0; at < n; k++) at += crypto.createHash('sha256').update(`${seed} ${k}`).digest().copy(out, at);
  return out;
}

// PNG rows of rowBytes bytes each after the types given, the bytes from seed.
function pngRows(types, rowBytes, seed, last = rowBytes) {
  const data = bytesOf(types.length * (rowBytes + 1), seed);
  types.forEach((type, r) => (data[r * (rowBytes + 1)] = type));
  return data.subarray(0, (types.length - 1) * (rowBytes + 1) + 1 + last);
}

const ALL_TYPES = [0, 1, 2, 3, 4, 4, 3, 2, 1, 0, 4, 4];

// Each row: its words, its /DecodeParms and its data.
const TABLE = [
  ...[0, 1, 2, 3, 4].map((type) => [`PNG rows of type ${type} at three bytes a pixel`, '<< /Predictor 15 /Colors 3 /Columns 5 >>', pngRows([type, type, type, type], 15, `type ${type}`)]),
  ['PNG rows of every type at one byte a pixel and an odd /Columns', '<< /Predictor 10 /Columns 7 >>', pngRows(ALL_TYPES, 7, 'mixed')],
  ['PNG rows of every type at 16 bits and 33 colours', '<< /Predictor 12 /Colors 33 /BitsPerComponent 16 /Columns 3 >>', pngRows(ALL_TYPES, 198, 'colours 33')],
  ['PNG rows of every type at 4 bits', '<< /Predictor 14 /BitsPerComponent 4 /Columns 9 >>', pngRows(ALL_TYPES, 5, 'bits 4')],
  ['PNG rows with a short last row', '<< /Predictor 11 /Colors 3 /Columns 5 >>', pngRows([4, 1, 3], 15, 'short', 6)],
  ['PNG rows whose last row is its type alone', '<< /Predictor 12 /Columns 4 >>', pngRows([2, 2, 1], 4, 'type alone', 0)],
  ['PNG rows of an unknown type after its last whole row is its type alone', '<< /Predictor 12 /Columns 4 >>', pngRows([2, 2, 9], 4, 'unknown alone', 0)],
  ['a PNG predictor of 12.5', '<< /Predictor 12.5 /Columns 4 >>', pngRows([1, 2, 4], 4, 'half')],
  ...[1, 2, 4, 8, 16].flatMap((bits) => [1, 3, 33].map((colors) => [`TIFF at ${bits} bits and ${colors} colours, its last row short`, `<< /Predictor 2 /Colors ${colors} /BitsPerComponent ${bits} /Columns 9 >>`, bytesOf(Math.ceil((9 * colors * bits) / 8) * 3 - 1, `tiff ${bits} ${colors}`)])),
  ...[3, 5, 9, 12, 15].map((bits) => [`TIFF at ${bits} bits, its last row short`, `<< /Predictor 2 /Colors 3 /BPC ${bits} /Columns 5 >>`, bytesOf(Math.ceil((5 * 3 * bits) / 8) * 4 - 3, `tiff odd ${bits}`)]),
  ['/BPC and /BitsPerComponent both set, to 16 and 4', '<< /Predictor 12 /BPC 16 /BitsPerComponent 4 /Columns 3 >>', pngRows(ALL_TYPES, 6, 'both')],
  ['/BPC 0 before /BitsPerComponent 16, read as 8', '<< /Predictor 12 /BPC 0 /BitsPerComponent 16 /Columns 3 >>', pngRows(ALL_TYPES, 3, 'bpc 0')],
  ['/BPC null before /BitsPerComponent 16, read as 8', '<< /Predictor 2 /BPC null /BitsPerComponent 16 /Columns 3 >>', bytesOf(20, 'bpc null')],
  ['/BPC false before /BitsPerComponent 16, read as 8', '<< /Predictor 12 /BPC false /BitsPerComponent 16 /Columns 3 >>', pngRows(ALL_TYPES, 3, 'bpc false')],
  ['/BPC () before /BitsPerComponent 16, read as 8', '<< /Predictor 12 /BPC () /BitsPerComponent 16 /Columns 3 >>', pngRows(ALL_TYPES, 3, 'bpc empty')],
  ['/Columns 0 and /Colors 0, read as 1', '<< /Predictor 10 /Columns 0 /Colors 0 >>', pngRows(ALL_TYPES, 1, 'zero')],
  ['/Colors 99 behind a PNG predictor', '<< /Predictor 12 /Colors 99 >>', pngRows(ALL_TYPES, 99, 'colours 99')],
  ['/Predictor 3, which pdf.js refuses, gives nothing', '<< /Predictor 3 /Columns 4 >>', pngRows([0, 0], 4, 'three')],
  ['/Predictor 16, which pdf.js refuses, gives nothing', '<< /Predictor 16 /Columns 4 >>', pngRows([0, 0], 4, 'sixteen')],
  ['/Predictor null, read as none', '<< /Predictor null /Columns 4 >>', bytesOf(13, 'none')],
  ['/Predictor 1, read as none', '<< /Predictor 1 /Colors -1 >>', bytesOf(13, 'one')],
];

test("the port gives pdf.js's bytes for every PNG row type, TIFF at ten widths of a component from 1 to 16 bits, any /Colors, /BPC before /BitsPerComponent, 0 read as the default and a short last row", async () => {
  const rows = TABLE.map(([, parms, data]) => ({ parms, data }));
  const pdfjs = await pdfjsDecodes(rows);
  TABLE.forEach(([words, parms, data], i) => {
    assert.notEqual(pdfjs[i], null, words);
    assert.deepEqual(Buffer.from(unpredict(data, dictOf(parms))), pdfjs[i], words);
    const shape = shapeOf(parms);
    if (shape) assert.equal(predictor.predictedLength(shape, data), pdfjs[i].length, `${words}: its length worked out`);
    if (shape) assert.equal(predictor.predictedLength(shape, data.length), pdfjs[i].length, `${words}: its length worked out from the data's length`);
  });
});

test('a predictor set on ASCIIHex, ASCII85 or RunLength, where pdf.js undoes one only under Flate and LZW, leaves the bytes as they are, as pdf.js does under ASCIIHex, alone and after a Flate layer', async () => {
  const data = pngRows([1, 2, 3, 4, 4, 3, 2, 1], 4, 'not predicted');
  const parms = '<< /Predictor 12 /Columns 4 >>';
  // The same parameters on the ASCIIHex layer after a Flate layer, in the one PDF.
  const hex = Buffer.from(`${data.toString('hex')}>`, 'latin1');
  const { pdfjs, ours } = await bothRead([
    { parms, data, filter: '/ASCIIHexDecode' },
    { parms: `[null ${parms}]`, filter: '[/FlateDecode /ASCIIHexDecode]', coded: zlib.deflateSync(hex) },
  ]);
  assert.deepEqual(pdfjs, [data, data]);
  assert.deepEqual(ours(0), data, 'one filter');
  assert.deepEqual(ours(1), data, 'after a Flate layer');
  for (const filter of ['/ASCIIHexDecode', '/ASCII85Decode', '/RunLengthDecode']) {
    assert.deepEqual(Buffer.from(unpredict(data, dictOf(parms, filter))), data, filter);
  }
  // Under LZW, as under Flate, it is undone.
  const undone = Buffer.from(unpredict(data, dictOf(parms)));
  assert.notDeepEqual(undone, data);
  assert.deepEqual(Buffer.from(unpredict(data, dictOf(parms, '/LZWDecode'))), undone);
});

test("a lone filter takes its parameters from a dictionary only, and a chain of one from an array by the filter's own place in it, as pdf.js does", async () => {
  const data = pngRows([1, 2, 3, 4, 4, 3, 2, 1], 4, 'parameters');
  const parms = '<< /Predictor 12 /Columns 4 >>';
  const rows = [
    // A lone filter with an array of parameters, a chain with a dictionary of
    // them, and a chain whose array has no entry for its filter: no predictor.
    { filter: '/FlateDecode', parms: `[${parms}]`, undone: false },
    { filter: '[/FlateDecode]', parms, undone: false },
    { filter: '[/FlateDecode]', parms: '[]', undone: false },
    // A chain of one whose array has more entries than it has filters: its own entry.
    { filter: '[/FlateDecode]', parms: `[${parms} null]`, undone: true },
  ];
  const { pdfjs, ours } = await bothRead(rows.map(({ filter, parms: p }) => ({ filter, parms: p, data })));
  const undone = Buffer.from(unpredict(data, dictOf(parms)));
  rows.forEach(({ filter, parms: p, undone: is }, i) => {
    const words = `${filter} ${p}`;
    assert.deepEqual(pdfjs[i], is ? undone : data, `${words}: pdf.js`);
    assert.deepEqual(ours(i), pdfjs[i], words);
  });
  // The first row, through unpredict itself.
  assert.deepEqual(Buffer.from(unpredict(data, dictOf(`[${parms}]`))), data);
});

test('unpredict reads the dictionary of one layer, and throws a TypeError for one that holds a chain of filters', () => {
  const data = pngRows([1, 2], 4, 'a chain');
  for (const filter of ['[/FlateDecode]', '[/FlateDecode /FlateDecode]', '[]']) {
    assert.throws(() => unpredict(data, dictOf('[<< /Predictor 12 /Columns 4 >>]', filter)), TypeError, filter);
  }
});

const TWO = '[/FlateDecode /FlateDecode]';
const P4 = '<< /Predictor 12 /Columns 4 >>';
const P7 = '<< /Predictor 15 /Columns 7 >>';
const deflate = zlib.deflateSync;
// The bytes two Flate layers hold, and PNG rows of every type for the
// predictor P7 to undo.
const HELD = bytesOf(120, 'two layers');
const SEVENS = pngRows(ALL_TYPES, 7, 'sevens');
// HELD under two Flate layers, the first one's bytes in rows that P4 undoes,
// and under two Flate layers with no rows.
const FIRST = deflate(rowsOf(deflate(HELD), 4));
const PLAIN = deflate(deflate(HELD));

test("a predictor on the first of two Flate layers is undone before the second layer reads its bytes, the paint check's bytes pdf.js's own", async () => {
  const { pdfjs, ours } = await bothRead([{ filter: TWO, parms: `[${P4} null]`, coded: FIRST }]);
  assert.deepEqual(pdfjs[0], HELD);
  assert.deepEqual(ours(0), pdfjs[0]);
});

test("a predictor on each of two Flate layers is undone after its own layer, with its own parameters, the paint check's bytes pdf.js's own", async () => {
  const { pdfjs, ours } = await bothRead([{ filter: TWO, parms: `[${P4} ${P7}]`, coded: deflate(rowsOf(deflate(SEVENS), 4)) }]);
  assert.deepEqual(pdfjs[0], Buffer.from(unpredict(SEVENS, dictOf(P7))));
  assert.equal(pdfjs[0].length, ALL_TYPES.length * 7);
  assert.deepEqual(ours(0), pdfjs[0]);
});

test("a predictor on the last of two Flate layers only is undone after it, the paint check's bytes pdf.js's own", async () => {
  const { pdfjs, ours } = await bothRead([{ filter: TWO, parms: `[null ${P7}]`, coded: deflate(deflate(SEVENS)) }]);
  assert.deepEqual(pdfjs[0], Buffer.from(unpredict(SEVENS, dictOf(P7))));
  assert.equal(pdfjs[0].length, ALL_TYPES.length * 7);
  assert.deepEqual(ours(0), pdfjs[0]);
});

// Each row: its words, the /DecodeParms of two Flate layers, and whether the
// first layer's bytes are in rows, so that only a reader that undoes P4 after
// the first layer, and nothing after the second, reads HELD. Objects 4 to 9
// are there for a row to name.
const MORE = [`[${P4} null]`, P4, 'null', '5', [`<< /Predictor 12 /Columns 4 /Length 3 >>`, Buffer.from('abc')], '[null null]'];
const FORMS = [
  ['an array by a reference', '4 0 R', true],
  ['an entry by a reference to a dictionary', '[5 0 R null]', true],
  ['a short array, with no entry for the second layer', `[${P4}]`, true],
  ['an array longer than the chain', `[${P4} null ${P4}]`, true],
  ['a lone dictionary, which gives no layer of a chain its parameters', P4, false],
  ['a lone dictionary by a reference', '5 0 R', false],
  ['null', 'null', false],
  ['a reference to null', '6 0 R', false],
  ['an empty array', '[]', false],
  ['an array of nulls by a reference', '9 0 R', false],
  ['a null entry', '[null null]', false],
  ['an entry by a reference to null', '[6 0 R null]', false],
  ['an entry by a reference to no object', '[99 0 R null]', false],
  ['an entry that is a number', '[5 null]', false],
  ['an entry by a reference to a number', '[7 0 R null]', false],
  ['an entry that is a name', '[/Predictor null]', false],
  ['an entry that is true', '[true null]', false],
  ['an entry that is a string', '[(12) null]', false],
  ['an entry that is an array of a dictionary', `[[${P4}] null]`, false],
  ['an entry by a reference to a stream', '[8 0 R null]', false],
];

test("each layer of a chain takes its parameters from its own entry of an array of them only, a reference followed, and no predictor from an entry that is not a dictionary, the paint check's bytes pdf.js's own", async () => {
  const { pdfjs, ours } = await bothRead(
    FORMS.map(([, parms, rows]) => ({ filter: TWO, parms, coded: rows ? FIRST : PLAIN })),
    MORE,
  );
  FORMS.forEach(([words], i) => {
    assert.deepEqual(pdfjs[i], HELD, `${words}: pdf.js`);
    assert.deepEqual(ours(i), pdfjs[i], words);
  });
});

test("a predictor after an LZW layer of a chain is undone before the next layer reads its bytes, and LZW parameters that are not a dictionary and not null, 0, false or an empty string give an empty stream, the paint check's bytes pdf.js's own", async () => {
  const text = Buffer.from('q 1 0 0 1 20 20 cm 0 0 30 30 re f Q', 'latin1');
  const coded = lzw(text, 1);
  const rows = [
    ['a predictor on an LZW layer before a Flate layer', '[/LZWDecode /FlateDecode]', `[${P4} null]`, lzw(rowsOf(deflate(HELD), 4), 1), HELD],
    ['a predictor on an LZW layer after a Flate layer', '[/FlateDecode /LZWDecode]', `[null ${P7}]`, deflate(lzw(SEVENS, 1)), Buffer.from(unpredict(SEVENS, dictOf(P7)))],
    // Objects 4 to 7 hold an array of a dictionary, null, 0 and 5.
    ...['null', '0', 'false', '()', '<>', '5 0 R', '6 0 R'].map((parms) => [`a lone LZW filter with /DecodeParms ${parms}`, '/LZWDecode', parms, coded, text]),
    ...['5', '/Predictor', 'true', '(12)', `[${P4}]`, '[]', '4 0 R', '7 0 R'].map((parms) => [`a lone LZW filter with /DecodeParms ${parms}`, '/LZWDecode', parms, coded, Buffer.alloc(0)]),
    ['an LZW layer after an ASCIIHex layer, its entry a number', '[/ASCIIHexDecode /LZWDecode]', '[null 5]', Buffer.from(`${coded.toString('hex')}>`, 'latin1'), Buffer.alloc(0)],
    ['an LZW layer after an ASCIIHex layer, its entry 0', '[/ASCIIHexDecode /LZWDecode]', '[null 0]', Buffer.from(`${coded.toString('hex')}>`, 'latin1'), text],
    // An LZW layer given no bytes reads each code of its one block as 0, in
    // pdf.js (LZWStream.readBlock) and in pdf-lib's port of it.
    ['an LZW layer whose entry is a number, before another LZW layer', '[/LZWDecode /LZWDecode]', '[5 null]', lzw(coded, 1), Buffer.alloc(512)],
    ['a predictor pdf.js refuses on an LZW layer, before another LZW layer', '[/LZWDecode /LZWDecode]', '[<< /Predictor 3 >> null]', lzw(coded, 1), Buffer.alloc(512)],
  ];
  const { pdfjs, ours } = await bothRead(
    rows.map(([, filter, parms, data]) => ({ filter, parms, coded: data })),
    [`[${P4}]`, 'null', '0', '5'],
  );
  rows.forEach(([words, , , , gives], i) => {
    assert.deepEqual(pdfjs[i], gives, `${words}: pdf.js`);
    assert.deepEqual(ours(i), pdfjs[i], words);
  });
});

// 10,000 spaces, which the budgets of 100 and 512 below do not hold, and as LZW.
const SPACES = Buffer.alloc(10000, 0x20);
const SPACES_LZW = lzw(SPACES, 1);

test("an LZW layer whose parameters are not a dictionary and not null, 0, false or an empty string gives an empty stream where its body decodes past what the page may still decode, none of its bytes read and none taken from the budget, the paint check's bytes pdf.js's own", async () => {
  const hex = (bytes) => Buffer.from(`${bytes.toString('hex')}>`, 'latin1');
  // Each row: its words, its filters, its /DecodeParms, its coded bytes, what
  // the page may still decode, and whether pdf.js reads it as empty. Objects 4
  // and 5 hold 5 and null. The ASCIIHex layer's own bytes fit a budget of 512.
  const rows = [
    ['/DecodeParms 5', '/LZWDecode', '5', SPACES_LZW, 100, true],
    ['/DecodeParms by a reference to 5', '/LZWDecode', '4 0 R', SPACES_LZW, 100, true],
    // The short name, whose decoder pdf-lib cannot make.
    ['the filter /LZW, with /DecodeParms 5', '/LZW', '5', SPACES_LZW, 100, true],
    ['the first layer of a chain, its entry 5', '[/LZWDecode /ASCIIHexDecode]', '[5 null]', lzw(hex(SPACES), 1), 100, true],
    ['the last layer of a chain, its entry 5', '[/ASCIIHexDecode /LZWDecode]', '[null 5]', hex(SPACES_LZW), 512, true],
    // The same body under parameters pdf.js decodes it with is past the budget.
    ['/DecodeParms null', '/LZWDecode', 'null', SPACES_LZW, 100, false],
    ['/DecodeParms by a reference to null', '/LZWDecode', '5 0 R', SPACES_LZW, 100, false],
    ['the last layer of a chain, its entry null', '[/ASCIIHexDecode /LZWDecode]', '[null null]', hex(SPACES_LZW), 512, false],
  ];
  const { pdfjs, ours } = await bothRead(
    rows.map(([, filter, parms, coded]) => ({ filter, parms, coded })),
    ['5', 'null'],
  );
  rows.forEach(([words, filter, , , left, empty], i) => {
    const budget = { cap: left, left };
    if (!empty) {
      assert.deepEqual(pdfjs[i], SPACES, `${words}: pdf.js`);
      assert.throws(() => ours(i, budget), { code: OVER_CAP, message: `content decodes to more than ${left} bytes` }, words);
      return;
    }
    assert.deepEqual(pdfjs[i], Buffer.alloc(0), `${words}: pdf.js`);
    assert.deepEqual(ours(i, budget), pdfjs[i], words);
    assert.equal(budget.left, left, `${words}: what the page may still decode`);
    if (filter.startsWith('[/ASCIIHexDecode')) assert.ok(budget.read > 0, `${words}: the ASCIIHex layer before it is read`);
    else assert.equal(budget.read, 0, `${words}: raw bytes read`);
  });
});

test("an LZW layer whose parameters are not a dictionary and not null, 0, false or an empty string gives an empty stream over a malformed body, with a code past its table, with no end code or cut off, none of its bytes read, the paint check's bytes pdf.js's own", async () => {
  const bodies = [
    ['a first code past the table', Buffer.alloc(200, 0xfe)],
    ['bytes of no pattern, with no end code', bytesOf(64, 'not LZW')],
    ['a body cut off half way', SPACES_LZW.subarray(0, SPACES_LZW.length >> 1)],
    ['a body of one byte', Buffer.from([0x80])],
  ];
  const { pdfjs, ours } = await bothRead(bodies.map(([, coded]) => ({ filter: '/LZWDecode', parms: '5', coded })));
  bodies.forEach(([words], i) => {
    assert.deepEqual(pdfjs[i], Buffer.alloc(0), `${words}: pdf.js`);
    for (const left of [100, 2 ** 20]) {
      const budget = { cap: left, left };
      assert.deepEqual(ours(i, budget), pdfjs[i], `${words}, ${left} bytes left`);
      assert.deepEqual(budget, { cap: left, left, read: 0 }, `${words}, ${left} bytes left: the budget`);
    }
  });
});

test('unpredict gives no bytes for the dictionary of an LZW layer whose parameters are a number, and the bytes as they are where they are null or the filter is Flate', () => {
  const data = bytesOf(40, 'one LZW layer');
  assert.deepEqual(Buffer.from(unpredict(data, dictOf('5', '/LZWDecode'))), Buffer.alloc(0));
  assert.deepEqual(Buffer.from(unpredict(data, dictOf('5', '/LZW'))), Buffer.alloc(0));
  assert.deepEqual(Buffer.from(unpredict(data, dictOf('null', '/LZWDecode'))), data);
  assert.deepEqual(Buffer.from(unpredict(data, dictOf('5', '/FlateDecode'))), data);
});

test('a Flate layer given no bytes by the layer before it throws, where pdf.js gives an empty stream', async () => {
  const rows = [
    { filter: TWO, parms: '[<< /Predictor 3 >> null]', coded: FIRST },
    { filter: '[/LZWDecode /FlateDecode]', parms: '[5 null]', coded: lzw(deflate(HELD), 1) },
  ];
  const { pdfjs, ours } = await bothRead(rows);
  rows.forEach((row, i) => {
    assert.deepEqual(pdfjs[i], Buffer.alloc(0), `${row.parms}: pdf.js`);
    assert.throws(() => ours(i), /Invalid header in flate stream/, row.parms);
  });
});

test('a PNG row of a type pdf.js does not know ends the rows at the rows before it, where pdf.js throws', async () => {
  const data = pngRows([1, 4, 7, 0], 6, 'type 7');
  const parms = '<< /Predictor 12 /Columns 6 >>';
  const [pdfjs, before] = await pdfjsDecodes([
    { parms, data },
    { parms, data: data.subarray(0, 14) },
  ]);
  assert.equal(pdfjs, null);
  assert.throws(
    () => unpredict(data, dictOf(parms)),
    (error) => {
      assert.equal(error.code, predictor.ROW_TYPE);
      assert.match(error.message, /row type 7/);
      assert.deepEqual(Buffer.from(error.bytes), before);
      return true;
    },
  );
  const shape = predictor.predictorOf({ Predictor: 12, Columns: 6 });
  assert.equal(predictor.predictedLength(shape, data), 12, 'two rows');
});

test('a /Colors, bits or /Columns that is negative or not a whole number, bits past 16, a parameter that is not a number, and a row whose length wraps 32 bits are refused as unreadable', () => {
  for (const parms of [
    '<< /Predictor 12 /Colors -1 >>',
    '<< /Predictor 2 /Colors 1.5 >>',
    '<< /Predictor 12 /BitsPerComponent 32 >>',
    '<< /Predictor 12 /BPC 32 /BitsPerComponent 8 >>',
    '<< /Predictor 2 /Columns -1 >>',
    '<< /Predictor 12 /Columns 2.5 >>',
    '<< /Predictor /Foo /Columns 4 >>',
    '<< /Predictor (12) /Columns 4 >>',
    '<< /Predictor [12] /Columns 4 >>',
    '<< /Predictor 12 /Columns /Foo >>',
    '<< /Predictor 12 /BPC true >>',
    '<< /Predictor 12 /Colors 4 /BPC 16 /Columns 33554432 >>',
  ]) {
    assert.throws(() => unpredict(bytesOf(40, parms), dictOf(parms)), { code: predictor.UNREADABLE_PARMS }, parms);
  }
  // Just short of the wrap, the row is read.
  assert.equal(predictor.predictorOf({ Predictor: 12, Colors: 4, BPC: 16, Columns: 33554431 }).rowBytes, 268435448);
});

test('a few bytes behind a /Columns whose rows pass the cap throw OVER_CAP, allocating nothing, under a PNG and a TIFF predictor', (t) => {
  const room = t.mock.method(predictor, 'room');
  const cap = 2 ** 20;
  for (const [parms, data] of [
    ['<< /Predictor 12 /Columns 1048577 >>', Buffer.from([0, 1, 2, 3])],
    ['<< /Predictor 2 /Columns 1048577 >>', Buffer.from([1, 2, 3])],
    ['<< /Predictor 12 /Columns 400000 /Colors 3 >>', Buffer.from([0, 9, 0, 0, 0, 0])],
  ]) {
    assert.throws(() => unpredict(data, dictOf(parms), cap), { code: OVER_CAP }, parms);
  }
  assert.equal(room.mock.callCount(), 0);
  // At the cap, the one row is allocated.
  assert.equal(unpredict(Buffer.from([0, 1]), dictOf('<< /Predictor 12 /Columns 1048576 >>'), cap).length, cap);
  assert.deepEqual(
    room.mock.calls.map((c) => c.arguments[0]),
    [cap],
  );
});

test("the paint check's content stream of a few bytes behind a /Columns past what its page may still decode throws OVER_CAP from the predictor, allocating nothing", (t) => {
  const room = t.mock.method(predictor, 'room');
  const stream = PDFRawStream.of(dictOf('<< /Predictor 12 /Columns 1048577 >>'), zlib.deflateSync(Buffer.from([0, 1, 2, 3])));
  const budget = { cap: 4096, left: 4096 };
  assert.throws(() => streamBytes(stream, budget), { code: OVER_CAP, message: "content's predictor gives 1048577 bytes, more than the 4096 it may still decode" });
  assert.equal(room.mock.callCount(), 0);
});

test("a predictor on the first of two Flate layers whose row is one byte past what the page may still decode throws OVER_CAP, allocating nothing, and at what it may still decode the row is allocated and only the last layer's bytes are taken from the budget", (t) => {
  const room = t.mock.method(predictor, 'room');
  // One PNG row of type 0, short of its /Columns, which holds HELD deflated.
  const stream = () => PDFRawStream.of(dictOf('[<< /Predictor 12 /Columns 4096 >> null]', TWO), deflate(Buffer.concat([Buffer.from([0]), deflate(HELD)])));
  const short = { cap: 2 ** 20, left: 4095 };
  assert.throws(() => streamBytes(stream(), short), { code: OVER_CAP, message: "content's predictor gives 4096 bytes, more than the 4095 it may still decode" });
  assert.equal(room.mock.callCount(), 0);
  const budget = { cap: 2 ** 20, left: 4096 };
  assert.deepEqual(Buffer.from(streamBytes(stream(), budget)), HELD);
  assert.deepEqual(
    room.mock.calls.map((c) => c.arguments[0]),
    [4096],
  );
  assert.equal(budget.left, 4096 - HELD.length);
});

test('each of two Flate layers is decoded within what the page may still decode, the first also where the second reads few of its bytes', () => {
  const big = Buffer.alloc(64 * 1024, 0x20);
  const few = Buffer.from('q Q', 'latin1');
  const budget = () => ({ cap: 4096, left: 4096 });
  const chain = (coded) => PDFRawStream.of(dictOf('null', TWO), coded);
  const over = { code: OVER_CAP, message: 'content decodes to more than 4096 bytes' };
  // The first layer gives the second layer's few bytes and then 64 KB of spaces.
  assert.throws(() => streamBytes(chain(deflate(Buffer.concat([deflate(few), big]))), budget()), over, 'the first layer');
  assert.throws(() => streamBytes(chain(deflate(deflate(big))), budget()), over, 'the second layer');
  // The second layer's 64 KB with its end cut off, which fails as bad data
  // only when it is read in full.
  const cut = deflate(deflate(big).subarray(0, -8));
  assert.throws(() => streamBytes(chain(cut), budget()), over, 'the second layer, cut off');
  assert.throws(() => streamBytes(chain(cut), { cap: 2 ** 20, left: 2 ** 20 }), /Bad encoding in flate stream/);
  assert.deepEqual(Buffer.from(streamBytes(chain(deflate(deflate(few))), budget())), few);
});

test("a chain's budget.read is how many raw bytes its first layer read, also when a later layer throws, and 0 for a chain of no filters", () => {
  const budget = () => ({ cap: 4096, left: 4096 });
  const lone = budget();
  streamBytes(PDFRawStream.of(dictOf('null', '/FlateDecode'), FIRST), lone);
  assert.ok(lone.read > deflate(HELD).length, `${lone.read} raw bytes read`);
  const chain = budget();
  streamBytes(PDFRawStream.of(dictOf(`[${P4} null]`, TWO), FIRST), chain);
  assert.equal(chain.read, lone.read);
  // The second layer is given rows it cannot inflate.
  const thrown = budget();
  assert.throws(() => streamBytes(PDFRawStream.of(dictOf('null', TWO), FIRST), thrown), /flate stream/);
  assert.equal(thrown.read, lone.read);
  const none = budget();
  assert.deepEqual(Buffer.from(streamBytes(PDFRawStream.of(dictOf('null', '[]'), Buffer.from('q Q', 'latin1')), none)).toString('latin1'), 'q Q');
  assert.equal(none.read, 0);
});

test('a filter of a chain that is not a name throws, a chain inside a chain among them', () => {
  for (const filter of ['[[/FlateDecode]]', '[/FlateDecode 5]', '[null]', `[/FlateDecode [/FlateDecode]]`]) {
    assert.throws(() => streamBytes(PDFRawStream.of(dictOf('null', filter), PLAIN), { cap: 4096, left: 4096 }), /Expected instance of PDFName/, filter);
  }
});

test('a filter of a chain whose name pdf-lib does not decode throws, the short name of Flate among them, after a layer and before one', () => {
  for (const filter of ['[/FlateDecode /NoSuchDecode]', '[/NoSuchDecode /FlateDecode]', '[/FlateDecode /Fl]', '[/NoSuchDecode]']) {
    assert.throws(() => streamBytes(PDFRawStream.of(dictOf('null', filter), PLAIN), { cap: 4096, left: 4096 }), /stream encoding not supported/, filter);
  }
});
