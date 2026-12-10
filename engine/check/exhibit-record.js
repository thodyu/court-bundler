'use strict';

// What the affidavit checks read from an exhibit set's build record. Every page in
// the record is the page in the file as written. The stamped number of a page
// adds the body's page count when the body was entered as a count only.

const stamped = (record, page) => page + record.stamps.first - 1;

// "page 7", "pages 1 and 2", "pages 1 to 4", "pages 1 to 3 and 9".
function pageList(pages) {
  const runs = [];
  for (const p of [...pages].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && p === last[1] + 1) last[1] = p;
    else runs.push([p, p]);
  }
  const parts = runs.map(([a, b]) => (a === b ? String(a) : b === a + 1 ? `${a} and ${b}` : `${a} to ${b}`));
  const joined = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `${pages.length === 1 ? 'page' : 'pages'} ${joined}`;
}

// "TAK-12" or "TAK-12 to TAK-14", from a list of marks in order.
const markRange = (marks) => (marks.length === 1 ? marks[0] : `${marks[0]} to ${marks[marks.length - 1]}`);

module.exports = { stamped, pageList, markRange };
