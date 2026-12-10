'use strict';

// The contents table and the dividing sheets (spec F2): the table's threshold and
// its run on to a second page, and the filled text of PD 62(4) with each setting.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const check = require('../../engine/check');
const { pageItems } = require('../../engine/check/pdf');
const { fixture, manifest, newMatter, build, withPdf, textOf, dividerPattern, range } = require('./helpers');

const DEPONENT = 'Test Alpha Kappa';

// n one-page exhibits made from aff-body-numbered's 11, used in turn, with a
// 4-page body entered as a page count, so the set starts at page 5.
function inputsWith(dir, n, extra = {}) {
  const m = manifest('aff-body-numbered');
  return {
    deponent: DEPONENT,
    oath: 'affirmed',
    date: '2026-11-02',
    body: { pageCount: 4 },
    exhibits: range(1, n).map((i) => {
      const e = m.exhibits[(i - 1) % m.exhibits.length];
      return { file: path.join(dir, e.file), nature: `Synthetic exhibit ${i}`, reference: `para ${i + 2}` };
    }),
    ...extra,
  };
}

async function pageNoValues(doc, pages) {
  const out = [];
  for (const n of pages) {
    for (const it of await pageItems(await doc.getPage(n))) {
      if (/^\d+$/.test(it.str) && it.top >= 0.15 * it.pageHeight && it.left > 0.7 * it.pageWidth) out.push(Number(it.str));
    }
  }
  return out;
}

for (const [count, contents] of [
  [10, false],
  [11, true],
]) {
  test(`the contents table: ${count} exhibits give ${contents ? 'one' : 'none'}`, async (t) => {
    const dir = fixture(t, 'aff-body-numbered');
    const result = await build(newMatter(t), inputsWith(dir, count));
    assert.deepEqual(result.contents, contents ? { firstPage: 5, pageCount: 1 } : null);
    assert.equal(result.marks[0].dividerPage, contents ? 6 : 5);
  });
}

test('the contents table: 25 rows fit on one page', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const result = await build(newMatter(t), inputsWith(dir, 25));
  assert.deepEqual(result.contents, { firstPage: 5, pageCount: 1 });
  assert.equal(result.marks[0].dividerPage, 6);
  await withPdf(result.files.pdf, async (doc) => {
    assert.deepEqual(await pageNoValues(doc, [1]), range(1, 25).map((n) => 6 + 2 * (n - 1)));
  });
});

test('the contents table: 25 rows whose nature runs to two lines still fit on one page', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const inputs = inputsWith(dir, 25);
  for (const [i, e] of inputs.exhibits.entries()) e.nature = `Synthetic letter ${i + 1} from the Claimant to the Defendant about the delivery of the synthetic panels and the invoice that followed`;
  const result = await build(newMatter(t), inputs);
  assert.deepEqual(result.contents, { firstPage: 5, pageCount: 1 });
  await withPdf(result.files.pdf, async (doc) => {
    assert.deepEqual(await pageNoValues(doc, [1]), range(1, 25).map((n) => 6 + 2 * (n - 1)));
    assert.ok((await textOf(doc, 1)).includes(`para 27 ${inputs.exhibits[24].nature.split(' ').slice(0, 4).join(' ')}`));
    const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));
    assert.deepEqual(
      (await check.checkContents(doc, record)).map((l) => l.status),
      ['pass'],
    );
  });
});

