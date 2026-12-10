'use strict';

// What pdf.js 6.4.299 itself decodes of a file and reads of a value, for
// decode-cap-differential.test.js (build issue 67). pdf.js's worker module exports only
// WorkerMessageHandler, so pdfjs() writes a copy of its source to a new folder
// under the system's temporary folder with a wider export line, imports that
// copy, and removes the folder. Nothing under node_modules changes.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const zlib = require('node:zlib');
const { PDFArray, PDFBool, PDFContext, PDFName, PDFNull, PDFNumber, PDFObjectParser } = require('pdf-lib');

const EXPORTS = 'export { WorkerMessageHandler };';
const WIDER = 'export { WorkerMessageHandler, PDFDocument, Stream, StringStream, DecodeStream, FlateStream, Lexer, Parser, Name, Cmd, Dict, Ref, EOF, setVerbosityLevel, JpegStream, MeshShading, EvaluatorPreprocessor };';

let loaded = null;

// The copy's classes, imported once.
function pdfjs() {
  loaded ??= (async () => {
    const source = fs.readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'latin1');
    if (source.split(EXPORTS).length !== 2) throw new Error('the export line of pdf.worker.mjs is not the one this helper widens');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfjs-copy-'));
    try {
      const file = path.join(dir, 'pdf.worker.mjs');
      fs.writeFileSync(file, source.replace(EXPORTS, WIDER), 'latin1');
      const lib = await import(pathToFileURL(file).href);
      lib.setVerbosityLevel(0);
      return lib;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  })();
  return loaded;
}

const CHUNK = 64 * 1024;

// The object numbers and generations a file may hold: each header in its
// bytes, and every number under its trailer's /Size, up to 10,000, as
// generation 0.
function refsOf(bytes, xref) {
  const refs = new Map();
  const text = Buffer.from(bytes).toString('latin1');
  for (const m of text.matchAll(/(\d{1,10})\s+(\d{1,5})\s+obj/g)) refs.set(`${Number(m[1])} ${Number(m[2])}`, [Number(m[1]), Number(m[2])]);
  const size = xref.trailer && xref.trailer.get('Size');
  for (let n = 1; Number.isInteger(size) && n < Math.min(size, 10000); n++) if (![...refs.values()].some(([k]) => k === n)) refs.set(`${n} 0`, [n, 0]);
  return [...refs.values()];
}

// pdf.js's cross-reference table of bytes, read as pdf.js reads it, again in
// its recovery mode if the first reading throws.
async function xrefOf(bytes) {
  const lib = await pdfjs();
  const manager = { docId: 'differential', password: '', evaluatorOptions: {}, ensureDoc: () => {}, ensureCatalog: () => {} };
  for (const recovery of [false, true]) {
    try {
      const doc = new lib.PDFDocument(manager, new lib.Stream(new Uint8Array(bytes)));
      doc.checkHeader();
      doc.parseStartXRef();
      doc.xref.setStartXRef(doc.startXRef);
      doc.xref.parse(recovery);
      return doc.xref;
    } catch (error) {
      if (recovery) throw error;
    }
  }
}

// The layers pdf.js decodes a stream through, the first filter's first, up to
// the first image filter, as pdf.js chains them. Each DecodeStream class of
// pdf.js 6.4.299 keeps the stream it reads from as .stream, and none as .str.
// The scan decodes no image, and nor does this.
function layersOf(lib, stream) {
  const layers = [];
  for (let s = stream; s instanceof lib.DecodeStream; s = s.stream) layers.unshift(s);
  const image = layers.findIndex((s) => /^(Jpeg|Jpx|CCITTFax|Jbig2)Stream$/.test(s.constructor.name));
  return image === -1 ? layers : layers.slice(0, image);
}

