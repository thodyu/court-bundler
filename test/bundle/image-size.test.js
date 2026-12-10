'use strict';

// The decode cap on an image source (build issue 35). A PNG is decoded by pdf-lib when it is
// added, so a small PNG that holds a 10,000 by 10,000 raster took far more memory
// than its file. The builder now reads the header of a PNG or a JPEG first, with no
// decode, and refuses a source whose decode would pass MAX_DECODED, or whose header
// it cannot read, before pdf-lib or a viewer sees it. A PNG's image data is then
// inflated by node's zlib and deflated again, and pdf-lib is given a PNG built from
// the source's IHDR, last PLTE, last tRNS and that image data. No test here decodes
// a large raster: a test of a header at the cap or past it stands in for the
// decoder or spies on it, pdf-lib decodes only small images, and the PNG figures are
// held against what it allocates on images of 211 by 137 pixels and 13 by 9, one
// for each colour type, depth and interlace.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Transform } = require('node:stream');
const { PDFDocument } = require('pdf-lib');
const { MAX_DECODED } = require('../../engine/check/decode-cap');
const { pngSize, jpegSize } = require('../../engine/bundle/image-size');
const { loadSource, readSource } = require('../../engine/bundle/documents');
const { encodePng } = require('../../fixtures/lib/png');
const { photoPng } = require('../../fixtures/lib/content');
const { Rng } = require('../../fixtures/lib/rng');
const h = require('./helpers');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SAMPLES = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

// The 13 bytes of an IHDR. Fields not given are those of a valid 8-bit RGB image.
function ihdrOf({ width = 1, height = 1, depth = 8, colourType = 2, compression = 0, filter = 0, interlace = 0 }) {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(width, 0);
  b.writeUInt32BE(height, 4);
  b.set([depth, colourType, compression, filter, interlace], 8);
  return b;
}

// The signature and an IHDR chunk and nothing after: all a header read needs.
const headerOf = (spec) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec))]);

// The seven passes of an interlaced image: first column and row, then the steps.
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

// The filtered scanlines of an image of zeros, a filter byte of 0 ahead of each row.
function scanlines({ width, height, depth, colourType, interlace = 0 }) {
  const bpp = SAMPLES[colourType] * depth;
  const rows = (w, high) => (w <= 0 || high <= 0 ? 0 : high * (1 + Math.ceil((w * bpp) / 8)));
  if (!interlace) return Buffer.alloc(rows(width, height));
  let total = 0;
  for (const [x0, y0, dx, dy] of ADAM7) total += rows(Math.ceil((width - x0) / dx), Math.ceil((height - y0) / dy));
  return Buffer.alloc(total);
}

// A whole PNG of zeros, in any colour type, depth and size, that pdf-lib can decode.
function pngOf(spec) {
  const parts = [SIGNATURE, chunk('IHDR', ihdrOf(spec))];
  if (spec.colourType === 3) parts.push(chunk('PLTE', Buffer.alloc(3 * 2 ** spec.depth)));
  parts.push(chunk('IDAT', zlib.deflateSync(scanlines(spec))), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

// A 10,000 by 10,000 PNG of 8-bit RGB zeros, deflated in pieces so building it
// holds only the deflate's output. About 300 MB when decoded.
let bigPng;
async function tenThousandSquarePng() {
  if (bigPng) return bigPng;
  const spec = { width: 10000, height: 10000, depth: 8, colourType: 2 };
  const deflate = zlib.createDeflate({ level: 9 });
  const parts = [];
  deflate.on('data', (d) => parts.push(d));
  const done = new Promise((resolve) => deflate.on('end', resolve));
  const block = Buffer.alloc(1 << 20);
  for (let left = spec.height * (1 + spec.width * 3); left > 0; left -= block.length) {
    if (!deflate.write(block.subarray(0, Math.min(left, block.length)))) await new Promise((resolve) => deflate.once('drain', resolve));
  }
  deflate.end();
  await done;
  bigPng = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', Buffer.concat(parts)), chunk('IEND', Buffer.alloc(0))]);
  return bigPng;
}

const segment = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), Buffer.from(body)]);

// A frame header: precision, height, width, then each component's id, sampling and table.
function frame(width, height, { marker = 0xc0, precision = 8, components = 1 } = {}) {
  const parts = Array.from({ length: components }, (_, i) => [i + 1, 0x11, 0]).flat();
  return segment(marker, [precision, height >> 8, height & 255, width >> 8, width & 255, components, ...parts]);
}

// A baseline JPEG of one grey that a decoder can read: one Huffman code of one bit
// for each table, so every 8 by 8 block is coded as two zero bits. before: segments
// ahead of the frame header.
function jpegOf(width, height, { before = [], frameHeader = frame(width, height) } = {}) {
  const oneCode = (tableClass) => [tableClass, 1, ...Array(15).fill(0), 0];
  const bits = Math.ceil(width / 8) * Math.ceil(height / 8) * 2;
  const scan = Buffer.alloc(Math.ceil(bits / 8));
  if (bits % 8) scan[scan.length - 1] = 0xff >> bits % 8;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...before,
    segment(0xdb, [0, ...Array(64).fill(1)]),
    frameHeader,
    segment(0xc4, [...oneCode(0x00), ...oneCode(0x10)]),
    segment(0xda, [1, 1, 0x00, 0, 63, 0]),
    scan,
    Buffer.from([0xff, 0xd9]),
  ]);
}

// Spies on both embedders, which still run, so a test can say they were never reached.
function spyOnEmbeds(t) {
  const png = t.mock.method(PDFDocument.prototype, 'embedPng');
  const jpg = t.mock.method(PDFDocument.prototype, 'embedJpg');
  return { calls: () => png.mock.callCount() + jpg.mock.callCount() };
}

// Stands in for the PNG decoder, which would hold the whole decode for a header at the cap. It
// gives the size the header says, as pdf-lib does for a file with one IHDR.
function standInForDecoder(t) {
  return t.mock.method(PDFDocument.prototype, 'embedPng', async (bytes) => {
    const { width, height } = pngSize(bytes);
    return { width, height };
  });
}

// A file holding bytes, in a new temporary folder.
function fileOf(t, name, bytes) {
  const file = path.join(h.tempDir(t), name);
  fs.writeFileSync(file, bytes);
  return file;
}

const refusal = (code, message, file) => (e) => {
  assert.equal(e.name, 'Refusal');
  assert.equal(e.code, code);
  assert.equal(e.message, message);
  assert.equal(e.file, file);
  return true;
};

// The words of a too-large refusal: the file, its size in pixels, the bytes its
// decode holds and the cap, and what to do.
const tooLarge = (name, [w, high], held) => `${name} is ${w} by ${high} pixels and its decode holds ${held} bytes, more than the 268,435,456 Court Bundler reads. Scan or export it at a lower resolution, or as a PDF.`;

// What the header reads give for sizes at the cap. A grey PNG of 8 bits makes 9
// bytes a pixel and one for each row, so these are the sizes whose decode is one
// byte under the cap, on it and one byte past it.
const AT_CAP = {
  under: { width: 5368709, height: 5, depth: 16, colourType: 0 },
  on: { width: 1864135, height: 16, depth: 8, colourType: 0 },
  past: { width: 1754480, height: 17, depth: 8, colourType: 0 },
};

test('the cap is 256 MiB, and the header read gives a decode one byte under it, on it and one byte past it', () => {
  assert.equal(MAX_DECODED, 268435456);
  assert.equal(pngSize(headerOf(AT_CAP.under)).decoded, MAX_DECODED - 1);
  assert.equal(pngSize(headerOf(AT_CAP.on)).decoded, MAX_DECODED);
  assert.equal(pngSize(headerOf(AT_CAP.past)).decoded, MAX_DECODED + 1);
});

test('a PNG source of under 400 KB that decodes to a 300 MB raster is refused as too-large, and pdf-lib is never called', async (t) => {
  const bytes = await tenThousandSquarePng();
  assert.ok(bytes.length < 400 * 1024, `the file is ${bytes.length} bytes`);
  const embeds = spyOnEmbeds(t);
  const file = path.join(h.tempDir(t), 'scan.png');
  await assert.rejects(loadSource(bytes, file), refusal('too-large', tooLarge('scan.png', ['10,000', '10,000'], '1,100,010,000'), file));
  assert.equal(embeds.calls(), 0);
});

test('a PNG whose decode is on the cap is read, one byte past it is refused', async (t) => {
  const embed = standInForDecoder(t);
  for (const spec of [AT_CAP.under, AT_CAP.on]) {
    const file = path.join(h.tempDir(t), 'edge.png');
    // The rows of zeros inflate to 54 MB and 30 MB, which the read inflates to count.
    const loaded = await loadSource(pngOf(spec), file);
    assert.equal(loaded.kind, 'png');
  }
  assert.equal(embed.mock.callCount(), 2);
  const file = path.join(h.tempDir(t), 'edge.png');
  await assert.rejects(loadSource(headerOf(AT_CAP.past), file), refusal('too-large', tooLarge('edge.png', ['1,754,480', '17'], '268,435,457'), file));
  assert.equal(embed.mock.callCount(), 2);
});

test('pngSize gives the bytes pdf-lib allocates, for each colour type at each depth it allows, interlaced or not', async (t) => {
  // The decoder's typed arrays, counted as they are made, less the two copies it
  // takes of the file. Interlaced rows and every colour type are covered.
  let counted = 0;
  const wrapped = ['Uint8Array', 'Uint16Array', 'Uint32Array'].map((name) => {
    const Real = globalThis[name];
    globalThis[name] = new Proxy(Real, {
      construct(target, args, newTarget) {
        const [first] = args;
        if (typeof first === 'number') counted += first * Real.BYTES_PER_ELEMENT;
        else if (ArrayBuffer.isView(first) || Array.isArray(first)) counted += first.length * Real.BYTES_PER_ELEMENT;
        return Reflect.construct(target, args, newTarget);
      },
    });
    return [name, Real];
  });
  const restore = () => wrapped.forEach(([name, Real]) => (globalThis[name] = Real));
  t.after(restore);
  const rows = [];
  for (const [colourType, depths] of Object.entries(DEPTHS)) {
    for (const depth of depths) {
      for (const interlace of [0, 1]) {
        for (const [width, height] of [[211, 137], [13, 9]]) {
          const spec = { width, height, depth, colourType: Number(colourType), interlace };
          const bytes = pngOf(spec);
          const doc = await PDFDocument.create({ updateMetadata: false });
          counted = 0;
          await doc.embedPng(bytes);
          rows.push({ spec, held: counted - 2 * bytes.length, given: pngSize(bytes).decoded });
        }
      }
    }
  }
  restore();
  // Fifteen colour type and depth pairs, each interlaced or not, at two sizes.
  assert.equal(rows.length, 15 * 2 * 2);
  for (const { spec, held, given } of rows) assert.equal(given, held, JSON.stringify(spec));
});

test('pngSize gives the bytes the image data inflates to, for each colour type at each depth, interlaced or not, with passes of no pixels', () => {
  for (const [colourType, depths] of Object.entries(DEPTHS)) {
    for (const depth of depths) {
      for (const interlace of [0, 1]) {
        for (const [width, height] of [[1, 1], [2, 3], [5, 5], [9, 1], [1, 9], [13, 9], [211, 137]]) {
          const spec = { width, height, depth, colourType: Number(colourType), interlace };
          assert.equal(pngSize(headerOf(spec)).rows, scanlines(spec).length, JSON.stringify(spec));
        }
      }
    }
  }
  // An interlaced RGB image of one pixel has one pass of one row, a filter byte and
  // the pixel. One of 2 by 2 has three: a row of one pixel, another, and one of two.
  assert.equal(pngSize(headerOf({ width: 1, height: 1, interlace: 1 })).rows, 4);
  assert.equal(pngSize(headerOf({ width: 2, height: 2, interlace: 1 })).rows, 4 + 4 + 7);
});

test('a PNG header that cannot be read is refused as unreadable, before any decode', async (t) => {
  const embeds = spyOnEmbeds(t);
  const good = headerOf({});
  const cases = {
    'no IHDR first': Buffer.concat([SIGNATURE, chunk('tEXt', Buffer.from('a\0b')), chunk('IHDR', ihdrOf({}))]),
    'a first chunk of 13 bytes that is not an IHDR': Buffer.concat([SIGNATURE, chunk('tEXt', ihdrOf({})), chunk('IHDR', ihdrOf({}))]),
    'an IHDR named in lower case': Buffer.concat([SIGNATURE, chunk('iHDR', ihdrOf({}))]),
    'the signature and nothing after': SIGNATURE,
    'an IHDR of 12 bytes': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf({}).subarray(0, 12))]),
    'an IHDR of 14 bytes': Buffer.concat([SIGNATURE, chunk('IHDR', Buffer.concat([ihdrOf({}), Buffer.alloc(1)]))]),
    'a width of 0': headerOf({ width: 0 }),
    'a height of 0': headerOf({ height: 0 }),
    'a width past 2^31 less 1': headerOf({ width: 2 ** 31 }),
    'a height past 2^31 less 1': headerOf({ height: 2 ** 31 }),
    'a bit depth of 3': headerOf({ depth: 3 }),
    'a bit depth of 0': headerOf({ depth: 0 }),
    'a colour type of 1': headerOf({ colourType: 1 }),
    'a colour type of 5': headerOf({ colourType: 5 }),
    'a bit depth the colour type does not allow': headerOf({ colourType: 3, depth: 16 }),
    'a compression method of 1': headerOf({ compression: 1 }),
    'a filter method of 1': headerOf({ filter: 1 }),
    'an interlace method of 2': headerOf({ interlace: 2 }),
    'a product past the safe integers': headerOf({ width: 2 ** 30, height: 2 ** 30 }),
    'an IHDR cut short': good.subarray(0, 24),
    'an IHDR cut at its length': good.subarray(0, 12),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'odd.png');
    assert.equal(pngSize(bytes), null, what);
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'odd.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embeds.calls(), 0);
});

