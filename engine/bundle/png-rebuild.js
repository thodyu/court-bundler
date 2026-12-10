'use strict';

// The PNG pdf-lib is given in place of a PNG source (build issue 35). pdf-lib's decoder runs a
// handler for each chunk it knows, and a small file can make some of them loop or
// allocate past what the file says: each hIST chunk loops once for each colour of
// the palette whatever its own length, so the cost grows with the square of the
// file, and a PLTE chunk makes an array element for each of its bytes. A
// check for each handler would not end that, so pdf-lib is given a PNG built from
// the source's IHDR, last PLTE, last tRNS and image data alone, and an IEND. They
// are all the image needs: the decoder makes the same image from it as from the
// source, and no other chunk ever reaches it. The decoder replaces its palette and
// transparency at each chunk, so the last of each is the one it uses. They are held
// to the lengths the PNG specification gives, since the decoder makes an array
// element for each byte of a PLTE chunk, or of a tRNS chunk of colour type 3.
//
// Its own inflate never ends on a stream cut short: a file of 65 bytes, its chunks
// whole and its CRCs right, holds the first 8 bytes of a stream and hangs it for
// good. It builds the code tables of each dynamic block of a stream it reads, so a
// valid stream of very many such blocks takes it far longer than node's zlib takes.
// So pdf-lib is given a stream node's zlib wrote: the image data runs through node's
// inflate into its deflate at level 1, in pieces and not whole, with the inflated
// bytes counted on the way. The inflate throws on a stream cut short, and the count
// stops it as soon as it passes the bytes the header gives the rows. The PNG holds
// one IDAT of the deflate's output, written into the buffer of the whole PNG as it
// comes.
//
// An interlaced image is written plain (build issue 129). For an interlaced image the decoder
// makes a buffer of a row's bytes and two more for each row, which the rows of its
// seven passes pass at many widths at bit depths 1, 2 and 4 and for an image of 1, 2,
// 3, 5 or 9 rows at any depth. It then lost pixels without a word, or threw when a
// stored block crossed the end of the buffer. So between the inflate and the deflate
// the rows of each pass are put back where Adam7 puts them, with each row's filter
// undone, and the deflate is given the rows of the image in order, each with a filter
// byte of 0, and the PNG's IHDR says so. The decoder never meets an interlaced PNG,
// and the buffer it makes for a plain one is the bytes of the rows exactly. Of the
// image, the de-interlace holds the packed rows of the whole image once, with no
// filter bytes, and a line of the pass it is reading with the line before it. An image
// that is not interlaced is given to the deflate as it is, but for a check of the filter
// byte of each row: pdf-lib reads a type over 4 as the paeth filter, with pixels that no
// other decoder agrees on, so such an image, interlaced or not, is refused.

const zlib = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform, Writable } = require('node:stream');
const { ADAM7, PNG_COLOUR } = require('./image-size');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// What a chunk takes beyond its data: the length and type ahead, the CRC after.
const HEAD = 8;
const CRC = 4;
const IEND_CHUNK = 12;

// The data of the chunks before IEND, with their types. A PNG whose header pngSize
// has read and whose chunks it has walked has each chunk before IEND within the file.
function* chunksBeforeEnd(bytes) {
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (type === 'IEND') return;
    yield { type, data: bytes.subarray(at + 8, at + 8 + length) };
    at += 12 + length;
  }
}

// The data of the IDAT chunks, in order, as the inflate is written it. A run of small
// chunks is joined into pieces of this size, so a file of a million chunks of one byte
// is a few hundred writes to the inflate and not a million.
const PIECE = 16 * 1024;
function* imageData(bytes) {
  let small = [];
  let size = 0;
  for (const { type, data } of chunksBeforeEnd(bytes)) {
    if (type !== 'IDAT' || data.length === 0) continue;
    if (data.length >= PIECE) {
      if (size) yield Buffer.concat(small);
      [small, size] = [[], 0];
      yield data;
    } else {
      small.push(data);
      size += data.length;
      if (size >= PIECE) {
        yield Buffer.concat(small);
        [small, size] = [[], 0];
      }
    }
  }
  if (size) yield Buffer.concat(small);
}

// The code of the error the count gives when the image data inflates past the rows.
const PAST_ROWS = 'PNG_PAST_ROWS';