// What pdf.js makes of a stream it fetches, once its layers are read:
// 'decoded' where a layer before any image filter gives at least one byte,
// 'decoded nothing' where pdf.js builds such layers and none gives a byte, as
// when the first read throws, 'image' where the first layer is an image
// filter's, 'null' for a NullStream (a filter chain pdf.js cannot build),
// 'raw' for a plain Stream, the bytes as they stand, and any other class by
// its own name.
function madeOf(lib, stream, layers) {
  if (layers.length) return Math.max(...layers.map((s) => s.bufferLength)) > 0 ? 'decoded' : 'decoded nothing';
  if (stream instanceof lib.DecodeStream) return 'image';
  const name = stream.constructor.name;
  return name === 'NullStream' ? 'null' : name === 'Stream' ? 'raw' : name;
}

// What pdf.js does with the file when it reads each stream it finds to its
// end, a chunk at a time and stopped just past cap: most, the most bytes any
// one layer of any stream decodes to, every layer counted, and made, what it
// makes of the streams it fetches (as madeOf names them, each once, sorted).
// A layer pdf.js reads only in part counts what pdf.js decodes of it. Once one
// layer has passed cap no later stream is read. Of a file pdf.js cannot open
// it fetches no stream.
async function decodedBy(bytes, cap) {
  const lib = await pdfjs();
  let xref;
  try {
    xref = await xrefOf(bytes);
  } catch {
    return { most: 0, made: [] };
  }
  let most = 0;
  const made = new Set();
  for (const [num, gen] of refsOf(bytes, xref)) {
    let object;
    try {
      object = xref.fetch(lib.Ref.get(num, gen));
    } catch {
      continue;
    }
    if (!object || typeof object.getBytes !== 'function' || !object.dict) continue;
    const layers = layersOf(lib, object);
    if (layers.length && most <= cap) {
      const top = layers.at(-1);
      const decoded = () => Math.max(...layers.map((s) => s.bufferLength));
      try {
        while (decoded() <= cap && top.getBytes(CHUNK).length) {}
      } catch {
        // A layer pdf.js cannot decode further ends there, as it ends in
        // pdf.js, and one that gave nothing is named so by madeOf.
      }
      most = Math.max(most, decoded());
    }
    made.add(madeOf(lib, object, layers));
  }
  return { most, made: [...made].sort() };
}

// A value as pdf.js's Lexer and Parser read it, and as pdf-lib's
// PDFObjectParser reads it, each made plain for comparing: a number, a name's
// bytes as text, true, false, null, an array of these, 'other' for any other
// value pdf-lib gives, or 'error' where the parser throws.
async function pdfjsValue(text) {
  const lib = await pdfjs();
  try {
    const parser = new lib.Parser({ lexer: new lib.Lexer(new lib.StringStream(`${text} `)), xref: null });
    const plain = (v) => {
      if (v instanceof lib.Name) return { name: v.name };
      if (v instanceof lib.Cmd) return { cmd: v.cmd };
      if (Array.isArray(v)) return v.map(plain);
      if (v === lib.EOF) return 'eof';
      return v;
    };
    return plain(parser.getObj());
  } catch {
    return 'error';
  }
}

function pdfLibValue(text) {
  const warn = console.warn;
  // pdf-lib warns of a long numeral on the console as it reads it.
  console.warn = () => {};
  try {
    const plain = (v) => {
      if (v instanceof PDFNumber) return v.asNumber();
      if (v instanceof PDFName) return { name: v.decodeText() };
      if (v instanceof PDFBool) return v.asBoolean();
      if (v === PDFNull) return null;
      if (v instanceof PDFArray) return v.asArray().map(plain);
      return 'other';
    };
    return plain(PDFObjectParser.forBytes(Buffer.from(`${text} `, 'latin1'), PDFContext.create()).parseObject());
  } catch {
    return 'error';
  } finally {
    console.warn = warn;
  }
}

// The number pdf.js's own Lexer.getNumber reads from the start of text, and
// the offset of the first byte it does not take, or null where it throws (build issue 71).
// Its Lexer holds the byte it has just read, so it ends one byte before its
// stream's position, or at the position where it has read to the end.
async function pdfjsNumeral(text) {
  const lib = await pdfjs();
  const lexer = new lib.Lexer(new lib.StringStream(text));
  try {
    const number = lexer.getNumber();
    return { number, end: lexer.currentChar === -1 ? lexer.stream.pos : lexer.stream.pos - 1 };
  } catch {
    return null;
  }
}