// An animated PNG: pdf-lib decodes every frame onto the canvas before it refuses the
// file, about 16 MiB a frame on a 2,000 by 2,000 canvas, so the header's figure is no
// bound on what it holds.
const u32 = (...values) => Buffer.concat(values.map((v) => Buffer.from([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255])));
const frameControl = (sequence) => {
  const b = Buffer.alloc(26);
  b.writeUInt32BE(sequence, 0);
  b.writeUInt32BE(1, 4);
  b.writeUInt32BE(1, 8);
  b.writeUInt16BE(1, 20);
  b.writeUInt16BE(1, 22);
  return chunk('fcTL', b);
};
const pixel = zlib.deflateSync(Buffer.from([0, 1, 2, 3]));
function animatedPng(frames, { controlAfterData = false } = {}) {
  const parts = [SIGNATURE, chunk('IHDR', ihdrOf({ width: 2000, height: 2000 }))];
  if (!controlAfterData) parts.push(chunk('acTL', u32(frames, 0)));
  parts.push(frameControl(0), chunk('IDAT', pixel));
  for (let k = 1; k < frames; k++) parts.push(frameControl(2 * k - 1), chunk('fdAT', Buffer.concat([u32(2 * k), pixel])));
  if (controlAfterData) parts.push(chunk('acTL', u32(frames, 0)));
  return Buffer.concat([...parts, chunk('IEND', Buffer.alloc(0))]);
}

const ANIMATED = 'moving.png is an animated PNG, which Court Bundler cannot read. Save it as a still PNG, a JPG or a PDF.';

test('an animated PNG is refused as unreadable in its own words before any decode, however small its header says it is, and a PNG with other chunks is read', async (t) => {
  const embeds = spyOnEmbeds(t);
  const cases = {
    'forty frames': animatedPng(40),
    'one frame': animatedPng(1),
    'its animation control after the image data': animatedPng(3, { controlAfterData: true }),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'moving.png');
    assert.ok(bytes.length < 4000, what);
    assert.equal(pngSize(bytes).animated, true, what);
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', ANIMATED, file), what);
  }
  // An animated PNG whose IHDR cannot be read has the words of any unreadable header.
  const file = path.join(h.tempDir(t), 'moving.png');
  const broken = Buffer.concat([headerOf({ width: 0 }), chunk('acTL', u32(2, 0))]);
  assert.equal(pngSize(broken), null);
  await assert.rejects(loadSource(broken, file), refusal('unreadable', 'moving.png cannot be read as a PNG image', file));
  assert.equal(embeds.calls(), 0);
  // Chunks of other kinds, ahead of the image data and after it, are walked past.
  const plain = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf({ width: 4, height: 4 })), chunk('pHYs', Buffer.alloc(9)), chunk('tEXt', Buffer.from('a\0b')), chunk('IDAT', zlib.deflateSync(scanlines({ width: 4, height: 4, depth: 8, colourType: 2 }))), chunk('tEXt', Buffer.from('c\0d')), chunk('IEND', Buffer.alloc(0))]);
  assert.deepEqual([pngSize(plain).width, pngSize(plain).animated], [4, false]);
  assert.equal((await loadSource(plain, path.join(h.tempDir(t), 'still.png'))).image.width, 4);
});

// pdf-lib's decoder runs on every IHDR chunk it meets and keeps the last, with no
// check of its place, so a second IHDR sets the size it decodes at. The header
// read sees the first only. A 2,000 by 2,000 raster stands for the 10,000 square
// PNG here, since it is the same path and holds far less.
const FIRST = { width: 1, height: 1 };
const SECOND = { width: 2000, height: 2000, depth: 8, colourType: 2 };
const pixelOf = (spec) => chunk('IDAT', zlib.deflateSync(scanlines({ depth: 8, colourType: 2, ...spec })));
const end = chunk('IEND', Buffer.alloc(0));

test('a PNG that holds a second IHDR before IEND is refused as unreadable before any decode, wherever the chunk lies', async (t) => {
  const embeds = spyOnEmbeds(t);
  const cases = {
    'a second IHDR of 2,000 by 2,000 ahead of the image data': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), chunk('IHDR', ihdrOf(SECOND)), pixelOf(SECOND), end]),
    'a second IHDR after the image data': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), pixelOf(FIRST), chunk('IHDR', ihdrOf(SECOND)), end]),
    'a second IHDR after other chunks': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), chunk('pHYs', Buffer.alloc(9)), pixelOf(FIRST), chunk('tEXt', Buffer.from('a\0b')), chunk('IHDR', ihdrOf(SECOND)), end]),
    'a second IHDR after an animation control chunk': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), chunk('acTL', u32(2, 0)), chunk('IHDR', ihdrOf(SECOND)), end]),
    'a second IHDR of the same size': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), chunk('IHDR', ihdrOf(FIRST)), pixelOf(FIRST), end]),
    'a second IHDR of 10,000 by 10,000, with no image data': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), chunk('IHDR', ihdrOf({ width: 10000, height: 10000 })), end]),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'twice.png');
    assert.equal(pngSize(bytes), null, what);
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'twice.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embeds.calls(), 0);
});

test('a PNG with one IHDR and chunks that only start or end like it, or an IHDR after IEND, is read', async (t) => {
  const spec = { width: 4, height: 4, depth: 8, colourType: 2 };
  const pixels = pixelOf(spec);
  const cases = {
    'a chunk named IHDx': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IHDx', ihdrOf(FIRST)), pixels, end]),
    'a chunk named xHDR': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('xHDR', ihdrOf(FIRST)), pixels, end]),
    'a chunk named iHDR': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('iHDR', ihdrOf(FIRST)), pixels, end]),
    'an IHDR after IEND, where pdf-lib stops': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), pixels, end, chunk('IHDR', ihdrOf(SECOND))]),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    assert.deepEqual([pngSize(bytes).width, pngSize(bytes).height, pngSize(bytes).animated], [4, 4, false], what);
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'once.png'));
    assert.deepEqual([loaded.image.width, loaded.image.height], [4, 4], what);
  }
});

// Two chunk handlers of pdf-lib's decoder cost more than the file says. A PLTE or
// tRNS chunk of colour type 3 that declares 30,000,000 bytes makes an array
// element for each, and an IDAT or fdAT chunk
// loops for each declared byte, up to 4.29 billion times. A tEXt chunk with no NUL
// byte from its data to the end of the file loops for ever, from 49 bytes, and an
// iTXt chunk does the same on its second or third search. So the test of the
// refusals stubs the decoder and counts its calls, and runs it on no such file.
const rawChunk = (type, data, length = data.length, crc = 'ZZZZ') => Buffer.concat([u32(length), Buffer.from(type, 'latin1'), Buffer.from(data), Buffer.from(crc, 'latin1')]);
const palette = ihdrOf({ colourType: 3, depth: 8 });

test('a PNG with a chunk that runs past the end of the file, or a text chunk with no NUL byte in its data, is refused as unreadable before any decode', async (t) => {
  // The stub gives the size the IHDR says, so a file it accepts is not refused for a size that differs.
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng', async (bytes) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }));
  const whole = pngOf({ width: 8, height: 8, depth: 8, colourType: 2 });
  const cases = {
    'a PLTE of 30,000,000 bytes in 45 bytes': Buffer.concat([SIGNATURE, chunk('IHDR', palette), rawChunk('PLTE', '', 30000000)]),
    'a tRNS of colour type 3 past the end': Buffer.concat([SIGNATURE, chunk('IHDR', palette), rawChunk('tRNS', 'ab', 30000000)]),
    'an IDAT past the end': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('IDAT', 'ab', 4000000000)]),
    'an fdAT past the end, after an acTL': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), chunk('acTL', u32(2, 0)), rawChunk('fdAT', 'abcd', 4000000000)]),
    'a chunk that lacks only its CRC': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), pixelOf(FIRST).subarray(0, -1)]),
    'a PNG cut short in its image data, with no IEND': whole.subarray(0, whole.length - 20),
    'a tEXt of 4 bytes with no NUL byte, in 49 bytes': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('tEXt', 'abcd')]),
    'a tEXt with no NUL byte in its data and one in the next chunk': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), chunk('tEXt', Buffer.from('abcd')), end]),
    'an iTXt of 4 bytes with no NUL byte': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('iTXt', 'abcd')]),
    'an iTXt with its first NUL byte and no second': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('iTXt', 'a\0bcde')]),
    'an iTXt with two NUL bytes and no third': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('iTXt', 'a\0xx\0yz')]),
    'an iTXt whose flag and method bytes are the only NUL bytes after the first': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('iTXt', 'a\0\0\0bc')]),
    'an iTXt with the last NUL byte at the start of its CRC': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('iTXt', 'a\0xx\0yz', 7, '\0ZZZ')]),
    'a tEXt with no NUL byte in its data and one at the start of its CRC': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('tEXt', 'abcd', 4, '\0ZZZ')]),
    'an empty tEXt': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(FIRST)), rawChunk('tEXt', '')]),
  };
  assert.equal(cases['a PLTE of 30,000,000 bytes in 45 bytes'].length, 45);
  assert.equal(cases['a tEXt of 4 bytes with no NUL byte, in 49 bytes'].length, 49);
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'costly.png');
    assert.equal(pngSize(bytes), null, what);
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'costly.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embed.mock.callCount(), 0);
});

test('a PNG with text chunks that hold their NUL bytes is read, with its IEND, with an IEND that lacks its CRC and with no IEND', async (t) => {
  const spec = { width: 4, height: 4, depth: 8, colourType: 2 };
  const pixels = pixelOf(spec);
  const itxt = (keyword, language, translated, text) => chunk('iTXt', Buffer.concat([Buffer.from(keyword), Buffer.from([0, 0, 0]), Buffer.from(language), Buffer.from([0]), Buffer.from(translated), Buffer.from([0]), Buffer.from(text)]));
  const whole = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('tEXt', Buffer.from('Title\0A site plan')), itxt('Comment', 'en', 'Kommentar', 'Text'), pixels, end]);
  const cases = {
    'a tEXt and an iTXt with their NUL bytes': whole,
    'an iTXt with an empty language, translated keyword and text': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), itxt('k', '', '', ''), pixels, end]),
    'a tEXt of a keyword and nothing after its NUL byte': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('tEXt', Buffer.from('k\0')), pixels, end]),
    'the image data as the last chunk, with no IEND': whole.subarray(0, whole.length - 12),
    'an IEND with no CRC': whole.subarray(0, whole.length - 4),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    assert.equal(pngSize(bytes).width, 4, what);
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'plain.png'));
    assert.deepEqual([loaded.image.width, loaded.image.height], [4, 4], what);
  }
});

// pdf-lib's decoder inflates the image data with an inflate of its own, which never
// ends on a stream cut short: a 65 byte file holding the first 8 bytes of the stream
// hangs it for good. So each file below goes to a stand-in for the decoder that
// throws, and the test asserts it was never called.
const unreached = (t) => t.mock.method(PDFDocument.prototype, 'embedPng', async () => {
  throw new Error('embedPng was reached');
});

test('a PNG whose image data is not one whole zlib stream is refused as unreadable, and pdf-lib is never called', async (t) => {
  const embed = unreached(t);
  const spec = { width: 32, height: 32, depth: 8, colourType: 2 };
  // Rows of one grey each, a filter byte of 0 ahead of each.
  const rows = Buffer.concat(Array.from({ length: 32 }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.alloc(96, y)])));
  const stream = zlib.deflateSync(rows);
  const withData = (...data) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...data.map((d) => chunk('IDAT', d)), end]);
  const wrongCheck = Buffer.from(stream);
  wrongCheck[wrongCheck.length - 1] ^= 1;
  const cases = {
    'the first 8 bytes of the stream, in 65 bytes': withData(stream.subarray(0, 8)),
    'half the stream': withData(stream.subarray(0, stream.length >> 1)),
    'the stream less its last 12 bytes': withData(stream.subarray(0, -12)),
    'the stream less its check value': withData(stream.subarray(0, -4)),
    'the stream with a wrong check value': withData(wrongCheck),
    'the stream cut short across two IDAT chunks': withData(stream.subarray(0, 20), stream.subarray(20, -12)),
    'an empty IDAT': withData(Buffer.alloc(0)),
    'no IDAT': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), end]),
    '100 bytes of zeros': withData(Buffer.alloc(100)),
    '100 bytes of 0xFF': withData(Buffer.alloc(100, 0xff)),
  };
  assert.equal(cases['the first 8 bytes of the stream, in 65 bytes'].length, 65);
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'cut.png');
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'cut.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embed.mock.callCount(), 0);
  // The same rows as one whole stream, in one IDAT or split across two, are read.
  embed.mock.restore();
  for (const bytes of [withData(stream), withData(stream.subarray(0, 20), stream.subarray(20))]) {
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'whole.png'));
    assert.deepEqual([loaded.image.width, loaded.image.height], [32, 32]);
  }
});

