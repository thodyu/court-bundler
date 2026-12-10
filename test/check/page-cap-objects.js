'use strict';

// The objects that the page cap's test files each build in a pdf-lib
// document: a stream that is an object, an entry of a resources dictionary, a
// Type 3 font and an axial shading. decode-cap.test.js and
// decode-cap-functions.test.js both use them, so they are kept here once.
// register, imageOf, frame and type3Entries are kept here for
// decode-cap-fonts-images.test.js and decode-cap-draws.test.js.
// withKept and NOTHING_KEPT stand in what the sum for the document counts of
// a Type 3 font (build issue 139), for the tests of those files and of
// decode-cap-differential.test.js that read a font at a cap under its floor.
// pdfOf, countsExactly, atBudget, leastBudget, leastCap and shuffled build a document
// and say what the page cap counts of it, for decode-cap-fonts-images.test.js
// and decode-cap-draws.test.js.

const assert = require('node:assert/strict');
const { PDFDict, PDFDocument, PDFName } = require('pdf-lib');
const { limits, overCap } = require('../../engine/check/decode-cap');

// A stream of the bytes given with the dictionary given, as an object of its own.
const stream = (pdf, bytes, dict = {}) => pdf.context.register(pdf.context.stream(bytes, dict));

// Sets name to value in the dictionary under key of a resources dictionary.
function setResource(pdf, holder, key, name, value) {
  let sub = holder.lookupMaybe(PDFName.of(key), PDFDict);
  if (!sub) {
    sub = pdf.context.obj({});
    holder.set(PDFName.of(key), sub);
  }
  sub.set(PDFName.of(name), value);
}

// The value given as an object of its own.
const register = (pdf, value) => pdf.context.register(pdf.context.obj(value));

// An image of the bytes given, one pixel by one, with any entry of more
// beside or in place of its own.
const imageOf = (pdf, bytes, more = {}) => stream(pdf, bytes, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8, ...more });

// A baseline frame header of one component and no scan, between an SOI and
// an EOI, which pdf.js sizes a frame of lines by width from.
const frame = (lines, width) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, lines >> 8, lines & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);

// The entries of a Type 3 font whose /CharProcs is given, with the
// /Resources given or none, for a font written where it is named. Its
// /Encoding names the one glyph a, so text that shows an a sets it.
const type3Entries = (charProcs, res = null) => ({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 10, 10], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: charProcs, Encoding: { Type: 'Encoding', Differences: [97, 'a'] }, FirstChar: 97, LastChar: 97, Widths: [1000], ...(res ? { Resources: res } : {}) });
// That font as an object of its own.
const type3 = (pdf, charProcs, res = null) => register(pdf, type3Entries(charProcs, res));

// An axial shading, a dictionary, whose /Function is fn, with any entry of
// more beside or in place of its own.
const axial = (pdf, fn, more = {}) => pdf.context.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 10, 0], Function: fn, ...more });

// Runs run with the charges given in place of those of limits.kept, what
// the sum for the document counts of each Type 3 font (build issue 139), and puts the
// module's own back when run has returned or thrown, or, where run gives a
// promise, when that has settled.
function withKept(kept, run) {
  const before = limits.kept;
  const back = () => {
    limits.kept = before;
  };
  limits.kept = { ...before, ...kept };
  let result;
  try {
    result = run();
  } catch (error) {
    back();
    throw error;
  }
  if (result && typeof result.then === 'function') return result.finally(back);
  back();
  return result;
}
// No charge to the sum for a Type 3 font, for a test of what a page alone
// counts, or of another kind that only reaches its subject through a font,
// at a cap under one font's floor. A later load of a Type 3 font written
// in a form counts what the first does, once.
const NOTHING_KEPT = Object.freeze({ font: 0, proc: 0, operator: 0, operand: 0, shownByte: 0, imageByte: 0, draw: 0, group: 0, load: 0, loadedByte: 0, loadedFileByte: 0, reload: 1 });

