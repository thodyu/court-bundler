'use strict';

// The page as the reader sees it, after its rotation and inside its visible area
// (the CropBox, or the MediaBox when no CropBox is set). The stamp, the exhibit
// set's sheets and the fixtures all draw through it. Taken from the spike's
// fixture code, which now draws through this file too.

const { degrees, rgb } = require('pdf-lib');

const A4 = [595.28, 841.89];
const MM = 72 / 25.4;

// map(u, v) turns a point u from the visible left and v down from the visible top
// into user space, and angle is the text rotation that reads upright there.
function frame(page) {
  const crop = page.getCropBox();
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const [x0, y0, x1, y1] = [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height];
  const turned = angle % 180 !== 0;
  const map = {
    0: (u, v) => [x0 + u, y1 - v],
    90: (u, v) => [x0 + v, y0 + u],
    180: (u, v) => [x1 - u, y0 + v],
    270: (u, v) => [x1 - v, y1 - u],
  }[angle];
  return { width: turned ? crop.height : crop.width, height: turned ? crop.width : crop.height, angle, map };
}

// Draws text with its baseline at (u, v) in the frame, upright as the reader sees it.
function drawAt(page, f, text, u, v, font, size, color = rgb(0, 0, 0)) {
  const [x, y] = f.map(u, v);
  page.drawText(text, { x, y, size, font, color, rotate: degrees(f.angle) });
}

module.exports = { frame, drawAt, A4, MM };
