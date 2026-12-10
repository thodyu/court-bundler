'use strict';

// The bytes a Flate stream decodes to as pdf.js decodes it, counted (B4 of the
// review of build issues 23, 34). pdf.js reads Flate with a decoder of its own, which reads
// on where zlib stops: a stored block with LEN 0 and NLEN 0, a match that reaches
// back before the start of the output, a code table that is not complete or has
// too many codes, and a length or distance code zlib does not know. So the scan
// counts Flate with this port of its block loop, which reads each such shape as
// pdf.js reads it.
//
// Ported from the block loop of FlateStream (readBlock, getBits, getCode and
// generateHuffmanTable) in pdf.js 6.4.299, src/core/flate_stream.js, as built in
// pdfjs-dist/legacy/build/pdf.worker.mjs. Copyright 2024 Mozilla Foundation,
// under the Apache License, Version 2.0, whose text is the LICENSE file of the
// pdfjs-dist package. The changes: it counts the bytes rather than keeping them,
// unless asked to hold them, and stops just past a cap. It finds a code from the
// lengths without pdf.js's table of 2 to the longest length entries, which a
// block of a few bytes can make, but gives the code pdf.js's table gives for
// every input. A block cut short counts what it wrote before the cut, which
// pdf.js writes into its buffer too.
//
// pdf.js reads a Flate stream through the platform's decompressor first, which
// is zlib, and through this loop when that fails (asyncGetBytes). The two read
// the bits before a stored block differently: pdf.js's loop drops the whole
// bytes it read ahead, and zlib reads them. Where that happens, the count is
// made a second time reading them as zlib does, which reads on past every place
// zlib stops, and the most is taken. Every other step reads as zlib does or
// reads on where zlib stops, so the count is never less than zlib's.

const CODE_LEN_CODE_MAP = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
// Each length code's extra bits and base, as pdf.js keeps them, extra << 16 |
// base. Codes 286 and 287 give 258, as in pdf.js.
const LENGTH_DECODE = [
  0x00003, 0x00004, 0x00005, 0x00006, 0x00007, 0x00008, 0x00009, 0x0000a, 0x1000b, 0x1000d, 0x1000f, 0x10011, 0x20013, 0x20017, 0x2001b, 0x2001f, 0x30023, 0x3002b, 0x30033, 0x3003b, 0x40043, 0x40053, 0x40063, 0x40073, 0x50083,
  0x500a3, 0x500c3, 0x500e3, 0x00102, 0x00102, 0x00102,
];
// Each distance code's extra bits and base. pdf.js has none for codes 30 and 31,
// so a dynamic block that gives one copies from a distance of 0.
const DIST_DECODE = [
  0x00001, 0x00002, 0x00003, 0x00004, 0x10005, 0x10007, 0x20009, 0x2000d, 0x30011, 0x30019, 0x40021, 0x40031, 0x50041, 0x50061, 0x60081, 0x600c1, 0x70101, 0x70181, 0x80201, 0x80301, 0x90401, 0x90601, 0xa0801, 0xa0c01, 0xb1001,
  0xb1801, 0xc2001, 0xc3001, 0xd4001, 0xd6001,
];

// What flateCount throws to stop, where pdf.js throws.
const BAD = new Error('bad encoding in flate stream');

// The longest code a table may have.
const MOST_BITS = 15;
// The longest stored block held a byte at a time.
const SHORT_BLOCK = 64;

