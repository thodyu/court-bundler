'use strict';

// ST-BM-NAME (spec F3, PD 73(7)(b) with 72(6)(c)): each bookmark named as its
// reference in the index. Each bookmark is matched to an index entry of the build
// record by its destination page, and the two are compared exactly, nothing
// trimmed. A breach is counted once: a missing bookmark (fewer bookmarks than
// entries) and an extra one (more) under ST-BM-COUNT, and here an entry with no
// bookmark at its page when the counts would not show it. One fail line per
// entry, naming it, and one per bookmark at a page where no entry starts.

const { outlineEntries } = require('./pdf');
const { listed } = require('./bm-count');

const RULE = 'ST-BM-NAME';

const line = (status, detail, extra = {}) => ({ ruleId: RULE, status, detail, ...extra });

const count = (n, what) => (n === 1 ? `a ${what} space` : `${n} ${what} spaces`);

// How a title differs from its reference, in words: by spaces at either end, or
// as the two strings.
function difference(title, reference) {
  if (title.trim() === reference.trim()) {
    const trailing = (s) => s.length - s.trimEnd().length;
    const leading = (s) => s.length - s.trimStart().length;
    const [t, l] = [trailing(title) - trailing(reference), leading(title) - leading(reference)];
    if (t > 0) return `has ${count(t, 'trailing')}`;
    if (t < 0) return `lacks the trailing ${-t === 1 ? 'space' : 'spaces'} of the index reference`;
    if (l > 0) return `has ${count(l, 'leading')}`;
    if (l < 0) return `lacks the leading ${-l === 1 ? 'space' : 'spaces'} of the index reference`;
  }
  return `"${title}", index reference "${reference}"`;
}

async function checkBookmarkNames(doc, record) {
  const found = await outlineEntries(doc);
  if (!record) return [line('needs a person', `No build record to compare with. Bookmarks found: ${listed(found)}.`)];
  const lines = [];
  const want = record.entries.length;
  const pageOf = (b) => (b.page === null ? 'none' : b.page);
  const named = new Set();
  for (const e of record.entries) {
    const at = found.filter((b) => b.page === e.startPage);
    if (at.length) {
      if (!at.some((b) => b.title === e.description)) lines.push(line('fail', `Index entry ${e.no}: bookmark title ${difference(at[0].title, e.description)}.`));
      continue;
    }
    // With fewer bookmarks than entries, ST-BM-COUNT reports this one. With as many
    // or more it does not see it, so it is named here, with its bookmark where one
    // has its title.
    if (found.length < want) continue;
    const moved = found.find((b) => b.title === e.description && !named.has(b));
    if (moved) named.add(moved);
    lines.push(line('fail', moved ? `Index entry ${e.no}: its bookmark points at page ${pageOf(moved)}, not page ${e.startPage}, where the entry starts.` : `Index entry ${e.no}: no bookmark points at page ${e.startPage}, where the entry starts.`));
  }
  // A bookmark at a page where no entry starts matches no index reference. With
  // more bookmarks than entries it is the extra one ST-BM-COUNT reports.
  const starts = new Set(record.entries.map((e) => e.startPage));
  if (found.length <= want) {
    for (const b of found) {
      if (!starts.has(b.page) && !named.has(b)) lines.push(line('fail', `Bookmark "${b.title}" points at page ${pageOf(b)}, where no index entry starts.`));
    }
  }
  if (lines.length) return lines;
  return [line('pass', 'Each bookmark is named as its index reference.')];
}

module.exports = { checkBookmarkNames };
