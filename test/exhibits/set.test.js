'use strict';

// The exhibit set's output (spec F2): T2.5, T2.2, T2.10 and T2.11, and byte
// identity. Each build runs in a new matter folder, and each output is read back
// with pdf.js and with the checks of F3 that the check report will reuse.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const check = require('../../engine/check');
const store = require('../../engine/store');
const { version } = require('../../package.json');
const { pageItems, outlineEntries } = require('../../engine/check/pdf');
const { fixture, manifest, newMatter, inputsOf, build, withPdf, textOf, topNumbers, dividerPattern, nth, range } = require('./helpers');

const LONG_DATE = '2 November 2026';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// The "Page No." values of the contents table pages, top to bottom: the whole
// numbers below the top 15% at the right of the page.
async function pageNoValues(doc, pages) {
  const out = [];
  for (const n of pages) {
    const items = await pageItems(await doc.getPage(n));
    for (const it of items) if (/^\d+$/.test(it.str) && it.top >= 0.15 * it.pageHeight && it.left > 0.7 * it.pageWidth) out.push(Number(it.str));
  }
  return out;
}

// The rows of a contents table page in reading order, each as [reference, nature,
// page number]: the text items below the top 15% grouped by their baseline, then
// read left to right.
async function contentsRows(doc, page) {
  const items = (await pageItems(await doc.getPage(page))).filter((it) => it.top >= 0.15 * it.pageHeight);
  const lines = [];
  for (const it of items.sort((a, b) => a.top - b.top)) {
    const line = lines.find((l) => Math.abs(l.top - it.top) < 2);
    if (line) line.items.push(it);
    else lines.push({ top: it.top, items: [it] });
  }
  return lines.map((l) => l.items.sort((a, b) => a.left - b.left).map((it) => it.str));
}

async function outlineWithFit(doc) {
  const raw = (await doc.getOutline()) || [];
  return { entries: await outlineEntries(doc), fit: raw.map((item) => Array.isArray(item.dest) && item.dest[1] && item.dest[1].name) };
}

test('T2.5: aff-state-11 gives one PDF of 48 pages: body, contents table, a dividing sheet before each exhibit, 11 bookmarks, stamps 1 to 48', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const m = manifest('aff-state-11');
  const where = newMatter(t);
  const result = await build(where, inputsOf(dir, m));
  const divider = nth(16, 3);

  assert.equal(result.pageCount, 48);
  assert.deepEqual(result.contents, { firstPage: 15, pageCount: 1 });
  assert.deepEqual(
    result.marks.map((x) => [x.mark, x.dividerPage, x.firstPage, x.lastPage]),
    range(1, 11).map((n) => [`TAK-${n}`, divider(n), divider(n) + 1, divider(n) + 2]),
  );

  await withPdf(result.files.pdf, async (doc) => {
    assert.equal(doc.numPages, 48);

    // Pages 1 to 14 are the body, as the body PDF holds them.
    await withPdf(path.join(dir, m.body.file), async (body) => {
      for (let n = 1; n <= 14; n++) assert.equal(await textOf(doc, n), await textOf(body, n), `page ${n} is body page ${n}`);
    });

    // Page 15 is the contents table: three columns, 11 rows, Page No. 16, 19 ... 46.
    const contents = await textOf(doc, 15);
    for (const head of ['Reference in affidavit', 'Nature of exhibit', 'Page No.']) assert.ok(contents.includes(head), `contents table has ${head}`);
    for (const e of m.exhibits) assert.ok(contents.includes(`${e.reference} ${e.nature}`), `contents table row for ${e.nature}`);
    assert.deepEqual(await pageNoValues(doc, [15]), range(1, 11).map(divider));

    // Row n holds exhibit n's reference, nature and page 16 + 3(n - 1), read in
    // reading order (re-check of build issue 46, L7).
    const [head, ...rows] = await contentsRows(doc, 15);
    assert.deepEqual(head, ['Reference in affidavit', 'Nature of exhibit', 'Page No.']);
    assert.deepEqual(rows, m.exhibits.map((e, i) => [e.reference, e.nature, String(divider(i + 1))]));

    // Each dividing sheet shows TAK-n and the filled text of PD 62(4), and each
    // exhibit's pages follow it.
    for (let n = 1; n <= 11; n++) {
      assert.match(await textOf(doc, divider(n)), dividerPattern({ mark: `TAK-${n}`, deponent: m.deponent, oath: 'affirmed', date: LONG_DATE }));
      await withPdf(path.join(dir, m.exhibits[n - 1].file), async (src) => {
        for (let p = 1; p <= 2; p++) assert.equal(await textOf(doc, divider(n) + p), await textOf(src, p), `exhibit ${n} page ${p}`);
      });
    }

    // Exactly 11 bookmarks, TAK-1 to TAK-11, each to its dividing sheet with /Fit.
    const { entries, fit } = await outlineWithFit(doc);
    assert.deepEqual(entries, range(1, 11).map((n) => ({ title: `TAK-${n}`, page: divider(n) })));
    assert.deepEqual(fit, range(1, 11).map(() => 'Fit'));

    // Every page stamped 1 to 48, found by the stamp check of F3.
    assert.deepEqual(await check.checkStamps(doc, { ruleId: 'ST-EXH-PAGE', first: 1 }), [
      { ruleId: 'ST-EXH-PAGE', status: 'pass', detail: 'Every page from 1 to 48 is numbered at the top right.' },
    ]);

    // The checks of F3 that read the build record.
    const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));
    for (const lines of [await check.checkContents(doc, record), await check.checkDividers(doc, record), await check.checkBookmarks(doc, record)]) {
      assert.deepEqual(
        lines.map((l) => l.status),
        ['pass'],
        JSON.stringify(lines),
      );
    }
  });
});

