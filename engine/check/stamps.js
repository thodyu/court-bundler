'use strict';

// ST-PAGE and ST-EXH-PAGE (spec F3): a stamp at the top right, equal to the PDF
// page number, from 1 in each file, or for an exhibit set built from a body page
// count, from that count plus 1. A whole number in the top 15% of the visible
// page. One line per failing page: "missing" (no number in the top 15%), "wrong
// place" (the right number outside the right 30%) or "wrong number".

const { isWhole, placedItems } = require('./areas');

// doc: a pdf.js document. first: the number the first page should carry.
async function checkStamps(doc, { ruleId = 'ST-PAGE', first = 1 } = {}) {
  const lines = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const want = String(first + n - 1);
    const numbers = (await placedItems(await doc.getPage(n))).filter((it) => it.band === 'top' && isWhole(it.str));
    if (numbers.some((it) => it.side === 'right' && it.str === want)) continue;
    const elsewhere = numbers.find((it) => it.str === want);
    const right = numbers.find((it) => it.side === 'right');
    const problem = elsewhere ? `wrong place, found at the top ${elsewhere.side}` : right ? `wrong number, found ${right.str}` : 'missing';
    lines.push({ ruleId, status: 'fail', page: n, detail: `Page ${n}: ${problem}.` });
  }
  if (lines.length) return lines;
  return [{ ruleId, status: 'pass', detail: `Every page from ${first} to ${first + doc.numPages - 1} is numbered at the top right.` }];
}

module.exports = { checkStamps };
