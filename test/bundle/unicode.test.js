'use strict';

// T1.11 (spec F1, ST-BM-NAME), the parts that need no Chromium: the bookmark title
// of the unicode fixture's document, read back with pdf.js getOutline(), equals
// its description exactly, and the index HTML carries the description whole. The
// glyph probe and the text of the printed index need Electron, in
// electron.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./helpers');
const { testRenderer } = require('./renderer');

test('T1.11 unicode: the bookmark title read back with getOutline() equals the description exactly', async (t) => {
  const dir = h.fixture(t, 'unicode');
  const m = h.manifest('unicode');
  const [d] = m.documents;
  assert.equal(d.description, 'Tenancy agreement 租赁合同 / Perjanjian sewa / குத்தகை ஒப்பந்தம்');
  const renderer = testRenderer();
  const result = await h.build(h.newMatter(t), h.inputsOf(dir, m), { renderer });
  await h.withPdf(result.files.pdf, async (doc) => {
    const outline = await doc.getOutline();
    assert.equal(outline.length, 1);
    assert.equal(outline[0].title, d.description);
  });
  assert.equal(result.record.entries[0].description, d.description);
  const html = renderer.calls.filter((c) => c.kind === 'index').at(-1).html;
  assert.ok(html.includes(`<td class="description">${d.description}`), 'the index HTML does not carry the description whole');
  assert.equal(path.basename(result.files.pdf), 'Agreed Bundle v1.pdf');
});