// The code table of the lengths given, as pdf.js's generateHuffmanTable makes
// it: maxLen, how many bits it reads ahead, and for each length its first code,
// how many codes it has and their symbols in order. pdf.js gives each code the
// next number at its length, keeps its low bits only, and fills its table from
// the shortest length to the longest, so where codes share entries, as too many
// codes make them, the longest code wins, and of codes of one length the last.
// prefixFree: whether every code fits its length, so no two share an entry. The
// table is made in t, room that newTable gives, so that a stream of many small
// blocks makes no new arrays for each.
function table(lengths, t, steps) {
  let maxLen = 0;
  for (const l of lengths) if (l > maxLen) maxLen = l;
  t.counts.fill(0);
  for (const l of lengths) t.counts[l]++;
  t.offsets[1] = 0;
  t.prefixFree = true;
  for (let len = 1, code = 0; len <= maxLen; len++, code *= 2) {
    t.starts[len] = code;
    t.offsets[len + 1] = t.offsets[len] + t.counts[len];
    code += t.counts[len];
    if (code > 2 ** len) t.prefixFree = false;
  }
  t.next.set(t.offsets);
  for (let val = 0; val < lengths.length; val++) if (lengths[val]) t.symbols[t.next[lengths[val]]++] = val;
  // The lengths that have codes, the longest first.
  t.present = 0;
  for (let len = maxLen; len >= 1; len--) if (t.counts[len]) t.lengths[t.present++] = len;
  t.maxLen = maxLen;
  t.size = 2 ** maxLen;
  t.lookups = 0;
  t.kept = null;
  steps.n += lengths.length + MOST_BITS;
  return t;
}

// Room for a table of up to 320 codes, as a dynamic block's literals and
// distances are at most.
const newTable = () => ({
  counts: new Int32Array(MOST_BITS + 1),
  starts: new Int32Array(MOST_BITS + 1),
  offsets: new Int32Array(MOST_BITS + 2),
  next: new Int32Array(MOST_BITS + 2),
  symbols: new Int32Array(320),
  lengths: new Int32Array(MOST_BITS),
  room: null,
});

// The entry pdf.js's table of t gives for the bits of codeBuf, read from the
// lowest: a code's length << 16 | its symbol, or 0 where it has none. Each
// entry found is kept once t has been looked up more than a sixteenth of the
// entries of pdf.js's table, so making the room for them costs at most 16
// steps for each lookup before it, and each lookup after it costs one where
// the entry is kept.
function lookup(t, codeBuf, steps) {
  const at = codeBuf & (t.size - 1);
  if (t.kept) {
    steps.n++;
    if (t.kept[at] !== -1) return t.kept[at];
  } else if (++t.lookups > t.size >> 4) {
    t.room = t.room || new Int32Array(2 ** MOST_BITS);
    t.kept = t.room.subarray(0, t.size).fill(-1);
    steps.n += t.size;
  }
  const code = found(t, codeBuf, steps);
  if (t.kept) t.kept[at] = code;
  return code;
}

// lookup's entry, found from the lengths. Where no two codes share an entry,
// the one code whose bits begin codeBuf, found a length at a time. Otherwise,
// of the codes whose bits begin it, the longest, and of those the last.
function found(t, codeBuf, steps) {
  if (t.prefixFree) {
    for (let l = 1, code = 0; l <= t.maxLen; l++) {
      code = code * 2 + ((codeBuf >> (l - 1)) & 1);
      const i = code - t.starts[l];
      steps.n++;
      if (i >= 0 && i < t.counts[l]) return (l << 16) | t.symbols[t.offsets[l] + i];
    }
    return 0;
  }
  // The first maxLen bits of codeBuf, the first the highest, as codes are read.
  const first = REVERSED[codeBuf & 0x7fff] >> (MOST_BITS - t.maxLen);
  for (let k = 0; k < t.present; k++) {
    const l = t.lengths[k];
    // Which code of length l, counted from its first, matches the first l bits,
    // its number wrapped to l bits, and the last of the codes that wrap to it.
    const j = ((first >> (t.maxLen - l)) - t.starts[l]) & ((1 << l) - 1);
    steps.n++;
    if (j < t.counts[l]) return (l << 16) | t.symbols[t.offsets[l] + j + (((t.counts[l] - 1 - j) >> l) << l)];
  }
  return 0;
}

