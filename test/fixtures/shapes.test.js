'use strict';

// The fixture shapes of spec section 5.2: for each fixture, the counts the table
// states (documents, pages, which pages are image-only, rotation, CropBox, sizes,
// dates, original or copy). Expected numbers come from the spec, and expected
// strings from the manifest, as spec section 2 asks.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FIXTURES } = require('../../fixtures/lib/registry');
const { openPdf, closePdf, pageItems, outlineEntries } = require('../../engine/check/pdf');
const { damagedInput } = require('../../fixtures/lib/fixtures/raw');
const { makeDocument } = require('../../fixtures/lib/documents');
const { skipFor, tempDir, generate, manifest, sha256, sha256File } = require('./helpers');
const { longDate } = require('../../fixtures/lib/content');
const { inspect, isImageOnly } = require('./inspect');

const A4 = [0, 0, 595.28, 841.89];
const A4_LANDSCAPE = [0, 0, 841.89, 595.28];
// Pixel sizes of a full A4 scan, kept at or under the stated DPI on both axes.
const SCAN_PIXELS = { 300: [2480, 3507], 400: [3307, 4677] };

const byName = new Map(FIXTURES.map((f) => [f.name, f]));

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Generates one fixture into a new temporary folder and returns its folder.
function build(t, name, seed) {
  const out = tempDir(t);
  generate(t, [...(seed ? ['--seed', seed] : []), '--out', out, name]);
  return path.join(out, name);
}

function fixtureTest(name, fn) {
  test(`${name} has the shape of spec section 5.2`, { skip: skipFor(byName.get(name)) }, async (t) => {
    const dir = build(t, name);
    await fn(dir, manifest(name), t);
  });
}

// Checks one document file against its manifest entry: page count, and each
// page's size, rotation, CropBox and image-only flag as its page specs say.
async function assertDocument(dir, doc) {
  const pages = await inspect(path.join(dir, doc.file));
  assert.equal(pages.length, doc.pages, `${doc.file} page count`);
  const specs = new Map((doc.pageSpecs || []).map((s) => [s.page, s]));
  pages.forEach((info, i) => {
    const spec = specs.get(i + 1) || {};
    const label = `${doc.file} page ${i + 1}`;
    assert.deepEqual(info.mediaBox, spec.landscape ? A4_LANDSCAPE : A4, `${label} MediaBox`);
    assert.equal(info.rotate, spec.rotate || 0, `${label} rotation`);
    assert.deepEqual(info.cropBox, spec.cropBox || null, `${label} CropBox`);
    assert.equal(isImageOnly(info), Boolean(spec.scanDpi), `${label} image-only`);
    if (spec.scanDpi) assert.deepEqual([info.images[0].width, info.images[0].height], SCAN_PIXELS[spec.scanDpi], `${label} pixels`);
    if (spec.photo) assert.ok(info.images.length === 1 && !isImageOnly(info), `${label} has no photo`);
    if (!spec.scanDpi && !spec.photo) assert.equal(info.images.length, 0, `${label} has an image`);
  });
  return pages;
}

// No whole number sits in the top 15% of any page, so the stamp check of F3 can
// only ever find the bundle's own stamps.
async function assertTopBandClear(file) {
  const doc = await openPdf({ file });
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const items = await pageItems(await doc.getPage(n));
      const hits = items.filter((it) => /\d/.test(it.str) && it.top < 0.15 * it.pageHeight);
      assert.deepEqual(hits.map((h) => h.str), [], `${path.basename(file)} page ${n} has a number in its top 15%`);
    }
  } finally {
    await closePdf(doc);
  }
}

function assertDates(docs, first) {
  docs.forEach((d, i) => assert.equal(d.date, addDays(first, i), `${d.file} date`));
}

