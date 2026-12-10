'use strict';

// ST-INDEX-FORM (spec F3, PD 73(7)(a)): the index is on Form 21 or 22. In the
// index pages ST-VOL-INDEX finds: the form's two heading lines and its four column
// headings, the sections the form asks for (Form 22's two always, Form 21's two
// when a document's authenticity is in dispute), and rows that hold the build
// record's entries in order, numbered serially from 1, each "Page" value the
// record's start page. Without a record, the headings only, and a person checks
// the rows. With no index found this line is not triggered, so a missing index
// fails once, under ST-VOL-INDEX.
//
// The descriptions in the rows are not compared here: ST-BM-NAME compares the
// record's descriptions with the bookmarks exactly, and Chromium's text layer may
// give a Tamil vowel sign before its consonant (spec open fact 7).

const indexPages = require('./index-pages');
const { pageList } = require('./exhibit-record');
const { FORMS, COLUMNS, SECTIONS } = require('../bundle/index-model');

const RULE = 'ST-INDEX-FORM';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

async function checkIndexForm(doc, record) {
  const index = await indexPages.readIndex(doc, record);
  if (!index.found) return [line('not triggered', 'no index to check')];
  const { compact } = indexPages;
  const bundle = record ? record.bundle : index.compact.includes(compact(FORMS.agreed.heading)) ? 'agreed' : 'disputed';
  const form = FORMS[bundle];
  const where = pageList(index.pages);

  const problems = [];
  // The volume line sits just above the heading line, so "VOLUME II" is not found
  // inside "VOLUME III".
  if (!index.compact.includes(compact(form.volume + form.heading))) {
    problems.push(index.compact.includes(compact(form.heading)) ? `no heading line "${form.volume}" above "${form.heading}"` : `no heading line "${form.heading}"`);
  }
  for (const c of COLUMNS) if (!index.compact.includes(compact(c))) problems.push(`no column heading "${c}"`);
  if (!index.columns) problems.push('a page without the row of column headings');
  const sectioned = bundle === 'disputed' || (record && record.entries.some((e) => e.authenticityDisputedBy));
  if (sectioned) for (const s of SECTIONS[bundle]) if (!index.sections.includes(s)) problems.push(`no section "${s}"`);

  if (!record) {
    if (problems.length) return [line('fail', `The index on ${where}: ${problems.join(', ')}.`)];
    return [line('needs a person', `The index on ${where} has the heading lines and the four columns of ${form.label}. With no build record, a person checks its rows.`)];
  }

  const { rows } = index;
  const n = record.entries.length;
  if (rows.length !== n) problems.push(`${rows.length} rows, and the build record holds ${n} entries`);
  else {
    if (!rows.every((r, i) => r.no === i + 1)) problems.push(`its serial numbers run ${rows.map((r) => r.no).join(', ')}, not 1 to ${n}`);
    record.entries.forEach((e, i) => {
      if (rows[i].page !== e.startPage) problems.push(`row ${rows[i].no} shows page ${rows[i].page === null ? 'none' : rows[i].page}, and the build record starts entry ${e.no} on page ${e.startPage}`);
    });
  }
  if (problems.length) return [line('fail', `The index on ${where}: ${problems.join(', ')}.`)];
  const parts = ['its heading lines', 'its four columns', ...(sectioned ? ['its sections'] : [])];
  return [line('pass', `The index on ${where} is on ${form.label}: ${parts.join(', ')}, and ${n} rows numbered 1 to ${n} with the "Page" values of the build record.`)];
}

module.exports = { checkIndexForm };
