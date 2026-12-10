'use strict';

// The app's two icon files (build issue 206, rulings 3 and 9, and build issue 234, rulings 8 and 9), read back from
// their bytes: app/main/court-bundler.ico, which a window is given on a light title bar, and
// app/main/court-bundler-dark.ico, which it is given on a dark one. Each holds a frame of each size, each frame's pixels
// are what its SVG in docs/logo/ draws, the frames of 16, 20 and 24 px are on whole pixels, and every frame is in ink
// and white. Each frame of the dark file is the light file's frame of that size with white and ink exchanged. The
// readers of an icon file and of a PNG refuse what they do not read, so a frame that is not there or not whole fails
// rather than passes. tools/build-icon writes both files, from tools/lib/icon.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { root, tempDir, writeFile, runTool } = require('./helpers');
const { ICON, ICON_DARK, FRAMES, FRAMES_DARK, ICONS, IconError, writePng, readPng, writeIco, readIco, drawFrames, buildIcon, writeIcons } = require('../../tools/lib/icon');
const { rasterize } = require('../../tools/lib/svg');

const INK = [0x0b, 0x0b, 0x0c];
const WHITE = [0xff, 0xff, 0xff];
const SIGNAL = [0xc2, 0x41, 0x0c];
// Ruling 3 of build issue 206 and ruling 9 of build issue 234: the sizes of each file's frames, in the file's order.
const SIZES = [16, 20, 24, 32, 48, 64, 256];
// The drawing each frame comes from, by its name in docs/logo/: the light file's, and the dark file's with -dark after it.
const DRAWINGS = ['mark-16', 'mark-20', 'mark-24', 'icon', 'icon', 'icon', 'icon'];
// A committed icon file, read back.
const committed = (file) => readIco(fs.readFileSync(path.join(root, file)));
// An icon file as tools/build-icon would write it now, read back, so that a case holds the writer as well as the committed file.
const built = (frames) => readIco(buildIcon(root, frames));

// The pixels where two drawings of one size differ by more than 1 in a byte, as "x,y", the first 10.
function differences(a, b) {
  assert.deepEqual([a.width, a.height], [b.width, b.height]);
  const found = [];
  for (let i = 0; i < a.rgba.length && found.length < 10; i += 4) {
    if ([0, 1, 2, 3].some((c) => Math.abs(a.rgba[i + c] - b.rgba[i + c]) > 1)) found.push(`${(i / 4) % a.width},${Math.floor(i / 4 / a.width)}`);
  }
  return found;
}

// A drawing as it is seen: the colour of a clear pixel, which the drawing of an SVG may leave where a shape covers too
// little of the pixel to show, counts for nothing, so it is taken out.
function seen({ width, height, rgba }) {
  const out = Buffer.from(rgba);
  for (let i = 0; i < out.length; i += 4) if (out[i + 3] === 0) out.fill(0, i, i + 3);
  return { width, height, rgba: out };
}

// A drawing as it is seen with white and ink exchanged: each colour of a pixel that is not clear is taken from the sum
// of ink and white, so ink is white, white is ink and a grey between them is the grey as far from the other end. Its
// alpha stays.
function exchanged(frame) {
  const { width, height, rgba } = seen(frame);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] !== 0) for (const c of [0, 1, 2]) rgba[i + c] = INK[c] + WHITE[c] - rgba[i + c];
  }
  return { width, height, rgba };
}

test('the two icon files are the light and the dark file of app/main and each holds its seven frames from 16 to 256 px in order', () => {
  assert.deepEqual([ICON, ICON_DARK], ['app/main/court-bundler.ico', 'app/main/court-bundler-dark.ico']);
  assert.deepEqual(ICONS, [{ file: ICON, frames: FRAMES }, { file: ICON_DARK, frames: FRAMES_DARK }]);
  for (const { file, frames } of ICONS) {
    const read = committed(file);
    assert.deepEqual(read.map((f) => [f.width, f.height]), SIZES.map((size) => [size, size]), file);
    assert.deepEqual(frames.map((f) => f.size), SIZES, file);
    assert.deepEqual(built(frames).map((f) => [f.width, f.height]), SIZES.map((size) => [size, size]), `${file} as it would be built now`);
  }
});

