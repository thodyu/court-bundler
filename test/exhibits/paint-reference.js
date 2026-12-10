'use strict';

// The paint check as build issue 12 shipped it, kept as the reference the walk of build issue 13 is
// compared with (test/exhibits/paint.test.js and paint-same.test.js). It reads
// pdf.js's operator list, which decodes every image, so it is slow on scans. Do
// not change it: it is the answer the new walk must give.
//
// What a page paints other than text, as boxes on the page as the reader sees it:
// left, right, top and bottom in points from the visible top left. Read from
// pdf.js's operator list, following the transform through save, restore,
// transform and form XObjects. An image fills the unit square of its transform.
// A path that is filled or stroked covers the box pdf.js gives it. A paint whose
// extent is not known here (a shading, a repeated or grouped image, a raw fill)
// is taken to cover the whole page, so it is never missed.

const { pdfjs } = require('../../engine/check/pdf');

const IMAGE = ['paintImageXObject', 'paintImageMaskXObject', 'paintInlineImageXObject', 'paintSolidColorImageMask'];
const WHOLE_PAGE = ['shadingFill', 'paintImageXObjectRepeat', 'paintImageMaskXObjectRepeat', 'paintImageMaskXObjectGroup', 'paintInlineImageXObjectGroup', 'rawFillPath'];

async function paintBoxes(page) {
  const lib = await pdfjs();
  const { OPS, Util } = lib;
  const op = (names) => new Set(names.map((n) => OPS[n]));
  const images = op(IMAGE);
  const whole = op(WHOLE_PAGE);
  const viewport = page.getViewport({ scale: 1 });
  const list = await page.getOperatorList();

  // A box in user space under the transform m, as the reader sees it.
  const apply = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f];
  const seen = (m, [x0, y0, x1, y1]) => {
    const points = [
      [x0, y0],
      [x0, y1],
      [x1, y0],
      [x1, y1],
    ].map(([x, y]) => viewport.convertToViewportPoint(...apply(m, x, y)));
    const us = points.map((p) => p[0]);
    const vs = points.map((p) => p[1]);
    return { left: Math.min(...us), right: Math.max(...us), top: Math.min(...vs), bottom: Math.max(...vs) };
  };
  const page0 = { left: 0, right: viewport.width, top: 0, bottom: viewport.height };

  const boxes = [];
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let inAnnotation = 0;
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = Util.transform(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (args[0]) ctm = Util.transform(ctm, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (fn === OPS.beginAnnotation) {
      // An annotation paints inside its rectangle, in page space.
      if (inAnnotation++ === 0 && args[1]) boxes.push(seen([1, 0, 0, 1, 0, 0], args[1]));
    } else if (fn === OPS.endAnnotation) inAnnotation = Math.max(0, inAnnotation - 1);
    else if (inAnnotation) return;
    else if (images.has(fn)) boxes.push(seen(ctm, [0, 0, 1, 1]));
    else if (whole.has(fn)) boxes.push(page0);
    else if (fn === OPS.constructPath) {
      const [paint, , minMax] = args;
      if (paint !== OPS.endPath && minMax && minMax.every(Number.isFinite)) boxes.push(seen(ctm, minMax));
    }
  });
  return boxes;
}

module.exports = { paintBoxes };
