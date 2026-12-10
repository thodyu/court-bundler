'use strict';

// ST-EXH-BM (spec F3, PD 62(5)): one top-level bookmark per exhibit, titled with
// its mark ("TAK-1"), pointing at its dividing sheet.

const { outlineEntries } = require('./pdf');
const { stamped } = require('./exhibit-record');

const RULE = 'ST-EXH-BM';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

async function checkBookmarks(doc, record) {
  const found = await outlineEntries(doc);
  if (!record) {
    const list = found.map((b) => `"${b.title}" (page ${b.page})`).join(', ') || 'none';
    return [line('needs a person', `No build record to compare with. Bookmarks found: ${list}.`)];
  }
  const problems = [];
  if (found.length !== record.exhibits.length) problems.push(`${found.length} bookmarks, ${record.exhibits.length} exhibits`);
  for (const e of record.exhibits) {
    const titled = found.filter((b) => b.title === e.mark);
    if (titled.length === 0) problems.push(`no bookmark titled ${e.mark}`);
    else if (!titled.some((b) => b.page === e.dividerPage)) problems.push(`${e.mark} points at page ${titled[0].page === null ? 'none' : stamped(record, titled[0].page)}, not its dividing sheet on page ${stamped(record, e.dividerPage)}`);
  }
  if (problems.length) return [line('fail', `${problems.join(', ')}.`.replace(/^./, (c) => c.toUpperCase()))];
  return [line('pass', `${record.exhibits.length} bookmarks, one per exhibit, each titled with its mark and pointing at its dividing sheet.`)];
}

module.exports = { checkBookmarks };