test('the inflate of a PNG\'s image data stops at the bytes its header gives the rows, so ten million bytes for one pixel are never held', async (t) => {
  const createInflate = zlib.createInflate;
  let inflated = 0;
  const inflate = t.mock.method(zlib, 'createInflate', (...args) => {
    const stream = createInflate(...args);
    stream.on('data', (piece) => (inflated += piece.length));
    return stream;
  });
  const file = path.join(h.tempDir(t), 'bomb.png');
  const bomb = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf({ width: 1, height: 1 })), chunk('IDAT', zlib.deflateSync(Buffer.alloc(10 ** 7))), end]);
  await assert.rejects(loadSource(bomb, file), refusal('unreadable', 'bomb.png cannot be read as a PNG image', file));
  assert.equal(inflate.mock.callCount(), 1);
  // The rows of a pixel are 4 bytes. The inflate makes its output in pieces of 256 KiB,
  // so it has made one piece when the count passes the rows.
  assert.ok(inflated < 10 ** 6, `the inflate made ${inflated} bytes`);
});

test('a PNG whose image data inflates to fewer or more bytes than its header gives the rows is refused as unreadable, and pdf-lib is never called', async (t) => {
  const embed = unreached(t);
  const plain = { width: 8, height: 8, depth: 8, colourType: 2 };
  const interlaced = { width: 13, height: 9, depth: 4, colourType: 0, interlace: 1 };
  const flat = scanlines({ ...interlaced, interlace: 0 });
  assert.notEqual(flat.length, scanlines(interlaced).length);
  const withRows = (spec, rows) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', zlib.deflateSync(rows)), end]);
  const cases = {
    'one byte fewer': withRows(plain, scanlines(plain).subarray(0, -1)),
    'one row fewer': withRows(plain, scanlines({ ...plain, height: 7 })),
    'one byte more': withRows(plain, Buffer.concat([scanlines(plain), Buffer.alloc(1)])),
    'one row more': withRows(plain, scanlines({ ...plain, height: 9 })),
    'ten million bytes for an image of one pixel': withRows({ width: 1, height: 1 }, Buffer.alloc(10 ** 7)),
    'an interlaced image with one byte fewer': withRows(interlaced, scanlines(interlaced).subarray(0, -1)),
    'an interlaced image with one byte more': withRows(interlaced, Buffer.concat([scanlines(interlaced), Buffer.alloc(1)])),
    'an interlaced image with the rows of the image not interlaced': withRows(interlaced, flat),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'odd rows.png');
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'odd rows.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embed.mock.callCount(), 0);
});

test('a PNG of each colour type at each depth, interlaced or not, whose image data inflates to its rows, is read', async (t) => {
  for (const [colourType, depths] of Object.entries(DEPTHS)) {
    for (const depth of depths) {
      for (const interlace of [0, 1]) {
        const spec = { width: 13, height: 9, depth, colourType: Number(colourType), interlace };
        const loaded = await loadSource(pngOf(spec), path.join(h.tempDir(t), 'each.png'));
        assert.deepEqual([loaded.image.width, loaded.image.height], [13, 9], JSON.stringify(spec));
      }
    }
  }
});

// pdf-lib's decoder reads chunks the image does not need, and some cost more than
// the file says: each hIST chunk loops once for each colour of the palette, whatever
// its own length, so the cost grows with the square of the file. So pdf-lib is given
// a PNG built from the source's IHDR, PLTE, tRNS and IDAT chunks and an IEND.
function chunksOf(bytes) {
  const found = [];
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    found.push({ type, data, crc: bytes.readUInt32BE(at + 8 + length) });
    at += 12 + length;
  }
  return found;
}
const typesOf = (bytes) => chunksOf(bytes).map((c) => c.type);
const sha256Of = (bytes) => require('node:crypto').createHash('sha256').update(bytes).digest('hex');

// Rows of noise from a fixed seed, each pass's rows for an interlaced image, with a
// filter byte of 0 to 4 ahead of each row, so that every palette and transparency
// entry is used.
function noisyRows({ width, height, depth, colourType, interlace = 0 }) {
  let seed = 35;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24;
  const bits = SAMPLES[colourType] * depth;
  const passes = interlace ? ADAM7.map(([x0, y0, dx, dy]) => [Math.ceil((width - x0) / dx), Math.ceil((height - y0) / dy)]) : [[width, height]];
  const rows = [];
  for (const [w, high] of passes) {
    for (let y = 0; w > 0 && y < high; y++) rows.push(Buffer.from([next() % 5, ...Array.from({ length: Math.ceil((w * bits) / 8) }, next)]));
  }
  return Buffer.concat(rows);
}

const ANCILLARY = {
  pHYs: Buffer.concat([u32(11811, 11811), Buffer.from([1])]),
  iCCP: Buffer.concat([Buffer.from('ICC profile\0\0'), zlib.deflateSync(Buffer.alloc(200, 7))]),
  gAMA: u32(45455),
  sRGB: Buffer.from([0]),
  tEXt: Buffer.from('Title\0Exhibit A'),
  zTXt: Buffer.concat([Buffer.from('Comment\0\0'), zlib.deflateSync(Buffer.from('a compressed comment'))]),
  iTXt: Buffer.from('Description\0\0\0en-GB\0Beschreibung\0the plan, as filed'),
};

test('a palette PNG with many hIST chunks is read, and pdf-lib is given a PNG with none, here and when the bundle is built', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng');
  const spec = { width: 4, height: 4, depth: 8, colourType: 3 };
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('PLTE', Buffer.alloc(768, 1)), ...Array.from({ length: 1000 }, () => chunk('hIST', Buffer.alloc(512))), pixelOf(spec), end]);
  const file = fileOf(t, 'histogram.png', bytes);
  const loaded = await readSource(file);
  assert.deepEqual([loaded.image.width, loaded.image.height], [4, 4]);
  assert.deepEqual(typesOf(Buffer.from(embed.mock.calls[0].arguments[0])), ['IHDR', 'PLTE', 'IDAT', 'IEND']);
  assert.deepEqual(typesOf(loaded.image.bytes), ['IHDR', 'PLTE', 'IDAT', 'IEND']);
  // The build reads the source again and plan.js embeds the PNG it was given.
  const matter = h.newMatter(t);
  const [plain] = await h.onePagers(h.tempDir(t), 1);
  await h.build(matter, h.plainInputs([plain, file]));
  assert.ok(embed.mock.callCount() >= 3, `embedPng ran ${embed.mock.callCount()} times`);
  for (const call of embed.mock.calls) assert.ok(!typesOf(Buffer.from(call.arguments[0])).includes('hIST'));
});

test('a PNG with a pHYs, iCCP, gAMA, sRGB, tEXt, zTXt or iTXt chunk, or all of them, is read, and pdf-lib is given only its IHDR, PLTE, tRNS, IDAT and IEND', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng');
  const palette = { width: 64, height: 40, depth: 4, colourType: 3 };
  // Not interlaced, since the PNG pdf-lib is given for an interlaced image holds other
  // header and image data than the source's, which its own tests below check.
  const rgb = { width: 64, height: 40, depth: 8, colourType: 2 };
  const kept = {
    3: [chunk('PLTE', Buffer.alloc(48, 9)), chunk('tRNS', Buffer.from([0, 128, 255]))],
    2: [chunk('tRNS', Buffer.from([0, 1, 0, 2, 0, 3]))],
  };
  const types = { 3: ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'], 2: ['IHDR', 'tRNS', 'IDAT', 'IEND'] };
  for (const spec of [palette, rgb]) {
    const stream = zlib.deflateSync(noisyRows(spec));
    const image = [chunk('IDAT', stream.subarray(0, 9)), chunk('IDAT', stream.subarray(9))];
    const all = Object.entries(ANCILLARY).map(([type, data]) => chunk(type, data));
    const cases = Object.fromEntries(Object.entries(ANCILLARY).map(([type, data]) => [type, [[chunk(type, data)], []]]));
    cases['all of them, ahead of the image data and after it'] = [all, all];
    // pdf-lib stops at IEND, and so does the PNG it is given.
    cases['image data and the kept chunks again after IEND'] = [[], [], [chunk('IDAT', stream), ...kept[spec.colourType]]];
    for (const [what, [before, after, afterEnd = []]] of Object.entries(cases)) {
      const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...before, ...kept[spec.colourType], ...image, ...after, end, ...afterEnd]);
      const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'plan.png'));
      const given = Buffer.from(embed.mock.calls.at(-1).arguments[0]);
      const label = `${what}, colour type ${spec.colourType}`;
      assert.deepEqual(typesOf(given), types[spec.colourType], label);
      assert.ok(given.equals(loaded.image.bytes), label);
      assert.equal(loaded.sha256, sha256Of(bytes), label);
      // Each chunk kept holds the source's data under a CRC of its own, and the one
      // IDAT inflates to the rows of the source's image data.
      const walked = chunksOf(bytes);
      const source = walked.slice(0, walked.findIndex((c) => c.type === 'IEND') + 1).filter((c) => ['IHDR', 'PLTE', 'tRNS', 'IEND'].includes(c.type));
      const built = chunksOf(given);
      assert.deepEqual(built.filter((c) => c.type !== 'IDAT').map((c) => c.data.toString('hex')), source.map((c) => c.data.toString('hex')), label);
      assert.ok(zlib.inflateSync(built.find((c) => c.type === 'IDAT').data).equals(noisyRows(spec)), label);
      for (const c of built) assert.equal(c.crc, zlib.crc32(Buffer.concat([Buffer.from(c.type, 'latin1'), c.data])) >>> 0, label);
    }
  }
});

// The image objects of a saved PDF that holds one PNG drawn on a page.
async function savedImageOf(png) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([100, 100]).drawImage(await doc.embedPng(png), { x: 0, y: 0, width: 50, height: 50 });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

test('a palette PNG with tRNS, and an interlaced PNG of each colour type, are read, and the PDF pdf-lib writes from the PNG it is given is the one it writes from the plain PNG of the same pixels', async (t) => {
  const specs = [
    { width: 64, height: 40, depth: 8, colourType: 3, interlace: 0, transparency: [0, 64, 128, 192, 255] },
    { width: 64, height: 40, depth: 2, colourType: 3, interlace: 1, transparency: [0, 100] },
    { width: 64, height: 40, depth: 8, colourType: 0, interlace: 1, transparency: [0, 7] },
    { width: 64, height: 40, depth: 16, colourType: 2, interlace: 1, transparency: [0, 1, 0, 2, 0, 3] },
    { width: 64, height: 40, depth: 8, colourType: 4, interlace: 1 },
    { width: 64, height: 40, depth: 16, colourType: 6, interlace: 1 },
  ];
  for (const { transparency, interlace, ...image } of specs) {
    const label = JSON.stringify({ ...image, interlace, transparency });
    const plain = packedRows(image, noiseAt(image.depth));
    const trns = transparency ? [chunk('tRNS', Buffer.from(transparency))] : [];
    const everyChunk = Object.entries(ANCILLARY).map(([type, data]) => chunk(type, data));
    const source = pngOfPixels(image, plain, { interlace: Boolean(interlace), before: everyChunk, after: trns });
    // pdf-lib's decoder loses pixels of some interlaced images, so the source is not the
    // reference. The same pixels plain, with the same palette and transparency, are.
    const reference = pngOfPixels(image, plain, { after: trns });
    const loaded = await loadSource(source, path.join(h.tempDir(t), 'same.png'));
    assert.ok(!loaded.image.bytes.equals(source), label);
    assert.deepEqual([...new Set(typesOf(loaded.image.bytes))].filter((type) => !['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)), [], label);
    assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(reference)), label);
  }
});

// pdf-lib's own inflate builds the code tables of every dynamic block of a deflate
// stream, 32,768 entries for a literal and a distance code of 15 bits each, so a valid
// stream of 40,000 such blocks takes it far longer than node's zlib takes. So pdf-lib
// is given a stream node's zlib wrote.
function bitWriter() {
  const bytes = [];
  let current = 0;
  let used = 0;
  const put = (value, count) => {
    for (let i = 0; i < count; i++) {
      current |= ((value >>> i) & 1) << used;
      if (++used === 8) {
        bytes.push(current);
        current = 0;
        used = 0;
      }
    }
  };
  // A Huffman code goes most significant bit first.
  const code = (value, length) => {
    for (let i = length - 1; i >= 0; i--) put((value >>> i) & 1, 1);
  };
  return { put, code, done: () => Buffer.from(used ? [...bytes, current] : bytes) };
}

// The canonical Huffman codes of a list of code lengths.
function canonicalCodes(lengths) {
  const longest = Math.max(...lengths);
  const counts = new Array(longest + 1).fill(0);
  for (const length of lengths) if (length) counts[length]++;
  const next = new Array(longest + 2).fill(0);
  let first = 0;
  for (let length = 1; length <= longest; length++) {
    first = (first + counts[length - 1]) << 1;
    next[length] = first;
  }
  return lengths.map((length) => (length ? next[length]++ : 0));
}

function adler32(bytes) {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// A zlib stream of `blocks` dynamic blocks that hold nothing, then a last block that
// holds `raw` as zero literals. Each block declares a literal code and a distance
// code that reach 15 bits.
function manyDynamicBlocks(blocks, raw) {
  const literals = new Array(257).fill(0);
  for (let i = 0; i < 14; i++) literals[i] = i + 1;
  literals[14] = 15;
  literals[256] = 15;
  const literalCodes = canonicalCodes(literals);
  const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const lengthLengths = new Array(19).fill(0);
  for (const symbol of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18]) lengthLengths[symbol] = 4;
  const lengthCodes = canonicalCodes(lengthLengths);
  const writer = bitWriter();
  const block = (final, count) => {
    const symbol = (s) => writer.code(lengthCodes[s], 4);
    writer.put(final ? 1 : 0, 1);
    writer.put(2, 2);
    // 257 literal codes, 16 distance codes, 19 code length codes.
    writer.put(0, 5);
    writer.put(15, 5);
    writer.put(15, 4);
    for (const s of order) writer.put(lengthLengths[s], 3);
    for (let length = 1; length <= 15; length++) symbol(length);
    symbol(18);
    writer.put(127, 7);
    symbol(18);
    writer.put(92, 7);
    symbol(15);
    for (let length = 1; length <= 15; length++) symbol(length);
    symbol(15);
    for (let i = 0; i < count; i++) writer.code(literalCodes[0], literals[0]);
    writer.code(literalCodes[256], literals[256]);
  };
  for (let i = 0; i < blocks; i++) block(false, 0);
  block(true, raw.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(adler32(raw));
  return Buffer.concat([Buffer.from([0x78, 0x01]), writer.done(), checksum]);
}

// Runs embedPng as it is and records how long it took.
function timeEmbedPng(t) {
  const embedPng = PDFDocument.prototype.embedPng;
  const timing = { ms: undefined };
  t.mock.method(PDFDocument.prototype, 'embedPng', async function (...args) {
    const start = process.hrtime.bigint();
    try {
      return await embedPng.apply(this, args);
    } finally {
      timing.ms = Number(process.hrtime.bigint() - start) / 1e6;
    }
  });
  return timing;
}

test('a PNG whose image data is 40,000 dynamic blocks is read, and pdf-lib is given a stream of node\'s zlib and takes well under two seconds', async (t) => {
  const timing = timeEmbedPng(t);
  const spec = { width: 4, height: 4, depth: 8, colourType: 0 };
  const rows = scanlines(spec);
  const stream = manyDynamicBlocks(40000, rows);
  assert.ok(stream.length > 10 ** 6, `the stream is ${stream.length} bytes`);
  assert.deepEqual(zlib.inflateSync(stream), rows);
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', stream), end]);
  const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'blocks.png'));
  assert.deepEqual([loaded.image.width, loaded.image.height], [4, 4]);
  assert.ok(timing.ms < 2000, `pdf-lib took ${timing.ms} ms`);
  const [idat] = chunksOf(loaded.image.bytes).filter((c) => c.type === 'IDAT');
  assert.ok(idat.data.length < 100, `the IDAT given is ${idat.data.length} bytes`);
});

