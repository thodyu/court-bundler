'use strict';

// The count of Flate as pdf.js decodes it (R1 and R2 of build issue 34): flate-count.js, a
// port of pdf.js's own Flate loop, against pdf.js itself. Each stream is given
// to pdf.js as an embedded file, whose bytes pdf.js decodes with its own loop
// (getAttachmentContent).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { PDFArray, PDFContext, PDFName, PDFObjectParser, PDFRawStream } = require('pdf-lib');
const { flateCount } = require('../../engine/check/flate-count');
const { openPdf, closePdf } = require('../../engine/check/pdf');
const { FIXTURES } = require('../../fixtures/lib/registry');
const { Bits, lenient, codesOf, dynamicHeader, emptyBlocks } = require('../../fixtures/lib/flate-shapes');
const { tempDir, generate } = require('../fixtures/helpers');

// A PDF holding each data as an embedded file under Flate, named by its index.
function attached(datas) {
  const name = (i) => String(i).padStart(6, '0');
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [${datas.map((_, i) => `(${name(i)}) ${4 + 2 * i} 0 R`).join(' ')}] >> >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
  ];
  datas.forEach((d, i) => objects.push(`<< /Type /Filespec /F (${name(i)}) /EF << /F ${5 + 2 * i} 0 R >> >>`, [`<< /Type /EmbeddedFile /Filter /FlateDecode /Length ${d.length} >>`, d]));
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
  return { pdf: Buffer.concat(parts), name };
}