test('each frame of each icon file is what its SVG in docs/logo draws at its size and the frames of 16 and 20 and 24 px are drawn from the drawings for those sizes', () => {
  assert.deepEqual(FRAMES.map((f) => f.source), DRAWINGS.map((name) => `docs/logo/${name}.svg`));
  assert.deepEqual(FRAMES_DARK.map((f) => f.source), DRAWINGS.map((name) => `docs/logo/${name}-dark.svg`));
  for (const { file, frames } of ICONS) {
    const read = committed(file);
    assert.equal(read.length, frames.length, file);
    frames.forEach(({ size, source }, i) => {
      const drawn = rasterize(fs.readFileSync(path.join(root, source), 'utf8'), size);
      assert.deepEqual(differences(read[i], drawn), [], `the frame of ${size} px of ${file} against ${source}`);
    });
  }
});

// Ruling 3 of build issue 206: the frame of 16 px comes from a drawing on whole pixels. Its ruling 11 (c): so does the
// frame of 24 px. Ruling 9 of build issue 234: so does the frame of 20 px, in both files. The committed frames, and the
// drawings of the SVGs themselves.
test('the frames of 16 and 20 and 24 px of each icon file are on whole pixels with each pixel ink or white or clear and none part covered', () => {
  const kindsOf = ({ rgba }) => {
    const kinds = new Set();
    for (let i = 0; i < rgba.length; i += 4) {
      const [r, g, b, a] = rgba.subarray(i, i + 4);
      kinds.add(a === 0 ? 'clear' : a === 255 && [r, g, b].join() === INK.join() ? 'ink' : a === 255 && [r, g, b].join() === WHITE.join() ? 'white' : `${r},${g},${b},${a}`);
    }
    return [...kinds].sort();
  };
  for (const { file, frames } of ICONS) {
    const read = committed(file);
    [16, 20, 24].forEach((size, i) => {
      assert.equal(read[i].width, size, file);
      assert.equal(frames[i].size, size, file);
      assert.deepEqual(kindsOf(read[i]), ['clear', 'ink', 'white'], `the frame of ${size} px of ${file}`);
      assert.deepEqual(kindsOf(rasterize(fs.readFileSync(path.join(root, frames[i].source), 'utf8'), size)), ['clear', 'ink', 'white'], frames[i].source);
    });
  }
});

// Ruling 9 of build issue 205: the logo is in ink only. Each pixel of each frame lies between ink and white, as
// a grey whose three colours differ by no more than ink's own, so no pixel takes the signal colour or any hue.
test('every frame of each icon file is in ink and white with no pixel of the signal colour or any other hue', () => {
  for (const { file } of ICONS) {
    for (const frame of committed(file)) {
      for (let i = 0; i < frame.rgba.length; i += 4) {
        const [r, g, b, a] = frame.rgba.subarray(i, i + 4);
        if (a === 0) continue;
        assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 1 && Math.min(r, g, b) >= INK[0], `the frame of ${frame.width} px of ${file} has ${r},${g},${b} at ${(i / 4) % frame.width},${Math.floor(i / 4 / frame.width)}`);
        assert.notDeepEqual([r, g, b], SIGNAL);
      }
    }
  }
});