test('the PNG pdf-lib is given holds the image data as a stream node\'s zlib wrote, which inflates to the rows, where the source\'s stored blocks were longer', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng');
  const spec = { width: 64, height: 40, depth: 8, colourType: 2 };
  const rows = scanlines(spec);
  const stored = zlib.deflateSync(rows, { level: 0 });
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', stored), end]);
  const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'stored.png'));
  const [idat] = chunksOf(Buffer.from(embed.mock.calls[0].arguments[0])).filter((c) => c.type === 'IDAT');
  assert.ok(!idat.data.equals(stored));
  assert.ok(zlib.inflateSync(idat.data).equals(rows));
  assert.ok(idat.data.length < stored.length, `${idat.data.length} bytes against ${stored.length}`);
  assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(bytes)));
});

test('a PNG with bytes after its zlib stream, or a second stream after it, is read as pdf-lib reads it, from the first stream', async (t) => {
  const spec = { width: 8, height: 8, depth: 8, colourType: 2 };
  const rows = noisyRows(spec);
  const stream = zlib.deflateSync(rows);
  const withData = (data) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', data), end]);
  const cases = {
    '100 bytes of 0xAA after the stream': withData(Buffer.concat([stream, Buffer.alloc(100, 0xaa)])),
    '100 zeros after the stream': withData(Buffer.concat([stream, Buffer.alloc(100)])),
    'a second whole stream after it': withData(Buffer.concat([stream, zlib.deflateSync(Buffer.alloc(rows.length, 9))])),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'trailing.png'));
    assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(bytes)), what);
  }
});

test('a PNG with 50,000 empty IDAT chunks, or image data cut into pieces of 7 or 1 bytes, is read, and pdf-lib is given one IDAT', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng');
  const spec = { width: 8, height: 8, depth: 8, colourType: 2 };
  const rows = noisyRows(spec);
  const stream = zlib.deflateSync(rows);
  const empty = chunk('IDAT', Buffer.alloc(0));
  const pieces = (size) => Array.from({ length: Math.ceil(stream.length / size) }, (_, i) => chunk('IDAT', stream.subarray(i * size, (i + 1) * size)));
  const cases = {
    '50,000 empty IDAT chunks ahead of the image data': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...Array(50000).fill(empty), ...pieces(7), end]),
    'an empty IDAT chunk between each piece of one byte': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...pieces(1).flatMap((piece) => [empty, piece]), end]),
    'pieces of one byte': Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...pieces(1), end]),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'pieces.png'));
    const given = Buffer.from(embed.mock.calls.at(-1).arguments[0]);
    // Counted by type, since a diff of 50,000 chunk names takes seconds to print.
    const counts = {};
    for (const type of typesOf(given)) counts[type] = (counts[type] || 0) + 1;
    assert.deepEqual(counts, { IHDR: 1, IDAT: 1, IEND: 1 }, what);
    assert.ok(given.equals(loaded.image.bytes), what);
    assert.ok(zlib.inflateSync(chunksOf(given)[1].data).equals(rows), what);
    assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', stream), end]))), what);
  }
});

// The PNG specification gives a PLTE chunk 3 bytes an entry and at most 256 entries,
// and a tRNS chunk of colour type 3 at most one byte an entry, of colour type 0 two
// bytes and of colour type 2 six. pdf-lib's decoder pushes an array element for each
// byte of a PLTE chunk, or of a tRNS chunk of colour type 3, so a PLTE of 11 MiB in a
// file of one pixel makes millions of them.
test('a PNG whose PLTE is not a whole number of entries or holds more than 256, or whose tRNS is not a length its colour type allows, is refused as unreadable, and neither the inflate nor pdf-lib is ever started', async (t) => {
  const embed = unreached(t);
  const inflate = t.mock.method(zlib, 'createInflate');
  const grey = { width: 4, height: 4, depth: 8, colourType: 0 };
  const colour = { width: 4, height: 4, depth: 8, colourType: 2 };
  const indexed = { width: 4, height: 4, depth: 8, colourType: 3 };
  const of = (spec, ...extra) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...extra, pixelOf(spec), end]);
  const plte = (length) => chunk('PLTE', Buffer.alloc(length, 7));
  const trns = (length) => chunk('tRNS', Buffer.alloc(length, 7));
  const cases = {
    'a PLTE of 769 bytes': of(indexed, plte(769)),
    'a PLTE of 10 bytes': of(indexed, plte(10)),
    'a PLTE of 771 bytes, which is 257 entries': of(indexed, plte(771)),
    'a PLTE of 767 bytes': of(indexed, plte(767)),
    'a PLTE of 1 byte': of(indexed, plte(1)),
    'a PLTE of 770 bytes': of(indexed, plte(770)),
    'a PLTE of 11 MiB': of({ width: 1, height: 1, depth: 8, colourType: 3 }, plte(11 * 1048576)),
    'a PLTE of 769 bytes in an image of colour type 2': of(colour, plte(769)),
    'a tRNS of 257 bytes in an image of colour type 3': of(indexed, plte(768), trns(257)),
    'a tRNS of 11 MiB in an image of colour type 3': of({ width: 1, height: 1, depth: 8, colourType: 3 }, plte(3), trns(11 * 1048576)),
    'a tRNS of 4 bytes in an image of colour type 0': of(grey, trns(4)),
    'a tRNS of 1 byte in an image of colour type 0': of(grey, trns(1)),
    'a tRNS of 3 bytes in an image of colour type 0': of(grey, trns(3)),
    'a tRNS of 0 bytes in an image of colour type 0': of(grey, trns(0)),
    'a tRNS of 4 bytes in an image of colour type 2': of(colour, trns(4)),
    'a tRNS of 5 bytes in an image of colour type 2': of(colour, trns(5)),
    'a tRNS of 7 bytes in an image of colour type 2': of(colour, trns(7)),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'lengths.png');
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'lengths.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embed.mock.callCount(), 0);
  assert.equal(inflate.mock.callCount(), 0);
  // The spy sees the inflate of a PNG whose lengths fit.
  embed.mock.restore();
  await loadSource(of(indexed, plte(768), trns(256)), path.join(h.tempDir(t), 'lengths.png'));
  assert.equal(inflate.mock.callCount(), 1);
});

test('a PNG whose PLTE holds 256 entries or 1, and whose tRNS has the length of its colour type, is read', async (t) => {
  const of = (spec, ...extra) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...extra, chunk('IDAT', zlib.deflateSync(noisyRows(spec))), end]);
  const cases = {
    'a PLTE of 768 bytes and a tRNS of 256': of({ width: 16, height: 16, depth: 8, colourType: 3 }, chunk('PLTE', Buffer.alloc(768, 3)), chunk('tRNS', Buffer.alloc(256, 5))),
    'a PLTE of 3 bytes and a tRNS of 1': of({ width: 16, height: 16, depth: 8, colourType: 3 }, chunk('PLTE', Buffer.alloc(3, 3)), chunk('tRNS', Buffer.alloc(1, 5))),
    'a PLTE of 48 bytes and no tRNS': of({ width: 16, height: 16, depth: 4, colourType: 3 }, chunk('PLTE', Buffer.alloc(48, 3))),
    'a tRNS of 2 bytes in an image of colour type 0': of({ width: 16, height: 16, depth: 8, colourType: 0 }, chunk('tRNS', Buffer.from([0, 7]))),
    'a tRNS of 6 bytes in an image of colour type 2': of({ width: 16, height: 16, depth: 8, colourType: 2 }, chunk('tRNS', Buffer.from([0, 1, 0, 2, 0, 3]))),
    'a PLTE of 768 bytes in an image of colour type 2, which suggests a palette': of({ width: 16, height: 16, depth: 8, colourType: 2 }, chunk('PLTE', Buffer.alloc(768, 3))),
    'a tRNS of 4 bytes in an image of colour type 4, which the decoder ignores': of({ width: 16, height: 16, depth: 8, colourType: 4 }, chunk('tRNS', Buffer.alloc(4, 5))),
    'a tRNS of 4 bytes in an image of colour type 6, which the decoder ignores': of({ width: 16, height: 16, depth: 8, colourType: 6 }, chunk('tRNS', Buffer.alloc(4, 5))),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'fits.png'));
    assert.deepEqual([loaded.image.width, loaded.image.height], [16, 16], what);
    assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(bytes)), what);
  }
});

// pdf-lib's decoder reads the colours of a palette image from its PLTE chunk, and throws
// a TypeError when the PNG holds none. The PNG specification asks for the chunk in an
// image of colour type 3.
test('a PNG of colour type 3 with no PLTE is refused as unreadable, and neither the inflate nor pdf-lib is ever started, and one with a PLTE of one entry or of none is read', async (t) => {
  const embed = unreached(t);
  const inflate = t.mock.method(zlib, 'createInflate');
  const of = (spec, ...extra) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...extra, pixelOf(spec), end]);
  const indexed = (depth) => ({ width: 4, height: 4, depth, colourType: 3 });
  const cases = {
    'no PLTE at 8 bits': of(indexed(8)),
    'no PLTE at 1 bit': of(indexed(1)),
    'a tRNS and no PLTE': of(indexed(8), chunk('tRNS', Buffer.alloc(4, 7))),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'bare.png');
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'bare.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embed.mock.callCount(), 0);
  assert.equal(inflate.mock.callCount(), 0);
  // The same image with a PLTE of one entry is read, and the spy sees its inflate.
  embed.mock.restore();
  const loaded = await loadSource(of(indexed(8), chunk('PLTE', Buffer.alloc(3, 7))), path.join(h.tempDir(t), 'bare.png'));
  assert.deepEqual([loaded.image.width, loaded.image.height], [4, 4]);
  assert.equal(inflate.mock.callCount(), 1);
  // The refusal is for a PNG with no PLTE chunk, not for a chunk with no entry: pdf-lib
  // does not throw on a PLTE of no entries, and the image is read.
  const empty = await loadSource(of(indexed(8), chunk('PLTE', Buffer.alloc(0))), path.join(h.tempDir(t), 'bare.png'));
  assert.deepEqual([empty.image.width, empty.image.height], [4, 4]);
  assert.deepEqual(typesOf(empty.image.bytes), ['IHDR', 'PLTE', 'IDAT', 'IEND']);
  assert.equal(inflate.mock.callCount(), 2);
});

test('a PNG whose image data is cut into chunks of 3, 20,000 and 7 bytes and the rest is read as the image the source holds', async (t) => {
  // A chunk of 16 KiB or more goes to the inflate whole and the small ones ahead of it are joined first.
  const spec = { width: 100, height: 100, depth: 8, colourType: 2 };
  const rows = noisyRows(spec);
  const stream = zlib.deflateSync(rows);
  assert.ok(stream.length > 20010, `the stream is ${stream.length} bytes`);
  const pieces = [stream.subarray(0, 3), stream.subarray(3, 20003), stream.subarray(20003, 20010), stream.subarray(20010)];
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...pieces.map((piece) => chunk('IDAT', piece)), end]);
  const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'sizes.png'));
  assert.ok(zlib.inflateSync(chunksOf(loaded.image.bytes)[1].data).equals(rows));
  assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(bytes)));
});