// The code of the error the de-interlace gives for a row whose filter type is over 4.
const BAD_FILTER = 'PNG_BAD_FILTER';

// The codes of the errors the image data causes, which are the only ones a source is
// refused for: the count's own, the de-interlace's, and the three zlib codes of a
// stream the inflate cannot read. Any other error is not the data's, whatever its
// code: a failed allocation, Z_MEM_ERROR, Z_STREAM_ERROR and a TypeError are faults of
// the machine or of the code. Refused as an unreadable file, they would tell the
// person their file is bad when it is not, and hide the fault, so each is thrown as
// itself.
const DATA_ERRORS = new Set([PAST_ROWS, BAD_FILTER, 'Z_DATA_ERROR', 'Z_BUF_ERROR', 'Z_NEED_DICT']);

function isDataError(error) {
  return Boolean(error) && DATA_ERRORS.has(error.code);
}

// The seven passes of an interlaced PNG: the first column and row of each, and the step
// between its columns and between its rows. It is the table image-size.js counts the rows
// with, which holds BigInts, as numbers.
const PASSES = ADAM7.map((pass) => pass.map(Number));

// The error for a row whose filter type is over 4, which is the data's.
const badFilter = (type) => Object.assign(new Error(`a row has the filter type ${type}`), { code: BAD_FILTER });

// The paeth predictor of the PNG specification.
function paeth(a, b, c) {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// Undoes the filter of a line in place. The line is a filter byte and the row's bytes,
// `length` of them in all, and above is the unfiltered line before it in its pass, all
// zeros for the first. step is the bytes of a pixel, 1 for a pixel of under 8 bits. A
// byte of a Uint8Array wraps at 256 as the specification asks. A type over 4 is an
// error the data causes.
function unfilter(line, above, length, step) {
  const type = line[0];
  if (type > 4) throw badFilter(type);
  if (type === 1) {
    for (let i = step + 1; i < length; i++) line[i] += line[i - step];
  } else if (type === 2) {
    for (let i = 1; i < length; i++) line[i] += above[i];
  } else if (type === 3) {
    for (let i = 1; i < length; i++) line[i] += ((i > step ? line[i - step] : 0) + above[i]) >> 1;
  } else if (type === 4) {
    for (let i = 1; i < length; i++) line[i] += i > step ? paeth(line[i - step], above[i], above[i - step]) : above[i];
  }
}

// The stage of the pipeline for an image that is not interlaced. It gives the inflated
// rows on as they are, and throws for a row whose filter type is over 4. pdf-lib reads
// such a row as filtered by the paeth predictor, with pixels that no decoder agrees on, so
// the image would be read with a part of it lost. length is the bytes of a line, the filter
// byte and the row.
function checkFilters(length) {
  return async function* (source) {
    // Where the next filter byte lies in the piece, carried across pieces.
    let next = 0;
    for await (const piece of source) {
      for (; next < piece.length; next += length) if (piece[next] > 4) throw badFilter(piece[next]);
      next -= piece.length;
      yield piece;
    }
  };
}

// Copies the bytes of source from `from` to `to` into target at `at`, and gives how many.
// A line of a narrow image is a few bytes, and for a few bytes a loop is faster than the
// call of Buffer.copy, which a very tall narrow image makes for each of its rows, once on
// the way in and once on the way out.
function copyBytes(source, from, to, target, at) {
  if (to - from > 32) return source.copy(target, at, from, to);
  for (let i = from; i < to; i++) target[at + i - from] = source[i];
  return to - from;
}

// The stage of the pipeline that undoes the interlace of an image width by height pixels,
// at bits a pixel. It is given the inflated rows of the seven passes, in pieces, and gives
// the rows of the image in order, each with a filter byte of 0, once the last pass has
// ended. It holds the packed rows of the image, with no filter bytes, and two lines of the
// pass it reads. It does not check that the rows reach the last pass, which the count of
// the inflated bytes does when it refuses the image. Pieces of 256 KiB, as the inflate's.
function deinterlace(width, height, bits) {
  const rowBytes = Math.ceil((width * bits) / 8);
  // The bytes of a line of a pass: its filter byte and its row.
  const lineOf = (pass) => 1 + Math.ceil((pass.across * bits) / 8);
  const step = Math.max(1, bits >> 3);
  const passes = PASSES.map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, across: Math.ceil((width - x0) / dx), down: Math.ceil((height - y0) / dy) })).filter((pass) => pass.across > 0 && pass.down > 0);
  const mask = (1 << bits) - 1;
  return async function* (source) {
    const image = Buffer.alloc(rowBytes * height);
    let line = Buffer.alloc(1 + rowBytes);
    let above = Buffer.alloc(1 + rowBytes);
    let at = 0;
    let row = 0;
    let filled = 0;
    // The bytes of the line being read.
    let length = lineOf(passes[0]);
    // Puts the pixels of the line, unfiltered, in the rows of the image.
    const place = ({ x0, y0, dx, dy, across }) => {
      const base = (y0 + row * dy) * rowBytes;
      for (let i = 0; i < across; i++) {
        const x = x0 + i * dx;
        if (bits >= 8) {
          for (let k = 0; k < step; k++) image[base + x * step + k] = line[1 + i * step + k];
        } else {
          const from = i * bits;
          const to = x * bits;
          image[base + (to >> 3)] |= ((line[1 + (from >> 3)] >> (8 - bits - (from & 7))) & mask) << (8 - bits - (to & 7));
        }
      }
    };
    for await (const piece of source) {
      for (let from = 0; from < piece.length && at < passes.length; ) {
        const taken = copyBytes(piece, from, Math.min(piece.length, from + length - filled), line, filled);
        from += taken;
        filled += taken;
        if (filled < length) continue;
        unfilter(line, above, length, step);
        place(passes[at]);
        const done = line;
        line = above;
        above = done;
        filled = 0;
        if (++row === passes[at].down) {
          row = 0;
          above.fill(0);
          at++;
          length = at < passes.length ? lineOf(passes[at]) : 0;
        }
      }
    }
    const perPiece = Math.max(1, Math.floor((1 << 18) / (1 + rowBytes)));
    for (let y = 0; y < height; y += perPiece) {
      const rowsHere = Math.min(perPiece, height - y);
      const out = Buffer.alloc(rowsHere * (1 + rowBytes));
      for (let r = 0; r < rowsHere; r++) copyBytes(image, (y + r) * rowBytes, (y + r + 1) * rowBytes, out, r * (1 + rowBytes) + 1);
      yield out;
    }
  };
}