test('the contents table: over 25 rows it runs on to a second page, and every later page number and Page No. moves on by one', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const result = await build(newMatter(t), inputsWith(dir, 26));
  assert.deepEqual(result.contents, { firstPage: 5, pageCount: 2 });
  const divider = (n) => 7 + 2 * (n - 1);
  assert.deepEqual(
    result.marks.map((x) => x.dividerPage),
    range(1, 26).map(divider),
  );
  assert.equal(result.pageCount, 2 + 26 * 2);

  await withPdf(result.files.pdf, async (doc) => {
    // 25 rows on the first page of the table and 1 on the second, each page with
    // the three column headings.
    assert.deepEqual(await pageNoValues(doc, [1]), range(1, 25).map(divider));
    assert.deepEqual(await pageNoValues(doc, [2]), [divider(26)]);
    for (const p of [1, 2]) {
      const text = await textOf(doc, p);
      for (const head of ['Reference in affidavit', 'Nature of exhibit', 'Page No.']) assert.ok(text.includes(head), `page ${p} has ${head}`);
    }
    assert.match(await textOf(doc, 3), dividerPattern({ mark: 'TAK-1', deponent: DEPONENT, oath: 'affirmed', date: '2 November 2026' }));
    assert.deepEqual(await check.checkStamps(doc, { ruleId: 'ST-EXH-PAGE', first: 5 }), [
      { ruleId: 'ST-EXH-PAGE', status: 'pass', detail: 'Every page from 5 to 58 is numbered at the top right.' },
    ]);
    const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));
    assert.deepEqual(record.contents, { firstPage: 1, pageCount: 2 });
    assert.deepEqual(
      (await check.checkContents(doc, record)).map((l) => l.status),
      ['pass'],
    );
  });
});

for (const oath of ['sworn', 'affirmed']) {
  test(`the dividing sheet: "${oath}" gives its word`, async (t) => {
    const dir = fixture(t, 'aff-body-numbered');
    const result = await build(newMatter(t), inputsWith(dir, 2, { oath }));
    await withPdf(result.files.pdf, async (doc) => {
      for (const [i, n] of [5, 7].entries()) {
        assert.match(await textOf(doc, n - 4), dividerPattern({ mark: `TAK-${i + 1}`, deponent: DEPONENT, oath, date: '2 November 2026' }));
      }
    });
  });
}

test('the dividing sheet: no date gives a blank line for hand completion', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const result = await build(newMatter(t), inputsWith(dir, 1, { date: null }));
  await withPdf(result.files.pdf, async (doc) => {
    const text = await textOf(doc, 1);
    assert.match(text, dividerPattern({ mark: 'TAK-1', deponent: DEPONENT, oath: 'affirmed', date: null }));
    assert.doesNotMatch(text, /\d{4}/);
  });
});

test('the dividing sheet: "SGD" appears only with the setting on, and the signature line is blank by default', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const plain = await build(newMatter(t), inputsWith(dir, 1));
  const sgd = await build(newMatter(t), inputsWith(dir, 1), { settings: { sgd: true } });
  await withPdf(plain.files.pdf, async (doc) => {
    const text = await textOf(doc, 1);
    assert.doesNotMatch(text, /SGD/);
    assert.match(text, dividerPattern({ mark: 'TAK-1', deponent: DEPONENT, oath: 'affirmed', date: '2 November 2026' }));
  });
  await withPdf(sgd.files.pdf, async (doc) => {
    assert.match(await textOf(doc, 1), dividerPattern({ mark: 'TAK-1', deponent: DEPONENT, oath: 'affirmed', date: '2 November 2026', sgd: true }));
  });
});

test('the dividing sheet: the check of F3 fails a sheet without its mark, and a bookmark that points elsewhere', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const result = await build(newMatter(t), inputsWith(dir, 2));
  const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));
  // A record whose second sheet is said to be on the first exhibit page.
  const moved = { ...record, exhibits: record.exhibits.map((e, i) => (i === 1 ? { ...e, dividerPage: e.dividerPage + 1 } : e)) };
  await withPdf(result.files.pdf, async (doc) => {
    const [divider] = await check.checkDividers(doc, moved);
    assert.equal(divider.status, 'fail');
    assert.match(divider.detail, /TAK-2/);
    const [bm] = await check.checkBookmarks(doc, moved);
    assert.equal(bm.status, 'fail');
    assert.match(bm.detail, /TAK-2/);
    assert.deepEqual(await check.checkDividers(doc, null), [{ ruleId: 'ST-EXH-DIVIDER', status: 'needs a person', detail: 'No build record, so the dividing sheets were not found. A person checks each.' }]);
  });
});