test('a PNG whose image data compresses well is given as a buffer of its own length, and not one with room for its rows', async (t) => {
  standInForDecoder(t);
  const spec = { width: 3000, height: 3000, depth: 8, colourType: 2 };
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', zlib.deflateSync(scanlines(spec), { level: 9 })), end]);
  const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'zeros.png'));
  assert.ok(loaded.image.bytes.length < 1000000, `the PNG is ${loaded.image.bytes.length} bytes`);
  assert.equal(loaded.image.bytes.buffer.byteLength, loaded.image.bytes.length);
  assert.ok(zlib.inflateSync(chunksOf(loaded.image.bytes)[1].data).equals(scanlines(spec)));
});

// Makes the deflate write 300,000 bytes after its stream, which a reader of the stream
// ignores and which a stream of node's zlib is never made to do. The buffer of the PNG
// must grow to hold them.
const EXTRA = 300000;
function deflateWritesMore(t) {
  const createDeflate = zlib.createDeflate;
  t.mock.method(zlib, 'createDeflate', (options) => {
    const deflate = createDeflate(options);
    const push = deflate.push.bind(deflate);
    deflate.push = (piece) => {
      if (piece === null) push(Buffer.alloc(EXTRA, 0xaa));
      return push(piece);
    };
    return deflate;
  });
}

test('a PNG is built whole when the deflate writes more than the rows it was given, which a stream of node\'s zlib is never made to do', async (t) => {
  deflateWritesMore(t);
  const spec = { width: 8, height: 8, depth: 8, colourType: 2 };
  const rows = noisyRows(spec);
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', zlib.deflateSync(rows)), end]);
  const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'long.png'));
  const [, idat, closing] = chunksOf(loaded.image.bytes);
  assert.ok(idat.data.length > 300000, `the IDAT is ${idat.data.length} bytes`);
  assert.deepEqual([idat.type, closing.type, closing.data.length], ['IDAT', 'IEND', 0]);
  assert.equal(idat.crc, zlib.crc32(Buffer.concat([Buffer.from('IDAT'), idat.data])) >>> 0);
  assert.ok(zlib.inflateSync(idat.data).equals(rows));
  assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(bytes)));
});

test('a PNG with two PLTE chunks and two tRNS chunks is read, and pdf-lib is given the last of each, as it reads them itself', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng');
  const spec = { width: 32, height: 16, depth: 8, colourType: 3 };
  const entries = (seed) => Buffer.from(Array.from({ length: 768 }, (_, i) => (i * seed) & 255));
  const first = [chunk('PLTE', entries(37)), chunk('tRNS', Buffer.from([1, 2, 3]))];
  const last = [chunk('PLTE', entries(101)), chunk('tRNS', Buffer.from([200, 100, 50, 25, 12]))];
  const image = chunk('IDAT', zlib.deflateSync(noisyRows(spec)));
  const twice = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...first, ...last, image, end]);
  const loaded = await loadSource(twice, path.join(h.tempDir(t), 'twice.png'));
  const given = Buffer.from(embed.mock.calls[0].arguments[0]);
  assert.deepEqual(typesOf(given), ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
  const [, built, builtTrns] = chunksOf(given);
  assert.ok(built.data.equals(entries(101)));
  assert.deepEqual([...builtTrns.data], [200, 100, 50, 25, 12]);
  // The image is the one pdf-lib makes from the source, and not the one the first chunks give.
  const lastOnly = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...last, image, end]);
  const firstOnly = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...first, image, end]);
  const saved = await savedImageOf(twice);
  assert.ok((await savedImageOf(loaded.image.bytes)).equals(saved));
  assert.ok(saved.equals(await savedImageOf(lastOnly)));
  assert.ok(!saved.equals(await savedImageOf(firstOnly)));
  // A PLTE of 11 MiB and a tRNS of 300 bytes, replaced by later ones, are read, and pdf-lib is not given them.
  const replaced = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('PLTE', Buffer.alloc(11 * 1048576, 7)), chunk('tRNS', Buffer.alloc(300, 7)), ...last, image, end]);
  const read = await loadSource(replaced, path.join(h.tempDir(t), 'replaced.png'));
  const givenAgain = Buffer.from(embed.mock.calls.at(-1).arguments[0]);
  assert.ok(givenAgain.length < 2 ** 16, `the PNG is ${givenAgain.length} bytes`);
  assert.deepEqual(typesOf(givenAgain), ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
  assert.ok((await savedImageOf(read.image.bytes)).equals(saved));
});

test('a tRNS chunk of colour type 4 or 6, which the decoder ignores, is read and is not given to pdf-lib, however long', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng');
  for (const colourType of [4, 6]) {
    const spec = { width: 16, height: 16, depth: 8, colourType };
    const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('tRNS', Buffer.alloc(2 ** 20, 5)), chunk('IDAT', zlib.deflateSync(noisyRows(spec))), end]);
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'ignored.png'));
    const given = Buffer.from(embed.mock.calls.at(-1).arguments[0]);
    assert.deepEqual(typesOf(given), ['IHDR', 'IDAT', 'IEND'], `colour type ${colourType}`);
    assert.ok(loaded.image.bytes.length < 2 ** 16, `the PNG is ${loaded.image.bytes.length} bytes`);
    assert.ok((await savedImageOf(loaded.image.bytes)).equals(await savedImageOf(bytes)), `colour type ${colourType}`);
  }
});

// rebuildPng fails an allocation of exactly `size` bytes. Other allocations, such as
// the buffers of node's zlib, are made as they are.
function failAllocation(t, size) {
  const allocUnsafe = Buffer.allocUnsafe;
  const failure = new RangeError('Array buffer allocation failed');
  const spy = t.mock.method(Buffer, 'allocUnsafe', (n) => {
    if (n === size) throw failure;
    return allocUnsafe.call(Buffer, n);
  });
  return { failure, failed: () => spy.mock.calls.filter((c) => c.arguments[0] === size).length };
}

// The bytes of the first buffer rebuildPng makes for an image with no PLTE or tRNS:
// the signature, the IHDR chunk, the IDAT chunk's head, the rows and the room for the
// deflate to write past them, the IDAT's CRC and the IEND chunk.
const firstBufferFor = (rows) => 8 + 25 + 8 + rows + (rows >> 8) + 1024 + 4 + 12;

const SMALL = { width: 8, height: 8, depth: 8, colourType: 2 };
const SMALL_ROWS = scanlines(SMALL).length;

test('a failed allocation of the first buffer of the PNG is thrown as itself, and is not a refusal', async (t) => {
  const embed = unreached(t);
  const { failure, failed } = failAllocation(t, firstBufferFor(SMALL_ROWS));
  const file = path.join(h.tempDir(t), 'heavy.png');
  await assert.rejects(loadSource(pngOf(SMALL), file), (e) => e === failure);
  assert.equal(failed(), 1);
  assert.equal(embed.mock.callCount(), 0);
});

test('a failed allocation when the buffer of the PNG grows is thrown as itself, and is not a refusal', async (t) => {
  deflateWritesMore(t);
  const first = firstBufferFor(SMALL_ROWS);
  // What the sink grows the buffer to for the one piece of EXTRA bytes.
  const { failure, failed } = failAllocation(t, first + EXTRA + (first >> 1));
  const embed = unreached(t);
  const file = path.join(h.tempDir(t), 'heavy.png');
  await assert.rejects(loadSource(pngOf(SMALL), file), (e) => e === failure);
  assert.equal(failed(), 1);
  assert.equal(embed.mock.callCount(), 0);
});

test('an error that is not the data\'s, thrown by a helper rebuildPng calls, is thrown as itself, and is not a refusal', async (t) => {
  const embed = unreached(t);
  const bytes = pngOf(SMALL);
  const failure = new TypeError('crc32 is not a function');
  t.mock.method(zlib, 'crc32', () => {
    throw failure;
  });
  const file = path.join(h.tempDir(t), 'broken.png');
  await assert.rejects(loadSource(bytes, file), (e) => e === failure);
  assert.equal(embed.mock.callCount(), 0);
});

test('a zlib data error thrown by rebuildPng outside the pipeline is refused as unreadable', async (t) => {
  const embed = unreached(t);
  const bytes = pngOf(SMALL);
  t.mock.method(zlib, 'crc32', () => {
    throw Object.assign(new Error('incorrect header check'), { code: 'Z_DATA_ERROR' });
  });
  const file = path.join(h.tempDir(t), 'data.png');
  await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'data.png cannot be read as a PNG image', file));
  assert.equal(embed.mock.callCount(), 0);
});

// Replaces the inflate with a stream that fails the first piece written to it with error.
const failingInflate = (t, error) => t.mock.method(zlib, 'createInflate', () => new Transform({
  transform(_piece, _encoding, done) {
    done(error);
  },
}));
const withCode = (code) => Object.assign(new Error(`refused with ${code}`), { code });

test('an error from the inflate that is not one of the three zlib data errors is thrown as itself', async (t) => {
  const embed = unreached(t);
  // A RangeError with no code, such as a failed allocation, a TypeError, zlib's own
  // out-of-memory and stream-state faults, and a code of node's buffers.
  const failures = [
    new RangeError('Array buffer allocation failed'),
    new TypeError('piece is not a buffer'),
    withCode('Z_MEM_ERROR'),
    withCode('Z_STREAM_ERROR'),
    withCode('ERR_BUFFER_TOO_LARGE'),
  ];
  for (const failure of failures) {
    const inflate = failingInflate(t, failure);
    await assert.rejects(loadSource(pngOf(SMALL), path.join(h.tempDir(t), 'odd.png')), (e) => e === failure, failure.code || failure.name);
    inflate.mock.restore();
  }
  assert.equal(embed.mock.callCount(), 0);
});

test('an error from the inflate with the code Z_DATA_ERROR, Z_BUF_ERROR or Z_NEED_DICT is refused as unreadable', async (t) => {
  const embed = unreached(t);
  for (const code of ['Z_DATA_ERROR', 'Z_BUF_ERROR', 'Z_NEED_DICT']) {
    const inflate = failingInflate(t, withCode(code));
    const file = path.join(h.tempDir(t), 'data.png');
    await assert.rejects(loadSource(pngOf(SMALL), file), refusal('unreadable', 'data.png cannot be read as a PNG image', file), code);
    inflate.mock.restore();
  }
  assert.equal(embed.mock.callCount(), 0);
});

test('a PNG whose image data starts with a zlib header that asks for a preset dictionary is refused as unreadable, and pdf-lib is never called', async (t) => {
  const embed = unreached(t);
  // CMF 0x78 and FLG 0x20 are a valid header with the FDICT bit set, then the 4 bytes
  // that name the dictionary, which node's inflate is not given.
  const header = Buffer.from([0x78, 0x20, 0, 0, 0, 1]);
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(SMALL)), chunk('IDAT', Buffer.concat([header, zlib.deflateRawSync(scanlines(SMALL))])), end]);
  const file = path.join(h.tempDir(t), 'dictionary.png');
  await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'dictionary.png cannot be read as a PNG image', file));
  assert.equal(embed.mock.callCount(), 0);
});

// The catch round the embed in loadSource (build issue 70). pdf-lib decodes a PNG there, so the
// embed allocates more than any other step of the image route. Only an error the
// image's own bytes make pdf-lib throw is refused as a file that cannot be read, and
// any other error is thrown as itself.
const EMBEDS = { png: 'embedPng', jpg: 'embedJpg' };
const GOOD = { png: () => pngOf(SMALL), jpg: () => jpegOf(16, 16) };

// Stands in for an embedder with one that rejects with failure.
const failingEmbed = (t, kind, failure) => t.mock.method(PDFDocument.prototype, EMBEDS[kind], async () => {
  throw failure;
});

// What the last call of a spied embedder threw, or undefined if it threw nothing.
const thrownBy = (embed) => embed.mock.calls.at(-1).result.then(() => undefined, (error) => error);

for (const kind of ['png', 'jpg']) {
  test(`a failed allocation inside ${EMBEDS[kind]} is thrown by loadSource as itself, and is not a refusal`, async (t) => {
    const failure = new RangeError('Array buffer allocation failed');
    const embed = failingEmbed(t, kind, failure);
    await assert.rejects(loadSource(GOOD[kind](), path.join(h.tempDir(t), `heavy.${kind}`)), (e) => e === failure);
    assert.equal(embed.mock.callCount(), 1);
  });
}

test('an error inside embedPng or embedJpg that is not one the list holds for that kind of image is thrown by loadSource as itself', async (t) => {
  // For each kind: a TypeError, an error with a zlib data code, which the embed's list
  // does not go by, the listed words under another error's name, the words listed for
  // the other kind of image, and two values that are not errors: a string, which
  // pdf-lib's PNG decoder throws for a wrong signature, and null. For a JPEG also the
  // words pdf-lib has for a missing SOI, which the list leaves out. Then, for each
  // entry of the kind's list, an error of the entry's name whose message is the
  // entry's words with more after them, and one whose message is those words in
  // another case.
  const failures = {
    png: [
      new TypeError("Cannot read properties of undefined (reading '0')"),
      withCode('Z_DATA_ERROR'),
      new Error('offset is out of bounds'),
      new Error('Invalid JPEG'),
      new Error('Unknown JPEG channel.'),
      new RangeError('Offset is outside the bounds of the DataView'),
      'The input is not a PNG file!',
      null,
      new RangeError('offset is out of bounds, and more'),
      new RangeError('Offset is out of bounds'),
      // The words pdf-lib's decoder threw for an interlaced image, which it is no longer
      // given, so the list for a PNG is empty and these are a fault.
      new RangeError('offset is out of bounds'),
    ],
    jpg: [
      new TypeError('imageData is undefined'),
      withCode('Z_DATA_ERROR'),
      new RangeError('Invalid JPEG'),
      new TypeError('Unknown JPEG channel.'),
      new Error('Offset is outside the bounds of the DataView'),
      new RangeError('offset is out of bounds'),
      new Error('SOI not found in JPEG'),
      'a string',
      null,
      new Error('Invalid JPEG at 4'),
      new Error('invalid jpeg'),
      new Error('Unknown JPEG channel. 5'),
      new Error('unknown jpeg channel.'),
      new RangeError('Offset is outside the bounds of the DataView, and more'),
      new RangeError('offset is outside the bounds of the dataview'),
    ],
  };
  for (const kind of ['png', 'jpg']) {
    for (const failure of failures[kind]) {
      const embed = failingEmbed(t, kind, failure);
      await assert.rejects(loadSource(GOOD[kind](), path.join(h.tempDir(t), `odd.${kind}`)), (e) => e === failure, `${kind}: ${failure}`);
      assert.equal(embed.mock.callCount(), 1, `${kind}: ${failure}`);
      embed.mock.restore();
    }
  }
});