fixtureTest('state-agreed', async (dir, m) => {
  assert.equal(m.documents.length, 25);
  m.documents.forEach((d, i) => {
    const n = i + 1;
    assert.equal(d.pages, ((n - 1) % 4) + 1, `document ${n} pages`);
    assert.equal(d.originalCopy, n % 2 === 1 ? 'Copy' : 'Original', `document ${n} original or copy`);
    assert.equal(d.authenticityDisputedBy, undefined);
    const scans = (d.pageSpecs || []).filter((s) => s.scanDpi);
    if (n === 21 || n === 25) assert.deepEqual(scans, [{ page: 1, scanDpi: 300 }]);
    else assert.deepEqual(scans, []);
  });
  assert.equal(m.documents.reduce((s, d) => s + d.pages, 0), 61);
  assertDates(m.documents, '2026-03-02');
  assert.ok(m.scope.length > 0);
  assert.deepEqual(fs.readdirSync(dir).sort(), m.documents.map((d) => d.file).sort());
  for (const doc of m.documents) {
    await assertDocument(dir, doc);
    await assertTopBandClear(path.join(dir, doc.file));
  }
});

fixtureTest('state-disputed', async (dir, m) => {
  assert.equal(m.documents.length, 8);
  m.documents.forEach((d, i) => {
    assert.equal(d.pages, 2);
    assert.equal(d.party, i < 4 ? 'Claimant' : 'Defendant');
    assert.equal(d.originalCopy, 'Copy');
  });
  assert.deepEqual(fs.readdirSync(dir).sort(), m.documents.map((d) => d.file).sort());
  for (const doc of m.documents) {
    await assertDocument(dir, doc);
    await assertTopBandClear(path.join(dir, doc.file));
  }
});

fixtureTest('state-agreed-auth', async (dir, m) => {
  assert.equal(m.documents.length, 6);
  m.documents.forEach((d, i) => {
    assert.equal(d.pages, 1);
    assert.equal(d.authenticityDisputedBy, i === 2 || i === 4 ? 'Defendant' : undefined, `document ${i + 1}`);
  });
  assert.ok(m.scope.length > 0);
  for (const doc of m.documents) await assertDocument(dir, doc);
});

fixtureTest('limits-docs', async (dir, m) => {
  assert.equal(m.documents.length, 101);
  assert.equal(fs.readdirSync(dir).length, 101);
  for (const doc of m.documents) {
    assert.equal(doc.pages, 1);
    await assertDocument(dir, doc);
  }
});

fixtureTest('limits-pages', async (dir, m) => {
  assert.equal(m.documents.length, 1);
  const pdf = await openPdf({ file: path.join(dir, m.documents[0].file) });
  try {
    assert.equal(pdf.numPages, 10000);
  } finally {
    await closePdf(pdf);
  }
});

fixtureTest('limits-size', async (dir, m) => {
  const file = path.join(dir, m.documents[0].file);
  // 1 MB taken as 1,000,000 bytes (spec section 2.3).
  assert.equal(Math.floor(fs.statSync(file).size / 1e6), 420);
  const pdf = await openPdf({ file });
  try {
    assert.ok(pdf.numPages > 1);
  } finally {
    await closePdf(pdf);
  }
});

fixtureTest('rotation', async (dir, m) => {
  const [doc] = m.documents;
  const pages = await assertDocument(dir, doc);
  assert.equal(pages.length, 4);
  assert.deepEqual([pages[0].mediaBox, pages[0].rotate, pages[0].cropBox], [A4, 0, null], 'page 1 portrait');
  assert.deepEqual([pages[1].mediaBox, pages[1].rotate, pages[1].cropBox], [A4_LANDSCAPE, 0, null], 'page 2 landscape');
  assert.deepEqual([pages[2].rotate, pages[2].cropBox], [90, null], 'page 3 /Rotate 90');
  const [x0, y0, x1, y1] = pages[3].cropBox;
  assert.ok(x0 > 0 && y0 > 0 && x1 < A4[2] && y1 < A4[3], 'page 4 CropBox smaller than its MediaBox');
  // Every page's text reads upright for the reader.
  const pdf = await openPdf({ file: path.join(dir, doc.file) });
  try {
    for (let n = 1; n <= 4; n++) {
      const items = await pageItems(await pdf.getPage(n));
      assert.ok(items.length > 0 && items.every((it) => it.upright), `page ${n} text is not upright`);
    }
  } finally {
    await closePdf(pdf);
  }
});

fixtureTest('encrypted', async (dir, m) => {
  const file = path.join(dir, m.documents[0].file);
  await assert.rejects(openPdf({ file }), (e) => e.name === 'PasswordException');
  const pdf = await openPdf({ file, password: m.userPassword });
  try {
    assert.equal(pdf.numPages, m.documents[0].pages);
  } finally {
    await closePdf(pdf);
  }
});

