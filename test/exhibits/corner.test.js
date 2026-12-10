'use strict';

// F2: the app "never draws over the body's content". Before the build, each body
// page that will be stamped is read where the stamp goes, the box the shared stamp
// draws in. Text there refuses the body, naming the pages. An image or a drawing
// there is built with a warn naming the pages, since the app cannot see whether
// that paint is content.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, PDFName } = require('pdf-lib');
const exhibits = require('../../engine/exhibits');
const { drawAt, MM } = require('../../engine/bundle/frame');
const { encodePng } = require('../../fixtures/lib/png');
const { fixture, manifest, newMatter, build, listTree, drawnBody } = require('./helpers');

// The body with two one-page exhibits of aff-body-numbered.
function inputsWith(t, body) {
  const dir = fixture(t, 'aff-body-numbered');
  const m = manifest('aff-body-numbered');
  return {
    deponent: 'Test Alpha Kappa',
    oath: 'affirmed',
    date: '2026-11-02',
    body: { file: body },
    exhibits: m.exhibits.slice(0, 2).map((e) => ({ file: path.join(dir, e.file), nature: e.nature, reference: e.reference })),
  };
}

// A case number at the top right, 12 pt, right-aligned 28 pt from the right edge,
// as a court header sits (the review's case).
function header(page, { f, font }) {
  const text = 'HC/OS 123/2026';
  drawAt(page, f, text, f.width - 28 - font.widthOfTextAtSize(text, 12), 30, font, 12);
}

test('a body page with text where the stamp goes is refused before anything is written, naming the pages', async (t) => {
  const body = await drawnBody(t, (page, n, ctx) => {
    if (n === 1 || n === 3) header(page, ctx);
  });
  const where = newMatter(t);
  const before = listTree(where.root);
  await assert.rejects(build(where, inputsWith(t, body)), (e) => {
    assert.ok(e instanceof exhibits.Refusal);
    assert.equal(e.code, 'body-corner');
    assert.equal(e.ruleId, 'ST-EXH-PAGE');
    assert.deepEqual(e.pages, [1, 3]);
    assert.match(e.message, /pages 1 and 3/);
    assert.match(e.message, /clear top-right corner/);
    return true;
  });
  assert.deepEqual(listTree(where.root), before);
});

test('text whose baseline sits just below the stamp but whose letters rise into it is refused', async (t) => {
  // Baseline 6 pt below the stamp's, so only the letters' height reaches it.
  const body = await drawnBody(t, (page, n, ctx) => {
    if (n !== 2) return;
    const { f, font } = ctx;
    const text = 'HC/OS 123/2026';
    const baseline = 8 * MM + font.heightAtSize(12, { descender: false }) + 6;
    drawAt(page, f, text, f.width - 28 - font.widthOfTextAtSize(text, 12), baseline, font, 12);
  });
  await assert.rejects(build(newMatter(t), inputsWith(t, body)), (e) => e.code === 'body-corner' && e.pages.join() === '2');
});

test('text at the right but well below the stamp is built with no warning', async (t) => {
  const body = await drawnBody(t, (page, n, ctx) => {
    const { f, font } = ctx;
    const text = 'HC/OS 123/2026';
    drawAt(page, f, text, f.width - 28 - font.widthOfTextAtSize(text, 12), 30 * MM, font, 12);
  });
  const result = await build(newMatter(t), inputsWith(t, body));
  assert.deepEqual(result.warnings, []);
});

test('text at the top left, clear of the stamp, is built with no warning', async (t) => {
  const body = await drawnBody(t, (page, n, { f, font }) => drawAt(page, f, 'HC/OS 123/2026', 20 * MM, 30, font, 12));
  const result = await build(newMatter(t), inputsWith(t, body));
  assert.deepEqual(result.warnings, []);
});

test('a body page that paints an image or a drawing where the stamp goes is built, with a warn naming the pages', async (t) => {
  const body = await drawnBody(t, async (page, n, { f, pdf }) => {
    if (n === 2) {
      // A small seal image over the top right corner.
      const png = await pdf.embedPng(encodePng(8, 8, () => [200, 30, 30]));
      const [x, y] = f.map(f.width - 20 * MM, 15 * MM);
      page.drawImage(png, { x, y, width: 15 * MM, height: 12 * MM });
    }
    if (n === 4) {
      // A filled box drawn across the corner, as a letterhead band.
      const [x, y] = f.map(f.width - 40 * MM, 14 * MM);
      page.drawRectangle({ x, y, width: 38 * MM, height: 10 * MM, color: rgb(0.9, 0.9, 0.9) });
    }
  });
  const result = await build(newMatter(t), inputsWith(t, body));
  const line = result.warnings.find((l) => l.ruleId === 'ST-EXH-PAGE');
  assert.ok(line, JSON.stringify(result.warnings));
  assert.equal(line.status, 'warn');
  assert.deepEqual(line.pages, [2, 4]);
  assert.match(line.detail, /pages 2 and 4/);
  assert.ok(result.checks.includes(line));
});