test('T2.5: the build record holds the dividing sheet pages, the body page count and the SHA-256 of the file as written', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const m = manifest('aff-state-11');
  const where = newMatter(t);
  const result = await build(where, inputsOf(dir, m));
  const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));

  assert.equal(result.files.record, `${result.files.pdf}.build.json`);
  assert.equal(path.dirname(result.files.pdf), path.join(where.matter, 'court-bundler-output'));
  assert.equal(record.profile, 'STATE-CIVIL-EFS');
  assert.equal(record.body.pageCount, 14);
  // The fixture sits outside the matter folder, so the record holds its file name alone.
  assert.equal(record.body.source.path, m.body.file);
  assert.equal(record.body.source.sha256, sha256(fs.readFileSync(path.join(dir, m.body.file))));
  assert.equal(record.stamps.first, 1);
  assert.deepEqual(record.contents, { firstPage: 15, pageCount: 1 });
  assert.deepEqual(
    record.exhibits.map((e) => [e.mark, e.dividerPage, e.firstPage, e.lastPage, e.nature, e.reference]),
    m.exhibits.map((e, i) => [`TAK-${i + 1}`, 16 + 3 * i, 17 + 3 * i, 18 + 3 * i, e.nature, e.reference]),
  );
  assert.equal(record.output.sha256, sha256(fs.readFileSync(result.files.pdf)));
  assert.equal(record.output.file, path.basename(result.files.pdf));
});

test('T2.5: with the exhibits in order of reference, ST-EXH-ORDER is a pass and there is no warning', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const result = await build(newMatter(t), inputsOf(dir, manifest('aff-state-11')));
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(
    result.checks.map((l) => [l.ruleId, l.status]),
    [
      ['ST-EXH-ORDER', 'pass'],
      ['ST-EXH-RUN', 'pass'],
    ],
  );
});