// Ruling 8 of build issue 234: the dark file holds every frame of the light one with white and ink exchanged, and
// nothing else of a frame differs. Held on the committed files, and on the frames as the SVGs draw them now, so that a
// dark drawing that leaves its light one fails before the files are built again.
test('the dark icon file holds every frame of the light one with white and ink exchanged', () => {
  const light = committed(ICON);
  const dark = committed(ICON_DARK);
  assert.deepEqual(dark.map((f) => f.width), light.map((f) => f.width));
  light.forEach((frame, i) => assert.deepEqual(differences(seen(dark[i]), exchanged(frame)), [], `the committed frame of ${frame.width} px`));
  const drawnDark = drawFrames(root, FRAMES_DARK);
  drawFrames(root, FRAMES).forEach((frame, i) => assert.deepEqual(differences(seen(drawnDark[i]), exchanged(frame)), [], `the frame of ${frame.width} px as drawn now`));
  // The exchange changes a frame, so the light file is not also the dark one, and done twice it gives the frame back.
  for (const frame of light) {
    assert.notDeepEqual(differences(seen(frame), exchanged(frame)), [], `the frame of ${frame.width} px is its own exchange`);
    assert.deepEqual(differences(seen(frame), exchanged(exchanged(frame))), []);
  }
  // Ink for white and white for ink, each pixel by itself: of the frame of 16 px, where the light file has white the
  // dark one has ink, and where it has ink the dark one has white.
  const pixel = (frame, i) => [...frame.rgba.subarray(i * 4, i * 4 + 4)];
  for (let i = 0; i < 16 * 16; i += 1) {
    const [from, to] = [pixel(light[0], i), pixel(dark[0], i)];
    if (from[3] === 0) assert.equal(to[3], 0);
    else assert.deepEqual(to, from.slice(0, 3).join() === INK.join() ? [...WHITE, 255] : [...INK, 255], `pixel ${i} of the frame of 16 px`);
  }
});

test('in each icon file the frames under 256 px are 32-bit bitmaps and the frame of 256 px is a PNG as Windows reads them', () => {
  const formats = ['16 bitmap', '20 bitmap', '24 bitmap', '32 bitmap', '48 bitmap', '64 bitmap', '256 png'];
  for (const { file, frames } of ICONS) {
    assert.deepEqual(committed(file).map((f) => `${f.width} ${f.format}`), formats, file);
    assert.deepEqual(built(frames).map((f) => `${f.width} ${f.format}`), formats, `${file} as it would be built now`);
  }
});

// A repository of the drawings alone, in a folder of the test's own.
function drawingsOnly(t) {
  const repo = tempDir(t);
  for (const file of new Set([...FRAMES, ...FRAMES_DARK].map((f) => f.source))) writeFile(path.join(repo, file), fs.readFileSync(path.join(root, file)));
  return repo;
}

test('buildIcon draws the frames it is given from the SVGs of the repository it is given', (t) => {
  const repo = drawingsOnly(t);
  for (const { file, frames } of ICONS) {
    const made = readIco(buildIcon(repo, frames));
    assert.deepEqual(made.map((f) => f.width), SIZES);
    // The same frames as the committed file, and others when the SVG changes.
    committed(file).forEach((frame, i) => assert.deepEqual(differences(frame, made[i]), [], file));
    assert.deepEqual(drawFrames(repo, frames).map((f) => f.width), SIZES);
  }
  // With no frames named it builds the light file.
  committed(ICON).forEach((frame, i) => assert.deepEqual(differences(frame, readIco(buildIcon(repo))[i]), []));
  assert.notDeepEqual(differences(committed(ICON)[0], readIco(buildIcon(repo, FRAMES_DARK))[0]), []);
  writeFile(path.join(repo, 'docs/logo/icon.svg'), fs.readFileSync(path.join(root, 'docs/logo/icon.svg'), 'utf8').replace('viewBox="-1 0 32 32"', 'viewBox="0 0 32 32"'));
  assert.notDeepEqual(differences(committed(ICON)[3], readIco(buildIcon(repo))[3]), []);
  // The dark file is drawn from its own SVGs, so the light one's change leaves it as it was.
  assert.deepEqual(differences(committed(ICON_DARK)[3], readIco(buildIcon(repo, FRAMES_DARK))[3]), []);
});

