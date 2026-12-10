'use strict';

// ST-EXH-ORDER (spec F3, PD 62(2)(b)): with more than 10 exhibits, a text search
// of the body for each mark. When the first references do not follow the order of
// the exhibits, or a mark is not found, it is a warn, never a fail, since a text
// search can miss a reference.

const { pageText } = require('./pdf');
const { markIn } = require('./exh-divider');

const RULE = 'ST-EXH-ORDER';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

// doc: the exhibit set as a pdf.js document, its body on pages 1 to the body's
// page count. record: its build record.
async function checkOrder(doc, record) {
  if (!record) return [line('needs a person', 'No build record, so the body pages and the marks are not known. A person checks the order of the exhibits.')];
  const marks = record.exhibits.map((e) => e.mark);
  if (marks.length <= 10) return [line('not triggered', 'not triggered (10 or fewer)')];
  if (!record.body.source) return [line('needs a person', 'No body PDF was given, so the body was not searched for the marks. A person checks the order of the exhibits.')];

  const first = new Map();
  for (let p = 1; p <= record.body.pageCount && first.size < marks.length; p++) {
    const text = (await pageText(await doc.getPage(p))).replace(/\s+/g, ' ');
    for (const mark of marks) if (!first.has(mark) && markIn(text, mark)) first.set(mark, p);
  }
  const listing = marks.map((m) => (first.has(m) ? `${m} page ${first.get(m)}` : `${m} not found`)).join(', ');
  const pages = marks.map((m) => first.get(m));
  const inOrder = pages.every((p, i) => p !== undefined && (i === 0 || p >= pages[i - 1]));
  if (inOrder) return [line('pass', `The first references to the marks in the body follow the order of the exhibits: ${listing}.`)];
  return [line('warn', `The exhibits may not follow the order of reference. The first reference to each mark in the body: ${listing}. A text search can miss a reference, so a person checks the order.`)];
}

module.exports = { checkOrder };
