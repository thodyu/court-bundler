'use strict';

// ST-ORIG-COPY (spec F3, the "Original/Copy" column of Forms 21 and 22): in the
// index pages ST-VOL-INDEX finds, each row's Original/Copy cell reads "Original"
// or "Copy" and equals the build record's entry of the row's serial number.
// Without a record, the cell is present and not empty. A row the record has no
// entry for, and a row missing, fail once, under ST-INDEX-FORM, which counts the
// rows. With no index found there is nothing to check, so a missing index fails
// once, under ST-VOL-INDEX.

const indexPages = require('./index-pages');

const RULE = 'ST-ORIG-COPY';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

async function checkOriginalCopy(doc, record) {
  const index = await indexPages.readIndex(doc, record);
  if (!index.found) return [line('not triggered', 'no index to check')];
  const problems = [];
  if (index.rows.length === 0) problems.push('No rows were found in the index');
  for (const row of index.rows) {
    const entry = record && record.entries.find((e) => e.no === row.no);
    if (record && !entry) continue;
    if (row.originalCopy === '') problems.push(`Row ${row.no} has no Original/Copy entry`);
    else if (record && row.originalCopy !== entry.originalCopy) problems.push(`Row ${row.no} says "${row.originalCopy}", and the build record "${entry.originalCopy}"`);
    else if (!record && !['Original', 'Copy'].includes(row.originalCopy)) problems.push(`Row ${row.no} says "${row.originalCopy}", not "Original" or "Copy"`);
  }
  if (problems.length) return [line('fail', `${problems.join('. ')}.`)];
  if (!record) return [line('pass', `Each of the ${index.rows.length} rows has an Original/Copy entry.`)];
  return [line('pass', `Each of the ${index.rows.length} rows says "Original" or "Copy", as the build record does.`)];
}

module.exports = { checkOriginalCopy };