// Whether pdf.js's own Lexer, made with the words its content lexer knows
// (EvaluatorPreprocessor.opMap), gives the word BI anywhere in bytes (build issue 139).
// It reads to the end of the bytes, or to the first byte the Lexer throws
// on, where pdf.js stops reading a content stream.
async function pdfjsMakesBI(bytes) {
  const lib = await pdfjs();
  const lexer = new lib.Lexer(new lib.Stream(new Uint8Array(bytes)), lib.EvaluatorPreprocessor.opMap);
  try {
    for (let word = lexer.getObj(); word !== lib.EOF; word = lexer.getObj()) if (word instanceof lib.Cmd && word.cmd === 'BI') return true;
  } catch {
    return false;
  }
  return false;
}

// What pdf.js's own EvaluatorPreprocessor reads of bytes as a content stream
// (build issue 139): ops, each operator it gives, by the first word of its opMap that
// has the operator's number, and images, where the data of each inline
// image it makes starts and ends in bytes, as makeInlineImage gives them to
// makeSubStream. An inline image whose dictionary and data are those of an
// earlier one is given again from pdf.js's cache, which says nothing of
// where it lies, so its entry in images is null. An image made just before
// pdf.js threw has an entry and no operator. threw says that pdf.js threw,
// where it stops reading a content stream. endless says that pdf.js would
// never return: its search for the
// end of an image under DCT (findDCTDecodeInlineStreamEnd) asks for a
// marker's length, and with no byte left it steps back two bytes, to the
// marker, and reads it again. The stream's getUint16 throws there. named
// gives the word that ops would hold for an operator's own word.
async function pdfjsContent(bytes) {
  const lib = await pdfjs();
  const out = { ops: [], images: [], threw: false, endless: false, named: null };
  const endless = new Error('pdf.js reads this marker without end');
  // The image made since the last operator, which that image's EI takes.
  let made = null;
  class Watched extends lib.Stream {
    makeSubStream(start, length, dict) {
      made = [start, Math.max(start, start + length)];
      return super.makeSubStream(start, length, dict);
    }

    getUint16() {
      if (this.pos >= this.end) throw endless;
      return super.getUint16();
    }
  }
  const opMap = lib.EvaluatorPreprocessor.opMap;
  const names = new Map();
  for (const [word, spec] of Object.entries(opMap)) if (spec && !names.has(spec.id)) names.set(spec.id, word);
  out.named = (word) => (opMap[word] ? names.get(opMap[word].id) : undefined);
  const operation = { fn: 0, args: null };
  try {
    // The parser reads its first two tokens as it is made.
    const reader = new lib.EvaluatorPreprocessor(new Watched(new Uint8Array(bytes)), { fetchIfRef: (v) => v });
    for (;;) {
      operation.args = null;
      if (!reader.read(operation)) break;
      out.ops.push(names.get(operation.fn));
      // An EI that ends no image takes any operand, and makes no entry.
      const image = operation.fn === opMap.EI.id && operation.args[0];
      if (!image || typeof image.getBytes !== 'function') continue;
      out.images.push(made);
      made = null;
    }
  } catch (error) {
    if (error === endless) out.endless = true;
    else out.threw = true;
  }
  if (made) out.images.push(made);
  return out;
}

// How many references pdf.js's own parser makes as its
// EvaluatorPreprocessor reads bytes as a content stream (build issue 139), to their
// end or to where pdf.js throws, with threw saying which. Each is counted
// as the parser makes it (Ref.get), so one counts though pdf.js throws at
// what it leads to. A reference is looked up as a null.
async function pdfjsReferred(bytes) {
  const lib = await pdfjs();
  const xref = { fetch: () => null, fetchIfRef: (v) => (v instanceof lib.Ref ? null : v) };
  const out = { made: 0, threw: false };
  const get = lib.Ref.get;
  lib.Ref.get = (...args) => {
    out.made++;
    return get.apply(lib.Ref, args);
  };
  const operation = { fn: 0, args: null };
  try {
    const reader = new lib.EvaluatorPreprocessor(new lib.Stream(new Uint8Array(bytes)), xref);
    do operation.args = null;
    while (reader.read(operation));
  } catch {
    out.threw = true;
  } finally {
    lib.Ref.get = get;
  }
  return out;
}