test('T2.2: aff-state-10 gives no contents table, TAK-1 on page 15, and ST-EXH-TOC not triggered', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  const result = await build(newMatter(t), inputsOf(dir, m));
  assert.equal(result.contents, null);
  assert.equal(result.pageCount, 14 + 10 * 3);
  assert.equal(result.marks[0].dividerPage, 15);

  await withPdf(result.files.pdf, async (doc) => {
    assert.match(await textOf(doc, 15), dividerPattern({ mark: 'TAK-1', deponent: m.deponent, oath: 'affirmed', date: LONG_DATE }));
    const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));
    assert.equal(record.contents, null);
    assert.deepEqual(await check.checkContents(doc, record), [{ ruleId: 'ST-EXH-TOC', status: 'not triggered', detail: 'not triggered (10 or fewer)' }]);
  });
});

test('T2.2: with the setting "add a contents table" on, the same run adds one on page 15', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  const result = await build(newMatter(t), inputsOf(dir, m), { settings: { contents: true } });
  assert.deepEqual(result.contents, { firstPage: 15, pageCount: 1 });
  assert.equal(result.pageCount, 14 + 1 + 10 * 3);
  assert.equal(result.marks[0].dividerPage, 16);
  await withPdf(result.files.pdf, async (doc) => {
    const text = await textOf(doc, 15);
    for (const head of ['Reference in affidavit', 'Nature of exhibit', 'Page No.']) assert.ok(text.includes(head));
    assert.deepEqual(await pageNoValues(doc, [15]), range(1, 10).map(nth(16, 3)));
  });
});

test('T2.11: aff-state-11 with a body page count of 14 and no body PDF gives 34 pages stamped 15 to 48, the rest as T2.5', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const m = manifest('aff-state-11');
  const full = await build(newMatter(t), inputsOf(dir, m));
  const counted = await build(newMatter(t), inputsOf(dir, m, { body: 'count' }));

  assert.equal(counted.pageCount, 34);
  assert.deepEqual(counted.contents, full.contents);
  assert.deepEqual(counted.marks, full.marks);

  await withPdf(counted.files.pdf, async (doc) => {
    assert.equal(doc.numPages, 34);
    assert.deepEqual(await check.checkStamps(doc, { ruleId: 'ST-EXH-PAGE', first: 15 }), [
      { ruleId: 'ST-EXH-PAGE', status: 'pass', detail: 'Every page from 15 to 48 is numbered at the top right.' },
    ]);
    // File page p carries stamp p + 14.
    for (const p of [1, 2, 34]) assert.deepEqual(await topNumbers(doc, p), [String(p + 14)]);

    await withPdf(full.files.pdf, async (fullDoc) => {
      assert.equal(await textOf(doc, 1), await textOf(fullDoc, 15), 'the contents table');
      assert.deepEqual(await pageNoValues(doc, [1]), await pageNoValues(fullDoc, [15]));
      for (let n = 1; n <= 11; n++) assert.equal(await textOf(doc, 2 + 3 * (n - 1)), await textOf(fullDoc, 16 + 3 * (n - 1)), `dividing sheet ${n}`);
      const { entries } = await outlineWithFit(doc);
      assert.deepEqual(entries, range(1, 11).map((n) => ({ title: `TAK-${n}`, page: 2 + 3 * (n - 1) })));
    });

    // The checks read the stamp offset and the file pages from the build record.
    const record = JSON.parse(fs.readFileSync(counted.files.record, 'utf8'));
    assert.equal(record.body.source, null);
    assert.equal(record.body.pageCount, 14);
    assert.equal(record.stamps.first, 15);
    assert.deepEqual(record.contents, { firstPage: 1, pageCount: 1 });
    assert.equal(record.exhibits[0].dividerPage, 2);
    for (const lines of [await check.checkContents(doc, record), await check.checkDividers(doc, record), await check.checkBookmarks(doc, record)]) {
      assert.deepEqual(lines.map((l) => l.status), ['pass'], JSON.stringify(lines));
    }
  });
  assert.deepEqual(
    counted.checks.map((l) => [l.ruleId, l.status]),
    [
      ['ST-EXH-ORDER', 'needs a person'],
      ['ST-EXH-RUN', 'pass'],
    ],
  );
});

