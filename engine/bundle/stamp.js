'use strict';

// The stamp (spec sections 1.2 and 2.1): the page number alone in 12 pt Times
// Roman, digits only, right-aligned with its right edge 10 mm from the visible
// right edge and its top 8 mm below the visible top edge, upright as the reader
// sees the page. The bundle builder and the exhibit set both stamp with it.

const { frame, drawAt, MM } = require('./frame');

const SIZE = 12;

// Where the stamp of `number` goes on a page `width` points wide as the reader
// sees it: left and right from the visible left edge, top and baseline down from
// the visible top edge. Digits have no descender, so the baseline is its bottom.
// The exhibit set reads a body page here before it stamps one.
function stampBox(width, number, font) {
  const right = width - 10 * MM;
  return {
    left: right - font.widthOfTextAtSize(String(number), SIZE),
    right,
    top: 8 * MM,
    baseline: 8 * MM + font.heightAtSize(SIZE, { descender: false }),
  };
}

// font: pdf-lib's StandardFonts.TimesRoman, embedded in the page's document.
function stampPage(page, number, font) {
  const f = frame(page);
  const box = stampBox(f.width, number, font);
  drawAt(page, f, String(number), box.left, box.baseline, font, SIZE);
}

// Stamps every page of pdf, the first with `first` and each next page one more,
// except the pages in `skip`, counted from 1 in the file.
function stampPages(pdf, font, { first = 1, skip = [] } = {}) {
  pdf.getPages().forEach((page, i) => {
    if (!skip.includes(i + 1)) stampPage(page, first + i, font);
  });
}

module.exports = { stampBox, stampPage, stampPages };
