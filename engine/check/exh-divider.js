'use strict';

// ST-EXH-DIVIDER (spec F3, PD 62(4)): each dividing sheet page named in the build
// record holds the exhibit's mark and the words "This is the exhibit marked".

const { pageText } = require('./pdf');
const { stamped } = require('./exhibit-record');

const RULE = 'ST-EXH-DIVIDER';
const WORDS = 'This is the exhibit marked';

const line = (status, detail) => ({ ruleId: RULE, status, detail });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The mark as a word of its own, so TAK-1 is not found inside TAK-11.
const markIn = (text, mark) => new RegExp(`(?<![\\p{L}\\p{N}-])${esc(mark)}(?![\\p{N}])`, 'u').test(text);

async function checkDividers(doc, record) {
  if (!record) return [line('needs a person', 'No build record, so the dividing sheets were not found. A person checks each.')];
  const bad = [];
  for (const e of record.exhibits) {
    const text = e.dividerPage <= doc.numPages ? (await pageText(await doc.getPage(e.dividerPage))).replace(/\s+/g, ' ') : '';
    if (!text.includes(WORDS) || !markIn(text, e.mark)) bad.push(`${e.mark} (page ${stamped(record, e.dividerPage)})`);
  }
  if (bad.length) return [line('fail', `No dividing sheet with its mark and the words "${WORDS}" for ${bad.join(', ')}.`)];
  return [line('pass', `Each of the ${record.exhibits.length} exhibits is prefaced by a dividing sheet with its mark.`)];
}

module.exports = { checkDividers, markIn };
