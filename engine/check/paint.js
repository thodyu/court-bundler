'use strict';

// What a page paints other than text, as boxes on the page as the reader sees it:
// left, right, top and bottom in points from the visible top left. Read by walking
// the page's content stream with pdf-lib, so no image is decoded (build issue 13). The walk
// follows the transform through q, Q, cm and form XObjects, each form under its
// /Matrix, and reads each step as pdf.js does, so it finds what pdf.js's operator
// list found before. An image, inline or an XObject, fills the unit square of its
// transform. A path that is filled or stroked covers the box of its points and
// curves. A clip that paints nothing is not paint. An annotation pdf.js would draw
// covers its rectangle. A paint whose extent is not known here (a shading painted
// with sh, a form that draws itself, forms nested or drawn past a cap) is taken to
// cover the whole page, so it is never missed. A content stream pdf-lib cannot decode throws, as does a page
// whose content decodes past a cap.

const { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream } = require('pdf-lib');
const { operators, pageContent, streamBytes, entry } = require('./content');

const IDENTITY = [1, 0, 0, 1, 0, 0];
const UNIT = [0, 0, 1, 1];
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
// Forms drawn on one page, forms drawn inside each other, and bytes of forms
// walked on one page, past which the walk stops and takes the whole page, as for
// a form that draws itself. A form that draws the next one twice would otherwise
// double the work at each depth, and a large form drawn many times is walked each
// time.
const MAX_FORMS = 10000;
const MAX_DEPTH = 32;
const MAX_WALKED = 256 * 2 ** 20;
// The bytes one page's content may decode to, forms included. Past it the page
// cannot be read.
const MAX_DECODED = 256 * 2 ** 20;

// m1 after m2, as pdf.js's Util.transform: a point goes through m2, then m1.
const transform = (m1, m2) => [
  m1[0] * m2[0] + m1[2] * m2[1],
  m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3],
  m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
  m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];
const apply = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f];

const lookup = (dict, key) => dict.lookup(PDFName.of(key));
const number = (dict, ...keys) => {
  const v = keys.map((k) => lookup(dict, k)).find((x) => x !== undefined);
  return v instanceof PDFNumber ? v.asNumber() : undefined;
};