// The number pdf-lib's own parser reads from the start of text as a numeral,
// and the offset of the first byte it does not take, or null where it throws.
function pdfLibNumeral(text) {
  const warn = console.warn;
  // pdf-lib warns of a long numeral on the console as it reads it.
  console.warn = () => {};
  try {
    const parser = PDFObjectParser.forBytes(Buffer.from(text, 'latin1'), PDFContext.create());
    const number = parser.parseRawNumber();
    return { number, end: parser.bytes.offset() };
  } catch {
    return null;
  } finally {
    console.warn = warn;
  }
}

// The objects given, numbered from 1, each a dictionary's text or a
// [dictionary, data] pair for a stream, as bytes after a header, and where
// each starts.
function objectsOf(objects) {
  const parts = [Buffer.from('%PDF-1.7\n', 'latin1')];
  const offsets = [];
  let at = parts[0].length;
  objects.forEach((o, i) => {
    offsets.push(at);
    const b = typeof o === 'string' ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1') : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o[0]}\nstream\n`, 'latin1'), o[1], Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    parts.push(b);
    at += b.length;
  });
  return { body: Buffer.concat(parts), offsets };
}

// A PDF of the objects given (as objectsOf takes them), with a
// cross-reference table. The trailer, from its word to its dictionary's end,
// may be given in place of the plain one, text may be put between the objects
// and the table, and text after the end of the file.
function pdfOf(objects, { trailer, between = '', after = '' } = {}) {
  const { body, offsets } = objectsOf(objects);
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  const at = body.length + Buffer.byteLength(between, 'latin1');
  const end = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}${trailer ?? `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`}startxref\n${at}\n%%EOF\n${after}`;
  return Buffer.concat([body, Buffer.from(between + end, 'latin1')]);
}

// A PDF of the objects given whose cross-reference is a stream, the last
// object, with the keys given besides /W, /Size, /Root and /Length.
function xrefStreamOf(objects, keys) {
  const { body, offsets } = objectsOf(objects);
  const rows = [Buffer.from([0, 0, 0, 0, 0, 0xff])];
  for (const o of [...offsets, body.length]) rows.push(Buffer.from([1, o >>> 24, (o >> 16) & 0xff, (o >> 8) & 0xff, o & 0xff, 0]));
  const data = Buffer.concat(rows);
  const n = objects.length + 1;
  const stream = Buffer.concat([Buffer.from(`${n} 0 obj\n<< ${keys} /W [1 4 1] /Size ${n + 1} /Root 1 0 R /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from(`\nendstream\nendobj\nstartxref\n${body.length}\n%%EOF\n`, 'latin1')]);
  return Buffer.concat([body, stream]);
}

// An object stream, as an entry for objectsOf, holding the objects given as
// [number, text] pairs.
function objectStreamOf(entries) {
  let at = 0;
  const heads = [];
  const bodies = entries.map(([n, text]) => {
    heads.push(`${n} ${at}`);
    at += text.length + 1;
    return `${text}\n`;
  });
  const head = `${heads.join(' ')}\n`;
  const data = Buffer.from(head + bodies.join(''), 'latin1');
  return [`<< /Type /ObjStm /N ${entries.length} /First ${head.length} /Length ${data.length} >>`, data];
}

const PAGE_HEAD = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'];
const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

