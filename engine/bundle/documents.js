'use strict';

// The documents of a bundle and everything checked before a build draws anything
// (spec F1). A file is read when it is added and refused there if it cannot be
// used (T1.10): a PDF that is password-protected or cannot be read, a PDF with a
// stream, or a page's content, that decodes past the cap (decode-cap.js), an
// image that is not the JPG or PNG it says it is or whose header says it decodes
// past the same cap (image-size.js), a PNG whose image data does not inflate to
// the rows its header gives, a row of which has a filter type over 4, whose palette
// or transparency is not a length its colour type allows or whose colour type needs
// a palette it lacks (png-rebuild.js), or a file of any other kind, known by its
// first bytes. Each source is only ever read, with fs.promises.readFile, and never opened for
// writing (T1.8). The document list, the scope and the cover's details are then
// checked as a whole, so a refusal writes nothing.

const fsp = require('node:fs/promises');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const { Refusal } = require('../exhibits/refusal');
const { loadPdf } = require('../exhibits/inputs');
const { refuseOverCap, MAX_DECODED } = require('../check/decode-cap');
const { count } = require('../check/numbers');
const { imageSize } = require('./image-size');
const { rebuildPng, isDataError } = require('./png-rebuild');
const { sha256 } = require('./output');
const { idOf } = require('./order');

const BUNDLES = ['agreed', 'disputed'];
const PARTIES = ['Claimant', 'Defendant'];
const COPIES = ['Original', 'Copy'];

const filled = (v) => typeof v === 'string' && v.trim() !== '';

function isDay(v) {
  const m = typeof v === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return Boolean(m) && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === v;
}