// tools/build-icon writes both files through writeIcons, which a test can point at a folder of its own.
test('writeIcons writes both icon files into the repository it is given and names each with its sizes', (t) => {
  const repo = drawingsOnly(t);
  fs.mkdirSync(path.join(repo, 'app', 'main'), { recursive: true });
  const lines = writeIcons(repo);
  for (const { file, frames } of ICONS) {
    const bytes = fs.readFileSync(path.join(repo, file));
    assert.deepEqual(bytes, buildIcon(repo, frames), file);
    committed(file).forEach((frame, i) => assert.deepEqual(differences(frame, readIco(bytes)[i]), [], file));
  }
  assert.deepEqual(lines, ICONS.map(({ file }) => `wrote ${file}, ${fs.statSync(path.join(repo, file)).size} bytes, frames of 16, 20, 24, 32, 48, 64, 256 px`));
  // A drawing that cannot be read leaves both files as they were, the light one too, which is drawn first.
  const before = ICONS.map(({ file }) => fs.readFileSync(path.join(repo, file)));
  // The light file's drawing changes, so that file would be written anew, and the dark file's drawing is gone.
  writeFile(path.join(repo, 'docs/logo/icon.svg'), fs.readFileSync(path.join(root, 'docs/logo/icon.svg'), 'utf8').replace('viewBox="-1 0 32 32"', 'viewBox="0 0 32 32"'));
  assert.notDeepEqual(buildIcon(repo, FRAMES), fs.readFileSync(path.join(repo, ICON)));
  fs.rmSync(path.join(repo, 'docs/logo/icon-dark.svg'));
  assert.throws(() => writeIcons(repo), /icon-dark\.svg/);
  assert.deepEqual(ICONS.map(({ file }) => fs.readFileSync(path.join(repo, file))), before);
});

// Ruling 11 (d): each entry of an icon file's list of frames gives 1 colour plane and 32 bits a pixel, which Windows reads
// to choose a frame, in each committed file and in each file as it would be built now. The reader refuses an entry that
// gives anything else.
test('each frame an icon file lists has 1 plane and 32 bits a pixel and the reader refuses any other', () => {
  const entries = (bytes) => Array.from({ length: bytes.readUInt16LE(4) }, (_, i) => [bytes.readUInt16LE(6 + 16 * i + 4), bytes.readUInt16LE(6 + 16 * i + 6)]);
  for (const { file, frames } of ICONS) {
    assert.deepEqual(entries(fs.readFileSync(path.join(root, file))), Array(SIZES.length).fill([1, 32]), file);
    assert.deepEqual(entries(buildIcon(root, frames)), Array(SIZES.length).fill([1, 32]), `${file} as it would be built now`);
  }
  const good = writeIco([square(2), square(4)]);
  for (const [at, value, planes, bits] of [[4, 0, 0, 32], [4, 7, 7, 32], [6, 0, 1, 0], [6, 24, 1, 24]]) {
    const bytes = Buffer.from(good);
    bytes.writeUInt16LE(value, 6 + 16 + at);
    const message = `frame 2 of the icon file is listed with ${planes} planes and ${bits} bits a pixel, where 1 plane and 32 bits are needed`;
    assert.throws(() => readIco(bytes), (e) => e instanceof IconError && e.message === message, `${planes} planes and ${bits} bits`);
  }
});

test('tools/build-icon takes no arguments', () => {
  const r = runTool('build-icon', ['--out', 'x.ico']);
  assert.equal(r.status, 2);
  assert.equal(r.stderr, 'build-icon: takes no arguments, and was given --out x.ico\nusage: node tools/build-icon\n');
});

// The readers, on frames made here.
const square = (size, colour = [0x0b, 0x0b, 0x0c, 0xff]) => ({ width: size, height: size, rgba: Buffer.from(Array.from({ length: size * size }, () => colour).flat()) });
// A frame whose top left pixel is clear and the rest ink, so that a frame read upside down or across differs.
function marked(size) {
  const frame = square(size);
  frame.rgba.fill(0, 0, 4);
  frame.rgba.set([255, 0, 0, 128], (size * size - 1) * 4);
  return frame;
}

test('an icon file written here is read back frame for frame with a bitmap the right way up and a PNG', () => {
  const frames = [marked(3), marked(33), marked(256)];
  const read = readIco(writeIco(frames));
  assert.deepEqual(read.map((f) => [f.width, f.format]), [[3, 'bitmap'], [33, 'bitmap'], [256, 'png']]);
  read.forEach((f, i) => assert.deepEqual(f.rgba, frames[i].rgba));
});