// The box of a cubic Bezier curve from (x0, y0) to (x3, y3), as pdf.js's
// Util.bezierBoundingBox: its ends and, on each axis, where its slope is zero.
function curveBox(x0, y0, x1, y1, x2, y2, x3, y3, box) {
  const along = (p0, p1, p2, p3, axis) => {
    const at = (t) => (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3;
    // The slope is a quadratic a t^2 + b t + c.
    const a = 3 * (-p0 + 3 * p1 - 3 * p2 + p3);
    const b = 6 * (p0 - 2 * p1 + p2);
    const c = 3 * (p1 - p0);
    const roots = [];
    if (Math.abs(a) < 1e-12) {
      if (Math.abs(b) >= 1e-12) roots.push(-c / b);
    } else {
      const d = b * b - 4 * a * c;
      if (d >= 0) roots.push((-b + Math.sqrt(d)) / (2 * a), (-b - Math.sqrt(d)) / (2 * a));
    }
    for (const t of roots) if (t > 0 && t < 1) extend(box, axis, at(t));
  };
  extend(box, 0, x0);
  extend(box, 1, y0);
  extend(box, 0, x3);
  extend(box, 1, y3);
  along(x0, x1, x2, x3, 0);
  along(y0, y1, y2, y3, 1);
}

function extend(box, axis, v) {
  box[axis] = Math.min(box[axis], v);
  box[axis + 2] = Math.max(box[axis + 2], v);
}

const emptyBox = () => [Infinity, Infinity, -Infinity, -Infinity];

// Walks one content stream, adding each paint's box to walker.boxes. walker holds
// what the whole page shares: the transform and the stack q saves it on, which
// pdf.js keeps across forms, so a Q in a form can undo a q made outside it.
function walk(bytes, resources, walker) {
  const { boxes, seen, saved } = walker;
  // The q made in this stream and not yet undone, which pdf.js undoes at its end.
  let open = 0;
  let path = null;
  let [x, y] = [0, 0];
  const point = (px, py) => {
    path = path || emptyBox();
    extend(path, 0, px);
    extend(path, 1, py);
    [x, y] = [px, py];
  };
  const curve = (x1, y1, x2, y2, x3, y3) => {
    path = path || emptyBox();
    curveBox(x, y, x1, y1, x2, y2, x3, y3, path);
    [x, y] = [x3, y3];
  };
  const restore = () => {
    walker.ctm = saved.length ? saved.pop() : walker.ctm;
  };

  // Operands are used as pdf.js uses them, with no check of their type, so the
  // same arithmetic turns one that is not a number into what pdf.js makes of it:
  // [550] adds as "550", and a name or a string spoils its box with NaN.
  for (const { op, args } of operators(bytes)) {
    switch (op) {
      case 'q':
        saved.push(walker.ctm);
        open += 1;
        break;
      case 'Q':
        restore();
        open = Math.max(0, open - 1);
        break;
      case 'cm':
        walker.ctm = transform(walker.ctm, args);
        break;
      case 'm':
      case 'l':
        point(...args);
        break;
      case 're':
        point(args[0] + args[2], args[1] + args[3]);
        point(args[0], args[1]);
        break;
      case 'c':
        curve(...args);
        break;
      case 'v':
        curve(x, y, ...args);
        break;
      case 'y':
        curve(args[0], args[1], args[2], args[3], args[2], args[3]);
        break;
      case 'n':
        path = null;
        break;
      case 'sh':
        boxes.push(walker.whole);
        break;
      case 'EI': {
        const [dict] = args;
        const [w, h] = dict instanceof Map ? [entry(dict, 'W', 'Width'), entry(dict, 'H', 'Height')] : [];
        if (w && h && typeof w === 'number' && typeof h === 'number') drawImage(walker, w, h);
        break;
      }
      case 'Do':
        drawXObject(args[0], resources, walker);
        break;
      default:
        if (PAINT.has(op)) {
          // pdf.js keeps a path's box in 32-bit floats.
          if (path) boxes.push(seen(walker.ctm, path.map(Math.fround)));
          path = null;
        }
    }
  }
  for (; open > 0; open--) restore();
}

// Do: an image fills the unit square of the transform, and a form is walked under
// its /Matrix with its own resources, or else those it is drawn with. A name that
// is not an image or a form paints nothing, as in pdf.js.
function drawXObject(name, resources, walker) {
  const xobjects = resources && lookup(resources, 'XObject');
  if (!name || name.name === undefined || !(xobjects instanceof PDFDict)) return;
  const xobject = walker.context.lookup(xobjects.get(PDFName.of(name.name)));
  if (!(xobject instanceof PDFStream)) return;
  const subtype = lookup(xobject.dict, 'Subtype');
  if (subtype === PDFName.of('Image')) {
    const [w, h] = [number(xobject.dict, 'W', 'Width'), number(xobject.dict, 'H', 'Height')];
    if (w && h) drawImage(walker, w, h);
  } else if (subtype === PDFName.of('Form')) {
    // A form that draws itself would never end, so it stops here, as do forms past
    // the caps. The whole page is taken once.
    const stop = () => {
      if (!walker.stopped) walker.boxes.push(walker.whole);
      walker.stopped = true;
    };
    walker.drawn += 1;
    if (walker.forms.has(xobject) || walker.forms.size >= MAX_DEPTH || walker.drawn > MAX_FORMS) return stop();
    if (!walker.bytes.has(xobject)) walker.bytes.set(xobject, streamBytes(xobject, walker.budget));
    const bytes = walker.bytes.get(xobject);
    walker.walked += bytes.length;
    if (walker.walked > MAX_WALKED) return stop();
    const m = lookup(xobject.dict, 'Matrix');
    const matrix = m instanceof PDFArray && m.size() === 6 && m.asArray().every((v) => v instanceof PDFNumber) ? m.asArray().map((v) => v.asNumber()) : IDENTITY;
    const own = lookup(xobject.dict, 'Resources');
    walker.forms.add(xobject);
    walker.saved.push(walker.ctm);
    walker.ctm = transform(walker.ctm, matrix);
    walk(bytes, own instanceof PDFDict ? own : resources, walker);
    walker.ctm = walker.saved.length ? walker.saved.pop() : walker.ctm;
    walker.forms.delete(xobject);
  }
}

const HIDDEN = 2;
const NOVIEW = 32;
const TYPE = { SQUARE: 5, CIRCLE: 6, WIDGET: 20 };
// Line, Polygon, PolyLine, Highlight, Underline, Squiggly, StrikeOut and Ink,
// which pdf.js draws with an appearance of its own when the file gives none.
const DRAWN_ANYWAY = new Set([4, 7, 8, 9, 10, 11, 12, 15]);

// Whether pdf.js draws an annotation, from its getAnnotations data and, for a
// Square or a Circle with no appearance, its own /IC fill colour in pdf-lib.
function drawn(a, context) {
  const widget = a.annotationType === TYPE.WIDGET;
  if (a.annotationFlags & HIDDEN || (widget && a.annotationFlags & NOVIEW) || !a.rect) return false;
  if (a.hasAppearance || DRAWN_ANYWAY.has(a.annotationType)) return true;
  if (a.hasOwnCanvas && !(widget && a.fieldType === 'Btn')) return true;
  if (a.annotationType !== TYPE.SQUARE && a.annotationType !== TYPE.CIRCLE) return false;
  if (a.borderStyle && a.borderStyle.width > 0) return true;
  const ref = /^(\d+)R(\d*)$/.exec(a.id || '');
  const dict = ref && context.lookup(PDFRef.of(Number(ref[1]), Number(ref[2] || 0)));
  const fill = dict instanceof PDFDict && lookup(dict, 'IC');
  return fill instanceof PDFArray && [1, 3, 4].includes(fill.size());
}

// An image fills the unit square of the transform, which is paint. Where the
// walk keeps images (for ST-DPI), it keeps the square's corners on the page as the
// reader sees it, in the order (0, 0), (1, 0), (1, 1), (0, 1), and the image's size
// in pixels: its width runs from the first corner to the second, its height from
// the first to the last.
function drawImage(walker, width, height) {
  walker.boxes.push(walker.seen(walker.ctm, UNIT));
  if (walker.images) {
    const corners = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].map(([x, y]) => walker.viewport.convertToViewportPoint(...apply(walker.ctm, x, y)));
    walker.images.push({ corners, width, height });
  }
}