// A PDF of one page with no content for each attach(pdf, resources, page),
// loaded back as a source is. So a page counts only what the walk reaches.
async function pdfOf(...attaches) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const attach of attaches) {
    const page = pdf.addPage([200, 200]);
    attach(pdf, page.node.Resources(), page);
  }
  return PDFDocument.load(await pdf.save(), { updateMetadata: false });
}

// Asserts that the page given counts exactly count bytes: the document is
// read at a cap of count, and that page is over a cap one byte under it.
function countsExactly(pdf, count, page = 1, words = '') {
  assert.equal(overCap(pdf, { maxDecoded: count }), 0, `${words}: read at a cap of ${count}`);
  assert.equal(overCap(pdf, { maxDecoded: count - 1 }), page, `${words}: page ${page} over a cap of ${count - 1}`);
}

// Runs run at a budget of most steps, and puts the module's own back when
// run has returned or thrown.
function atBudget(most, run) {
  const before = limits.stepsMost;
  limits.stepsMost = most;
  try {
    return run();
  } finally {
    limits.stepsMost = before;
  }
}

// The least budget of steps at which the page cap reads pdf, which it
// reads at the module's own, found by halving.
function leastBudget(pdf) {
  const reads = (most) =>
    atBudget(most, () => {
      try {
        overCap(pdf);
        return true;
      } catch (error) {
        if (error.code !== 'TOO_MUCH_WORK') throw error;
        return false;
      }
    });
  assert.ok(reads(limits.stepsMost), 'read at the whole budget');
  let [under, least] = [0, limits.stepsMost];
  while (least - under > 1) {
    const middle = Math.floor((under + least) / 2);
    if (reads(middle)) least = middle;
    else under = middle;
  }
  return least;
}

// The least cap at which the page cap reads pdf with every page within it
// and the sum for the document within it too, found by halving. It is what
// the document counts, where each cap above the least reads it.
function leastCap(pdf) {
  const reads = (maxDecoded) => {
    try {
      return overCap(pdf, { maxDecoded }) === 0;
    } catch (error) {
      if (error.code !== 'UNREADABLE') throw error;
      return false;
    }
  };
  assert.ok(reads(limits.maxDecoded), 'read at the whole cap');
  let [under, least] = [0, limits.maxDecoded];
  while (least - under > 1) {
    const middle = Math.floor((under + least) / 2);
    if (reads(middle)) least = middle;
    else under = middle;
  }
  return least;
}

// attach, with the objects it registers numbered in a shuffled order, the
// same on every run, so that the file holds them in another order than the
// one they were made in, since pdf-lib writes a file's objects by their
// numbers. The numbers come from a pool of POOL, and it fails where attach
// registers more than that, or where the numbers it took rise all the way.
const POOL = 16;
const shuffled = (attach) => (pdf, res, page) => {
  const { context } = pdf;
  const refs = Array.from({ length: POOL }, () => context.nextRef());
  let seed = 139;
  for (let i = POOL - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = Math.floor((seed / 2147483648) * (i + 1));
    [refs[i], refs[j]] = [refs[j], refs[i]];
  }
  const taken = [];
  context.register = (object) => {
    assert.ok(refs.length > 0, `more than ${POOL} objects registered`);
    const ref = refs.pop();
    taken.push(ref.objectNumber);
    context.assign(ref, object);
    return ref;
  };
  try {
    attach(pdf, res, page);
  } finally {
    delete context.register;
  }
  assert.ok(taken.length > 1, `${taken.length} objects registered`);
  assert.ok(
    taken.some((number, i) => i > 0 && number < taken[i - 1]),
    `the numbers ${taken.join(' ')} rise all the way`,
  );
};

module.exports = { stream, register, imageOf, frame, setResource, type3Entries, type3, axial, withKept, NOTHING_KEPT, pdfOf, countsExactly, atBudget, leastBudget, leastCap, shuffled };