fixtureTest('damaged', async (dir, m) => {
  const file = path.join(dir, m.documents[0].file);
  const input = await damagedInput({ seed: '1', manifest: m });
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.length, Math.floor(input.length * m.keepFraction));
  assert.deepEqual(bytes, input.subarray(0, bytes.length));
  await assert.rejects(openPdf({ data: bytes }));
  const whole = await openPdf({ data: input });
  try {
    assert.equal(whole.numPages, m.documents[0].pages);
  } finally {
    await closePdf(whole);
  }
});

fixtureTest('unicode', async (dir, m) => {
  assert.equal(m.documents.length, 1);
  assert.equal(m.documents[0].description.normalize('NFC'), 'Tenancy agreement 租赁合同 / Perjanjian sewa / குத்தகை ஒப்பந்தம்');
  await assertDocument(dir, m.documents[0]);
});

fixtureTest('dpi-400', async (dir, m) => {
  const [doc] = m.documents;
  const pages = await assertDocument(dir, doc);
  assert.equal(pages.length, 1);
  assert.deepEqual([pages[0].images[0].width, pages[0].images[0].height], [3307, 4677]);
});

// Each exhibit has its shape, a real date in its manifest, and that date in the
// words of its first page.
async function assertExhibits(dir, m) {
  for (const x of m.exhibits) {
    await assertDocument(dir, x);
    assert.match(x.date || '', /^\d{4}-\d{2}-\d{2}$/, `${x.file} has no date`);
    const pdf = await openPdf({ file: path.join(dir, x.file) });
    try {
      const text = (await pageItems(await pdf.getPage(1))).map((it) => it.str).join(' ');
      assert.ok(text.includes(longDate(x.date)), `${x.file} page 1 does not show ${longDate(x.date)}`);
    } finally {
      await closePdf(pdf);
    }
  }
}

// The body has no whole number in its top or bottom 15%, so the exhibit builder
// finds it unnumbered (spec section 2.2), and its first mentions of each mark
// sit on the pages its manifest gives.
async function assertAffidavit(dir, m, exhibitCount, exhibitPages, firstMentions) {
  assert.equal(m.deponent, 'Test Alpha Kappa');
  assert.equal(m.oath, 'affirmed');
  assert.equal(m.date, '2026-11-02');
  assert.equal(m.body.pages, 14);
  assert.equal(m.exhibits.length, exhibitCount);
  m.exhibits.forEach((x, i) => {
    assert.equal(x.pages, exhibitPages);
    assert.equal(x.nature, `Synthetic exhibit ${i + 1}`);
    assert.equal(x.reference, `para ${i + 3}`);
  });
  await assertDocument(dir, m.body);
  await assertExhibits(dir, m);
  const pdf = await openPdf({ file: path.join(dir, m.body.file) });
  const found = {};
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const items = await pageItems(await pdf.getPage(n));
      const banded = items.filter((it) => /\d/.test(it.str) && (it.top < 0.15 * it.pageHeight || it.top > 0.85 * it.pageHeight));
      assert.deepEqual(banded.map((it) => it.str), [], `body page ${n} has a number in its top or bottom 15%`);
      const text = items.map((it) => it.str).join(' ');
      for (const mark of text.match(/TAK-\d+/g) || []) if (!(mark in found)) found[mark] = n;
    }
  } finally {
    await closePdf(pdf);
  }
  assert.deepEqual(found, firstMentions);
}

const inOrder = (first, count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`TAK-${i + 1}`, first + i]));

fixtureTest('aff-state-11', (dir, m) => assertAffidavit(dir, m, 11, 2, inOrder(4, 11)));
fixtureTest('aff-state-10', (dir, m) => assertAffidavit(dir, m, 10, 2, inOrder(5, 10)));
fixtureTest('aff-state-order', (dir, m) => {
  const expected = { 'TAK-2': 3, 'TAK-1': 5 };
  for (let n = 3; n <= 11; n++) expected[`TAK-${n}`] = n + 3;
  return assertAffidavit(dir, m, 11, 2, expected);
});