test('an error the list holds for a JPEG is thrown by loadSource as itself when PDFDocument.create throws it, and is refused as unreadable when the embed throws it', async (t) => {
  // The list holds no entry for a PNG (documents.js), and the test above throws the words
  // that were its entry and holds them thrown as themselves.
  const failures = {
    jpg: [new Error('Invalid JPEG'), new Error('Unknown JPEG channel.'), new RangeError('Offset is outside the bounds of the DataView')],
  };
  for (const kind of ['jpg']) {
    for (const failure of failures[kind]) {
      const what = `${kind}: ${failure}`;
      // Thrown as the scratch document is made, ahead of the embed, where no byte of
      // the image is read.
      const embed = t.mock.method(PDFDocument.prototype, EMBEDS[kind]);
      const create = t.mock.method(PDFDocument, 'create', async () => {
        throw failure;
      });
      await assert.rejects(loadSource(GOOD[kind](), path.join(h.tempDir(t), `good.${kind}`)), (e) => e === failure, what);
      assert.equal(create.mock.callCount(), 1, what);
      assert.equal(embed.mock.callCount(), 0, what);
      create.mock.restore();
      embed.mock.restore();
      // The same error from the embed is one the list holds.
      const failing = failingEmbed(t, kind, failure);
      const file = path.join(h.tempDir(t), `good.${kind}`);
      await assert.rejects(loadSource(GOOD[kind](), file), refusal('unreadable', `good.${kind} cannot be read as a ${kind.toUpperCase()} image`, file), what);
      assert.equal(failing.mock.callCount(), 1, what);
      failing.mock.restore();
    }
  }
});

test('a JPEG that makes pdf-lib throw "Invalid JPEG", "Unknown JPEG channel." or a RangeError for a read past the end of its DataView is refused as unreadable, after the embed', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedJpg');
  const good = jpegOf(16, 16);
  // pdf-lib takes the two bytes after a marker with no length as a segment's length.
  // After a restart marker ahead of an APP1 segment that is 0xFFE1, so its walk lands
  // that far past the fourth byte, and this file ends one byte after.
  const landsAt = 4 + 0xffe1;
  const head = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xd0]), segment(0xe1, Array(60000).fill(0))]);
  const rest = good.subarray(2);
  const endsOneByteAfter = Buffer.concat([head, segment(0xe1, Array(landsAt + 1 - head.length - rest.length - 4).fill(0)), rest]);
  assert.equal(endsOneByteAfter.length, landsAt + 1);
  const cases = [
    ['a fill byte ahead of the first segment', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), rest]), ['Error', 'Invalid JPEG']],
    ['a restart marker ahead of the first segment', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xd0]), rest]), ['Error', 'Invalid JPEG']],
    ['a frame header of 2 components', jpegOf(16, 16, { frameHeader: frame(16, 16, { components: 2 }) }), ['Error', 'Unknown JPEG channel.']],
    ['a restart marker ahead of a segment, in a file that ends one byte after where the walk lands', endsOneByteAfter, ['RangeError', 'Offset is outside the bounds of the DataView']],
  ];
  for (const [what, bytes, thrown] of cases) {
    // The header read takes each file, so each reaches the embed.
    assert.deepEqual([jpegSize(bytes).width, jpegSize(bytes).height], [16, 16], what);
    const file = fileOf(t, 'odd.jpg', bytes);
    await assert.rejects(readSource(file), refusal('unreadable', 'odd.jpg cannot be read as a JPG image', file), what);
    const error = await thrownBy(embed);
    assert.deepEqual([error.name, error.message, error.code], [...thrown, undefined], what);
  }
  assert.equal(embed.mock.callCount(), cases.length);
});

// Whether the first block of the image data of a PNG is a stored block: the two bits
// after the first of the byte that follows the two of the zlib header are 0.
const startsWithStoredBlock = (png) => ((chunksOf(Buffer.from(png)).find((c) => c.type === 'IDAT').data[2] >> 1) & 3) === 0;

// The pixels of interlaced PNGs (build issue 129). pdf-lib's decoder makes a buffer of a row's
// bytes and two more for each row of an interlaced image, which the rows of the seven
// passes pass for most widths at bit depths 1, 2 and 4, so it lost pixels or threw. So
// rebuildPng writes an interlaced image as plain rows. Each test below makes the pixels
// first, writes them as an interlaced PNG and as a plain one, gives the interlaced one
// to loadSource and reads the PNG it returns with pdf-lib's own decoder, the one
// embedPng runs. The pixels that decoder gives must be the made ones, and the ones it
// gives for the plain PNG.
const UPNG = require(require.resolve('@pdf-lib/upng', { paths: [require.resolve('pdf-lib')] })).default;

const bitsOf = ({ depth, colourType }) => SAMPLES[colourType] * depth;

// A value of 0 to 255 for each pixel and byte of a pixel, from a fixed seed. The same
// pixel and seed give the same value.
const noiseAt = (seed) => (x, y, k) => {
  let v = Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(k + 1, 83492791) ^ Math.imul(seed, 2654435761);
  v = Math.imul(v ^ (v >>> 15), 2246822519);
  return (v ^ (v >>> 13)) >>> 24;
};

// The rows of an image with no filter byte, each packed to a whole byte, from sample(x,
// y, k): the value of byte k of the pixel at x, y, of which the low bits are used for a
// pixel of under 8 bits.
function packedRows(spec, sample) {
  const bits = bitsOf(spec);
  const bpl = Math.ceil((spec.width * bits) / 8);
  const plain = Buffer.alloc(bpl * spec.height);
  for (let y = 0; y < spec.height; y++) {
    for (let x = 0; x < spec.width; x++) {
      if (bits < 8) plain[y * bpl + ((x * bits) >> 3)] |= (sample(x, y, 0) & ((1 << bits) - 1)) << (8 - bits - ((x * bits) & 7));
      else for (let k = 0; k < bits / 8; k++) plain[y * bpl + (x * bits) / 8 + k] = sample(x, y, k);
    }
  }
  return plain;
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

// A row with the filter of type `type` applied, a byte of that type ahead of it, as the
// PNG specification gives them: the bytes `step` back, and the row above, are 0 where
// there are none.
function filtered(raw, above, step, type) {
  const line = Buffer.alloc(raw.length + 1);
  line[0] = type;
  for (let i = 0; i < raw.length; i++) {
    const a = i >= step ? raw[i - step] : 0;
    const b = above[i];
    const c = i >= step ? above[i - step] : 0;
    const predicted = [0, a, b, (a + b) >> 1, paeth(a, b, c)][type];
    line[i + 1] = (raw[i] - predicted) & 255;
  }
  return line;
}

// The rows of the image's plain rows as an interlaced PNG holds them: the seven passes in
// order, a pass with no pixels having no rows, each row with its filter byte. filterOf(pass,
// row) gives the type, 0 to 4. The default goes through all five.
function passRows(spec, plain, filterOf = (pass, row) => (pass + row) % 5) {
  const bits = bitsOf(spec);
  const bpl = Math.ceil((spec.width * bits) / 8);
  const step = Math.max(1, bits >> 3);
  const lines = [];
  ADAM7.forEach(([x0, y0, dx, dy], pass) => {
    const [across, down] = [Math.ceil((spec.width - x0) / dx), Math.ceil((spec.height - y0) / dy)];
    if (across <= 0 || down <= 0) return;
    const rowBytes = Math.ceil((across * bits) / 8);
    let above = Buffer.alloc(rowBytes);
    for (let r = 0; r < down; r++) {
      const raw = Buffer.alloc(rowBytes);
      for (let i = 0; i < across; i++) {
        const from = (y0 + r * dy) * bpl * 8 + (x0 + i * dx) * bits;
        for (let b = 0; b < bits; b++) raw[(i * bits + b) >> 3] |= ((plain[(from + b) >> 3] >> (7 - ((from + b) & 7))) & 1) << (7 - ((i * bits + b) & 7));
      }
      lines.push(filtered(raw, above, step, filterOf(pass, r)));
      above = raw;
    }
  });
  return Buffer.concat(lines);
}

// A PNG of the image, interlaced or not, with the PLTE a palette image needs.
function pngOfPixels(spec, plain, { interlace, filterOf, deflate = {}, before = [], after = [] } = {}) {
  const bpl = plain.length / spec.height;
  const rows = interlace ? passRows(spec, plain, filterOf) : Buffer.concat(Array.from({ length: spec.height }, (_, y) => Buffer.concat([Buffer.alloc(1), plain.subarray(y * bpl, (y + 1) * bpl)])));
  // before is the chunks that follow the IHDR and after those that follow the PLTE.
  const parts = [SIGNATURE, chunk('IHDR', ihdrOf({ ...spec, interlace: interlace ? 1 : 0 })), ...before];
  if (spec.colourType === 3) parts.push(chunk('PLTE', Buffer.from(Array.from({ length: 3 * 2 ** spec.depth }, (_, i) => (i * 37) & 255))));
  return Buffer.concat([...parts, ...after, chunk('IDAT', zlib.deflateSync(rows, deflate)), end]);
}

// The pixels pdf-lib's decoder gives for a PNG: the rows of the image, packed, with no
// filter byte. For an image that is not interlaced the decoder leaves a byte for each
// row after them, which are cut off here.
function decodedBy(png, spec) {
  const decoded = UPNG.decode(png);
  assert.deepEqual([decoded.width, decoded.height, decoded.ctype, decoded.depth], [spec.width, spec.height, spec.colourType, spec.depth]);
  return Buffer.from(decoded.data.buffer, decoded.data.byteOffset, Math.ceil((spec.width * bitsOf(spec)) / 8) * spec.height);
}

// How many bytes of the rows differ, with where the first does, so a failure is not a dump.
function differences(got, wanted) {
  assert.equal(got.length, wanted.length, 'the decoded rows are not the length of the made ones');
  let count = 0;
  let first = -1;
  for (let i = 0; i < wanted.length; i++) {
    if (got[i] !== wanted[i]) {
      count++;
      if (first < 0) first = i;
    }
  }
  return count === 0 ? 'none' : `${count} of ${wanted.length} bytes, the first at ${first}`;
}

// Loads the interlaced PNG and holds the pixels pdf-lib decodes from the image it gives
// to be the made ones, and those it decodes from the plain PNG of them.
async function assertPixelsKept(t, spec, plain, options, what) {
  const loaded = await loadSource(pngOfPixels(spec, plain, { ...options, interlace: true }), path.join(h.tempDir(t), 'kept.png'));
  assert.deepEqual([loaded.image.width, loaded.image.height], [spec.width, spec.height], what);
  const decoded = decodedBy(loaded.image.bytes, spec);
  assert.equal(differences(decoded, plain), 'none', `${what}: the pixels differ from the made ones`);
  assert.equal(differences(decoded, decodedBy(pngOfPixels(spec, plain), spec)), 'none', `${what}: the pixels differ from those of the plain PNG`);
  return loaded;
}

// The page of the issue's comment: 1-bit grey, white with black runs on about 3 rows in
// 10, and 1 for white.
const blackRuns = (x, y) => (((y * 7) % 10 < 3 && (x + y * 13) % 90 < 40 ? 0 : 1));

test('an interlaced bilevel A4 page at 300 DPI, 2480 by 3508 pixels, is read, and every pixel pdf-lib decodes from the image loadSource gives is the plain image\'s', async (t) => {
  const spec = { width: 2480, height: 3508, depth: 1, colourType: 0 };
  const plain = packedRows(spec, blackRuns);
  assert.ok(pngSize(pngOfPixels(spec, plain, { interlace: true })).decoded < MAX_DECODED);
  await assertPixelsKept(t, spec, plain, {}, 'A4 at 300 DPI');
});

test('an interlaced PNG of 200 by 300 pixels at bit depth 1, 2 and 4 as grey and at 1 as palette is read, and every pixel pdf-lib decodes from it is the plain image\'s', async (t) => {
  const cases = [
    { depth: 1, colourType: 0, sample: blackRuns },
    { depth: 2, colourType: 0, sample: noiseAt(2) },
    { depth: 4, colourType: 0, sample: noiseAt(4) },
    { depth: 1, colourType: 3, sample: noiseAt(1) },
  ];
  for (const { sample, ...kind } of cases) {
    const spec = { width: 200, height: 300, ...kind };
    const what = `colour type ${spec.colourType} at bit depth ${spec.depth}`;
    await t.test(what, (st) => assertPixelsKept(st, spec, packedRows(spec, sample), {}, what));
  }
});

test('an interlaced PNG of 1, 2, 3, 5 or 9 rows of 8 pixels, whose rows are more bytes than the decoder\'s buffer, is read with every pixel kept, and so is one whose rows noise writes into a stored block', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng');
  // The grey images are those of the issue, which the decoder read with pixels lost. The
  // 16-bit RGB images are those whose rows noise writes into a stored block that crosses
  // the end of the buffer, which the decoder refused.
  const specs = [1, 2, 3, 5, 9].flatMap((height) => [{ width: 8, height, depth: 8, colourType: 0 }, { width: 8, height, depth: 16, colourType: 2 }]);
  specs.push({ width: 32, height: 3, depth: 16, colourType: 2 });
  for (const spec of specs) {
    const what = `${spec.width} by ${spec.height} at bit depth ${spec.depth}, colour type ${spec.colourType}`;
    await t.test(what, async (st) => {
      const plain = packedRows(spec, noiseAt(spec.height));
      const rows = passRows(spec, plain);
      // The decoder's buffer for an interlaced image is the bytes of a row and two more, for each row.
      const buffer = (Math.ceil((spec.width * bitsOf(spec)) / 8) + 2) * spec.height;
      assert.ok(rows.length > buffer, `${what}: the rows are ${rows.length} bytes and the buffer ${buffer}`);
      // The stream rebuildPng wrote before, the rows deflated at level 1, begins with a
      // stored block for the 16-bit images. The source here is written at level 0, so its
      // own data is one for each image.
      if (spec.depth === 16) assert.equal((zlib.deflateSync(rows, { level: 1 })[2] >> 1) & 3, 0, `${what}: the deflate of the rows at level 1 does not begin with a stored block`);
      assert.ok(startsWithStoredBlock(pngOfPixels(spec, plain, { interlace: true, deflate: { level: 0 } })), what);
      await assertPixelsKept(st, spec, plain, { deflate: { level: 0 } }, what);
    });
  }
  assert.equal(embed.mock.callCount(), specs.length);
});