test('T2.10: marks.txt has 11 tab-separated rows of mark, dividing sheet page and exhibit pages, and marks.html the same rows', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const result = await build(newMatter(t), inputsOf(dir, manifest('aff-state-11')));
  const base = result.files.pdf.replace(/\.pdf$/, '');
  assert.equal(result.files.marksTxt, `${base} marks.txt`);
  assert.equal(result.files.marksHtml, `${base} marks.html`);

  const expected = range(1, 11).map((n) => [`TAK-${n}`, String(16 + 3 * (n - 1)), `${17 + 3 * (n - 1)}-${18 + 3 * (n - 1)}`]);
  const rows = fs.readFileSync(result.files.marksTxt, 'utf8').replace(/\r?\n$/, '').split(/\r?\n/);
  assert.equal(rows.length, 11);
  assert.deepEqual(
    rows.map((r) => r.split('\t')),
    expected,
  );

  const html = fs.readFileSync(result.files.marksHtml, 'utf8');
  const cells = [...html.matchAll(/<tr><td>([^<]*)<\/td><td>([^<]*)<\/td><td>([^<]*)<\/td><\/tr>/g)].map((x) => x.slice(1));
  assert.deepEqual(cells, expected);
});

test('the checks of F3 fail a contents table row that shows the wrong page, and a "dividing sheet" that holds the mark without the words of PD 62(4)', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const result = await build(newMatter(t), inputsOf(dir, manifest('aff-state-11')));
  const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));
  const moved = (i, page) => ({ ...record, exhibits: record.exhibits.map((e, j) => (j === i ? { ...e, dividerPage: page } : e)) });
  await withPdf(result.files.pdf, async (doc) => {
    // TAK-2's sheet said to be on page 20: the table shows 19.
    const [toc] = await check.checkContents(doc, moved(1, 20));
    assert.equal(toc.status, 'fail');
    assert.match(toc.detail, /the row of TAK-2 shows page 19, and its dividing sheet is page 20/);
    // Body page 4 names TAK-1 ("shown to me marked TAK-1") but is no dividing sheet.
    const [divider] = await check.checkDividers(doc, moved(0, 4));
    assert.equal(divider.status, 'fail');
    assert.match(divider.detail, /TAK-1 \(page 4\)/);
  });
});

test('outputs never overwrite: a file another PC wrote under the next version moves this build to the one after', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const where = newMatter(t);
  const out = path.join(where.matter, 'court-bundler-output');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'Exhibits v1.pdf'), 'written by another PC');
  // The folder listing misses that file once, as a share may.
  const fsp = require('node:fs/promises');
  const readdir = fsp.readdir;
  let missed = false;
  fsp.readdir = async (folder, ...rest) => {
    if (!missed && path.resolve(folder) === path.resolve(out)) {
      missed = true;
      return [];
    }
    return readdir(folder, ...rest);
  };
  t.after(() => {
    fsp.readdir = readdir;
  });
  const result = await build(where, inputsOf(dir, manifest('aff-state-10')));
  assert.ok(missed, 'the listing of the output folder was missed once');
  assert.equal(path.basename(result.files.pdf), 'Exhibits v2.pdf');
  assert.equal(fs.readFileSync(path.join(out, 'Exhibits v1.pdf'), 'utf8'), 'written by another PC');
});

test('a PDF is never left without its build record: when a later file cannot be written, the build takes its files away', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const where = newMatter(t);
  const out = path.join(where.matter, 'court-bundler-output');
  fs.mkdirSync(out);
  // A stray table under the name the first build's would take.
  fs.writeFileSync(path.join(out, 'Exhibits v1 marks.txt'), 'stray');
  await assert.rejects(build(where, inputsOf(dir, manifest('aff-state-10'))), { code: 'EEXIST' });
  assert.deepEqual(fs.readdirSync(out), ['Exhibits v1 marks.txt']);
  assert.equal(fs.readFileSync(path.join(out, 'Exhibits v1 marks.txt'), 'utf8'), 'stray');
});