test('an image or a drawing away from the corner gives no warning', async (t) => {
  const body = await drawnBody(t, async (page, n, { f, pdf }) => {
    const png = await pdf.embedPng(encodePng(8, 8, () => [30, 30, 200]));
    const [x, y] = f.map(25 * MM, 120 * MM);
    page.drawImage(png, { x, y, width: 30 * MM, height: 30 * MM });
    const [rx, ry] = f.map(25 * MM, f.height - 20 * MM);
    page.drawRectangle({ x: rx, y: ry, width: 50 * MM, height: 5 * MM, color: rgb(0.8, 0.8, 0.8) });
  });
  const result = await build(newMatter(t), inputsWith(t, body));
  assert.deepEqual(result.warnings, []);
});

test('a clip over the stamp that paints nothing there is not paint, so it gives no warning', async (t) => {
  const body = await drawnBody(t, (page, n, { f }) => {
    // A clip to a rectangle over the top right corner ("re W n"), ended without
    // painting, then nothing drawn inside it.
    const [x, y] = f.map(f.width - 60 * MM, 30 * MM);
    page.pushOperators(pushGraphicsState(), rectangle(x, y, 58 * MM, 28 * MM), clip(), endPath(), popGraphicsState());
  });
  const result = await build(newMatter(t), inputsWith(t, body));
  assert.deepEqual(result.warnings, []);
});

// Stands in for one page reader of the body check, so that reading `page` throws
// as a reader can on a damaged page.
function failOnPage(t, mod, name, page) {
  const original = mod[name];
  let n = 0;
  mod[name] = async (...args) => {
    n += 1;
    if (n === page) throw new Error('synthetic pdf.js failure');
    return original(...args);
  };
  t.after(() => {
    mod[name] = original;
  });
}

for (const [label, mod, name] of [
  ['text', require('../../engine/check/areas'), 'placedItems'],
  ['content stream', require('../../engine/check/paint'), 'paintBoxes'],
]) {
  test(`a body page whose ${label} cannot be read is refused naming the page, with nothing written`, async (t) => {
    const body = await drawnBody(t, () => {});
    const where = newMatter(t);
    const before = listTree(where.root);
    failOnPage(t, mod, name, 3);
    await assert.rejects(build(where, inputsWith(t, body)), (e) => {
      assert.ok(e instanceof exhibits.Refusal, String(e));
      assert.equal(e.code, 'unreadable');
      assert.deepEqual(e.pages, [3]);
      assert.equal(e.message, 'drawn-body.pdf cannot be read as a PDF. Page 3 could not be read.');
      return true;
    });
    assert.deepEqual(listTree(where.root), before);
  });
}

test('a body page whose content stream cannot be decoded is refused naming the page, with nothing written', async (t) => {
  // Data that is not Flate, which pdf.js reads past as a blank page. Its content
  // is never seen, so the build stops rather than stamp it.
  const body = await drawnBody(t, (page, n, { pdf }) => {
    if (n === 3) page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(Buffer.from('not deflate data'), { Filter: 'FlateDecode' })));
  });
  const where = newMatter(t);
  const before = listTree(where.root);
  await assert.rejects(build(where, inputsWith(t, body)), (e) => {
    assert.ok(e instanceof exhibits.Refusal, String(e));
    assert.equal(e.code, 'unreadable');
    assert.deepEqual(e.pages, [3]);
    assert.equal(e.message, 'drawn-body.pdf cannot be read as a PDF. Page 3 could not be read.');
    return true;
  });
  assert.deepEqual(listTree(where.root), before);
});

test('a page that keeps its own top-right number is not stamped, so nothing near its number is read as in the way', async (t) => {
  const body = await drawnBody(t, (page, n, { f, font }) => {
    const text = String(n);
    drawAt(page, f, text, f.width - 10 * MM - font.widthOfTextAtSize(text, 12), 8 * MM + font.heightAtSize(12, { descender: false }), font, 12);
  });
  const result = await build(newMatter(t), inputsWith(t, body));
  assert.deepEqual(result.record.body.ownNumbers, [1, 2, 3, 4]);
  assert.deepEqual(result.warnings, []);
});