test('an interlaced PNG of 64 rows of noise at bit depth 1, 2 or 4, grey or palette, whose rows are more bytes than the buffer pdf-lib\'s decoder makes for them, is read with every pixel kept', async (t) => {
  // At these depths the rows of the seven passes can pass the decoder's buffer in an
  // image of many rows, as they do at these widths.
  const specs = [0, 3].flatMap((colourType) => [[1, 1000], [2, 1000], [4, 1002]].map(([depth, width]) => ({ width, height: 64, depth, colourType })));
  for (const spec of specs) {
    const what = `colour type ${spec.colourType} at bit depth ${spec.depth}`;
    await t.test(what, async (st) => {
      const plain = packedRows(spec, noiseAt(spec.depth));
      const source = pngOfPixels(spec, plain, { interlace: true });
      const buffer = (Math.ceil((spec.width * spec.depth) / 8) + 2) * spec.height;
      assert.ok(pngSize(source).rows > buffer, `${what}: the rows are ${pngSize(source).rows} bytes and the buffer ${buffer}`);
      assert.ok(startsWithStoredBlock(source), what);
      await assertPixelsKept(st, spec, plain, {}, what);
    });
  }
});

test('an interlaced PNG of each colour type at each depth, 8-bit RGB among them, in sizes that leave passes with no pixels, one row of them and a short last column, keeps every pixel, and a plain one is read as it was', async (t) => {
  const sizes = [[1, 1], [2, 1], [1, 2], [3, 5], [5, 3], [8, 9], [9, 8], [13, 9], [17, 33], [37, 23]];
  for (const [colourType, depths] of Object.entries(DEPTHS)) {
    for (const depth of depths) {
      for (const [width, height] of sizes) {
        const spec = { width, height, depth, colourType: Number(colourType) };
        const what = `${width} by ${height}, colour type ${colourType} at bit depth ${depth}`;
        const plain = packedRows(spec, noiseAt(width * 31 + height));
        await assertPixelsKept(t, spec, plain, {}, what);
        // The image not interlaced goes through as before: the same pixels.
        const loaded = await loadSource(pngOfPixels(spec, plain), path.join(h.tempDir(t), 'plain.png'));
        assert.equal(differences(decodedBy(loaded.image.bytes, spec), plain), 'none', `${what}, not interlaced`);
      }
    }
  }
});

test('an interlaced 8-bit RGB PNG of 200 by 300 and of 1,001 by 6 pixels keeps every pixel', async (t) => {
  for (const [width, height] of [[200, 300], [1001, 6]]) {
    const spec = { width, height, depth: 8, colourType: 2 };
    await assertPixelsKept(t, spec, packedRows(spec, noiseAt(width)), {}, `${width} by ${height}`);
  }
});

test('an interlaced PNG is given to pdf-lib as a PNG that is not interlaced, with its header otherwise the source\'s, and its CRC right', async (t) => {
  const spec = { width: 37, height: 23, depth: 4, colourType: 0 };
  const source = pngOfPixels(spec, packedRows(spec, noiseAt(7)), { interlace: true });
  const loaded = await loadSource(source, path.join(h.tempDir(t), 'header.png'));
  const [given, original] = [chunksOf(loaded.image.bytes)[0], chunksOf(source)[0]];
  assert.equal(given.type, 'IHDR');
  assert.equal(original.data[12], 1);
  assert.equal(given.data[12], 0);
  assert.deepEqual([...given.data.subarray(0, 12)], [...original.data.subarray(0, 12)]);
  assert.equal(given.crc, zlib.crc32(Buffer.concat([Buffer.from('IHDR'), given.data])));
});

test('an interlaced PNG with a row of filter type 5 or 255, in the first row of a pass or a later one, is refused as unreadable, and pdf-lib is never called', async (t) => {
  const embed = unreached(t);
  const spec = { width: 13, height: 9, depth: 8, colourType: 2 };
  const plain = packedRows(spec, noiseAt(3));
  const cases = {
    'type 5 in the first row of the image': (pass, row) => (pass === 0 && row === 0 ? 5 : 0),
    'type 255 in the first row of the last pass': (pass, row) => (pass === 6 && row === 0 ? 255 : 0),
    'type 5 in the last row of the last pass': (pass, row) => (pass === 6 && row === 3 ? 5 : 0),
    'type 5 in a later row of a middle pass': (pass, row) => (pass === 3 && row === 1 ? 5 : 0),
  };
  for (const [what, filterOf] of Object.entries(cases)) {
    // The rows are made with the filter byte of a valid type and the byte then changed.
    const rows = passRows({ ...spec, interlace: 1 }, plain, () => 0);
    const marked = Buffer.from(rows);
    let at = 0;
    ADAM7.forEach(([x0, y0, dx, dy], pass) => {
      const [across, down] = [Math.ceil((spec.width - x0) / dx), Math.ceil((spec.height - y0) / dy)];
      for (let row = 0; row < down; row++) {
        const type = filterOf(pass, row);
        if (type) marked[at] = type;
        at += 1 + across * 3;
      }
    });
    assert.ok(!marked.equals(rows), what);
    const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf({ ...spec, interlace: 1 })), chunk('IDAT', zlib.deflateSync(marked)), end]);
    const file = path.join(h.tempDir(t), 'filter.png');
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'filter.png cannot be read as a PNG image', file), what);
  }
  assert.equal(embed.mock.callCount(), 0);
});

test('a PNG that is not interlaced, with a row of filter type 5 or 255, in the first, a middle or the last row, is refused as unreadable, and pdf-lib is never called', async (t) => {
  const embed = unreached(t);
  for (const spec of [{ width: 13, height: 9, depth: 8, colourType: 2 }, { width: 13, height: 9, depth: 1, colourType: 0 }, { width: 1, height: 1, depth: 8, colourType: 0 }]) {
    const bpl = Math.ceil((spec.width * bitsOf(spec)) / 8);
    const rows = Buffer.concat(Array.from({ length: spec.height }, () => Buffer.alloc(1 + bpl)));
    for (const [what, row, type] of [['type 5 in the first row', 0, 5], ['type 255 in a middle row', spec.height >> 1, 255], ['type 5 in the last row', spec.height - 1, 5]]) {
      const marked = Buffer.from(rows);
      marked[row * (1 + bpl)] = type;
      const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', zlib.deflateSync(marked)), end]);
      const file = path.join(h.tempDir(t), 'plain filter.png');
      await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'plain filter.png cannot be read as a PNG image', file), `${what}, ${JSON.stringify(spec)}`);
    }
  }
  assert.equal(embed.mock.callCount(), 0);
});

test('a PNG that is not interlaced, whose rows pass the first 256 KiB piece of the inflate, is read, and is refused for a filter type over 4 in its last row', async (t) => {
  // The rows are 1,001 bytes, which does not divide the piece, so a row starts in the
  // middle of the second piece. The bytes of noise are 0 to 255, so a filter byte looked
  // for at the wrong place is over 4 in most of the rows.
  const spec = { width: 1000, height: 400, depth: 8, colourType: 0 };
  const plain = packedRows(spec, noiseAt(11));
  const rows = Buffer.concat(Array.from({ length: spec.height }, (_, y) => Buffer.concat([Buffer.from([y % 5]), plain.subarray(y * 1000, (y + 1) * 1000)])));
  assert.ok(rows.length > 1 << 18);
  const of = (data) => Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', zlib.deflateSync(data)), end]);
  const file = path.join(h.tempDir(t), 'big plain.png');
  const loaded = await loadSource(of(rows), file);
  assert.equal(loaded.image.height, 400);
  const marked = Buffer.from(rows);
  marked[399 * 1001] = 5;
  await assert.rejects(loadSource(of(marked), file), refusal('unreadable', 'big plain.png cannot be read as a PNG image', file));
});

test('a PNG that is not interlaced, with rows of every filter type from 0 to 4, is read with every pixel kept', async (t) => {
  const spec = { width: 13, height: 9, depth: 8, colourType: 2 };
  const plain = packedRows(spec, noiseAt(5));
  const bpl = plain.length / spec.height;
  const rows = Buffer.concat(Array.from({ length: spec.height }, (_, y) => filtered(plain.subarray(y * bpl, (y + 1) * bpl), y ? plain.subarray((y - 1) * bpl, y * bpl) : Buffer.alloc(bpl), 3, y % 5)));
  const bytes = Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), chunk('IDAT', zlib.deflateSync(rows)), end]);
  const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'filters.png'));
  assert.equal(differences(decodedBy(loaded.image.bytes, spec), plain), 'none');
});

test('an interlaced PNG whose decode is past the cap is refused as too-large before the inflate starts', async (t) => {
  const inflate = t.mock.method(zlib, 'createInflate');
  const spec = { width: 5200, height: 5200, depth: 8, colourType: 0, interlace: 1 };
  assert.ok(pngSize(headerOf(spec)).decoded > MAX_DECODED);
  const file = path.join(h.tempDir(t), 'huge.png');
  const bytes = Buffer.concat([headerOf(spec), chunk('IDAT', zlib.deflateSync(Buffer.alloc(8))), end]);
  assert.equal(pngSize(bytes).decoded, 270410400);
  await assert.rejects(loadSource(bytes, file), refusal('too-large', tooLarge('huge.png', ['5,200', '5,200'], '270,410,400'), file));
  assert.equal(inflate.mock.callCount(), 0);
});

test('a good PNG and a good JPEG are read, and each is embedded once as it is read', async (t) => {
  const embeds = spyOnEmbeds(t);
  const png = await loadSource(pngOf(SMALL), path.join(h.tempDir(t), 'good.png'));
  assert.deepEqual([png.kind, png.pageCount, png.image.width, png.image.height], ['png', 1, 8, 8]);
  assert.equal(embeds.calls(), 1);
  const jpg = await readSource(fileOf(t, 'good.jpg', jpegOf(16, 16)));
  assert.deepEqual([jpg.kind, jpg.pageCount, jpg.image.width, jpg.image.height], ['jpg', 1, 16, 16]);
  assert.equal(embeds.calls(), 2);
});

test('image data in many chunks that together pass 16 KiB is written to the inflate in more than one piece', async (t) => {
  const createInflate = zlib.createInflate;
  let writes = 0;
  t.mock.method(zlib, 'createInflate', (...args) => {
    const stream = createInflate(...args);
    const write = stream.write.bind(stream);
    stream.write = (...a) => {
      writes += 1;
      return write(...a);
    };
    return stream;
  });
  const spec = { width: 100, height: 100, depth: 8, colourType: 2 };
  const stream = zlib.deflateSync(noisyRows(spec));
  const pieces = Array.from({ length: Math.ceil(stream.length / 1500) }, (_, i) => chunk('IDAT', stream.subarray(i * 1500, (i + 1) * 1500)));
  assert.ok(stream.length > 20000, `the stream is ${stream.length} bytes`);
  await loadSource(Buffer.concat([SIGNATURE, chunk('IHDR', ihdrOf(spec)), ...pieces, end]), path.join(h.tempDir(t), 'small.png'));
  assert.ok(writes >= 2, `${writes} writes`);
});

test('a PNG far past the cap whose decode still fits in the safe integers is too-large, not unreadable', async (t) => {
  const embeds = spyOnEmbeds(t);
  const file = path.join(h.tempDir(t), 'wide.png');
  await assert.rejects(loadSource(headerOf({ width: 10 ** 7, height: 10 ** 7 }), file), refusal('too-large', tooLarge('wide.png', ['10,000,000', '10,000,000'], '1,100,000,010,000,000'), file));
  assert.equal(embeds.calls(), 0);
});

test('pngSize reads the width and height of each colour type', () => {
  for (const [colourType, depths] of Object.entries(DEPTHS)) {
    for (const depth of depths) {
      const read = pngSize(headerOf({ width: 70, height: 30, depth, colourType: Number(colourType) }));
      assert.deepEqual([read.width, read.height], [70, 30], `colour type ${colourType} at ${depth} bits`);
    }
  }
});