fixtureTest('aff-body-numbered', async (dir, m) => {
  assert.equal(m.exhibits.length, 11);
  await assertExhibits(dir, m);
  const where = {};
  for (const body of m.bodies) {
    assert.equal(body.pages, 4);
    await assertDocument(dir, body);
    const pdf = await openPdf({ file: path.join(dir, body.file) });
    try {
      for (let n = 1; n <= 4; n++) {
        const items = await pageItems(await pdf.getPage(n));
        const numbers = items.filter((it) => /^\d+$/.test(it.str) && (it.top < 0.15 * it.pageHeight || it.top > 0.85 * it.pageHeight));
        assert.deepEqual(numbers.map((it) => it.str), [String(n)], `${body.file} page ${n}`);
        const [it] = numbers;
        const centre = it.left + it.width / 2;
        if (body.numberAt === 'bottom-centre') {
          assert.ok(it.top > 0.85 * it.pageHeight && Math.abs(centre - it.pageWidth / 2) < 5, `${body.file} page ${n} number not at the bottom centre`);
        } else {
          assert.ok(it.top < 0.15 * it.pageHeight && it.left > 0.7 * it.pageWidth, `${body.file} page ${n} number not at the top right`);
        }
      }
    } finally {
      await closePdf(pdf);
    }
    where[body.numberAt] = true;
  }
  assert.deepEqual(where, { 'bottom-centre': true, 'top-right': true });
});

function assertPerf(pagesPerFile, scans) {
  return async (dir, m) => {
    assert.equal(m.documents.length, 30);
    assert.equal(m.documents.reduce((s, d) => s + d.pages, 0), 30 * pagesPerFile);
    const dpis = m.documents.flatMap((d) => (d.pageSpecs || []).filter((s) => s.scanDpi).map((s) => s.scanDpi));
    assert.equal(dpis.length, scans);
    assert.equal(dpis.filter((d) => d === 300).length, scans / 2);
    assert.equal(dpis.filter((d) => d === 400).length, scans / 2);
    const kinds = { landscape: 0, rotate: 0, cropBox: 0, photo: 0 };
    for (const d of m.documents) for (const s of d.pageSpecs || []) for (const k of Object.keys(kinds)) if (s[k]) kinds[k]++;
    for (const [k, n] of Object.entries(kinds)) assert.ok(n > 0, `no ${k} page`);
    for (const doc of m.documents) await assertDocument(dir, doc);
  };
}

fixtureTest('perf-600', assertPerf(20, 40));
fixtureTest('perf-450', assertPerf(15, 30));

