'use strict';

// What T1.4 asks of one built file, from its fixture's manifest: the cover, the
// index from page 2 (page 1 with the cover off), its scope line for an agreed
// bundle, where each document starts, the "Page" values, the stamps, the
// bookmarks and the Original/Copy column. Shared by
// the build with the test renderer and the build with Electron's printToPDF.

const assert = require('node:assert/strict');
const h = require('./helpers');
const { readIndex } = require('../../engine/check/index-pages');
const { checkStamps } = require('../../engine/check/stamps');
const { outlineEntries } = require('../../engine/check/pdf');

async function assertT14(result, m, { volume, heading, name, sections, cover = true }) {
  const { record } = result;
  const k = record.index.pageCount;
  const first = cover ? 2 : 1;
  assert.deepEqual(record.index, { firstPage: first, pageCount: k });
  assert.ok(k >= 1);
  const starts = [];
  let next = first + k;
  for (const d of m.documents) {
    starts.push(next);
    next += d.pages;
  }
  assert.deepEqual(
    record.entries.map((e) => e.startPage),
    starts,
  );
  await h.withPdf(result.files.pdf, async (doc) => {
    assert.equal(doc.numPages, next - 1);
    if (cover) {
      const text = await h.textOf(doc, 1);
      for (const want of [m.matter.court, m.matter.caseNumber, m.matter.title, name, volume, 'Claimant', '1 September 2026', m.matter.firm]) assert.ok(text.includes(want), `the cover has no "${want}": ${text}`);
    }
    const index = await readIndex(doc, record);
    assert.equal(index.found, true);
    assert.ok(index.text.includes(volume) && index.text.includes(heading), index.text);
    if (m.scope !== undefined) assert.ok(index.text.includes(`Scope of agreement: ${m.scope}`), index.text);
    assert.deepEqual(index.sections, sections.map((s) => s.heading).filter(Boolean));
    assert.deepEqual(
      index.rows.map((r) => r.no),
      m.documents.map((_, i) => i + 1),
    );
    assert.deepEqual(
      index.rows.map((r) => r.page),
      starts,
    );
    assert.deepEqual(
      index.rows.map((r) => r.originalCopy),
      m.documents.map((d) => d.originalCopy),
    );
    for (const s of sections) {
      assert.deepEqual(
        index.rows.filter((r) => r.section === s.heading).map((r) => r.no),
        s.rows,
      );
    }
    assert.deepEqual(await checkStamps(doc), [{ ruleId: 'ST-PAGE', status: 'pass', detail: `Every page from 1 to ${doc.numPages} is numbered at the top right.` }]);
    assert.deepEqual(
      await outlineEntries(doc),
      m.documents.map((d, i) => ({ title: d.description, page: starts[i] })),
    );
    for (const item of await doc.getOutline()) assert.equal(item.dest[1].name, 'Fit');
  });
  return starts;
}

module.exports = { assertT14 };
