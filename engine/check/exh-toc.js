'use strict';

// ST-EXH-TOC (spec F3, PD 62(2)(a)): with more than 10 exhibits, the pages before
// the first dividing sheet hold the contents table's three column headings and
// one row per exhibit, each "Page No." equal to that exhibit's dividing sheet.

const { isWhole, placedItems } = require('./areas');
const { stamped, pageList } = require('./exhibit-record');

const RULE = 'ST-EXH-TOC';
const HEADINGS = ['Reference in affidavit', 'Nature of exhibit', 'Page No.'];

const line = (status, detail) => ({ ruleId: RULE, status, detail });

// doc: the exhibit set as a pdf.js document. record: its build record, or null.
async function checkContents(doc, record) {
  if (!record) return [line('needs a person', 'No build record, so the exhibits were not counted. A person checks for a contents table before the first exhibit.')];
  const { exhibits, contents } = record;
  if (exhibits.length <= 10) return [line('not triggered', 'not triggered (10 or fewer)')];
  const firstSheet = exhibits[0].dividerPage;
  if (!contents || contents.pageCount < 1) return [line('fail', `${exhibits.length} exhibits and no contents table before the first exhibit.`)];
  const pages = Array.from({ length: contents.pageCount }, (_, i) => contents.firstPage + i);
  if (contents.firstPage + contents.pageCount !== firstSheet) {
    return [line('fail', `The contents table is not on the pages just before the first dividing sheet, page ${stamped(record, firstSheet)}.`)];
  }

  const problems = [];
  const found = [];
  for (const p of pages) {
    const items = await placedItems(await doc.getPage(p));
    const text = items.map((it) => it.str).join(' ');
    const missing = HEADINGS.filter((h) => !text.includes(h));
    if (missing.length) problems.push(`page ${stamped(record, p)} has no column heading ${missing.map((h) => `"${h}"`).join(', ')}`);
    // The "Page No." values: whole numbers at the right, below the top band,
    // read top to bottom.
    const values = items.filter((it) => it.band !== 'top' && it.side === 'right' && isWhole(it.str)).sort((a, b) => a.top - b.top);
    found.push(...values.map((it) => Number(it.str)));
  }
  const want = exhibits.map((e) => stamped(record, e.dividerPage));
  if (found.length !== want.length) problems.push(`${found.length} rows with a page number, ${want.length} exhibits`);
  else {
    exhibits.forEach((e, i) => {
      if (found[i] !== want[i]) problems.push(`the row of ${e.mark} shows page ${found[i]}, and its dividing sheet is page ${want[i]}`);
    });
  }
  if (problems.length) return [line('fail', `The contents table on ${pageList(pages.map((p) => stamped(record, p)))}: ${problems.join(', ')}.`)];
  return [line('pass', `The contents table on ${pageList(pages.map((p) => stamped(record, p)))} lists the ${exhibits.length} exhibits, each with its dividing sheet's page.`)];
}

module.exports = { checkContents };