test('the icon file reader refuses what is not an icon file of whole frames', () => {
  const good = writeIco([square(2), square(4)]);
  const broken = (change) => {
    const bytes = Buffer.from(good);
    change(bytes);
    return bytes;
  };
  const refused = {
    'no bytes': [Buffer.alloc(0), /not an icon file/],
    'a cursor file': [broken((b) => b.writeUInt16LE(2, 2)), /not an icon file/],
    'a list of no frames': [broken((b) => b.writeUInt16LE(0, 4)), /lists no frame/],
    'a list longer than the file': [good.subarray(0, 20), /too short for its list of 2 frames/],
    'a frame past the end': [broken((b) => b.writeUInt32LE(b.length, 6 + 12)), /frame 1 of the icon file lies outside it/],
    'a frame of no bytes': [broken((b) => b.writeUInt32LE(0, 6 + 8)), /frame 1 of the icon file lies outside it/],
    'a frame over the list': [broken((b) => b.writeUInt32LE(0, 6 + 12)), /frame 1 of the icon file overlaps another part of it/],
    'two frames at one place': [broken((b) => b.writeUInt32LE(b.readUInt32LE(6 + 12), 6 + 16 + 12)), /frame 2 of the icon file/],
    'a size in the list that is not the size of the frame': [broken((b) => { b[6] = 3; b[7] = 3; }), /frame 1 .* 3 by 3 px takes/],
    'a size in the list that is not the size of a PNG frame': [(() => { const b = writeIco([square(256)]); b[6] = 128; b[7] = 128; return b; })(), /frame 1 of the icon file is listed as 128 by 128 and is 256 by 256/],
    'a bitmap of 24 bits': [broken((b) => b.writeUInt16LE(24, b.readUInt32LE(6 + 12) + 14)), /header reads 40 2 4 1 24 0/],
    'a bitmap that is compressed': [broken((b) => b.writeUInt32LE(3, b.readUInt32LE(6 + 12) + 16)), /header reads 40 2 4 1 32 3/],
    'a bitmap whose mask says clear where it is opaque': [broken((b) => { b[b.readUInt32LE(6 + 12) + 40 + 2 * 2 * 4] = 0x80; }), /mask at 0,1 does not match its alpha/],
  };
  for (const [what, [bytes, pattern]] of Object.entries(refused)) {
    assert.throws(() => readIco(bytes), (e) => e instanceof IconError && pattern.test(e.message), what);
  }
  assert.throws(() => writeIco([]), /needs a frame/);
  assert.throws(() => writeIco([{ width: 2, height: 3, rgba: Buffer.alloc(24) }]), /a frame of 2 by 3/);
  assert.throws(() => writeIco([square(257)]), /a frame of 257 by 257/);
});

// A PNG of 2 by 2 written here, with the filter and the colour type given, whose pixels are those of
// rows (red, green, blue and alpha each), so that each filter is read as the PNG specification reads it.
// chunks: given the IHDR's 13 bytes and the IDAT's deflated data, the chunks the PNG holds after its signature, as
// [type, data] pairs, so that a case can change one.
const AS_MADE = (header, idat) => [['IHDR', header], ['IDAT', idat], ['IEND', Buffer.alloc(0)]];
function pngOf(rows, { filter = 0, colourType = 6, interlace = 0, depth = 8, chunks = AS_MADE } = {}) {
  const channels = colourType === 6 ? 4 : 3;
  const width = rows[0].length / 4;
  const raw = [];
  rows.forEach((row, y) => {
    const line = row.filter((_, i) => channels === 4 || i % 4 !== 3);
    const prior = y > 0 ? rows[y - 1].filter((_, i) => channels === 4 || i % 4 !== 3) : line.map(() => 0);
    raw.push(filter);
    line.forEach((value, i) => {
      const left = i >= channels ? line[i - channels] : 0;
      const up = prior[i];
      const corner = i >= channels ? prior[i - channels] : 0;
      const p = left + up - corner;
      const paeth = Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - corner) ? left : Math.abs(p - up) <= Math.abs(p - corner) ? up : corner;
      const base = [0, left, y > 0 ? up : 0, (left + (y > 0 ? up : 0)) >> 1, y > 0 ? paeth : left][filter];
      raw.push((value - base) & 0xff);
    });
  });
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header.set([depth, colourType, 0, 0, interlace], 8);
  const made = chunks(header, zlib.deflateSync(Buffer.from(raw)), raw);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...made.map(([type, data]) => chunk(type, data))]);
}
const ROWS = [[10, 20, 30, 255, 200, 100, 50, 128], [0, 0, 0, 0, 255, 255, 255, 255]];

