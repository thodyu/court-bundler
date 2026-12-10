'use strict';

// The logo's public files (build issue 206, ruling 6): the README header, docs/logo/readme-header.png, and the social
// card, docs/logo/social-card.png. Each is a raster, so GitHub shows it the same on a PC without the app's font. They
// were drawn by Chromium from the final lockup and social card of build issue 205, with the app's Geist loaded: the
// header at 4 times the lockup's 168 by 32 units, clear where nothing is drawn, and the card at its own 1280 by 640 on
// white. Those drawings were part of the build's prototypes, which are not in this repository, so this test reads none
// of them. It holds each raster to its size, its form and its colours, and holds the mark in it to the mark of
// docs/logo/icon.svg, drawn by tools/lib/svg.js at the place the lockup and the card put it. To draw a raster again,
// open the lockup or the card by itself in Chromium at the scale below, wait for its font, and save a capture of the
// page: the header with no background, and the card with each text element set to will-change: transform, so that
// Chromium draws its edges in grey and not in the colours of a screen's subpixels.
//
// The README header for GitHub's dark theme, docs/logo/readme-header-dark.png (build issue 206, ruling 10), is the README
// header with its wordmark in white: tools/build-header-dark writes it from the header by tools/lib/header.js. Its mark
// keeps the logo's ink and white. This test holds it to the header pixel for pixel, and to each check of the header but
// the colour of its wordmark.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readPng, writePng } = require('../../tools/lib/icon');
const { rasterize, markOf } = require('../../tools/lib/svg');
const { darkHeader } = require('../../tools/lib/header');
const { runTool } = require('../tools/helpers');

const root = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file));

// Where each puts the mark: the box of the mark's own units it is compared over, as a viewBox, and that box's place and
// size in the raster's pixels. The header draws the lockup at 4 px a unit and moves the mark 2 units left, so the mark's
// unit 2 is the header's pixel 0. The card draws it at 5 px a unit from (96, 144), moved 2 units left the same way.
// The wordmark starts at unit 35 of the lockup, which is pixel 140 of the header and pixel 271 of the card. The dark
// header has the header's places.
const HEADER = { width: 672, height: 128, clear: true, viewBox: '2 0 31 32', at: [0, 0, 124, 128], wordmark: [140, 0, 672, 128] };
const PLACES = {
  'docs/logo/readme-header.png': HEADER,
  'docs/logo/readme-header-dark.png': HEADER,
  'docs/logo/social-card.png': { width: 1280, height: 640, clear: false, viewBox: '0 0 34 32', at: [86, 144, 170, 160], wordmark: [271, 144, 1184, 304] },
};

const SIGNAL = [0xc2, 0x41, 0x0c];

// The PNG's chunks by type, in order.
function chunksOf(bytes) {
  const types = [];
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) types.push(bytes.toString('latin1', at + 4, at + 8));
  return types;
}

// How far the raster's mark is from the mark of docs/logo/icon.svg drawn at its place: the mean and the most of any
// channel, over a clear ground (the colour counted times its alpha, and the alpha) or over white.
function markDistance(png, place) {
  const mark = markOf(fs.readFileSync(path.join(root, 'docs', 'logo', 'icon.svg'), 'utf8'));
  const [x0, y0, w, h] = place.at;
  const drawn = rasterize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${place.viewBox}">${mark}</svg>`, w, h);
  let sum = 0;
  let most = 0;
  let count = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const j = ((y0 + y) * png.width + x0 + x) * 4;
      const a = drawn.rgba[i + 3] / 255;
      for (let c = 0; c < (place.clear ? 4 : 3); c += 1) {
        const want = place.clear ? (c === 3 ? drawn.rgba[i + 3] : drawn.rgba[i + c] * a) : drawn.rgba[i + c] * a + 255 * (1 - a);
        const got = place.clear ? (c === 3 ? png.rgba[j + 3] : (png.rgba[j + c] * png.rgba[j + 3]) / 255) : png.rgba[j + c];
        const off = Math.abs(want - got);
        sum += off;
        most = Math.max(most, off);
        count += 1;
      }
    }
  }
  return { mean: sum / count, most };
}

// What the raster's pixels hold, each as it shows on white: those with a hue (a channel more than 7 from another, where
// the tagline's grey is 7), those near the signal colour, the clear ones and those not quite clear, and the dark ones
// within a box. And the light ones within the box by their own colour, not as they show on white.
function pixelsOf(png, box) {
  const out = { hued: 0, signal: 0, clear: 0, partClear: 0, darkInBox: 0, lightInBox: 0 };
  for (let i = 0; i < png.width * png.height; i += 1) {
    const a = png.rgba[i * 4 + 3];
    const [r, g, b] = [...png.rgba.subarray(i * 4, i * 4 + 3)].map((v) => Math.round((v * a) / 255 + 255 - a));
    if (a === 0) {
      out.clear += 1;
      continue;
    }
    if (a < 255) out.partClear += 1;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 7) out.hued += 1;
    if ([r, g, b].every((v, c) => Math.abs(v - SIGNAL[c]) < 48)) out.signal += 1;
    const [x, y] = [i % png.width, Math.floor(i / png.width)];
    const inBox = x >= box[0] && x < box[2] && y >= box[1] && y < box[3];
    if (a > 200 && Math.max(r, g, b) < 64 && inBox) out.darkInBox += 1;
    if (a > 200 && Math.min(...png.rgba.subarray(i * 4, i * 4 + 3)) > 191 && inBox) out.lightInBox += 1;
  }
  return out;
}