// Runs the image data of bytes through the inflate and the deflate at level 1, and
// gives each piece of the deflate's output to sink. between is the stages the rows run
// through between the two, which are async generator functions: deinterlace for an
// interlaced image and checkFilters for one that is not.
// It is false if the inflate gives an error the data causes (isDataError) or the inflated
// length is not rows, and any other error is thrown. The pieces are of 256 KiB, which
// gave a lower peak for a noisy image near the cap than pieces of 16 KiB did.
async function inflateAndDeflate(bytes, rows, sink, between = []) {
  let counted = 0;
  const count = new Transform({
    transform(piece, _encoding, done) {
      counted += piece.length;
      done(counted > rows ? Object.assign(new Error('the image data inflates to more than the rows'), { code: PAST_ROWS }) : null, piece);
    },
  });
  const collect = new Writable({
    write(piece, _encoding, done) {
      sink(piece);
      done();
    },
  });
  const chunkSize = 1 << 18;
  try {
    await pipeline(Readable.from(imageData(bytes), { objectMode: false }), zlib.createInflate({ chunkSize }), count, ...between, zlib.createDeflate({ level: 1, chunkSize }), collect);
  } catch (error) {
    if (isDataError(error)) return false;
    throw error;
  }
  return counted === rows;
}

// Whether the palette and transparency lengths are those the PNG specification gives:
// 3 bytes an entry and 256 entries at most for a PLTE, and for a tRNS 256 bytes at most
// for colour type 3, 2 for colour type 0 and 6 for colour type 2. A tRNS of colour type
// 4 or 6 is not kept, so it is not asked about. An image of colour type 3 with no PLTE
// chunk does not fit either: the decoder reads its colours from the chunk and throws a
// TypeError without one.
function lengthsFit(colourType, plte, trns) {
  if (colourType === 3 && !plte) return false;
  if (plte && (plte.length % 3 !== 0 || plte.length > 768)) return false;
  if (!trns) return true;
  if (colourType === 3) return trns.length <= 256;
  return trns.length === (colourType === 0 ? 2 : 6);
}