// The bytes pdf.js decodes each data to, or null where it throws.
async function pdfjsDecodes(datas) {
  const { pdf, name } = attached(datas);
  const doc = await openPdf({ data: pdf });
  try {
    const out = [];
    for (let i = 0; i < datas.length; i++) {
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

const FLATE = PDFName.of('FlateDecode');

// The data of each stream in bytes whose one filter is Flate, as pdf-lib's
// parser reads it from each object header.
function flateStreams(bytes) {
  const context = PDFContext.create();
  const out = [];
  for (const m of bytes.toString('latin1').matchAll(/\d+\s+\d+\s+obj\s*(?=<<)/g)) {
    let s;
    try {
      s = PDFObjectParser.forBytes(bytes.subarray(m.index + m[0].length), context).parseObject();
    } catch {
      continue;
    }
    if (!(s instanceof PDFRawStream)) continue;
    const filter = s.dict.get(PDFName.of('Filter'));
    if ((filter instanceof PDFArray && filter.size() === 1 ? filter.get(0) : filter) === FLATE) out.push(Buffer.from(s.contents));
  }
  return out;
}

const pdfFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pdfFiles(path.join(dir, e.name)) : /\.pdf$/i.test(e.name) ? [path.join(dir, e.name)] : []));

const BIG = 2 ** 30;

test('R2: the two lenient shapes, under the cap, count what pdf.js decodes, byte for byte when held, where zlib stops at once', async () => {
  const body = Buffer.concat([Buffer.alloc(200000, 0x20), Buffer.from(' BT ET ', 'latin1')]);
  const shapes = ['empty stored', 'far distance'].map((shape) => lenient(body, shape));
  const decoded = await pdfjsDecodes(shapes);
  for (const [i, data] of shapes.entries()) {
    assert.throws(() => zlib.inflateSync(data), { code: 'Z_DATA_ERROR' });
    assert.ok(decoded[i].length >= body.length);
    assert.equal(flateCount(data, BIG).length, decoded[i].length);
    assert.deepEqual(Buffer.from(flateCount(data, BIG, { hold: true }).bytes), decoded[i]);
  }
});

test('R2: every Flate stream of every fixture CI builds counts what pdf.js decodes', async (t) => {
  const out = tempDir(t);
  const names = FIXTURES.filter((f) => !f.poppler && !f.large).map((f) => f.name);
  generate(t, ['--out', out, ...names]);
  const distinct = new Map();
  for (const file of pdfFiles(out)) for (const s of flateStreams(fs.readFileSync(file))) distinct.set(crypto.createHash('sha256').update(s).digest('hex'), s);
  const datas = [...distinct.values()];
  assert.ok(datas.length > 100, `only ${datas.length} Flate streams found`);
  const decoded = await pdfjsDecodes(datas);
  for (const [i, data] of datas.entries()) {
    assert.ok(decoded[i], `pdf.js could not decode stream ${i}`);
    assert.equal(flateCount(data, BIG).length, decoded[i].length, `stream ${i}`);
  }
});

test('R2: zlib streams damaged by a few flipped bits and cut short, from a fixed seed, count what pdf.js decodes wherever pdf.js decodes them', async () => {
  let seed = 34;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const words = ['BT ', '(text) Tj ', '0 0 1 rg ', 'ET\n', 'q Q ', '1 0 0 1 72 700 cm '];
  const datas = [];
  for (let k = 0; k < 400; k++) {
    let text = '';
    const size = Math.floor(random() * 20000);
    while (text.length < size) text += random() < 0.2 ? String.fromCharCode(Math.floor(random() * 256)) : words[Math.floor(random() * words.length)];
    const data = Buffer.from(zlib.deflateSync(Buffer.from(text, 'latin1'), { level: Math.floor(random() * 10), strategy: Math.floor(random() * 5) }));
    for (let flips = 1 + Math.floor(random() * 3); flips > 0; flips--) data[2 + Math.floor(random() * Math.max(1, data.length - 2))] ^= 1 << Math.floor(random() * 8);
    datas.push(random() < 0.3 ? data.subarray(0, Math.floor(random() * data.length)) : data);
  }
  const decoded = await pdfjsDecodes(datas);
  let compared = 0;
  for (const [i, data] of datas.entries()) {
    if (!decoded[i]) continue;
    compared++;
    assert.deepEqual(Buffer.from(flateCount(data, BIG, { hold: true }).bytes), decoded[i], `stream ${i}`);
  }
  assert.ok(compared > 250, `pdf.js decoded only ${compared} of ${datas.length}`);
});

test('edge 9: a Flate stream with no final block, as a writer that flushes and stops leaves it, counts what pdf.js decodes', async () => {
  const text = Buffer.from('BT /F1 12 Tf 72 700 Td (A stream cut at a flush) Tj ET\n'.repeat(2000), 'latin1');
  const deflate = zlib.createDeflate();
  const parts = [];
  deflate.on('data', (c) => parts.push(c));
  await new Promise((done) => {
    deflate.write(text);
    deflate.flush(zlib.constants.Z_SYNC_FLUSH, done);
  });
  deflate.destroy();
  const data = Buffer.concat(parts);
  // No final block: the last bytes are the flush's empty stored block.
  assert.deepEqual([...data.subarray(-4)], [0, 0, 0xff, 0xff]);
  const [decoded] = await pdfjsDecodes([data]);
  assert.equal(decoded.length, text.length);
  assert.equal(flateCount(data, BIG).length, text.length);
});

// The bound on the port's work (R2): STEPS_EACH steps for each byte of data, and
// one more for each byte it holds. A step is a byte read, a bit of a code
// sought at one length, a length tried in a table with too many codes, an
// entry of a table made or kept, a code length filled, or a byte held. Each
// code takes a bit at least and is sought at 15 lengths at most, so 8 codes
// in a byte take 120 steps, and keeping a table's entries costs at most 16 for
// each code sought before (flate-count.js, lookup). A dynamic block's tables
// take some 700 steps and their header 5 bytes at least.
const STEPS_EACH = 256;

// A last block of fixed codes that holds only its end.
function finalEmpty(b) {
  b.bits(1, 1);
  b.bits(1, 2);
  b.code(0, 7);
}

// The shapes that cost the port most for each byte.
const COSTLY = {
  // Tables with too many codes, three of 1 bit and one of 15, in blocks of 200
  // codes: each code is sought through the table's lengths.
  'too many codes'() {
    const b = new Bits();
    const lit = new Array(257).fill(0);
    lit[0] = lit[1] = lit[256] = 1;
    lit[2] = 15;
    for (let k = 0; k < 2000; k++) {
      dynamicHeader(b, lit, [1]);
      // pdf.js gives a 1 bit symbol 1 and a 0 bit the end of the block.
      for (let i = 0; i < 200; i++) b.bits(1, 1);
      b.bits(0, 1);
    }
    finalEmpty(b);
    return b.bytes();
  },
  // Many small dynamic blocks with tables of every code: a new table for each.
  'small dynamic blocks'() {
    const b = new Bits();
    const lit = [...new Array(144).fill(8), ...new Array(112).fill(9), ...new Array(24).fill(7), ...new Array(8).fill(8)];
    const end = codesOf(lit)[256];
    for (let k = 0; k < 3000; k++) {
      dynamicHeader(b, lit, new Array(32).fill(5));
      b.code(end, 7);
    }
    finalEmpty(b);
    return b.bytes();
  },
  // The smallest dynamic blocks: 5 code length codes, a table of one code, the
  // block's end, and that end alone. A new table for every 8 bytes or so.
  'smallest dynamic blocks'() {
    const b = new Bits();
    for (let k = 0; k < 20000; k++) {
      b.bits(0, 1);
      b.bits(2, 2);
      b.bits(0, 5);
      b.bits(0, 5);
      b.bits(1, 4);
      // Code length codes for 16, 17, 18, 0 and 8: 18 and 8 of 1 bit each, so
      // 8 is 0 and 18 is 1.
      for (const l of [0, 0, 1, 0, 1]) b.bits(l, 3);
      // 256 zeros, then 8 for the end code and 8 for the one distance code.
      b.code(1, 1);
      b.bits(138 - 11, 7);
      b.code(1, 1);
      b.bits(118 - 11, 7);
      b.code(0, 1);
      b.code(0, 1);
      b.code(0, 8);
    }
    finalEmpty(b);
    return b.bytes();
  },
  // Empty stored blocks.
  'empty stored blocks'() {
    const b = new Bits();
    for (let k = 0; k < 20000; k++) {
      b.bits(0, 3);
      b.align();
      b.out.push(0, 0, 0, 0);
    }
    return b.bytes();
  },
  // Matches of 258 from 2 bits, the most each bit can give.
  'longest matches'() {
    const b = new Bits();
    const lit = new Array(286).fill(0);
    lit[65] = lit[256] = 2;
    lit[285] = 1;
    dynamicHeader(b, lit, [1], 1);
    const codes = codesOf(lit);
    b.code(codes[65], 2);
    for (let i = 0; i < 100000; i++) {
      b.code(codes[285], 1);
      b.code(0, 1);
    }
    b.code(codes[256], 2);
    return b.bytes();
  },
  text: () => zlib.deflateSync(Buffer.from('BT /F1 12 Tf 72 700 Td (A line of the synthetic text) Tj ET\n'.repeat(40000), 'latin1')),
  'lenient bomb': () => lenient(Buffer.alloc(3 * 2 ** 20, 0x20), 'empty stored'),
};

test(`R2: on the shapes that cost it most, the port takes at most ${STEPS_EACH} steps for each byte of data and one for each byte it holds`, () => {
  for (const [shape, make] of Object.entries(COSTLY)) {
    const data = make();
    for (const hold of [false, true]) {
      const got = flateCount(data, BIG, { hold });
      assert.ok(got.length > 0 || got.read > data.length / 2, `${shape}: read ${got.read} of ${data.length} bytes`);
      const bound = STEPS_EACH * data.length + (hold ? got.length : 0);
      assert.ok(got.steps <= bound, `${shape}, held ${hold}: ${got.steps} steps against ${bound}`);
    }
  }
});

test('R2: the shapes that cost the port most, a table with too many codes among them, where the last code that wraps to an entry wins, count what pdf.js decodes', async () => {
  const datas = Object.values(COSTLY).map((make) => make());
  const decoded = await pdfjsDecodes(datas);
  for (const [i, shape] of Object.keys(COSTLY).entries()) {
    assert.ok(decoded[i], `pdf.js could not decode ${shape}`);
    assert.equal(flateCount(datas[i], BIG).length, decoded[i].length, shape);
  }
});

test('F1 of review-34: past stepsLeft the port stops at its next code or block, so one long block stops within a code of it and empty dynamic or stored blocks within a block, far short of the end of the data', () => {
  const most = 2 ** 20;
  // One dynamic block of 1-bit literal codes in a table with too many codes, 4
  // MiB of them, then its end. pdf.js gives a 1 bit symbol 1.
  const b = new Bits();
  const lit = new Array(257).fill(0);
  lit[0] = lit[1] = lit[256] = 1;
  lit[2] = 15;
  dynamicHeader(b, lit, [1], 1);
  while (b.n !== 0) b.bits(1, 1);
  const long = Buffer.concat([b.bytes(), Buffer.alloc(4 * 2 ** 20, 0xff), Buffer.from([0])]);
  const empty = emptyBlocks(2 ** 20);
  const block = Math.ceil(flateCount(empty.data, BIG).steps / empty.blocks);
  for (const hold of [false, true]) {
    // A code here takes its lookup and at most two bytes read.
    const one = flateCount(long, BIG, { hold, stepsLeft: most });
    assert.ok(one.steps > most && one.steps <= most + 3, `long block, held ${hold}: ${one.steps} steps`);
    assert.ok(one.read < long.length / 2, `long block, held ${hold}: read ${one.read}`);
    const many = flateCount(empty.data, BIG, { hold, stepsLeft: most });
    assert.ok(many.steps > most && many.steps <= most + block, `empty blocks, held ${hold}: ${many.steps} steps against a block of ${block}`);
    assert.ok(many.read < empty.data.length / 2, `empty blocks, held ${hold}: read ${many.read}`);
    // An empty stored block takes a byte read and one step more.
    const stored = COSTLY['empty stored blocks']();
    const few = flateCount(stored, BIG, { hold, stepsLeft: 2 ** 14 });
    assert.ok(few.steps > 2 ** 14 && few.steps <= 2 ** 14 + 2, `empty stored blocks, held ${hold}: ${few.steps} steps`);
    assert.ok(few.read < stored.length / 2, `empty stored blocks, held ${hold}: read ${few.read}`);
  }
});

test('R2: past the cap the port stops within the block it is in, so a file of under 4 KB that decodes to 3 MiB counts at most one block past 1 MiB', () => {
  const cap = 2 ** 20;
  for (const shape of ['empty stored', 'far distance']) {
    const data = lenient(Buffer.alloc(3 * 2 ** 20, 0x20), shape);
    assert.ok(data.length < 4096);
    for (const hold of [false, true]) {
      const got = flateCount(data, cap, { hold });
      assert.ok(got.length > cap && got.length <= cap + 258, `${shape}: ${got.length}`);
      assert.ok(got.read < data.length, `${shape}: read ${got.read} of ${data.length}`);
    }
  }
  // A stored block counts whole, its stated length at most past the cap.
  const stored = zlib.deflateSync(crypto.randomBytes(3 * 2 ** 20), { level: 0 });
  const got = flateCount(stored, cap);
  assert.ok(got.length > cap && got.length <= cap + 0xffff, String(got.length));
});

test('a stored block cut short counts its stated length, as pdf.js gives it, and data behind a header pdf.js reads nothing from counts nothing', async () => {
  const b = new Bits();
  b.bits(1, 3);
  b.align();
  b.out.push(0xff, 0xff, 0, 0, 0x41, 0x42);
  const cut = b.bytes();
  const [decoded] = await pdfjsDecodes([cut]);
  assert.equal(decoded.length, 0xffff);
  assert.equal(flateCount(cut, BIG).length, 0xffff);
  // A body that decodes to 3 bytes behind a good header, and behind each header
  // pdf.js refuses: one byte, another method, a bad check, a preset dictionary.
  const body = zlib.deflateRawSync(Buffer.from('abc'));
  // Method 9 with a good check (0x7918 is 31,000), and a preset dictionary with
  // one, so that each check alone refuses its header.
  const heads = [[0x78, 0x9c], [0x78], [0x79, 0x18], [0x78, 0x9d], [0x78, 0xbb]];
  const datas = heads.map((head) => Buffer.concat([Buffer.from(head), head.length === 1 ? Buffer.alloc(0) : body]));
  const given = await pdfjsDecodes(datas);
  assert.equal(given[0].length, 3);
  assert.equal(flateCount(datas[0], BIG).length, 3);
  for (let i = 1; i < heads.length; i++) {
    assert.ok(given[i] === null || given[i].length === 0, String(heads[i]));
    assert.equal(flateCount(datas[i], BIG).length, 0, String(heads[i]));
  }
});

// A fixed block's code for a literal, or for a length symbol, as deflate gives it.
const fixedLiteral = (b, v) => (v < 144 ? b.code(0x30 + v, 8) : b.code(0x190 + v - 144, 9));
const fixedLength = (b, symbol) => (symbol < 280 ? b.code(symbol - 256, 7) : b.code(0xc0 + symbol - 280, 8));

test('F3 of review-34: distance codes 30 and 31, which a fixed block has no code for and a dynamic block copies from distance 0 in pdf.js, count what pdf.js decodes', async () => {
  // A first fixed block of 2,065 bytes, a literal and 8 matches of 258 at
  // distance 1, then a last fixed block of a literal, a match of 3 at distance
  // code d and 8 more matches, or of the literal and its end alone.
  const fixed = (d) => {
    const b = new Bits();
    b.bits(0, 1);
    b.bits(1, 2);
    fixedLiteral(b, 97);
    for (let i = 0; i < 8; i++) {
      fixedLength(b, 285);
      b.code(0, 5);
    }
    fixedLength(b, 256);
    b.bits(1, 1);
    b.bits(1, 2);
    fixedLiteral(b, 98);
    if (d !== null) {
      fixedLength(b, 257);
      b.code(d, 5);
      for (let i = 0; i < 8; i++) {
        fixedLength(b, 285);
        b.code(0, 5);
      }
    }
    fixedLength(b, 256);
    return b.bytes();
  };
  // One dynamic block with 32 distance codes of 5 bits: a literal and 8
  // matches of 258 at distance 1, a match of 3 at distance code d, and 8 more.
  const dynamic = (d) => {
    const b = new Bits();
    const lit = new Array(286).fill(0);
    lit[97] = lit[256] = lit[257] = lit[285] = 2;
    dynamicHeader(b, lit, new Array(32).fill(5), 1);
    const codes = codesOf(lit);
    const match = (symbol, distance) => {
      b.code(codes[symbol], 2);
      b.code(distance, 5);
    };
    b.code(codes[97], 2);
    for (let i = 0; i < 8; i++) match(285, 0);
    match(257, d);
    for (let i = 0; i < 8; i++) match(285, 0);
    b.code(codes[256], 2);
    return b.bytes();
  };
  const datas = [fixed(30), fixed(31), fixed(null), dynamic(30), dynamic(31)];
  const decoded = await pdfjsDecodes(datas);
  // pdf.js stops at the code it has no entry for, and the port counts what came
  // before it, which is what pdf.js decodes of the stream ended there.
  assert.equal(decoded[2].length, 2066);
  for (const i of [0, 1]) {
    assert.equal(decoded[i], null, `fixed ${30 + i}`);
    assert.equal(flateCount(datas[i], BIG).length, decoded[2].length, `fixed ${30 + i}`);
  }
  // In a dynamic block, pdf.js copies from distance 0 and reads on.
  for (const i of [3, 4]) {
    assert.equal(decoded[i].length, 1 + 16 * 258 + 3, `dynamic ${27 + i}`);
    assert.equal(flateCount(datas[i], BIG).length, decoded[i].length, `dynamic ${27 + i}`);
  }
});
