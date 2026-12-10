'use strict';

// The page areas the checks read (spec F2 and F3, design choices): the top and
// bottom 15% of the visible page, and its left and right 30%. The stamp check and
// the exhibit set's body check both place a number by these.

const { pageItems } = require('./pdf');

const BAND = 0.15;
const SIDE = 0.3;

const isWhole = (str) => /^\d+$/.test(str);

// Where an item sits, as the reader sees the page: band top, middle or bottom,
// by its baseline, and side left, centre or right, by its left edge.
function placeOf(it) {
  const band = it.top < BAND * it.pageHeight ? 'top' : it.top > (1 - BAND) * it.pageHeight ? 'bottom' : 'middle';
  const side = it.left > (1 - SIDE) * it.pageWidth ? 'right' : it.left < SIDE * it.pageWidth ? 'left' : 'centre';
  return { band, side };
}

// A page's text items with their places, upright items only, since a stamp that
// does not read upright is not where the reader looks for it.
async function placedItems(page) {
  return (await pageItems(page)).filter((it) => it.upright).map((it) => ({ ...it, ...placeOf(it) }));
}

module.exports = { BAND, SIDE, isWhole, placeOf, placedItems };