// broken-state carries exactly the four faults of the agreed file and the
// disputed file's missing index, and build records as the table describes.
test('broken-state has the shape of spec section 5.2', { skip: skipFor(byName.get('broken-state')) }, async (t) => {
  const dir = build(t, 'broken-state');
  const m = manifest('broken-state');
  const agreedSource = manifest('state-agreed');
  const disputedSource = manifest('state-disputed');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['agreed.pdf', 'agreed.pdf.build.json', 'disputed.pdf', 'disputed.pdf.build.json']);

  for (const [file, source, count] of [
    ['agreed.pdf', agreedSource, 20],
    ['disputed.pdf', disputedSource, 8],
  ]) {
    const record = JSON.parse(fs.readFileSync(path.join(dir, `${file}.build.json`), 'utf8'));
    const pdfPath = path.join(dir, file);
    const docs = source.documents.slice(0, count);
    const label = file;

    assert.equal(record.profile, 'STATE-CIVIL-EFS', label);
    assert.equal(record.settings.cover, true, label);
    assert.equal(record.output.file, file, label);
    assert.equal(record.output.sha256, sha256File(pdfPath), `${label} output SHA-256`);
    assert.equal(record.entries.length, count, `${label} lists the full index entries`);

    // Sources: the relative path and SHA-256 of each entry's source document as
    // the generator makes it, in the engine's build record.
    assert.equal(record.kind, 'bundle', label);
    for (let i = 0; i < count; i++) {
      const bytes = await makeDocument({ seed: '1', fixture: source.name, doc: docs[i] });
      const e = record.entries[i];
      assert.deepEqual(e.source, { path: `${source.name}/${docs[i].file}`, sha256: sha256(bytes) }, `${label} source ${i + 1}`);
      assert.equal(e.no, i + 1);
      assert.equal(e.description, docs[i].description);
      assert.equal(e.originalCopy, docs[i].originalCopy);
      assert.equal(e.pageCount, docs[i].pages);
      if (source.name === 'state-disputed') assert.equal(e.party, docs[i].party);
    }

    const pdf = await openPdf({ file: pdfPath });
    try {
      // Where each entry starts, in the file as written.
      const first = record.index.firstPage + record.index.pageCount;
      let start = first;
      record.entries.forEach((e) => {
        assert.equal(e.startPage, start, `${label} entry ${e.no} start page`);
        start += e.pageCount;
      });
      assert.equal(pdf.numPages, start - 1, `${label} page count`);

      // Stamps: every page at the top right, equal to its page number, except the faults.
      for (let n = 1; n <= pdf.numPages; n++) {
        const items = await pageItems(await pdf.getPage(n));
        const stamps = items.filter((it) => /^\d+$/.test(it.str) && it.top < 0.15 * it.pageHeight);
        if (file === 'agreed.pdf' && n === 37) {
          assert.deepEqual(stamps, [], 'page 37 has a stamp');
        } else if (file === 'agreed.pdf' && n === 50) {
          assert.equal(stamps.length, 1, 'page 50 stamp');
          assert.equal(stamps[0].str, '50');
          assert.ok(stamps[0].left < 0.3 * stamps[0].pageWidth, 'page 50 stamp is not at the top left');
        } else {
          assert.equal(stamps.length, 1, `${label} page ${n} stamps`);
          assert.equal(stamps[0].str, String(n), `${label} page ${n} stamp`);
          assert.ok(stamps[0].left > 0.7 * stamps[0].pageWidth, `${label} page ${n} stamp is not at the top right`);
        }
      }

      // Bookmarks.
      const outline = await outlineEntries(pdf);
      const expected = record.entries
        .filter((e) => !(file === 'agreed.pdf' && e.no === 20))
        .map((e) => ({ title: file === 'agreed.pdf' && e.no === 7 ? `${e.description} ` : e.description, page: e.startPage }));
      assert.deepEqual(outline, expected, `${label} bookmarks`);

      // The index: present in the agreed file at its record pages, absent from the disputed file.
      const indexText = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const text = (await pageItems(await pdf.getPage(n))).map((it) => it.str).join(' ');
        if (/INDEX TO (AGREED|DISPUTED) BUNDLE OF DOCUMENTS/.test(text)) indexText.push(n);
      }
      if (file === 'agreed.pdf') {
        assert.equal(record.index.firstPage, 2);
        assert.ok(record.index.pageCount >= 1);
        assert.deepEqual(indexText, [2], 'the agreed index heading sits on page 2');
        assert.equal(record.scope, agreedSource.scope);
        // The index rows: serial numbers, Original/Copy and Page values, in order.
        const cells = { no: [], oc: [], page: [] };
        let scope = '';
        for (let n = record.index.firstPage; n < record.index.firstPage + record.index.pageCount; n++) {
          for (const it of await pageItems(await pdf.getPage(n))) {
            if (it.top < 0.15 * it.pageHeight) continue;
            if (/^Scope of agreement/.test(it.str)) scope = it.str;
            else if (/^\d+$/.test(it.str) && it.left < 0.2 * it.pageWidth) cells.no.push(Number(it.str));
            else if (/^\d+$/.test(it.str) && it.left > 0.8 * it.pageWidth) cells.page.push(Number(it.str));
            else if (/^(Original|Copy)$/.test(it.str)) cells.oc.push(it.str);
          }
        }
        assert.equal(scope, `Scope of agreement: ${agreedSource.scope}`);
        assert.deepEqual(cells.no, record.entries.map((e) => e.no), 'index serial numbers');
        assert.deepEqual(cells.oc, record.entries.map((e) => e.originalCopy), 'index Original/Copy');
        assert.deepEqual(cells.page, record.entries.map((e) => e.startPage), 'index Page values');
      } else {
        assert.deepEqual(record.index, { firstPage: 2, pageCount: 0 });
        assert.deepEqual(indexText, [], 'the disputed file has an index');
      }
    } finally {
      await closePdf(pdf);
    }
  }
});
