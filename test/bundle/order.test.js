'use strict';

// The order of a bundle (spec F1): chronological from the dates entered, equal
// dates in the order entered, the user's reorder kept, and the sections each form
// asks for, with serial numbers run on across them.

const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { indexOrder, proposedOrder } = require('../../engine/bundle/order');

const doc = (id, date, extra = {}) => ({ id, date, description: `Document ${id}`, originalCopy: 'Copy', ...extra });

test('the proposed order is chronological, and equal dates keep the order entered', () => {
  const docs = [doc('a', '2026-03-05'), doc('b', '2026-03-01'), doc('c', '2026-03-05'), doc('d', '2026-03-01'), doc('e', '2026-02-28')];
  assert.deepEqual(
    proposedOrder(docs).map((d) => d.id),
    ['e', 'b', 'd', 'a', 'c'],
  );
});

test("the user's reorder is kept as given, dates or not", () => {
  const docs = [doc('a', '2026-03-01'), doc('b', '2026-03-02'), doc('c', '2026-03-03')];
  const entries = indexOrder({ bundle: 'agreed', documents: docs, order: ['c', 'a', 'b'] });
  assert.deepEqual(
    entries.map((e) => [e.no, e.id]),
    [
      [1, 'c'],
      [2, 'a'],
      [3, 'b'],
    ],
  );
});

test('a reorder must name every document once', () => {
  const docs = [doc('a', '2026-03-01'), doc('b', '2026-03-02')];
  for (const order of [['a'], ['a', 'a'], ['a', 'b', 'c'], ['a', 'x']]) {
    assert.throws(() => indexOrder({ bundle: 'agreed', documents: docs, order }), { code: 'input', message: /^The new order must name each of the 2 documents once/ });
  }
});

test('Form 21 with authenticity in dispute: the undisputed section first, each in its order, serial numbers run on', () => {
  const docs = [doc('1', '2026-05-04'), doc('2', '2026-05-05'), doc('3', '2026-05-06', { authenticityDisputedBy: 'Defendant' }), doc('4', '2026-05-07'), doc('5', '2026-05-08', { authenticityDisputedBy: 'Defendant' }), doc('6', '2026-05-09')];
  assert.deepEqual(
    indexOrder({ bundle: 'agreed', documents: docs }).map((e) => [e.no, e.id, e.section]),
    [
      [1, '1', 'Documents of which authenticity is not in dispute'],
      [2, '2', 'Documents of which authenticity is not in dispute'],
      [3, '4', 'Documents of which authenticity is not in dispute'],
      [4, '6', 'Documents of which authenticity is not in dispute'],
      [5, '3', 'Documents of which authenticity is in dispute'],
      [6, '5', 'Documents of which authenticity is in dispute'],
    ],
  );
});

test('Form 21 with nothing in dispute has no sections', () => {
  const docs = [doc('1', '2026-05-04'), doc('2', '2026-05-05')];
  assert.deepEqual(
    indexOrder({ bundle: 'agreed', documents: docs }).map((e) => e.section),
    [null, null],
  );
});

test("Form 22: the Claimant's documents, then the Defendant's, each in its order", () => {
  const docs = [doc('d1', '2026-01-01', { party: 'Defendant' }), doc('c1', '2026-01-03', { party: 'Claimant' }), doc('d2', '2026-01-02', { party: 'Defendant' }), doc('c2', '2026-01-04', { party: 'Claimant' })];
  assert.deepEqual(
    indexOrder({ bundle: 'disputed', documents: docs }).map((e) => [e.no, e.id, e.section]),
    [
      [1, 'c1', "Claimant's Documents"],
      [2, 'c2', "Claimant's Documents"],
      [3, 'd1', "Defendant's Documents"],
      [4, 'd2', "Defendant's Documents"],
    ],
  );
  assert.deepEqual(
    indexOrder({ bundle: 'disputed', documents: docs, order: ['d2', 'c2', 'd1', 'c1'] }).map((e) => e.id),
    ['c2', 'c1', 'd2', 'd1'],
  );
});

test('a document with no id is known by its place in the list, from 1', () => {
  const docs = [doc(undefined, '2026-03-02'), doc(undefined, '2026-03-01')];
  assert.deepEqual(
    indexOrder({ bundle: 'agreed', documents: docs }).map((e) => e.id),
    ['2', '1'],
  );
  assert.deepEqual(
    indexOrder({ bundle: 'agreed', documents: docs, order: ['1', '2'] }).map((e) => e.id),
    ['1', '2'],
  );
});

test('a build keeps equal dates in the order entered, and keeps a reorder', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 4);
  const same = h.plainInputs(files);
  for (const d of same.documents) d.date = '2026-06-01';
  const built = await h.build(h.newMatter(t), same);
  assert.deepEqual(
    built.record.entries.map((e) => e.description),
    ['Synthetic document 1', 'Synthetic document 2', 'Synthetic document 3', 'Synthetic document 4'],
  );

  const reordered = await h.build(h.newMatter(t), h.plainInputs(files, { order: ['3', '1', '4', '2'] }));
  assert.deepEqual(
    reordered.record.entries.map((e) => [e.no, e.description]),
    [
      [1, 'Synthetic document 3'],
      [2, 'Synthetic document 1'],
      [3, 'Synthetic document 4'],
      [4, 'Synthetic document 2'],
    ],
  );
  await h.withPdf(reordered.files.pdf, async (doc) => {
    const starts = reordered.record.entries.map((e) => e.startPage);
    for (const [i, n] of [3, 1, 4, 2].entries()) assert.match(await h.textOf(doc, starts[i]), new RegExp(`Synthetic page ${n}$`));
  });
});
