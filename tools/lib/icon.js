'use strict';

// The app's icon (build issue 206): a Windows icon file of several sizes, drawn from the logo by
// svg.js's rasterize and written by this module, with no package and no system tool. The frames
// under 256 px are 32-bit bitmaps, as every version of Windows reads them, and the frame of 256 px
// is a PNG, as Windows reads that size. readIco and readPng read the files back, so a test checks
// each frame by its pixels. There are two files (build issue 234, ruling 8): the icon, and the icon
// for a dark title bar, whose frames are the first one's with white and ink exchanged. A window of
// the app is given the file of the theme at run time (app/main/icon.js), and the portable build
// writes the first file's frames of six sizes into Court Bundler.exe (exe-icon.js, build issue 233,
// which replaced ruling 9 of build issue 206). Its frame of 20 px and the second file are the
// windows' alone.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { rasterize } = require('./svg');
const { unfilter, isDataError } = require('../../engine/bundle/png-rebuild');
const { ICON: APP_ICON, ICON_DARK: APP_ICON_DARK } = require('../../app/main/icon');

const REPO = path.join(__dirname, '..', '..');
// Where the two icon files lie, from the repository's top folder: the files app/main/icon.js gives
// the windows, on a light title bar and on a dark one. They are in app/main/, which the portable
// build copies whole into resources/app, so the zip carries them.
const fromRepo = (file) => path.relative(REPO, file).split(path.sep).join('/');
const ICON = fromRepo(APP_ICON);
const ICON_DARK = fromRepo(APP_ICON_DARK);
// Each frame's size and the SVG it is drawn from (build issue 206, ruling 3): the frames of 16, 20 and
// 24 px from the drawings on whole pixels for those sizes (ruling 11 (c) for 24 px, and build issue 234,
// ruling 9, for 20 px, the small icon at 125% scaling), and the others from the mark, in a box that
// centres it.
const FRAMES = [
  { size: 16, source: 'docs/logo/mark-16.svg' },
  { size: 20, source: 'docs/logo/mark-20.svg' },
  { size: 24, source: 'docs/logo/mark-24.svg' },
  { size: 32, source: 'docs/logo/icon.svg' },
  { size: 48, source: 'docs/logo/icon.svg' },
  { size: 64, source: 'docs/logo/icon.svg' },
  { size: 256, source: 'docs/logo/icon.svg' },
];
// The frames of the icon for a dark title bar (build issue 234, ruling 8): the same sizes, each from
// the drawing beside its light one, named with -dark, which is the light one with white and ink
// exchanged.
const FRAMES_DARK = FRAMES.map(({ size, source }) => ({ size, source: source.replace(/\.svg$/, '-dark.svg') }));
// The two icon files, each with its frames.
const ICONS = [
  { file: ICON, frames: FRAMES },
  { file: ICON_DARK, frames: FRAMES_DARK },
];
// The frames from this size up are PNGs.
const PNG_FROM = 256;

class IconError extends Error {}
const refuse = (message) => {
  throw new IconError(message);
};

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