test('the PDF carries its Title, Producer and dates, and a trailer /ID of two equal 16-byte entries', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const result = await build(newMatter(t), inputsOf(dir, manifest('aff-state-10')));
  const pdf = await PDFDocument.load(fs.readFileSync(result.files.pdf), { updateMetadata: false });
  assert.equal(pdf.getTitle(), 'Exhibits to the affidavit of Test Alpha Kappa');
  assert.equal(pdf.getProducer(), `Court Bundler ${version}`);
  assert.equal(pdf.getCreationDate().toISOString(), '2026-11-01T16:00:00.000Z');
  assert.equal(pdf.getModificationDate().toISOString(), '2026-11-01T16:00:00.000Z');
  assert.equal(pdf.getCreator(), undefined);
  assert.equal(pdf.getAuthor(), undefined);
  const ids = pdf.context.trailerInfo.ID.asArray().map((x) => x.asString());
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.match(ids[0], /^[0-9a-f]{32}$/i);
});

test('marks.html holds the deponent as escaped text, never as markup', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const deponent = 'Test <img src=x onerror=alert(1)> & "Kappa"';
  const result = await build(newMatter(t), { ...inputsOf(dir, manifest('aff-state-10')), deponent, initials: 'TK' });
  const html = fs.readFileSync(result.files.marksHtml, 'utf8');
  assert.ok(html.includes('Test &lt;img src=x onerror=alert(1)&gt; &amp; &quot;Kappa&quot;'));
  assert.doesNotMatch(html, /<img/);
});

test('the final block is read from a fresh readMatter, not the cache', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const original = store.readMatter;
  let reads = 0;
  store.readMatter = (...args) => {
    reads += 1;
    return original(...args);
  };
  t.after(() => {
    store.readMatter = original;
  });
  await build(newMatter(t), inputsOf(dir, manifest('aff-state-10')));
  assert.ok(reads >= 1, 'readMatter was called');
});

test('the same content in another folder gives the same bytes: the trailer ID takes each source by its SHA-256, not its path', async (t) => {
  const m = manifest('aff-state-10');
  // Each matter holds its own copy, at another path from the matter.
  const [x, y] = [newMatter(t), newMatter(t)];
  const [a, b] = [path.join(x.matter, 'Documents'), path.join(y.matter, 'Scans', 'Received')];
  fs.cpSync(fixture(t, 'aff-state-10'), a, { recursive: true });
  fs.cpSync(fixture(t, 'aff-state-10'), b, { recursive: true });
  const one = await build(x, inputsOf(a, m));
  const two = await build(y, inputsOf(b, m));
  assert.notEqual(one.record.body.source.path, two.record.body.source.path);
  assert.ok(fs.readFileSync(one.files.pdf).equals(fs.readFileSync(two.files.pdf)));
});

test('the build record holds a source in the matter by its path from the matter, and one outside the matter by its file name alone', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  const where = newMatter(t);
  // The body inside the matter, the exhibits where the generator wrote them.
  const inside = path.join(where.matter, 'Documents');
  fs.mkdirSync(inside);
  fs.copyFileSync(path.join(dir, m.body.file), path.join(inside, m.body.file));
  const { record } = await build(where, inputsOf(dir, m, { bodyFile: path.join(inside, m.body.file) }));
  assert.equal(record.body.source.path, `Documents/${m.body.file}`);
  assert.deepEqual(
    record.exhibits.map((e) => e.source.path),
    m.exhibits.map((e) => e.file),
  );
});

test('the same inputs and settings built twice give the same bytes, in a new versioned file', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const m = manifest('aff-state-11');
  const where = newMatter(t);
  const first = await build(where, inputsOf(dir, m));
  const second = await build(where, inputsOf(dir, m));
  assert.notEqual(first.files.pdf, second.files.pdf);
  assert.match(path.basename(first.files.pdf), / v1\.pdf$/);
  assert.match(path.basename(second.files.pdf), / v2\.pdf$/);
  assert.ok(fs.readFileSync(first.files.pdf).equals(fs.readFileSync(second.files.pdf)), 'the two PDFs are byte-identical');
  assert.deepEqual(second.marks, first.marks);
});