test('a JPEG whose frame header says a raster past the cap is refused as too-large, before embedding', async (t) => {
  const embeds = spyOnEmbeds(t);
  // 8,192 by 8,192 makes 4 bytes a pixel, 2^28 and on the cap, so one row more is past it.
  const past = fileOf(t, 'tall.jpg', jpegOf(8192, 8193));
  await assert.rejects(readSource(past), refusal('too-large', tooLarge('tall.jpg', ['8,192', '8,193'], '268,468,224'), past));
  const huge = fileOf(t, 'huge.jpg', jpegOf(65535, 65535));
  await assert.rejects(readSource(huge), refusal('too-large', tooLarge('huge.jpg', ['65,535', '65,535'], '17,179,344,900'), huge));
  assert.equal(embeds.calls(), 0);
});

// pdf-lib takes the first marker from C0 to CF as the frame, including C8 (JPG) and
// CC (DAC), which the header read skips. So a segment of either, ahead of the real
// frame header, sets the size pdf-lib embeds and plan.js lays out from.
test('a JPEG whose size pdf-lib embeds differs from its header read in width, in height or in both is refused as unreadable, after the embed, and nothing is returned', async (t) => {
  const embeds = spyOnEmbeds(t);
  const cases = {
    'a JPG segment of 60,000 by 60,000 ahead of a frame of 100 by 50': jpegOf(100, 50, { before: [frame(60000, 60000, { marker: 0xc8 })] }),
    'a DAC segment of 60,000 by 60,000': jpegOf(100, 50, { before: [frame(60000, 60000, { marker: 0xcc })] }),
    'a JPG segment of the same width and another height': jpegOf(100, 50, { before: [frame(100, 60000, { marker: 0xc8 })] }),
    'a JPG segment of another width and the same height': jpegOf(100, 50, { before: [frame(60000, 50, { marker: 0xc8 })] }),
  };
  let embedded = 0;
  for (const [what, bytes] of Object.entries(cases)) {
    assert.deepEqual([jpegSize(bytes).width, jpegSize(bytes).height], [100, 50], what);
    const file = fileOf(t, 'skewed.jpg', bytes);
    await assert.rejects(readSource(file), refusal('unreadable', 'skewed.jpg cannot be read as a JPG image', file), what);
    assert.equal(embeds.calls(), ++embedded, what);
  }
  // A bundle that holds one is refused when it is built, and nothing is written.
  const skewed = fileOf(t, 'skewed.jpg', cases['a JPG segment of 60,000 by 60,000 ahead of a frame of 100 by 50']);
  const matter = h.newMatter(t);
  const [plain] = await h.onePagers(h.tempDir(t), 1);
  await assert.rejects(h.build(matter, h.plainInputs([plain, skewed])), refusal('unreadable', 'skewed.jpg cannot be read as a JPG image', skewed));
  assert.deepEqual(h.listTree(matter), []);
});

test('a PNG whose size pdf-lib returns differs from its header read in width or in height is refused as unreadable, and one that matches is read', async (t) => {
  const bytes = pngOf({ width: 3, height: 2, depth: 8, colourType: 2 });
  const embed = t.mock.method(PDFDocument.prototype, 'embedPng', async () => ({ width: 3, height: 2 }));
  assert.equal((await loadSource(bytes, path.join(h.tempDir(t), 'same.png'))).image.width, 3);
  for (const [what, size] of [['width', { width: 4, height: 2 }], ['height', { width: 3, height: 3 }], ['both', { width: 4, height: 3 }]]) {
    embed.mock.mockImplementation(async () => size);
    const file = path.join(h.tempDir(t), 'drift.png');
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'drift.png cannot be read as a PNG image', file), what);
  }
});

test('a JPEG on the cap, and the progressive and wider-sample frames, are read', async (t) => {
  const on = await readSource(fileOf(t, 'on.jpg', jpegOf(8192, 8192)));
  assert.deepEqual([on.kind, on.image.width, on.image.height], ['jpg', 8192, 8192]);
  const small = await readSource(fileOf(t, 'small.jpg', jpegOf(300, 200, { frameHeader: frame(300, 200, { marker: 0xc2, components: 3 }) })));
  assert.deepEqual([small.image.width, small.image.height], [300, 200]);
  assert.deepEqual(jpegSize(jpegOf(300, 200, { frameHeader: frame(300, 200, { marker: 0xc2, components: 3 }) })), { width: 300, height: 200, decoded: 240000 });
  // Samples of 12 bits are held at twice the size, so a frame of 6,000 by 6,000 is 288,000,000 bytes.
  assert.equal(jpegSize(jpegOf(6000, 6000, { frameHeader: frame(6000, 6000, { precision: 12 }) })).decoded, 288000000);
  assert.equal(jpegSize(jpegOf(6000, 6000)).decoded, 144000000);
});

test('the JPEG header read walks past markers with fill bytes, stand-alone markers and long segments', () => {
  const app = (n) => segment(0xe1, Array(n).fill(0));
  const walked = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xff, 0xff, 0x01, 0xff, 0xd0]), app(60000), app(10000), frame(33, 22), Buffer.from([0xff, 0xd9])]);
  assert.deepEqual(jpegSize(walked), { width: 33, height: 22, decoded: 33 * 22 * 4 });
  // A DHT, a JPG and a DAC lie in the range of the frame markers and are not frames.
  const tables = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xc4, [0, 1, 2, 3]), segment(0xc8, Array(6).fill(0)), segment(0xcc, [0, 1]), frame(9, 7)]);
  assert.deepEqual(jpegSize(tables), { width: 9, height: 7, decoded: 252 });
  // A second SOI is a marker with no length, as is the TEM above it.
  assert.deepEqual(jpegSize(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xd8]), frame(9, 7)])), { width: 9, height: 7, decoded: 252 });
});

test('a JPEG whose frame header follows more than 1 MiB of segments at the 65,535 byte limit is read', async (t) => {
  // APP segments of 65,535 bytes less the 2 of the length, as a camera's EXIF, a large colour profile and thumbnails fill.
  const apps = (n) => Array.from({ length: n }, () => segment(0xe1, Array(65533).fill(0)));
  const bytes = jpegOf(40, 30, { before: apps(17) });
  const at = bytes.indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(at > 2 ** 20, `the frame header is at ${at}`);
  assert.deepEqual(jpegSize(bytes), { width: 40, height: 30, decoded: 4800 });
  const loaded = await readSource(fileOf(t, 'camera.jpg', bytes));
  assert.deepEqual([loaded.kind, loaded.image.width, loaded.image.height], ['jpg', 40, 30]);
  // The walk has no bound, so a header after 40 of them, some 2.5 MiB in, is read as well.
  assert.deepEqual(jpegSize(jpegOf(40, 30, { before: apps(40) })), { width: 40, height: 30, decoded: 4800 });
});

test('a JPEG with no frame header, or a truncated marker, is refused as unreadable', async (t) => {
  const embeds = spyOnEmbeds(t);
  const soi = Buffer.from([0xff, 0xd8, 0xff]);
  const cases = {
    'a start of scan before any frame': Buffer.concat([soi.subarray(0, 2), segment(0xda, [1, 1, 0, 0, 63, 0]), Buffer.alloc(20)]),
    'a frame header after the start of scan, in what is entropy-coded data': Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xda, [1, 1, 0, 0, 63, 0]), frame(10, 10)]),
    'an end of image before any frame': Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0]),
    'no markers at all': Buffer.concat([soi, Buffer.alloc(40, 0x41)]),
    'a byte that is not a marker': Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, [0, 0]), Buffer.from('bytes where a marker belongs')]),
    'a marker cut short': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]),
    'a segment that runs past the end': Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, Array(100).fill(0)).subarray(0, 50)]),
    'a segment length of 1': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0xff, 0xc0, 0x00, 0x0b, 8, 0, 1, 0, 1, 1, 1, 0x11, 0]),
    'a segment length of 0': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 8, 0, 1, 0, 1, 1, 1, 0x11, 0]),
    'a frame header cut short': Buffer.concat([Buffer.from([0xff, 0xd8]), frame(10, 10).subarray(0, 8)]),
    'a frame segment too short to hold its fields': Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xc0, [8, 0, 1, 0, 1]), segment(0xc4, [0, 1, 2, 3])]),
    'a stuffed zero where a marker belongs': Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x00, 0x02]), frame(10, 10)]),
    'a frame of width 0': jpegOf(0, 10, { frameHeader: frame(0, 10) }),
    'a frame of height 0': jpegOf(10, 0, { frameHeader: frame(10, 0) }),
    'a frame of no components': jpegOf(10, 10, { frameHeader: frame(10, 10, { components: 0 }) }),
  };
  for (const [what, bytes] of Object.entries(cases)) {
    const file = path.join(h.tempDir(t), 'odd.jpg');
    assert.equal(jpegSize(bytes), null, what);
    await assert.rejects(loadSource(bytes, file), refusal('unreadable', 'odd.jpg cannot be read as a JPG image', file), what);
  }
  assert.equal(embeds.calls(), 0);
});

// pdf-lib reads a JPEG's markers through a DataView of the whole buffer its bytes lie
// in, from that buffer's first byte, whatever part of it the bytes are.
test('a JPEG whose bytes are part of a longer buffer is read, and pdf-lib is given bytes that fill a buffer of their own', async (t) => {
  const embed = t.mock.method(PDFDocument.prototype, 'embedJpg');
  const good = jpegOf(300, 200);
  // The JPEG in a buffer made for it, which is not one Node shares, with other bytes
  // before it and after it.
  const within = (before, after) => {
    const buffer = Buffer.alloc(before + good.length + after, 0x41);
    good.copy(buffer, before);
    return buffer.subarray(before, before + good.length);
  };
  const cases = {
    'past the start of the buffer': [64, 0],
    'at the start of the buffer, with other bytes after': [0, 64],
    'in the middle of the buffer': [64, 64],
  };
  for (const [what, [before, after]] of Object.entries(cases)) {
    const bytes = within(before, after);
    assert.ok(bytes.equals(good), what);
    assert.deepEqual([bytes.byteOffset, bytes.buffer.byteLength], [before, before + good.length + after], what);
    const loaded = await loadSource(bytes, path.join(h.tempDir(t), 'part.jpg'));
    assert.deepEqual([loaded.kind, loaded.image.width, loaded.image.height], ['jpg', 300, 200], what);
    assert.equal(loaded.sha256, sha256Of(good), what);
    const given = embed.mock.calls.at(-1).arguments[0];
    assert.deepEqual([given.byteOffset, given.buffer.byteLength], [0, good.length], what);
    assert.ok(good.equals(given), what);
    // plan.js embeds the bytes loadSource returns, so they are the ones pdf-lib was given.
    assert.equal(loaded.image.bytes, given, what);
  }
  // Bytes that fill a buffer of their own are given as they are, with no copy.
  const whole = within(0, 0);
  assert.deepEqual([whole.byteOffset, whole.buffer.byteLength], [0, good.length]);
  const loaded = await loadSource(whole, path.join(h.tempDir(t), 'whole.jpg'));
  assert.equal(embed.mock.calls.at(-1).arguments[0], whole);
  assert.equal(loaded.image.bytes, whole);
});

test('a bundle whose documents hold an oversize PNG is refused when it is added, and nothing is embedded or written', async (t) => {
  const embeds = spyOnEmbeds(t);
  const big = fileOf(t, 'site plan.png', await tenThousandSquarePng());
  const message = tooLarge('site plan.png', ['10,000', '10,000'], '1,100,010,000');
  await assert.rejects(h.bundle.addDocument(big), refusal('too-large', message, big));
  const matter = h.newMatter(t);
  const [plain] = await h.onePagers(h.tempDir(t), 1);
  await assert.rejects(h.build(matter, h.plainInputs([plain, big])), refusal('too-large', message, big));
  assert.deepEqual(h.listTree(matter), []);
  // Neither the scratch document in documents.js nor plan.js's embed was reached.
  assert.equal(embeds.calls(), 0);
});

test('the generator\'s own photo, and JPEGs of the sizes of its 300 and 400 DPI scans, still read', async (t) => {
  const sources = [
    ['photo.png', photoPng(new Rng('1', 'image-size test')), 480, 320],
    ['scan-300.jpg', jpegOf(2480, 3507), 2480, 3507],
    ['scan-400.jpg', jpegOf(3307, 4677), 3307, 4677],
  ];
  for (const [name, bytes, width, height] of sources) {
    const loaded = await readSource(fileOf(t, name, bytes));
    assert.deepEqual([loaded.pageCount, loaded.image.width, loaded.image.height], [1, width, height], name);
  }
});

test('embedPng and embedJpg are called only in documents.js, after its header read, and in plan.js', () => {
  const root = path.join(__dirname, '..', '..');
  const calls = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/\.js$/.test(e.name) && /\.embed(Png|Jpg)\(/.test(fs.readFileSync(path.join(root, rel), 'utf8'))) calls.push(rel);
    }
  };
  for (const dir of ['engine', 'app']) walk(dir);
  assert.deepEqual(calls.sort(), ['engine/bundle/documents.js', 'engine/bundle/plan.js']);
  // plan.js embeds the images of the sources loadSource returned, as the build test above shows.
  const documents = fs.readFileSync(path.join(root, 'engine/bundle/documents.js'), 'utf8');
  assert.ok(documents.indexOf('imageSize(') > 0 && documents.indexOf('imageSize(') < documents.indexOf('.embedPng('));
});