// The objects of a one-page PDF whose content streams, objects 5 on, are data
// under each of the stream dictionary entries given, with a /Length unless an
// entry gives one, and any objects given after them. The page's dictionary
// holds the entries given in page as well.
function pageObjects(dicts, data, after = [], page = '') {
  const list = Array.isArray(dicts) ? dicts : [dicts];
  const contents = list.map((_, i) => `${i + 5} 0 R`).join(' ');
  return [
    ...PAGE_HEAD,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents [${contents}] /Resources << /Font << /F1 4 0 R >> >> ${page} >>`,
    FONT,
    ...list.map((dict) => [/\/Length\b/.test(dict) ? `<< ${dict} >>` : `<< ${dict} /Length ${data.length} >>`, data]),
    ...after,
  ];
}

// pageObjects as a PDF, with pdfOf's options.
function pageOf(dicts, data, after = [], page = '', options = {}) {
  return pdfOf(pageObjects(dicts, data, after, page), options);
}

// bytes in ASCII85, with its end marker.
function a85(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 4) {
    const group = Buffer.alloc(4);
    bytes.copy(group, 0, i, i + 4);
    const kept = Math.min(4, bytes.length - i) + 1;
    let n = group.readUInt32BE(0);
    if (n === 0 && kept === 5) {
      out += 'z';
      continue;
    }
    const digits = [];
    for (let k = 0; k < 5; k++, n = Math.floor(n / 85)) digits.unshift(String.fromCharCode(33 + (n % 85)));
    out += digits.slice(0, kept).join('');
  }
  return Buffer.from(`${out}~>`, 'latin1');
}

// bytes in PNG rows of `row` bytes, each after a row type of 0, the last
// padded with zeros.
function rowsOf(bytes, row) {
  const out = [];
  for (let i = 0; i < bytes.length; i += row) {
    const data = Buffer.alloc(row);
    bytes.copy(data, 0, i, Math.min(i + row, bytes.length));
    out.push(Buffer.from([0]), data);
  }
  return Buffer.concat(out);
}

// bytes coded as LZW for the early change given, 0 or 1, as a writer codes
// them: each code the longest run its table holds, first bit first, the table
// cleared before it is full. Each code is as wide as pdf.js's LZWStream reads
// it under that early change, from the count of the table it keeps, one entry
// behind the coder's.
function lzw(bytes, early) {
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
      if (((read + early) & (read + early - 1)) === 0) width = Math.min(Math.log2(read + early) + 1, 12);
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

// A PNG chunk of the type and data given, with its CRC.
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

// An IHDR's data: width, height, depth, colour type, then compression, filter
// and interlace bytes.
function ihdr(width, height, depth = 8, colour = 0, rest = [0, 0, 0]) {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data.set([depth, colour, ...rest], 8);
  return data;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (...chunks) => Buffer.concat([SIGNATURE, ...chunks]);

// What a PNG holds once pdf-lib decodes it, worked out from its own IHDR and
// its image data inflated, not from the engine's reading: the inflated rows
// and 8 bytes a pixel more, the figure image-size.js states for a PNG that is
// not interlaced (no row of the table is). The inflate stops
// just past cap, so a PNG past it gives cap + 1.
function pngHolds(bytes, cap) {
  let at = 8;
  let width = 0;
  let height = 0;
  const data = [];
  while (at + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (type === 'IHDR') [width, height] = [bytes.readUInt32BE(at + 8), bytes.readUInt32BE(at + 12)];
    if (type === 'IDAT') data.push(bytes.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const pixels = 8 * width * height;
  if (pixels > cap) return { width, height, holds: cap + 1 };
  let rows;
  try {
    rows = zlib.inflateSync(Buffer.concat(data), { maxOutputLength: cap + 1 - pixels }).length;
  } catch {
    return { width, height, holds: cap + 1 };
  }
  return { width, height, holds: rows + pixels };
}

// The parts of a JPEG for the rows of build issue 134, each a list of bytes. A segment is
// its marker, its length and its bytes.
const u16 = (n) => [(n >> 8) & 255, n & 255];
const segment = (marker, body = []) => [0xff, marker, ...u16(body.length + 2), ...body];
// A quantisation table of ones, which pdf.js needs to decode a block.
const DQT = segment(0xdb, [0, ...new Array(64).fill(1)]);
// A frame header of the width and height given, with one component for each
// pair of sampling factors, under the marker given, a baseline one unless
// given.
const frameHeader = (width, height, comps = [[1, 1]], marker = 0xc0) => segment(marker, [8, ...u16(height), ...u16(width), comps.length, ...comps.flatMap(([h, v], i) => [i + 1, (h << 4) | v, 0])]);
// A Huffman table of the class given (0 for DC, 1 for AC) whose one code, of
// one bit, reads as 0, so each zero bit of a scan ends a block's DC or AC.
const huffman = (cls) => segment(0xc4, [cls << 4, 1, ...new Array(15).fill(0), 0]);
// A scan header that names the components given, by their numbers from 1.
const scanHeader = (selectors = [1]) => segment(0xda, [selectors.length, ...selectors.flatMap((c) => [c, 0]), 0, 63, 0]);
// A JPEG of the parts given, between an SOI and an EOI.
const jpeg = (...parts) => Buffer.from([0xff, 0xd8, ...parts.flat(), 0xff, 0xd9]);

// The bytes pdf.js's own JpegStream allocates for the frames of a DCT layer's
// data when it decodes them as content: the arrays prepareComponents makes,
// whether or not the decode then throws. Int16Array is stood in for while the
// layer is decoded, and an array counts when prepareComponents made it.
async function pdfjsFrameBytes(bytes) {
  const lib = await pdfjs();
  const Was = globalThis.Int16Array;
  let sized = 0;
  globalThis.Int16Array = new Proxy(Was, {
    construct(target, args, newTarget) {
      const made = Reflect.construct(target, args, newTarget);
      if (new Error('made here').stack.includes('prepareComponents')) sized += made.byteLength;
      return made;
    },
  });
  try {
    new lib.JpegStream(new lib.Stream(new Uint8Array(bytes)), bytes.length, null).getBytes();
  } catch {
    // What it sized before it threw is counted.
  } finally {
    globalThis.Int16Array = Was;
  }
  return sized;
}

// The most reads past the end of a mesh's stream that pdfjsMesh lets pdf.js
// make, far more than the few a mesh that ends makes.
const MOST_PAST_THE_END = 4096;

// What pdf.js's own MeshShading makes of a mesh shading (build issue 139): a stream of
// data, deflated under a Flate layer where filtered is set, whose dictionary
// holds the /ShadingType type, the colour space named space and the bits
// given under /BitsPerFlag, /BitsPerCoordinate and /BitsPerComponent. It
// gives points, how many points pdf.js made, those a patch is split into
// among them, or threw, the words pdf.js threw with, or endless, where
// pdf.js had read past the end of the stream MOST_PAST_THE_END times and was
// stopped there, since its reader has no check for the end.
async function pdfjsMesh({ type, flag, coordinate, component, space = 'DeviceGray', data, filtered = false }) {
  const lib = await pdfjs();
  const xref = { fetchIfRef: (v) => v };
  const none = { getByName: () => null, getByRef: () => null, set() {} };
  const dict = new lib.Dict(xref);
  for (const [key, value] of Object.entries({ ShadingType: type, ColorSpace: lib.Name.get(space), BitsPerFlag: flag, BitsPerCoordinate: coordinate, BitsPerComponent: component, Decode: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1], VerticesPerRow: 2 })) dict.set(key, value);
  const raw = new Uint8Array(filtered ? zlib.deflateSync(data) : data);
  const stream = filtered ? new lib.FlateStream(new lib.Stream(raw), raw.length) : new lib.Stream(raw, 0, raw.length, dict);
  stream.dict = dict;
  const ENDLESS = new Error('read past the end without end');
  const getByte = stream.getByte.bind(stream);
  let past = 0;
  stream.getByte = () => {
    const byte = getByte();
    if (byte < 0 && ++past > MOST_PAST_THE_END) throw ENDLESS;
    return byte;
  };
  try {
    return { points: new lib.MeshShading(stream, xref, null, null, none, none).coords.length / 2 };
  } catch (error) {
    return error === ENDLESS ? { endless: true } : { threw: String(error.message) };
  }
}

module.exports = { pdfjsMakesBI, pdfjsContent, pdfjsReferred, pdfjsMesh, jpeg, segment, DQT, frameHeader, huffman, scanHeader, pdfjsFrameBytes, decodedBy, pdfjsValue, pdfLibValue, pdfjsNumeral, pdfLibNumeral, xrefStreamOf, objectStreamOf, pageObjects, pageOf, a85, rowsOf, lzw, chunk, ihdr, png, pngHolds };