// A PNG of 8-bit red, green, blue and alpha, each row with no filter.
function writePng({ width, height, rgba }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y += 1) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([PNG_START, chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// The pixels of a PNG as { width, height, rgba }. It reads 8-bit colour, with alpha (colour type 6)
// or without (type 2, read as opaque), not interlaced, with any of the five filters, and it refuses
// any other PNG, a chunk whose checksum does not match, and bytes after IEND or cut before it.
function readPng(bytes) {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(PNG_START)) refuse('not a PNG: its first 8 bytes are not the PNG signature');
  let at = 8;
  let header = null;
  const data = [];
  let ended = false;
  while (!ended) {
    if (at + 12 > bytes.length) refuse(`a PNG cut off at byte ${at}, before its IEND chunk`);
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (at + 12 + length > bytes.length) refuse(`a PNG whose ${type} chunk runs past its end`);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (zlib.crc32(bytes.subarray(at + 4, at + 8 + length)) !== bytes.readUInt32BE(at + 8 + length)) refuse(`a PNG whose ${type} chunk's checksum does not match`);
    if (at === 8 && type !== 'IHDR') refuse(`a PNG whose first chunk is ${type}, not IHDR`);
    if (type === 'IHDR') header = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') ended = true;
    at += 12 + length;
  }
  if (at !== bytes.length) refuse(`a PNG with ${bytes.length - at} bytes after its IEND chunk`);
  if (!header || header.length !== 13) refuse('a PNG with no IHDR chunk of 13 bytes');
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [depth, colourType, compression, filtering, interlace] = header.subarray(8);
  if (width === 0 || height === 0) refuse(`a PNG of ${width} by ${height}`);
  if (depth !== 8 || ![2, 6].includes(colourType) || compression !== 0 || filtering !== 0 || interlace !== 0) {
    refuse(`a PNG of depth ${depth}, colour type ${colourType}, interlace ${interlace}, where 8-bit colour with or without alpha and no interlace are read`);
  }
  const channels = colourType === 6 ? 4 : 3;
  const stride = width * channels;
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(data), { maxOutputLength: height * (stride + 1) + 1 });
  } catch (error) {
    refuse(`a PNG whose data does not inflate to ${height} rows of ${stride + 1} bytes: ${error.message}`);
  }
  if (raw.length !== height * (stride + 1)) refuse(`a PNG whose data is ${raw.length} bytes, where ${height} rows of ${stride + 1} bytes make ${height * (stride + 1)}`);
  // Each line, its filter byte and its row, is unfiltered in place by the engine's own unfilter, which a
  // filter over 4 makes throw an error of the data's.
  const out = Buffer.alloc(height * stride);
  let above = new Uint8Array(stride + 1);
  for (let y = 0; y < height; y += 1) {
    const line = raw.subarray(y * (stride + 1), (y + 1) * (stride + 1));
    try {
      unfilter(line, above, stride + 1, channels);
    } catch (error) {
      if (!isDataError(error)) throw error;
      refuse(`a PNG whose row ${y} has the filter ${line[0]}`);
    }
    line.copy(out, y * stride, 1);
    above = line;
  }
  if (channels === 4) return { width, height, rgba: out };
  const rgba = Buffer.alloc(width * height * 4, 0xff);
  for (let i = 0; i < width * height; i += 1) out.copy(rgba, i * 4, i * 3, i * 3 + 3);
  return { width, height, rgba };
}