test('the two README headers and the social card are PNG rasters of their size with no text chunk', () => {
  for (const [file, place] of Object.entries(PLACES)) {
    const bytes = read(file);
    assert.deepEqual([...new Set(chunksOf(bytes))], ['IHDR', 'IDAT', 'IEND'], file);
    const png = readPng(bytes);
    assert.deepEqual([png.width, png.height], [place.width, place.height], file);
  }
});

test('the mark in the two README headers and in the social card is the mark of docs/logo/icon.svg at its place', () => {
  for (const [file, place] of Object.entries(PLACES)) {
    const { mean, most } = markDistance(readPng(read(file)), place);
    assert.ok(mean < 1 && most <= 64, `${file}: the mark is a mean of ${mean.toFixed(3)} and at most ${Math.round(most)} from its drawing`);
  }
});

test('the README header is in ink and white on a clear ground and the social card is opaque with no signal colour', () => {
  const header = readPng(read('docs/logo/readme-header.png'));
  const h = pixelsOf(header, PLACES['docs/logo/readme-header.png'].wordmark);
  assert.deepEqual([h.hued, h.signal], [0, 0], 'the header has a colour');
  assert.ok(h.clear > (header.width * header.height) / 2, `the header's ground is not clear: ${h.clear} clear pixels`);
  // The wordmark is drawn: Geist's "Court Bundler" at 80 px covers about a sixth of its box in ink.
  assert.ok(h.darkInBox > (532 * 128) / 10, `the header's wordmark: ${h.darkInBox} pixels of ink`);
  const card = readPng(read('docs/logo/social-card.png'));
  const c = pixelsOf(card, PLACES['docs/logo/social-card.png'].wordmark);
  assert.deepEqual([c.hued, c.signal, c.clear, c.partClear], [0, 0, 0, 0], 'the card has a colour or a clear pixel');
  // Its wordmark is drawn at 100 px in a box 160 px high, and covers about an eighth of it in ink.
  assert.ok(c.darkInBox > (913 * 160) / 10, `the card's wordmark: ${c.darkInBox} pixels of ink`);
  for (const [x, y] of [[0, 0], [1279, 0], [0, 639], [1279, 639]]) assert.deepEqual([...card.rgba.subarray((y * 1280 + x) * 4, (y * 1280 + x) * 4 + 3)], [255, 255, 255], `the card at ${x}, ${y}`);
});

// Ruling 10: the dark header is on a clear ground with no colour, and its wordmark is white, with no ink left in it.
test('the README header for the dark theme has its wordmark in white with no ink on a clear ground and no colour', () => {
  const dark = readPng(read('docs/logo/readme-header-dark.png'));
  const d = pixelsOf(dark, PLACES['docs/logo/readme-header-dark.png'].wordmark);
  assert.deepEqual([d.hued, d.signal, d.darkInBox], [0, 0, 0], 'the dark header has a colour or ink in its wordmark');
  assert.ok(d.clear > (dark.width * dark.height) / 2, `the dark header's ground is not clear: ${d.clear} clear pixels`);
  assert.ok(d.lightInBox > (532 * 128) / 10, `the dark header's wordmark: ${d.lightInBox} pixels of white`);
});

// Ruling 10: the dark header is the README header pixel for pixel, but that each pixel of the wordmark's box that is not
// clear is white at the header's own alpha. Nothing of the header but the mark lies left of the wordmark's box. The
// committed file is what tools/build-header-dark writes from the committed header, byte for byte.
test('the README header for the dark theme is the README header with its wordmark made white and is what tools/build-header-dark writes', () => {
  const light = readPng(read('docs/logo/readme-header.png'));
  const dark = readPng(read('docs/logo/readme-header-dark.png'));
  assert.deepEqual([dark.width, dark.height], [light.width, light.height]);
  const [from] = PLACES['docs/logo/readme-header.png'].wordmark;
  const [, , markWidth] = PLACES['docs/logo/readme-header.png'].at;
  const off = [];
  for (let i = 0; i < light.width * light.height && off.length < 10; i += 1) {
    const x = i % light.width;
    const l = [...light.rgba.subarray(i * 4, i * 4 + 4)];
    const k = [...dark.rgba.subarray(i * 4, i * 4 + 4)];
    if (x >= markWidth && x < from && l[3] !== 0) off.push(`${x},${Math.floor(i / light.width)} is not clear between the mark and the wordmark`);
    const want = x < from || l[3] === 0 ? l : [255, 255, 255, l[3]];
    if (k.join() !== want.join()) off.push(`${x},${Math.floor(i / light.width)} is ${k} where ${want} is wanted`);
  }
  assert.deepEqual(off, []);
  assert.ok(read('docs/logo/readme-header-dark.png').equals(writePng(darkHeader(light))), 'the dark header is not what tools/build-header-dark writes');
  const r = runTool('build-header-dark', ['--out', 'x.png']);
  assert.deepEqual([r.status, r.stderr], [2, 'build-header-dark: takes no arguments, and was given --out x.png\nusage: node tools/build-header-dark\n']);
});
