'use strict';

// Flate data written bit by bit, for the tests of the decode cap (build issue 34): the
// shapes pdf.js's own Flate decoder reads and zlib stops on.

const zlib = require('node:zlib');

// Bits written as deflate writes them, the first bit of each byte its lowest,
// after a zlib header.
class Bits {
  constructor() {
    this.out = [0x78, 0x9c];
    this.cur = 0;
    this.n = 0;
  }

  bits(v, k) {
    for (let i = 0; i < k; i++) {
      this.cur |= ((v >> i) & 1) << this.n;
      if (++this.n === 8) this.align();
    }
  }

  // A Huffman code, its first bit its highest.
  code(v, k) {
    for (let i = k - 1; i >= 0; i--) this.bits((v >> i) & 1, 1);
  }

  align() {
    if (!this.n) return;
    this.out.push(this.cur);
    this.cur = 0;
    this.n = 0;
  }

  bytes() {
    this.align();
    return Buffer.from(this.out);
  }
}

// Review-23's two shapes (B4 of the review of build issue 23): a zlib header, then a
// non-final stored block with LEN 0 and NLEN 0 ('empty stored'), or a fixed
// block whose first match, of length 3, reaches back 1 byte before the start,
// then an empty stored block to come back to a byte ('far distance'), then the
// raw deflate of body. zlib stops at the first block, and pdf.js reads on.
function lenient(body, shape) {
  const b = new Bits();
  if (shape === 'empty stored') {
    b.bits(0, 3);
    b.align();
    b.out.push(0, 0, 0, 0);
  } else if (shape === 'far distance') {
    b.bits(0, 1);
    b.bits(1, 2);
    b.code(0b0000001, 7);
    b.code(0, 5);
    b.code(0, 7);
    b.bits(0, 3);
    b.align();
    b.out.push(0, 0, 0xff, 0xff);
  } else {
    throw new Error(`no shape ${shape}`);
  }
  return Buffer.concat([b.bytes(), zlib.deflateRawSync(body)]);
}

// The codes deflate gives lengths, its first code at each length the next
// number after the last at the length before, doubled.
function codesOf(lengths) {
  const codes = [];
  for (let len = 1, next = 0; len <= 15; len++, next *= 2) for (const [v, l] of lengths.entries()) if (l === len) codes[v] = next++;
  return codes;
}

// A dynamic block's header, its code length codes all 3 bits long, 8 of them
// so that zlib takes the code as complete, or 5 bits when more than 8 are used,
// then the lengths of lit and dist, with 18 for each run of 11 or more zeros.
function dynamicHeader(b, lit, dist, last = 0) {
  const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const given = new Set([0, 18, ...lit, ...dist]);
  for (const s of order) if (given.size < 8) given.add(s);
  const used = [...given].sort((x, y) => x - y);
  const width = used.length <= 8 ? 3 : 5;
  const code = new Map(used.map((s, i) => [s, i]));
  b.bits(last, 1);
  b.bits(2, 2);
  b.bits(lit.length - 257, 5);
  b.bits(dist.length - 1, 5);
  b.bits(19 - 4, 4);
  for (const s of order) b.bits(code.has(s) ? width : 0, 3);
  const all = [...lit, ...dist];
  for (let i = 0; i < all.length; ) {
    let run = 0;
    while (all[i + run] === 0 && run < 138) run++;
    if (run >= 11) {
      b.code(code.get(18), width);
      b.bits(run - 11, 7);
      i += run;
    } else {
      b.code(code.get(all[i]), width);
      i++;
    }
  }
}

// A whole zlib stream that pdf.js's own loop reads otherwise than zlib: a
// dynamic block whose end code is 4 bits shorter than its longest code, ending
// with k literals 'a' and one 'e', then an empty stored block, the raw deflate
// of body and the Adler-32 of it all. pdf.js's loop reads ahead for the long
// codes and drops the whole bytes it read ahead at the stored block, and for k
// of 1 or 5 it then stops, while zlib reads the stream to its end.
function readAhead(body, k) {
  const b = new Bits();
  const lit = new Array(257).fill(0);
  Object.assign(lit, { 97: 2, 98: 3, 99: 4, 100: 5, 101: 5, 256: 1 });
  dynamicHeader(b, lit, [1]);
  const codes = codesOf(lit);
  for (const s of [...new Array(k).fill(97), 101]) b.code(codes[s], lit[s]);
  b.code(codes[256], 1);
  b.bits(0, 3);
  b.align();
  b.out.push(0, 0, 0xff, 0xff);
  const all = Buffer.concat([Buffer.from(`${'a'.repeat(k)}e`, 'latin1'), body]);
  let s1 = 1;
  let s2 = 0;
  for (const c of all) {
    s1 = (s1 + c) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  const adler = Buffer.alloc(4);
  adler.writeUInt32BE(((s2 << 16) | s1) >>> 0);
  return Buffer.concat([b.bytes(), zlib.deflateRawSync(body), adler]);
}

// Dynamic blocks that decode to nothing, the smallest pdf.js reads (F1 of
// review-34): 5 code length codes, a table of one code, the block's end, and
// that end alone. A zlib header, runs of them that each end on a byte to at
// least size bytes, and a last block of fixed codes that holds only its end.
// Gives the data and how many of the empty dynamic blocks it holds.
function emptyBlocks(size) {
  const b = new Bits();
  b.out = [];
  let each = 0;
  do {
    each++;
    b.bits(0, 1);
    b.bits(2, 2);
    b.bits(0, 5);
    b.bits(0, 5);
    b.bits(1, 4);
    // Code length codes for 16, 17, 18, 0 and 8: 18 and 8 of 1 bit each, so 8
    // is 0 and 18 is 1.
    for (const l of [0, 0, 1, 0, 1]) b.bits(l, 3);
    // 256 zeros, then 8 for the end code and 8 for the one distance code.
    b.code(1, 1);
    b.bits(138 - 11, 7);
    b.code(1, 1);
    b.bits(118 - 11, 7);
    b.code(0, 1);
    b.code(0, 1);
    b.code(0, 8);
  } while (b.n !== 0);
  const run = Buffer.from(b.out);
  const runs = Math.ceil(size / run.length);
  const end = new Bits();
  end.out = [];
  end.bits(1, 1);
  end.bits(1, 2);
  end.code(0, 7);
  return { data: Buffer.concat([Buffer.from([0x78, 0x9c]), ...new Array(runs).fill(run), end.bytes()]), blocks: each * runs };
}

module.exports = { Bits, lenient, readAhead, codesOf, dynamicHeader, emptyBlocks };