// A frame of an icon file as a 32-bit bitmap: its header, its pixels from the bottom row up in the
// order blue, green, red, alpha, then its mask of 1 bit a pixel, each row filled out to 4 bytes,
// whose bit is set where the pixel is clear.
function writeBitmap({ width, height, rgba }) {
  const maskRow = Math.ceil(width / 32) * 4;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(width * height * 4 + maskRow * height, 20);
  const pixels = Buffer.alloc(width * height * 4);
  const mask = Buffer.alloc(maskRow * height);
  for (let y = 0; y < height; y += 1) {
    const row = height - 1 - y;
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      const to = (row * width + x) * 4;
      pixels[to] = rgba[from + 2];
      pixels[to + 1] = rgba[from + 1];
      pixels[to + 2] = rgba[from];
      pixels[to + 3] = rgba[from + 3];
      if (rgba[from + 3] === 0) mask[row * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([header, pixels, mask]);
}

// The pixels of a frame written as writeBitmap writes one, of the size the icon file's list gives.
// Any other bitmap (another header, depth or compression, or a mask that does not match the alpha)
// is refused.
function readBitmap(bytes, width, height) {
  const maskRow = Math.ceil(width / 32) * 4;
  const size = 40 + width * height * 4 + maskRow * height;
  if (bytes.length !== size) refuse(`a bitmap frame of ${bytes.length} bytes, where ${width} by ${height} px takes ${size}`);
  const fields = [bytes.readUInt32LE(0), bytes.readInt32LE(4), bytes.readInt32LE(8), bytes.readUInt16LE(12), bytes.readUInt16LE(14), bytes.readUInt32LE(16)];
  const wanted = [40, width, height * 2, 1, 32, 0];
  if (fields.join(' ') !== wanted.join(' ')) refuse(`a bitmap frame whose header reads ${fields.join(' ')}, where ${wanted.join(' ')} is needed`);
  const rgba = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const y = height - 1 - row;
    for (let x = 0; x < width; x += 1) {
      const from = 40 + (row * width + x) * 4;
      const to = (y * width + x) * 4;
      rgba[to] = bytes[from + 2];
      rgba[to + 1] = bytes[from + 1];
      rgba[to + 2] = bytes[from];
      rgba[to + 3] = bytes[from + 3];
      const clear = (bytes[40 + width * height * 4 + row * maskRow + (x >> 3)] & (0x80 >> (x & 7))) !== 0;
      if (clear !== (rgba[to + 3] === 0)) refuse(`a bitmap frame whose mask at ${x},${y} does not match its alpha`);
    }
  }
  return { width, height, rgba };
}

// An icon file holding the frames given, each { width, height, rgba } of a square of 1 to 256 px.
function writeIco(frames) {
  if (!frames.length) refuse('an icon file needs a frame');
  const images = frames.map((frame) => {
    if (frame.width !== frame.height || frame.width < 1 || frame.width > 256) refuse(`a frame of ${frame.width} by ${frame.height}, where a square of 1 to 256 px is needed`);
    return frame.width >= PNG_FROM ? writePng(frame) : writeBitmap(frame);
  });
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach((frame, i) => {
    const at = 6 + 16 * i;
    head[at] = frame.width % 256;
    head[at + 1] = frame.height % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(images[i].length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

// The frames of an icon file, each { width, height, format, rgba }, in the file's order, format
// being png or bitmap. The file must start with the icon file's header, list at least one frame,
// and lay each frame's bytes inside the file, apart from the list and from each other. A frame's
// size in the list is its image's size, with 0 for 256, and its entry gives 1 colour plane and 32
// bits a pixel, as writeIco writes them and as Windows reads them to choose a frame.
function readIco(bytes) {
  if (bytes.length < 6 || bytes.readUInt16LE(0) !== 0 || bytes.readUInt16LE(2) !== 1) refuse('not an icon file: its first 4 bytes are not 0 0 1 0');
  const count = bytes.readUInt16LE(4);
  if (count === 0) refuse('an icon file that lists no frame');
  if (bytes.length < 6 + 16 * count) refuse(`an icon file of ${bytes.length} bytes, too short for its list of ${count} frames`);
  const taken = [[0, 6 + 16 * count]];
  const frames = [];
  for (let i = 0; i < count; i += 1) {
    const at = 6 + 16 * i;
    const width = bytes[at] || 256;
    const height = bytes[at + 1] || 256;
    const planes = bytes.readUInt16LE(at + 4);
    const bits = bytes.readUInt16LE(at + 6);
    if (planes !== 1 || bits !== 32) refuse(`frame ${i + 1} of the icon file is listed with ${planes} planes and ${bits} bits a pixel, where 1 plane and 32 bits are needed`);
    const length = bytes.readUInt32LE(at + 8);
    const offset = bytes.readUInt32LE(at + 12);
    if (length === 0 || offset + length > bytes.length) refuse(`frame ${i + 1} of the icon file lies outside it`);
    if (taken.some(([from, to]) => offset < to && from < offset + length)) refuse(`frame ${i + 1} of the icon file overlaps another part of it`);
    taken.push([offset, offset + length]);
    const image = bytes.subarray(offset, offset + length);
    const format = image.subarray(0, 8).equals(PNG_START) ? 'png' : 'bitmap';
    let pixels;
    try {
      pixels = format === 'png' ? readPng(image) : readBitmap(image, width, height);
    } catch (error) {
      if (!(error instanceof IconError)) throw error;
      refuse(`frame ${i + 1} of the icon file: ${error.message}`);
    }
    if (pixels.width !== width || pixels.height !== height) refuse(`frame ${i + 1} of the icon file is listed as ${width} by ${height} and is ${pixels.width} by ${pixels.height}`);
    frames.push({ ...pixels, format });
  }
  return frames;
}

// Each of the frames given, the light file's when none are, drawn from its source in the repository at root.
const drawFrames = (root = REPO, frames = FRAMES) => frames.map(({ size, source }) => rasterize(fs.readFileSync(path.join(root, source), 'utf8'), size));

// An icon file's bytes, of the frames given, drawn from the sources in the repository at root.
const buildIcon = (root = REPO, frames = FRAMES) => writeIco(drawFrames(root, frames));

// Writes both icon files into the repository at root, and gives a line for each. Both are drawn before either is
// written, so a drawing that cannot be read leaves both files as they were.
function writeIcons(root = REPO) {
  const made = ICONS.map(({ file, frames }) => ({ file, frames, bytes: buildIcon(root, frames) }));
  return made.map(({ file, frames, bytes }) => {
    fs.writeFileSync(path.join(root, file), bytes);
    return `wrote ${file}, ${bytes.length} bytes, frames of ${frames.map((f) => f.size).join(', ')} px`;
  });
}

module.exports = { ICON, ICON_DARK, FRAMES, FRAMES_DARK, ICONS, IconError, writePng, readPng, writeIco, readIco, drawFrames, buildIcon, writeIcons };