// Each number of 15 bits with its bits in the other order.
const REVERSED = (() => {
  const r = new Uint16Array(2 ** MOST_BITS);
  for (let x = 1; x < r.length; x++) r[x] = (r[x >> 1] >> 1) | ((x & 1) << (MOST_BITS - 1));
  return r;
})();

// The fixed tables of a block of type 1. pdf.js's fixed distance table has no
// entry for codes 30 and 31, as a length of 0 gives none.
const FIXED_LIT = (() => {
  const l = new Uint8Array(288);
  l.fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
  return table(l, newTable(), { n: 0 });
})();
const FIXED_DIST = table(new Uint8Array(32).fill(5, 0, 30), newTable(), { n: 0 });

// The bytes data decodes to as pdf.js decodes it, counted up to just past cap.
// hold: keep the bytes, for a filter after this one. zlibBits: read the bits
// before a stored block as zlib does. stepsLeft: the most steps it may take
// (F1 of review-34). Gives { length, bytes, read, steps, split, copied }: bytes
// is null unless held, read is how many bytes of data were read, steps how much
// work the loop did, split whether a stored block came where zlib reads its
// bits otherwise, and copied how many bytes a held count copied from a match
// or a stored block, each of which is a step among steps (build issue 139), nought
// unless held. Past the cap it stops at once, within the block it is in, and
// its steps are at most a multiple of the data's length, and the bytes it holds
// more (see the tests). Past stepsLeft it stops too, at the next code or block
// it reads, so steps passes stepsLeft by at most the work of one code, or of
// one block's header, tables or stored bytes, and its count is cut short.
function flateCount(data, cap, { hold = false, zlibBits = false, stepsLeft = Infinity } = {}) {
  const steps = { n: 0 };
  const end = data.length;
  let at = 0;
  let codeBuf = 0;
  let codeSize = 0;
  let length = 0;
  let out = hold ? new Uint8Array(Math.min(cap + 1, 2 ** 16)) : null;
  let split = false;
  let copied = 0;
  const done = () => ({ length, bytes: hold ? out.subarray(0, Math.min(length, out.length)) : null, read: at, steps: steps.n, split, copied });
  if (end < 2 || (data[0] & 0x0f) !== 0x08 || ((data[0] << 8) + data[1]) % 31 !== 0 || data[1] & 0x20) return done();
  at = 2;
  // Room for a dynamic block's tables and lengths, made once for the stream.
  const rooms = { codeLen: newTable(), lit: newTable(), dist: newTable() };
  const codeLenCodeLengths = new Uint8Array(CODE_LEN_CODE_MAP.length);
  const allLengths = new Uint8Array(320);
  // Room in out for n more bytes, grown as pdf.js grows its buffer, at most to
  // just past the cap.
  const room = (n) => {
    if (length + n <= out.length) return;
    let size = out.length;
    while (size < length + n) size *= 2;
    const grown = new Uint8Array(Math.min(size, cap + 1 + n));
    grown.set(out.subarray(0, length));
    out = grown;
  };
  const getBits = (bits) => {
    while (codeSize < bits) {
      if (at >= end) throw BAD;
      codeBuf |= data[at++] << codeSize;
      codeSize += 8;
      steps.n++;
    }
    const b = codeBuf & ((1 << bits) - 1);
    codeBuf >>= bits;
    codeSize -= bits;
    return b;
  };
  const getCode = (t) => {
    while (codeSize < t.maxLen && at < end) {
      codeBuf |= data[at++] << codeSize;
      codeSize += 8;
      steps.n++;
    }
    const code = lookup(t, codeBuf, steps);
    const len = code >> 16;
    if (len < 1 || codeSize < len) throw BAD;
    codeBuf >>= len;
    codeSize -= len;
    return code & 0xffff;
  };
  try {
    for (let last = false; !last && length <= cap && steps.n <= stepsLeft; ) {
      let hdr;
      try {
        hdr = getBits(3);
      } catch {
        break;
      }
      last = Boolean(hdr & 1);
      hdr >>= 1;
      if (hdr === 0) {
        if (codeSize >= 8) {
          split = true;
          if (zlibBits) at -= codeSize >> 3;
        }
        if (at + 4 > end) {
          at = end;
          break;
        }
        const blockLen = data[at] | (data[at + 1] << 8);
        const check = data[at + 2] | (data[at + 3] << 8);
        at += 4;
        if (check !== (~blockLen & 0xffff) && (blockLen !== 0 || check !== 0)) throw BAD;
        codeBuf = 0;
        codeSize = 0;
        const given = Math.min(blockLen, end - at);
        if (hold) {
          room(blockLen);
          // A short block is copied a byte at a time, since a view of the data
          // for each would cost many steps' time (F1 of review-34).
          if (given > SHORT_BLOCK) out.set(data.subarray(at, at + given), length);
          else for (let k = 0; k < given; k++) out[length + k] = data[at + k];
          if (given < blockLen) out.fill(0, length + given, length + blockLen);
          steps.n += blockLen;
          copied += blockLen;
        }
        steps.n++;
        length += blockLen;
        at += given;
        if (given < blockLen || (blockLen === 0 && at >= end)) last = true;
        continue;
      }
      let lit;
      let dist;
      if (hdr === 1) {
        lit = FIXED_LIT;
        dist = FIXED_DIST;
      } else if (hdr === 2) {
        const numLitCodes = getBits(5) + 257;
        const numDistCodes = getBits(5) + 1;
        const numCodeLenCodes = getBits(4) + 4;
        codeLenCodeLengths.fill(0);
        for (let i = 0; i < numCodeLenCodes; i++) codeLenCodeLengths[CODE_LEN_CODE_MAP[i]] = getBits(3);
        const codeLenTable = table(codeLenCodeLengths, rooms.codeLen, steps);
        const codes = numLitCodes + numDistCodes;
        const codeLengths = allLengths.subarray(0, codes);
        for (let i = 0, len = 0; i < codes; ) {
          const code = getCode(codeLenTable);
          let bitsLength;
          let bitsOffset;
          let what;
          if (code === 16) {
            bitsLength = 2;
            bitsOffset = 3;
            what = len;
          } else if (code === 17) {
            bitsLength = 3;
            bitsOffset = 3;
            what = len = 0;
          } else if (code === 18) {
            bitsLength = 7;
            bitsOffset = 11;
            what = len = 0;
          } else {
            codeLengths[i++] = len = code;
            continue;
          }
          const repeat = getBits(bitsLength) + bitsOffset;
          codeLengths.fill(what, i, i + repeat);
          i += repeat;
          steps.n += repeat;
        }
        lit = table(codeLengths.subarray(0, numLitCodes), rooms.lit, steps);
        dist = table(codeLengths.subarray(numLitCodes, codes), rooms.dist, steps);
      } else {
        throw BAD;
      }
      while (steps.n <= stepsLeft) {
        let code1 = getCode(lit);
        if (code1 < 256) {
          if (hold) {
            room(1);
            out[length] = code1;
          }
          length++;
          if (length > cap) break;
          continue;
        }
        if (code1 === 256) break;
        code1 = LENGTH_DECODE[code1 - 257];
        let code2 = code1 >> 16;
        if (code2 > 0) code2 = getBits(code2);
        const len = (code1 & 0xffff) + code2;
        code1 = DIST_DECODE[getCode(dist)];
        code2 = code1 >> 16;
        if (code2 > 0) code2 = getBits(code2);
        const back = (code1 & 0xffff) + code2;
        if (hold) {
          room(len);
          // A match that reaches before the start copies 0, as pdf.js's buffer
          // gives nothing there.
          for (let k = 0; k < len; k++) out[length + k] = length + k - back >= 0 ? out[length + k - back] : 0;
          steps.n += len;
          copied += len;
        }
        length += len;
        if (length > cap) break;
      }
    }
  } catch (error) {
    if (error !== BAD) throw error;
  }
  return done();
}

module.exports = { flateCount };
