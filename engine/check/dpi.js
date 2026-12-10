'use strict';

// ST-DPI (spec F3, PD 86(3)): the scan resolution. For each image drawn over 90%
// or more of the visible page area, its DPI is its pixel width over the length of
// its drawn width in inches, and the same for its height, the higher taken. The
// sides are measured along the image as drawn, so a scan drawn turned reads the
// same as one drawn upright. warn above 300, and not triggered when no page has
// such an image. One line per file. The images are found by walking each page's
// content (paint.js), so no image is decoded.
//
// The 90% share is a design choice of the spec. A figure is shown rounded, and to
// one place when rounding would hide that it is above 300.

const { imageDraws } = require('./paint');
const { pageList } = require('./exhibit-record');

const RULE = 'ST-DPI';
const SHARE = 0.9;
const MAX_DPI = 300;
const EPSILON = 1e-6;

const distance = ([x0, y0], [x1, y1]) => Math.hypot(x1 - x0, y1 - y0);

// The area of a convex polygon inside the rectangle from (0, 0) to (width,
// height): the polygon clipped to each edge in turn, then the shoelace formula.
function areaInside(points, width, height) {
  const edges = [
    [(p) => p[0] >= 0, (a, b) => [0, a[1] + ((b[1] - a[1]) * (0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= width, (a, b) => [width, a[1] + ((b[1] - a[1]) * (width - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= 0, (a, b) => [a[0] + ((b[0] - a[0]) * (0 - a[1])) / (b[1] - a[1]), 0]],
    [(p) => p[1] <= height, (a, b) => [a[0] + ((b[0] - a[0]) * (height - a[1])) / (b[1] - a[1]), height]],
  ];
  let poly = points;
  for (const [inside, cut] of edges) {
    const out = [];
    poly.forEach((p, i) => {
      const prev = poly[(i + poly.length - 1) % poly.length];
      if (inside(p)) {
        if (!inside(prev)) out.push(cut(prev, p));
        out.push(p);
      } else if (inside(prev)) out.push(cut(prev, p));
    });
    poly = out;
    if (!poly.length) return 0;
  }
  return Math.abs(poly.reduce((s, p, i) => s + p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1], 0)) / 2;
}

// The higher of an image's two figures, or null for an image drawn with no width
// or no height.
function dpiOf({ corners: [first, across, , down], width, height }) {
  const inches = [distance(first, across) / 72, distance(first, down) / 72];
  if (!(inches[0] > 0 && inches[1] > 0)) return null;
  return Math.max(width / inches[0], height / inches[1]);
}

const over = (dpi) => dpi > MAX_DPI + EPSILON;
const figure = (dpi) => (over(dpi) && Math.round(dpi) <= MAX_DPI ? (Math.round(dpi * 10) / 10).toFixed(1) : String(Math.round(dpi)));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// doc: the file as a pdf.js document. pdf: the same file in pdf-lib.
async function checkDpi(doc, pdf) {
  const found = [];
  const unread = [];
  for (let n = 1; n <= doc.numPages; n++) {
    let draws;
    try {
      draws = imageDraws(await doc.getPage(n), pdf.getPage(n - 1));
    } catch {
      unread.push(n);
      continue;
    }
    const least = SHARE * draws.width * draws.height * (1 - EPSILON);
    const dpis = draws.images
      .filter((img) => areaInside(img.corners, draws.width, draws.height) >= least)
      .map(dpiOf)
      .filter((d) => d !== null);
    if (dpis.length) found.push({ page: n, dpi: Math.max(...dpis) });
  }

  const unreadWords = unread.length ? ` The content of ${pageList(unread)} could not be read, so a person checks ${unread.length === 1 ? 'its' : 'their'} scan resolution.` : '';
  const high = found.filter((f) => over(f.dpi));
  if (high.length) {
    const groups = new Map();
    for (const f of high) groups.set(figure(f.dpi), [...(groups.get(figure(f.dpi)) || []), f.page]);
    const detail = [...groups].map(([fig, pages]) => `${capital(pageList(pages))}: about ${fig} DPI, above ${MAX_DPI} DPI.`).join(' ');
    return [{ ruleId: RULE, status: 'warn', detail: detail + unreadWords, pages: high.map((f) => f.page) }];
  }
  if (unread.length) return [{ ruleId: RULE, status: 'needs a person', detail: unreadWords.trim(), pages: unread }];
  if (!found.length) return [{ ruleId: RULE, status: 'not triggered', detail: 'No page has an image drawn over 90% or more of its area.', pages: [] }];
  const figures = found.map((f) => Math.round(f.dpi));
  const [lo, hi] = [Math.min(...figures), Math.max(...figures)];
  const range = lo === hi ? `${lo}` : `${lo} to ${hi}`;
  return [{ ruleId: RULE, status: 'pass', detail: `${capital(pageList(found.map((f) => f.page)))}: about ${range} DPI, no more than ${MAX_DPI} DPI.`, pages: found.map((f) => f.page) }];
}

module.exports = { checkDpi, areaInside };
