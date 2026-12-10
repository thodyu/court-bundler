'use strict';

// The bytes a PNG or TIFF predictor gives of a layer's bytes, as pdf.js gives
// them. pdf.js reads /BPC before /BitsPerComponent, takes any /Colors and any
// /Columns, writes a whole row for each row it reads, a short last row
// included, and gives an empty stream for a predictor it does not know. So the
// scan, the page cap and the paint check undo a predictor with this port, which
// reads each parameter as pdf.js reads it.
//
// Ported from PredictorStream (its constructor, readBlockTiff and readBlockPng)
// in pdf.js 6.4.299, src/core/predictor_stream.js, as built in
// pdfjs-dist/legacy/build/pdf.worker.mjs from line 16514. Copyright 2024
// Mozilla Foundation, under the Apache License, Version 2.0, whose text is the
// LICENSE file of the pdfjs-dist package. The changes: it works out the length
// of its output before it allocates it, and throws past a cap without
// allocating it. It writes every row into one buffer of that length, where
// pdf.js grows its buffer a row at a time, and reads each row and the row above
// it where they lie, where pdf.js takes a view of each. A short last row is the
// end of the input, so it reads undefined past its end there, as pdf.js's view
// does. A parameter that is there but is not a number, a /Colors, bits or
// /Columns that is not a whole number or is below 1 once pdf.js has read 0 as
// its default, bits past 16, and a row longer than pdf.js's 32-bit sums hold
// are refused as unreadable, since pdf.js reads each of them in a way no court
// document needs. A PNG row of a type pdf.js does not know ends the output after
// the rows before it, where pdf.js throws.

const { PDFBool, PDFHexString, PDFNull, PDFNumber, PDFString } = require('pdf-lib');

// The keys of /DecodeParms the predictor reads.
const KEYS = ['Predictor', 'Colors', 'BPC', 'BitsPerComponent', 'Columns'];

// The filters pdf.js undoes a predictor after (makeFilter). It reads no
// predictor after any other.
const FILTERS = ['FlateDecode', 'Fl', 'LZWDecode', 'LZW'];

// What a parameter that is there but is not a number reads as.
const NOT_A_NUMBER = 'not a number';

// A parameter as the port takes it, from pdf-lib's object, a reference already
// followed: a number as itself, null where pdf.js's `|| default` reads the
// default (null, false and an empty string), NOT_A_NUMBER for any other value,
// and undefined where the key is not there.
function parameterOf(v) {
  if (v === undefined) return undefined;
  if (v instanceof PDFNumber) return v.asNumber();
  if (v === PDFNull || v === PDFBool.False || ((v instanceof PDFString || v instanceof PDFHexString) && v.asString() === '')) return null;
  return NOT_A_NUMBER;
}

// The code of the error the port throws for parameters it refuses as unreadable.
const UNREADABLE_PARMS = 'PREDICTOR_UNREADABLE';
// The code of the error the port throws at a PNG row of a type pdf.js does not
// know, which carries the rows before it as bytes.
const ROW_TYPE = 'PREDICTOR_ROW_TYPE';

// The error for a parameter, key, read as v, where pdf.js's predictor is read
// here only for a value that is limit.
const unreadable = (key, v, limit) => Object.assign(new Error(`/${key} ${v} in /DecodeParms, where the predictor is read only for ${limit}`), { code: UNREADABLE_PARMS });

// The predictor that params set, each a value as pdf.js's Dict.get gives it, a
// key that is not there undefined: null where none is set and the bytes pass on
// as they are, { empty: true } where pdf.js refuses the predictor and gives an
// empty stream, and otherwise its shape. Each value is read with pdf.js's
// `|| default`, so 0, null and false read as the default, and /BPC, where it is
// there, is read in place of /BitsPerComponent.
function predictorOf(params) {
  const predictor = params.Predictor || 1;
  if (typeof predictor !== 'number') throw unreadable('Predictor', predictor, 'a number');
  if (predictor <= 1) return null;
  if (predictor !== 2 && (predictor < 10 || predictor > 15)) return { empty: true };
  const value = (key, v, fallback, most) => {
    const n = v || fallback;
    if (!Number.isInteger(n) || n < 1 || n > most) throw unreadable(key, n, most === Infinity ? 'a whole number of 1 or more' : `a whole number from 1 to ${most}`);
    return n;
  };
  const colors = value('Colors', params.Colors, 1, Infinity);
  const bits = value(params.BPC === undefined ? 'BitsPerComponent' : 'BPC', params.BPC === undefined ? params.BitsPerComponent : params.BPC, 8, 16);
  const columns = value('Columns', params.Columns, 1, Infinity);
  // pdf.js works a row's length out in 32 bits, so a longer one wraps.
  if (columns * colors * bits + 7 > 2 ** 31 - 1) throw unreadable('Columns', columns, `a row of at most ${2 ** 31 - 1} bits, where it gives ${columns * colors * bits + 7} with /Colors ${colors} and ${bits} bits`);
  return { tiff: predictor === 2, colors, bits, columns, pixBytes: (colors * bits + 7) >> 3, rowBytes: (columns * colors * bits + 7) >> 3 };
}