const input = (message) => new Refusal('input', message);
const codePoint = (ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

// What a file holds, from its first bytes: a PDF may have up to 1,024 bytes
// before its header, as PDF readers allow.
function kindOf(bytes) {
  if (bytes.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

// The errors an image's own bytes make pdf-lib 1.17.1 throw from embedPng or embedJpg,
// for an image the checks ahead of the embed in loadSource have let through. Each is
// the error's name and its message, since none has a code, and they are the only ones
// a source is refused for at the embed. Any other error is not the image's: a failed
// allocation, which is a RangeError as two of these are, or a TypeError is a fault of
// the machine or of the code. Refused as an unreadable file, it would tell the person
// their file is bad when it is not, and hide the fault, so it is thrown as itself.
//
// A JPEG. pdf-lib takes the two bytes after a fill byte, or after a marker with no
// length, as a segment's length, and takes a JPG or DAC segment as a frame header,
// none of which the header read (image-size.js) does. So in a file that read takes,
// pdf-lib can find no frame header, read past the file's end, or read a count of
// components that is not 1, 3 or 4, as it also does from a frame header that holds
// one. A file with no SOI never reaches the embed, since kindOf reads the SOI, so
// pdf-lib's words for one are not here.
//
// A PNG. None. The decoder threw RangeError, "offset is out of bounds", when a stored
// block of an interlaced image's data crossed the end of the buffer it makes for the
// rows of the passes, which is too short for many such images. It is given no
// interlaced image now (png-rebuild.js), and the image data of a plain one is a stream
// node's zlib wrote that inflates to the bytes of its rows exactly, as the buffer holds,
// so no block crosses the end of it. No error embedPng throws for a PNG is refused as
// unreadable, and each is thrown as itself.
const EMBED_DATA_ERRORS = {
  jpg: new Set(['Error: Invalid JPEG', 'Error: Unknown JPEG channel.', 'RangeError: Offset is outside the bounds of the DataView']),
  png: new Set(),
};

function isEmbedDataError(kind, error) {
  return error instanceof Error && EMBED_DATA_ERRORS[kind].has(`${error.name}: ${error.message}`);
}

// bytes if they fill a buffer of their own, or else a copy of them that does. The
// copy is not made with Buffer.from, which puts a small one in a buffer it shares.
function inOwnBuffer(bytes) {
  if (bytes.buffer.byteLength === bytes.length) return bytes;
  const own = Buffer.allocUnsafeSlow(bytes.length);
  bytes.copy(own);
  return own;
}

// Loads a source from its bytes: { kind, sha256, pageCount } with pdf-lib's
// document for a PDF, or the image's bytes, width and height for a JPG or a PNG.
// sha256 is the hash of the file as read. A JPG's bytes are the file's, in a buffer
// they fill, and a PNG's are the PNG built from it for pdf-lib. An image is embedded
// here only after its header is read and its decode is under the cap, and plan.js
// embeds only the image this returns.
async function loadSource(bytes, file) {
  const name = path.basename(file);
  const kind = kindOf(bytes);
  if (kind === 'pdf') {
    const { pdf, pageCount, sha256: hash } = await loadPdf(bytes, file);
    refuseOverCap(pdf, file);
    return { kind, sha256: hash, pageCount, pdf };
  }
  if (!kind) {
    if (/\.pdf$/i.test(name)) throw new Refusal('unreadable', `${name} cannot be read as a PDF`, { file });
    throw new Refusal('unreadable', `${name} is not a PDF, JPG or PNG file`, { file });
  }
  // The header is read first, so pdf-lib, which decodes a PNG whole, and a viewer,
  // which decodes a JPEG, never see an image that would hold more than the cap.
  const unreadable = () => new Refusal('unreadable', `${name} cannot be read as a ${kind.toUpperCase()} image`, { file });
  const size = imageSize(kind, bytes);
  if (!size) throw unreadable();
  if (size.animated) throw new Refusal('unreadable', `${name} is an animated PNG, which Court Bundler cannot read. Save it as a still PNG, a JPG or a PDF.`, { file });
  if (size.decoded > MAX_DECODED) {
    const words = `${name} is ${count(size.width)} by ${count(size.height)} pixels and its decode holds ${count(size.decoded)} bytes, more than the ${count(MAX_DECODED)} Court Bundler reads. Scan or export it at a lower resolution, or as a PDF.`;
    throw new Refusal('too-large', words, { file });
  }
  // pdf-lib reads a JPEG's markers through a DataView of the whole buffer the bytes
  // lie in, from that buffer's first byte, so it is given bytes that fill a buffer
  // of their own. It is given a PNG built from the source's IHDR, last PLTE, last
  // tRNS and image data, which node's zlib has inflated to the rows its header gives
  // and deflated again (png-rebuild.js).
  let given = kind === 'jpg' ? inOwnBuffer(bytes) : bytes;
  if (kind === 'png') {
    try {
      given = await rebuildPng(bytes, size.rows);
    } catch (error) {
      // Only an error the image data causes means the file is unreadable (png-rebuild.js).
      if (!isDataError(error)) throw error;
      given = null;
    }
  }
  if (!given) throw unreadable();
  // The scratch document is made ahead of the try, which holds the embed alone. No
  // byte of the image is read as it is made, so an error there is thrown as itself.
  const scratch = await PDFDocument.create({ updateMetadata: false });
  let image;
  try {
    image = kind === 'png' ? await scratch.embedPng(given) : await scratch.embedJpg(given);
  } catch (error) {
    // Only an error the image's own bytes cause means the file is unreadable.
    if (!isEmbedDataError(kind, error)) throw error;
    throw unreadable();
  }
  // pdf-lib reads a size of its own, and plan.js lays the image out from it. For a
  // JPEG it takes the first marker from C0 to CF, a JPG or DAC segment included, which
  // the header read skips. A size that differs is a file read two ways. For a PNG this
  // comes after the decode, so it is a second guard to the walk of the chunks.
  if (image.width !== size.width || image.height !== size.height) throw unreadable();
  return { kind, sha256: sha256(bytes), pageCount: 1, image: { kind, bytes: given, width: image.width, height: image.height } };
}

async function readSource(file) {
  let bytes;
  try {
    bytes = await fsp.readFile(file);
  } catch (error) {
    throw new Refusal('unreadable', `${path.basename(file)} cannot be read (${error.code || error.message})`, { file });
  }
  return loadSource(bytes, file);
}

// Adds a file to a bundle's document list: reads it now and refuses it now if it
// cannot be used, before any build. Resolves with { file, kind, sha256, pageCount }.
async function addDocument(file) {
  const { kind, sha256: hash, pageCount } = await readSource(file);
  return { file, kind, sha256: hash, pageCount };
}

const COVER_FIELDS = [
  ['caseNumber', 'the case number'],
  ['title', 'the title of the action'],
  ['filingParty', 'the filing party'],
  ['firm', "the firm's name block"],
];

// The shape of a bundle's inputs. Returns them with the settings' defaults and
// each document's fields as entered: descriptions are never trimmed.
function checkShape(i) {
  if (!BUNDLES.includes(i.bundle)) throw input(`Choose the agreed or the disputed bundle, not ${JSON.stringify(i.bundle)}.`);
  const settings = { cover: true, ...(i.settings || {}) };
  if (typeof settings.cover !== 'boolean') throw input('The cover setting must be on or off.');
  if (!isDay(i.bundleDate)) throw input(`The bundle date ${JSON.stringify(i.bundleDate)} is not a date. Enter it as YYYY-MM-DD.`);
  const given = i.details || {};
  if (settings.cover) {
    for (const [key, words] of COVER_FIELDS) if (!filled(given[key])) throw input(`The cover needs ${words}. Enter it, or turn the cover off.`);
  }
  const details = Object.fromEntries(['court', ...COVER_FIELDS.map(([k]) => k)].filter((k) => filled(given[k])).map((k) => [k, given[k]]));
  if (i.bundle === 'agreed' && !filled(i.scope)) throw input('Enter the scope of agreement for the agreed bundle. Form 21 states it on the index.');
  if (!Array.isArray(i.documents) || i.documents.length === 0) throw input('Add at least one document.');

  const ids = new Set();
  const documents = i.documents.map((d, k) => {
    const n = k + 1;
    if (!d || !filled(d.file)) throw input(`Document ${n} has no file.`);
    if (!filled(d.description)) throw input(`Document ${n} has no description.`);
    const control = /\p{Cc}/u.exec(d.description);
    if (control) throw input(`The description of document ${n} holds a line break or another control character (${codePoint(control[0])}). Enter it on one line.`);
    if (!isDay(d.date)) throw input(`Document ${n}'s date ${JSON.stringify(d.date)} is not a date. Enter it as YYYY-MM-DD.`);
    if (!COPIES.includes(d.originalCopy)) throw input(`Document ${n} must be "Original" or "Copy", not ${JSON.stringify(d.originalCopy)}.`);
    const disputed = d.authenticityDisputedBy !== undefined && d.authenticityDisputedBy !== null;
    if (i.bundle === 'agreed') {
      if (d.party !== undefined && d.party !== null) throw input(`Document ${n} has a party. Only the disputed bundle groups its documents by party.`);
      if (disputed && !filled(d.authenticityDisputedBy)) throw input(`Document ${n} is marked "authenticity in dispute" with no party named. Say by whom.`);
    } else {
      if (!PARTIES.includes(d.party)) throw input(`Document ${n} needs its party, "Claimant" or "Defendant", for the disputed bundle.`);
      if (disputed) throw input(`Document ${n} is marked "authenticity in dispute". Form 22 has no such line, so only the agreed bundle takes it.`);
    }
    const id = idOf(d, k);
    if (ids.has(id)) throw input(`Two documents have the id ${JSON.stringify(id)}. Give each its own.`);
    ids.add(id);
    return {
      id,
      file: d.file,
      description: d.description,
      date: d.date,
      originalCopy: d.originalCopy,
      ...(i.bundle === 'disputed' ? { party: d.party } : {}),
      ...(disputed ? { authenticityDisputedBy: d.authenticityDisputedBy } : {}),
    };
  });
  return {
    bundle: i.bundle,
    settings,
    details,
    bundleDate: i.bundleDate,
    ...(i.bundle === 'agreed' ? { scope: i.scope } : {}),
    documents,
    order: i.order,
  };
}

module.exports = { addDocument, readSource, loadSource, checkShape, kindOf };