// Walks one page's content and returns the walker, with its boxes and, when
// `images` is given, the images drawn.
function walkPage(page, pdfLibPage, { maxDecoded, images = null }) {
  const viewport = page.getViewport({ scale: 1 });
  const seen = (m, [x0, y0, x1, y1]) => {
    const points = [
      [x0, y0],
      [x0, y1],
      [x1, y0],
      [x1, y1],
    ].map(([px, py]) => viewport.convertToViewportPoint(...apply(m, px, py)));
    const us = points.map((pt) => pt[0]);
    const vs = points.map((pt) => pt[1]);
    return { left: Math.min(...us), right: Math.max(...us), top: Math.min(...vs), bottom: Math.max(...vs) };
  };
  const { context } = pdfLibPage.doc;
  const budget = { cap: maxDecoded, left: maxDecoded };
  const walker = { context, ctm: IDENTITY, saved: [], forms: new Set(), drawn: 0, walked: 0, stopped: false, bytes: new Map(), budget, boxes: [], images, seen, viewport, whole: { left: 0, right: viewport.width, top: 0, bottom: viewport.height } };
  walk(pageContent(pdfLibPage, budget), pdfLibPage.node.Resources(), walker);
  return walker;
}

// page: pdf.js's page, for the reader's view and the annotations it would draw.
// pdfLibPage: the same page in pdf-lib, whose content is walked. Neither is changed.
// maxDecoded: the bytes the page's content may decode to, which a test lowers.
async function paintBoxes(page, pdfLibPage, { maxDecoded = MAX_DECODED } = {}) {
  const { boxes, seen, context } = walkPage(page, pdfLibPage, { maxDecoded });
  // An annotation paints inside its rectangle, in page space.
  for (const a of await page.getAnnotations()) if (drawn(a, context)) boxes.push(seen(IDENTITY, a.rect));
  return boxes;
}

// The images a page draws, each { corners, width, height } as drawImage keeps
// them, the page's visible width and height, in points. No image is decoded.
function imageDraws(page, pdfLibPage, { maxDecoded = MAX_DECODED } = {}) {
  const { images, viewport } = walkPage(page, pdfLibPage, { maxDecoded, images: [] });
  return { images, width: viewport.width, height: viewport.height };
}

module.exports = { paintBoxes, imageDraws, MAX_DECODED };