// How many rows the predictor of shape reads of bytes, as pdf.js reads them: a
// TIFF row of rowBytes bytes, a PNG row of a row type and rowBytes bytes, the
// last of either short, and no PNG row with no bytes after its type. bytes may
// be a length only, when no row type is read. Of bytes themselves, a PNG row of
// a type pdf.js does not know ends the rows before it, and bad is set.
function rowsOf(shape, bytes) {
  const n = typeof bytes === 'number' ? bytes : bytes.length;
  if (shape.tiff) return { rows: Math.ceil(n / shape.rowBytes), bad: false };
  const whole = Math.floor(n / (shape.rowBytes + 1));
  const all = whole + (n - whole * (shape.rowBytes + 1) >= 2 ? 1 : 0);
  if (typeof bytes === 'number') return { rows: all, bad: false };
  for (let r = 0; r < all; r++) if (bytes[r * (shape.rowBytes + 1)] > 4) return { rows: r, bad: true };
  return { rows: all, bad: false };
}

// The length of what the predictor of shape gives of bytes, or of a length.
const predictedLength = (shape, bytes) => (shape.empty ? 0 : rowsOf(shape, bytes).rows * shape.rowBytes);

// The bytes the predictor of shape gives of bytes, as pdf.js gives them. Past
// cap it throws over(length), given the length it would give, before it allocates. At a PNG row of a type pdf.js does
// not know it throws ROW_TYPE's code, with the rows before it as bytes.
function unpredicted(bytes, shape, { cap = Infinity, over } = {}) {
  if (shape.empty) return new Uint8Array(0);
  const { rows, bad } = rowsOf(shape, bytes);
  const length = rows * shape.rowBytes;
  if (length > cap) throw over(length);
  const buffer = module.exports.room(length);
  if (shape.tiff) readTiff(shape, bytes, rows, buffer);
  else readPng(shape, bytes, rows, buffer);
  if (bad) {
    const type = bytes[rows * (shape.rowBytes + 1)];
    throw Object.assign(new Error(`unknown PNG predictor row type ${type}`), { code: ROW_TYPE, bytes: buffer });
  }
  return buffer;
}

// The output's room, allocated here alone so a test can see how much is asked for.
const room = (length) => new Uint8Array(length);

