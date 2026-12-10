'use strict';

// ST-BM-COUNT (spec F3, PD 73(7)(a) with 72(6)(b)): as many bookmarks as there are
// references in the index. Counts the outline's top-level entries and compares
// them with the build record's index entries. Without a record there is no index
// to compare with, so a person checks, with the bookmarks found listed.

const { outlineEntries } = require('./pdf');

const RULE = 'ST-BM-COUNT';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

// The bookmarks found, for a person to read: "title" (page n), or "none".
const listed = (found) => found.map((b) => `"${b.title}" (page ${b.page === null ? 'none' : b.page})`).join(', ') || 'none';

async function checkBookmarkCount(doc, record) {
  const found = await outlineEntries(doc);
  if (!record) return [line('needs a person', `No build record to compare with. Bookmarks found: ${listed(found)}.`)];
  const want = record.entries.length;
  if (found.length !== want) return [line('fail', `${found.length} bookmarks, ${want} index references.`)];
  return [line('pass', `${want} bookmarks, one per index reference.`)];
}

module.exports = { checkBookmarkCount, listed };
