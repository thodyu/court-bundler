'use strict';

// T0.7 (spec section 7.1): every page of every fixture PDF, read with pdf.js, holds
// "SYNTHETIC TEST DOCUMENT". Image-only pages carry it in their text layer too.
// encrypted.pdf is read with its password. damaged.pdf cannot be read whole, so it
// is checked by the generator's input, the PDF it was cut from.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FIXTURES } = require('../../fixtures/lib/registry');
const { MARKER } = require('../../fixtures/lib/content');
const { openPdf, closePdf, pageText } = require('../../engine/check/pdf');
const { damagedInput } = require('../../fixtures/lib/fixtures/raw');
const { skipFor, tempDir, generate, manifest } = require('./helpers');

function pdfFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.pdf')) out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

async function assertEveryPage(source, label) {
  const doc = await openPdf(source);
  try {
    assert.ok(doc.numPages > 0, `${label} has no page`);
    for (let n = 1; n <= doc.numPages; n++) {
      const text = await pageText(await doc.getPage(n));
      assert.ok(text.includes(MARKER), `${label} page ${n} has no marker`);
      // A missing manifest value must never print as text.
      assert.doesNotMatch(text, /\b(NaN|undefined|null)\b/, `${label} page ${n} prints a missing value`);
    }
    return doc.numPages;
  } finally {
    await closePdf(doc);
  }
}

for (const fixture of FIXTURES) {
  test(`T0.7 every page of ${fixture.name} holds the marker`, { skip: skipFor(fixture) }, async (t) => {
    const out = tempDir(t);
    generate(t, ['--out', out, fixture.name]);
    const files = pdfFiles(path.join(out, fixture.name));
    assert.ok(files.length > 0, 'no PDF written');
    const m = manifest(fixture.name);
    for (const file of files) {
      const label = `${fixture.name}/${path.basename(file)}`;
      if (fixture.name === 'damaged') {
        const input = await damagedInput({ seed: '1', manifest: m });
        assert.deepEqual(fs.readFileSync(file), input.subarray(0, fs.statSync(file).size), 'damaged.pdf is not a cut of its input');
        await assertEveryPage({ data: input }, `${label} input`);
      } else if (fixture.name === 'encrypted') {
        await assertEveryPage({ file, password: m.userPassword }, label);
      } else {
        await assertEveryPage({ file }, label);
      }
    }
  });
}