// Writes a chunk at `at` of out, with its CRC, and gives where the next one starts.
function put(out, at, type, data) {
  out.writeUInt32BE(data.length, at);
  out.write(type, at + 4, 'latin1');
  const end = at + HEAD + data.copy(out, at + HEAD);
  out.writeUInt32BE(zlib.crc32(out.subarray(at + 4, end)) >>> 0, end);
  return end + CRC;
}

// The PNG built from bytes, a PNG whose header pngSize has read and whose chunks it
// has walked, and whose decode is under the cap (documents.js refuses one that is not
// before this is called). rows is what pngSize gives. An interlaced image is built as a
// plain one (the last paragraph of the header comment). It is null when the image data does not
// inflate to rows bytes, a row has a filter type over 4, the
// palette or transparency has a length the colour type does not allow, or an image of
// colour type 3 has no palette. Any error the data does not cause (isDataError) is
// thrown as itself.
async function rebuildPng(bytes, rows) {
  let ihdr;
  let plte;
  let trns;
  for (const { type, data } of chunksBeforeEnd(bytes)) {
    if (type === 'IHDR') ihdr = data;
    else if (type === 'PLTE') plte = data;
    // The decoder reads a tRNS only for colour types 0, 2 and 3.
    else if (type === 'tRNS' && ihdr[9] !== 4 && ihdr[9] !== 6) trns = data;
  }
  if (!lengthsFit(ihdr[9], plte, trns)) return null;
  // An interlaced image is given to the deflate as plain rows, each with a filter byte, and
  // its header says it is not interlaced. The source's header is not changed.
  const interlaced = ihdr[12] === 1;
  const bits = PNG_COLOUR.get(ihdr[9]).samples * ihdr[8];
  const [width, height] = [ihdr.readUInt32BE(0), ihdr.readUInt32BE(4)];
  const written = interlaced ? (Math.ceil((width * bits) / 8) + 1) * height : rows;
  if (interlaced) {
    ihdr = Buffer.from(ihdr);
    ihdr[12] = 0;
  }
  const sizeOf = (data) => (data ? HEAD + data.length + CRC : 0);
  const idat = SIGNATURE.length + sizeOf(ihdr) + sizeOf(plte) + sizeOf(trns);
  // The deflate's output for the written bytes is at most a few bytes in a thousand past
  // them, so this holds it. A buffer grows to hold what it cannot.
  let out = Buffer.allocUnsafe(idat + HEAD + written + (written >> 8) + 1024 + CRC + IEND_CHUNK);
  let end = idat + HEAD;
  const sink = (piece) => {
    if (end + piece.length + CRC + IEND_CHUNK > out.length) {
      const grown = Buffer.allocUnsafe(out.length + piece.length + (out.length >> 1));
      out.copy(grown, 0, 0, end);
      out = grown;
    }
    end += piece.copy(out, end);
  };
  if (!(await inflateAndDeflate(bytes, rows, sink, interlaced ? [deinterlace(width, height, bits)] : [checkFilters(1 + Math.ceil((width * bits) / 8))]))) return null;
  let at = SIGNATURE.copy(out);
  at = put(out, at, 'IHDR', ihdr);
  if (plte) at = put(out, at, 'PLTE', plte);
  if (trns) at = put(out, at, 'tRNS', trns);
  out.writeUInt32BE(end - idat - HEAD, idat);
  out.write('IDAT', idat + 4, 'latin1');
  out.writeUInt32BE(zlib.crc32(out.subarray(idat + 4, end)) >>> 0, end);
  put(out, end + CRC, 'IEND', Buffer.alloc(0));
  const length = end + CRC + IEND_CHUNK;
  // An image that compresses well leaves most of the buffer unused: copy it out, so
  // the PNG does not hold the room for rows bytes.
  return out.length - length > length >> 4 ? Buffer.from(out.subarray(0, length)) : out.subarray(0, length);
}

// unfilter is shared with the app icon's PNG reader (tools/lib/icon.js, build issue 206).
module.exports = { rebuildPng, isDataError, unfilter };