// The rows of a TIFF predictor, written into buffer, each as readBlockTiff
// writes it, rawBytes[i] read as bytes[src + i], and compArray made once and
// set to zeros for each row, where pdf.js makes it for each.
function readTiff({ rowBytes, bits, colors, columns }, bytes, rows, buffer) {
  const compArray = new Uint8Array(colors + 1);
  for (let r = 0; r < rows; r++) {
    const bufferLength = r * rowBytes;
    const src = r * rowBytes;
    let inbuf = 0;
    let outbuf = 0;
    let inbits = 0;
    let outbits = 0;
    let pos = bufferLength;
    let i;
    if (bits === 1 && colors === 1) {
      for (i = 0; i < rowBytes; ++i) {
        let c = bytes[src + i] ^ inbuf;
        c ^= c >> 1;
        c ^= c >> 2;
        c ^= c >> 4;
        inbuf = (c & 1) << 7;
        buffer[pos++] = c;
      }
    } else if (bits === 8) {
      for (i = 0; i < colors; ++i) {
        buffer[pos++] = bytes[src + i];
      }
      for (; i < rowBytes; ++i) {
        buffer[pos] = buffer[pos - colors] + bytes[src + i];
        pos++;
      }
    } else if (bits === 16) {
      const bytesPerPixel = colors * 2;
      for (i = 0; i < bytesPerPixel; ++i) {
        buffer[pos++] = bytes[src + i];
      }
      for (; i < rowBytes; i += 2) {
        const sum = ((bytes[src + i] & 0xff) << 8) + (bytes[src + i + 1] & 0xff) + ((buffer[pos - bytesPerPixel] & 0xff) << 8) + (buffer[pos - bytesPerPixel + 1] & 0xff);
        buffer[pos++] = (sum >> 8) & 0xff;
        buffer[pos++] = sum & 0xff;
      }
    } else {
      compArray.fill(0);
      const bitMask = (1 << bits) - 1;
      let j = 0;
      let k = bufferLength;
      for (i = 0; i < columns; ++i) {
        for (let kk = 0; kk < colors; ++kk) {
          if (inbits < bits) {
            inbuf = (inbuf << 8) | (bytes[src + j++] & 0xff);
            inbits += 8;
          }
          compArray[kk] = (compArray[kk] + (inbuf >> (inbits - bits))) & bitMask;
          inbits -= bits;
          outbuf = (outbuf << bits) | compArray[kk];
          outbits += bits;
          if (outbits >= 8) {
            buffer[k++] = (outbuf >> (outbits - 8)) & 0xff;
            outbits -= 8;
          }
        }
      }
      if (outbits > 0) {
        buffer[k++] = (outbuf << (8 - outbits)) + (inbuf & ((1 << (8 - outbits)) - 1));
      }
    }
  }
}

// The rows of a PNG predictor, written into buffer, each as readBlockPng writes
// it, its type known, rawBytes[i] read as bytes[src + i] and prevRow[i] as
// prev[up + i], the row above or, for the first row, a row of zeros.
function readPng({ rowBytes, pixBytes }, bytes, rows, buffer) {
  const zeros = new Uint8Array(rows ? rowBytes : 0);
  for (let r = 0; r < rows; r++) {
    const at = r * (rowBytes + 1);
    const predictor = bytes[at];
    const src = at + 1;
    const bufferLength = r * rowBytes;
    const prev = r ? buffer : zeros;
    const above = r ? bufferLength - rowBytes : 0;
    let i;
    let j = bufferLength;
    let up;
    let c;
    switch (predictor) {
      case 0:
        for (i = 0; i < rowBytes; ++i) {
          buffer[j++] = bytes[src + i];
        }
        break;
      case 1:
        for (i = 0; i < pixBytes; ++i) {
          buffer[j++] = bytes[src + i];
        }
        for (; i < rowBytes; ++i) {
          buffer[j] = (buffer[j - pixBytes] + bytes[src + i]) & 0xff;
          j++;
        }
        break;
      case 2:
        for (i = 0; i < rowBytes; ++i) {
          buffer[j++] = (prev[above + i] + bytes[src + i]) & 0xff;
        }
        break;
      case 3:
        for (i = 0; i < pixBytes; ++i) {
          buffer[j++] = (prev[above + i] >> 1) + bytes[src + i];
        }
        for (; i < rowBytes; ++i) {
          buffer[j] = (((prev[above + i] + buffer[j - pixBytes]) >> 1) + bytes[src + i]) & 0xff;
          j++;
        }
        break;
      case 4:
        for (i = 0; i < pixBytes; ++i) {
          up = prev[above + i];
          c = bytes[src + i];
          buffer[j++] = up + c;
        }
        for (; i < rowBytes; ++i) {
          up = prev[above + i];
          const upLeft = prev[above + i - pixBytes];
          const left = buffer[j - pixBytes];
          const p = left + up - upLeft;
          let pa = p - left;
          if (pa < 0) {
            pa = -pa;
          }
          let pb = p - up;
          if (pb < 0) {
            pb = -pb;
          }
          let pc = p - upLeft;
          if (pc < 0) {
            pc = -pc;
          }
          c = bytes[src + i];
          if (pa <= pb && pa <= pc) {
            buffer[j++] = left + c;
          } else if (pb <= pc) {
            buffer[j++] = up + c;
          } else {
            buffer[j++] = upLeft + c;
          }
        }
    }
  }
}

module.exports = { KEYS, FILTERS, parameterOf, predictorOf, predictedLength, unpredicted, room, UNREADABLE_PARMS, ROW_TYPE };