test('the PNG reader reads each of the five filters and colour with and without alpha', () => {
  for (const filter of [0, 1, 2, 3, 4]) {
    assert.deepEqual([...readPng(pngOf(ROWS, { filter })).rgba], ROWS.flat(), `filter ${filter}`);
  }
  const opaque = ROWS.map((row) => row.map((v, i) => (i % 4 === 3 ? 255 : v)));
  assert.deepEqual([...readPng(pngOf(ROWS, { colourType: 2, filter: 4 })).rgba], opaque.flat());
  const frame = marked(5);
  assert.deepEqual(readPng(writePng(frame)).rgba, frame.rgba);
});

test('the PNG reader refuses a PNG it does not read and bytes that are not a whole PNG', () => {
  const good = pngOf(ROWS);
  const refused = {
    'no signature': [Buffer.concat([Buffer.from('GIF89a'), good.subarray(6)]), /not a PNG/],
    'a changed byte': [Buffer.concat([good.subarray(0, 40), Buffer.from([good[40] ^ 1]), good.subarray(41)]), /checksum does not match/],
    'bytes cut off': [good.subarray(0, good.length - 12), /cut off at byte .* before its IEND/],
    'a chunk past the end': [(() => { const b = Buffer.from(good); b.writeUInt32BE(1e6, 33); return b; })(), /IDAT chunk runs past its end/],
    'bytes after the end': [Buffer.concat([good, Buffer.from([0])]), /1 bytes after its IEND/],
    'a palette': [pngOf(ROWS, { colourType: 3 }), /colour type 3/],
    'an interlaced PNG': [pngOf(ROWS, { interlace: 1 }), /interlace 1/],
    'a depth of 16': [pngOf(ROWS, { depth: 16 }), /depth 16/],
    'an unknown filter': [pngOf(ROWS, { filter: 5 }), /row 0 has the filter 5/],
    'a first chunk that is not IHDR': [pngOf(ROWS, { chunks: (h, d) => [['IDAT', d], ['IHDR', h], ['IEND', Buffer.alloc(0)]] }), /first chunk is IDAT, not IHDR/],
    'an IHDR of 12 bytes': [pngOf(ROWS, { chunks: (h, d) => AS_MADE(h.subarray(0, 12), d) }), /no IHDR chunk of 13 bytes/],
    'a width of 0': [pngOf(ROWS, { chunks: (h, d) => { const z = Buffer.from(h); z.writeUInt32BE(0, 0); return AS_MADE(z, d); } }), /a PNG of 0 by 2$/],
    'data that is not deflated': [pngOf(ROWS, { chunks: (h) => AS_MADE(h, Buffer.from('not deflated')) }), /does not inflate to 2 rows of 9 bytes/],
    'data a row short': [pngOf(ROWS, { chunks: (h, d, raw) => AS_MADE(h, zlib.deflateSync(Buffer.from(raw.slice(0, 9)))) }), /data is 9 bytes, where 2 rows of 9 bytes make 18/],
  };
  for (const [what, [bytes, pattern]] of Object.entries(refused)) {
    assert.throws(() => readPng(bytes), (e) => e instanceof IconError && pattern.test(e.message), what);
  }
});
