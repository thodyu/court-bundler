'use strict';

// The bundle checks a T1 test reads (spec F3), one module each: ST-BM-COUNT,
// ST-BM-NAME, ST-VOL-INDEX, ST-INDEX-FORM, ST-ORIG-COPY and ST-AUTH-SECTIONS,
// with ST-PAGE from stamps.js. Each passes a good build and fails a build broken
// in the one way it checks: broken-state's files where it has that fault, and a
// good build's record changed in that one way where it has not.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../bundle/helpers');
const { testRenderer } = require('../bundle/renderer');
const { checkStamps } = require('../../engine/check/stamps');
const { checkBookmarkCount } = require('../../engine/check/bm-count');
const { checkBookmarkNames } = require('../../engine/check/bm-name');
const { checkOwnIndex, allVolumesLine } = require('../../engine/check/vol-index');
const { checkIndexForm } = require('../../engine/check/index-form');
const { checkOriginalCopy } = require('../../engine/check/orig-copy');
const { checkScope } = require('../../engine/check/auth-sections');
const { readIndex } = require('../../engine/check/index-pages');
const { writeOutline } = require('../../engine/bundle/outline');
const { PDFDocument, PDFName } = require('pdf-lib');

const record = (file) => JSON.parse(fs.readFileSync(`${file}.build.json`, 'utf8'));
const statusOf = (lines) => lines.map((l) => [l.ruleId, l.status, l.detail]);

// One good build of each form, made once and shared by the tests below.
let built;
async function goodBuilds(t) {
  if (!built) {
    const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cb-checks-'));
    process.on('exit', () => fs.rmSync(out, { recursive: true, force: true }));
    require('../fixtures/helpers').generate(t, ['--out', out, 'state-disputed', 'state-agreed-auth', 'broken-state']);
    const matter = path.join(out, 'Matter 1');
    fs.mkdirSync(matter);
    const of = async (name) => (await h.build(matter, h.inputsOf(path.join(out, name), h.manifest(name)))).files.pdf;
    built = { disputed: await of('state-disputed'), auth: await of('state-agreed-auth'), broken: path.join(out, 'broken-state') };
  }
  return built;
}

test('the good builds pass every check', async (t) => {
  const { disputed, auth } = await goodBuilds(t);
  for (const file of [disputed, auth]) {
    const r = record(file);
    await h.withPdf(file, async (doc) => {
      const lines = [
        ...(await checkStamps(doc)),
        ...(await checkOwnIndex(doc, r)),
        ...(await checkIndexForm(doc, r)),
        ...(await checkOriginalCopy(doc, r)),
        ...(await checkBookmarkCount(doc, r)),
        ...(await checkBookmarkNames(doc, r)),
      ];
      assert.deepEqual(
        lines.filter((l) => l.status !== 'pass'),
        [],
      );
      assert.equal(lines.length, 6);
    });
  }
  const a = record(auth);
  assert.deepEqual(statusOf(checkScope(a)), [
    ['ST-AUTH-SECTIONS', 'pass', 'The scope of agreement is stated on the index: "Agreed as to authenticity only (synthetic)".'],
    ['ST-AUTH-SECTIONS', 'needs a lawyer', 'Whether the scope of agreement and the sections of authenticity are right is for a lawyer.'],
  ]);
  assert.deepEqual(checkScope(record(disputed)), []);
});

test('the pass lines say what was found', async (t) => {
  const { disputed } = await goodBuilds(t);
  const r = record(disputed);
  await h.withPdf(disputed, async (doc) => {
    assert.deepEqual(statusOf(await checkOwnIndex(doc, r)), [['ST-VOL-INDEX', 'pass', 'Its own index is on page 2.']]);
    assert.deepEqual(statusOf(await checkIndexForm(doc, r)), [['ST-INDEX-FORM', 'pass', 'The index on page 2 is on Form 22: its heading lines, its four columns, its sections, and 8 rows numbered 1 to 8 with the "Page" values of the build record.']]);
    assert.deepEqual(statusOf(await checkOriginalCopy(doc, r)), [['ST-ORIG-COPY', 'pass', 'Each of the 8 rows says "Original" or "Copy", as the build record does.']]);
    assert.deepEqual(statusOf(await checkBookmarkCount(doc, r)), [['ST-BM-COUNT', 'pass', '8 bookmarks, one per index reference.']]);
    assert.deepEqual(statusOf(await checkBookmarkNames(doc, r)), [['ST-BM-NAME', 'pass', 'Each bookmark is named as its index reference.']]);
  });
  // The line's whole words are in lawyer.test.js.
  assert.deepEqual(allVolumesLine().map((l) => [l.ruleId, l.status]), [['ST-VOL-INDEX', 'needs a lawyer']]);
  assert.match(allVolumesLine()[0].detail, /^Court Bundler builds Volume II \(Form 21\) and Volume III \(Form 22\), each with its own index/);
});

test('broken-state, agreed file: ST-PAGE fails pages 37 and 50, ST-BM-COUNT 19 of 20, ST-BM-NAME entry 7, and the rest pass', async (t) => {
  const { broken } = await goodBuilds(t);
  const file = path.join(broken, 'agreed.pdf');
  const r = record(file);
  await h.withPdf(file, async (doc) => {
    assert.deepEqual(statusOf(await checkStamps(doc)), [
      ['ST-PAGE', 'fail', 'Page 37: missing.'],
      ['ST-PAGE', 'fail', 'Page 50: wrong place, found at the top left.'],
    ]);
    assert.deepEqual(statusOf(await checkBookmarkCount(doc, r)), [['ST-BM-COUNT', 'fail', '19 bookmarks, 20 index references.']]);
    const names = await checkBookmarkNames(doc, r);
    assert.deepEqual(statusOf(names), [['ST-BM-NAME', 'fail', 'Index entry 7: bookmark title has a trailing space.']]);
    assert.equal((await checkOwnIndex(doc, r))[0].status, 'pass');
    assert.equal((await checkIndexForm(doc, r))[0].status, 'pass');
    assert.equal((await checkOriginalCopy(doc, r))[0].status, 'pass');
  });
  assert.equal(checkScope(r)[0].status, 'pass');
});

test('broken-state, disputed file: ST-VOL-INDEX fails, and ST-INDEX-FORM and ST-ORIG-COPY are not triggered', async (t) => {
  const { broken } = await goodBuilds(t);
  const file = path.join(broken, 'disputed.pdf');
  const r = record(file);
  assert.deepEqual(r.index, { firstPage: 2, pageCount: 0 });
  await h.withPdf(file, async (doc) => {
    assert.deepEqual(statusOf(await checkOwnIndex(doc, r)), [['ST-VOL-INDEX', 'fail', 'No index found at the index pages.']]);
    assert.deepEqual(statusOf(await checkIndexForm(doc, r)), [['ST-INDEX-FORM', 'not triggered', 'no index to check']]);
    assert.deepEqual(statusOf(await checkOriginalCopy(doc, r)), [['ST-ORIG-COPY', 'not triggered', 'no index to check']]);
    assert.equal((await checkStamps(doc))[0].status, 'pass');
    assert.equal((await checkBookmarkCount(doc, r))[0].status, 'pass');
    assert.equal((await checkBookmarkNames(doc, r))[0].status, 'pass');
  });
});

test('ST-INDEX-FORM fails a "Page" value or a serial number the record does not hold, and a missing heading', async (t) => {
  const { disputed } = await goodBuilds(t);
  const r = record(disputed);
  await h.withPdf(disputed, async (doc) => {
    const moved = structuredClone(r);
    moved.entries[2].startPage += 1;
    assert.deepEqual(statusOf(await checkIndexForm(doc, moved)), [['ST-INDEX-FORM', 'fail', `The index on page 2: row 3 shows page ${r.entries[2].startPage}, and the build record starts entry 3 on page ${r.entries[2].startPage + 1}.`]]);
    const more = structuredClone(r);
    more.entries.push({ ...more.entries[7], no: 9, startPage: 99 });
    assert.deepEqual(statusOf(await checkIndexForm(doc, more)), [['ST-INDEX-FORM', 'fail', 'The index on page 2: 8 rows, and the build record holds 9 entries.']]);
  });
});

test("ST-VOL-INDEX seeks the heading of the record's own form, so an agreed record over a Form 22 index finds no index of its own", async (t) => {
  const { disputed } = await goodBuilds(t);
  const agreed = { ...structuredClone(record(disputed)), bundle: 'agreed' };
  await h.withPdf(disputed, async (doc) => {
    assert.deepEqual(statusOf(await checkOwnIndex(doc, agreed)), [['ST-VOL-INDEX', 'fail', 'No index found at the index pages.']]);
    // A missing index fails once, under ST-VOL-INDEX.
    assert.deepEqual(statusOf(await checkIndexForm(doc, agreed)), [['ST-INDEX-FORM', 'not triggered', 'no index to check']]);
  });
});

// A build whose index the test renderer prints with one change to the index model.
async function printedWith(t, edit, prepare = (inputs) => inputs, n = 2) {
  const files = await h.onePagers(h.tempDir(t), n);
  const renderer = testRenderer();
  const plain = renderer.render;
  renderer.render = (job) => plain(job.kind === 'index' ? { ...job, model: edit(structuredClone(job.model)) } : job);
  return h.build(h.newMatter(t), prepare(h.plainInputs(files)), { renderer });
}

const indexForm = (result) => statusOf(result.checks.filter((l) => l.ruleId === 'ST-INDEX-FORM'));

test('ST-INDEX-FORM fails a Form 21 index headed "VOLUME III", and the build returns the fail among its warnings', async (t) => {
  const result = await printedWith(t, (model) => ((model.form.volume = 'VOLUME III'), model));
  assert.deepEqual(indexForm(result), [['ST-INDEX-FORM', 'fail', 'The index on page 2: no heading line "VOLUME II" above "INDEX TO AGREED BUNDLE OF DOCUMENTS".']]);
  assert.deepEqual(statusOf(result.warnings), indexForm(result));
});

test('ST-INDEX-FORM fails an index without a column heading of the form', async (t) => {
  const result = await printedWith(t, (model) => ((model.columns[0] = 'No.'), model));
  assert.deepEqual(indexForm(result), [['ST-INDEX-FORM', 'fail', 'The index on page 2: no column heading "No. (To be numbered serially)".']]);
});

test("ST-INDEX-FORM fails a Form 22 index without the section \"Defendant's Documents\"", async (t) => {
  const result = await printedWith(
    t,
    (model) => ((model.sections[1].heading = 'Other Documents'), model),
    (inputs) => ({ ...inputs, bundle: 'disputed', scope: undefined, documents: inputs.documents.map((d, i) => ({ ...d, party: i ? 'Defendant' : 'Claimant' })) }),
  );
  assert.deepEqual(indexForm(result), [['ST-INDEX-FORM', 'fail', 'The index on page 2: no section "Defendant\'s Documents".']]);
});

test('ST-INDEX-FORM fails an index whose serial numbers do not run 1 upward', async (t) => {
  const { disputed } = await goodBuilds(t);
  const r = record(disputed);
  const { readIndex: real } = require('../../engine/check/index-pages');
  const pages = require('../../engine/check/index-pages');
  t.after(() => {
    pages.readIndex = real;
  });
  pages.readIndex = async (...args) => {
    const found = await real(...args);
    found.rows[4].no = 4;
    return found;
  };
  await h.withPdf(disputed, async (doc) => {
    const [line] = await checkIndexForm(doc, r);
    assert.equal(line.status, 'fail');
    assert.match(line.detail, /serial numbers run 1, 2, 3, 4, 4, 6, 7, 8, not 1 to 8/);
  });
});

test('ST-ORIG-COPY fails a row that does not say what the record says', async (t) => {
  const { disputed } = await goodBuilds(t);
  const r = structuredClone(record(disputed));
  r.entries[5].originalCopy = 'Original';
  await h.withPdf(disputed, async (doc) => {
    assert.deepEqual(statusOf(await checkOriginalCopy(doc, r)), [['ST-ORIG-COPY', 'fail', 'Row 6 says "Copy", and the build record "Original".']]);
  });
});

test('ST-AUTH-SECTIONS fails an agreed record with no scope', () => {
  assert.deepEqual(statusOf(checkScope({ bundle: 'agreed', scope: '  ' })), [
    ['ST-AUTH-SECTIONS', 'fail', 'The build record holds no scope of agreement, so the index states none.'],
    ['ST-AUTH-SECTIONS', 'needs a lawyer', 'Whether the scope of agreement and the sections of authenticity are right is for a lawyer.'],
  ]);
});

test('without a build record: the bookmark checks and the scope need a person, and the index is sought in pages 1 to 3', async (t) => {
  const { disputed, broken } = await goodBuilds(t);
  await h.withPdf(disputed, async (doc) => {
    const count = await checkBookmarkCount(doc, null);
    assert.equal(count[0].status, 'needs a person');
    assert.match(count[0].detail, /^No build record to compare with\. Bookmarks found: "Letter from Alpha Synthetic Pte Ltd to Beta Synthetic Pte Ltd dated 1 April 2026" \(page 3\), /);
    assert.equal((await checkBookmarkNames(doc, null))[0].status, 'needs a person');
    assert.deepEqual(statusOf(await checkOwnIndex(doc, null)), [['ST-VOL-INDEX', 'pass', 'Its own index is on page 2.']]);
    const form = await checkIndexForm(doc, null);
    assert.deepEqual(statusOf(form), [['ST-INDEX-FORM', 'needs a person', 'The index on page 2 has the heading lines and the four columns of Form 22. With no build record, a person checks its rows.']]);
    assert.deepEqual(statusOf(await checkOriginalCopy(doc, null)), [['ST-ORIG-COPY', 'pass', 'Each of the 8 rows has an Original/Copy entry.']]);
  });
  assert.deepEqual(statusOf(checkScope(null)), [
    ['ST-AUTH-SECTIONS', 'needs a person', 'No build record, so a person checks that the index states the scope of agreement.'],
    ['ST-AUTH-SECTIONS', 'needs a lawyer', 'Whether the scope of agreement and the sections of authenticity are right is for a lawyer.'],
  ]);
  await h.withPdf(path.join(broken, 'disputed.pdf'), async (doc) => {
    assert.deepEqual(statusOf(await checkOwnIndex(doc, null)), [['ST-VOL-INDEX', 'fail', 'No index found in pages 1 to 3.']]);
    assert.deepEqual(statusOf(await checkIndexForm(doc, null)), [['ST-INDEX-FORM', 'not triggered', 'no index to check']]);
  });
});

test('ST-BM-NAME names a leading space, a title that differs in another way, and a bookmark at a page where no entry starts', async (t) => {
  const { disputed } = await goodBuilds(t);
  const r = structuredClone(record(disputed));
  r.entries[0].description = ` ${r.entries[0].description}`;
  r.entries[1].description = 'Another description';
  r.entries[2].startPage = 999;
  await h.withPdf(disputed, async (doc) => {
    assert.deepEqual(statusOf(await checkBookmarkNames(doc, r)), [
      ['ST-BM-NAME', 'fail', 'Index entry 1: bookmark title lacks the leading space of the index reference.'],
      ['ST-BM-NAME', 'fail', `Index entry 2: bookmark title "${record(disputed).entries[1].description}", index reference "Another description".`],
      // Entry 3's bookmark is still at its old page, so the counts agree and only this line names it.
      ['ST-BM-NAME', 'fail', `Index entry 3: its bookmark points at page ${record(disputed).entries[2].startPage}, not page 999, where the entry starts.`],
    ]);
    assert.equal((await checkBookmarkCount(doc, r))[0].status, 'pass');
  });
});

test('readIndex reads the index rows of a good build: number, Original/Copy, page and section', async (t) => {
  const { auth } = await goodBuilds(t);
  const r = record(auth);
  await h.withPdf(auth, async (doc) => {
    const index = await readIndex(doc, r);
    assert.deepEqual(index.pages, [2]);
    assert.deepEqual(
      index.rows.map((row) => [row.no, row.originalCopy, row.page]),
      r.entries.map((e) => [e.no, e.originalCopy, e.startPage]),
    );
    // A row's description is its own text, without the "Authenticity disputed by"
    // line under it, which is read as disputedBy.
    assert.deepEqual(
      index.rows.map((row) => [row.description, row.disputedBy]),
      r.entries.map((e) => [e.description, e.authenticityDisputedBy || null]),
    );
  });
});

test("readIndex reads a row's cells as one line when their baselines are up to 3 pt apart, as a browser may set them", async () => {
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const page = pdf.addPage([595.28, 841.89]);
  const at = (text, x, y) => page.drawText(text, { x, y, size: 11, font });
  at('VOLUME II', 250, 760);
  at('INDEX TO AGREED BUNDLE OF DOCUMENTS', 170, 745);
  for (const [text, x] of [
    ['No. (To be numbered serially)', 50],
    ['Description', 150],
    ['Original/Copy', 420],
    ['Page', 520],
  ]) {
    at(text, x, 700);
  }
  at('1', 50, 680);
  at('Letter (synthetic)', 150, 680);
  at('Copy', 420, 678.5);
  at('3', 520, 681.5);
  await h.withPdf(Buffer.from(await pdf.save()), async (doc) => {
    const index = await readIndex(doc, null);
    assert.deepEqual(
      index.rows.map((row) => [row.no, row.description, row.originalCopy, row.page]),
      [[1, 'Letter (synthetic)', 'Copy', 3]],
    );
  });
});

test('readIndex carries a section on to the next index page, for rows above any heading there', async (t) => {
  const files = await h.onePagers(h.tempDir(t), 40);
  const inputs = { ...h.plainInputs(files), bundle: 'disputed', scope: undefined };
  inputs.documents.forEach((d, i) => (d.party = i < 30 ? 'Claimant' : 'Defendant'));
  const result = await h.build(h.newMatter(t), inputs);
  await h.withPdf(result.files.pdf, async (doc) => {
    const index = await readIndex(doc, result.record);
    assert.deepEqual(index.pages, [2, 3]);
    assert.deepEqual(
      index.rows.map((row) => row.section),
      result.record.entries.map((e) => `${e.party}'s Documents`),
    );
  });
  assert.equal(result.checks.find((l) => l.ruleId === 'ST-INDEX-FORM').status, 'pass');
});

test('ST-ORIG-COPY fails a cell that is not "Original" or "Copy", with a build record or without one', async (t) => {
  const result = await printedWith(t, (model) => ((model.sections[0].rows[0].originalCopy = 'Copied'), model));
  await h.withPdf(result.files.pdf, async (doc) => {
    assert.deepEqual(statusOf(await checkOriginalCopy(doc, result.record)), [['ST-ORIG-COPY', 'fail', 'Row 1 says "Copied", and the build record "Copy".']]);
    assert.deepEqual(statusOf(await checkOriginalCopy(doc, null)), [['ST-ORIG-COPY', 'fail', 'Row 1 says "Copied", not "Original" or "Copy".']]);
  });
});

test('ST-ORIG-COPY fails an index with no rows', async (t) => {
  const result = await printedWith(t, (model) => ((model.sections[0].rows = []), model));
  await h.withPdf(result.files.pdf, async (doc) => {
    assert.deepEqual(statusOf(await checkOriginalCopy(doc, null)), [['ST-ORIG-COPY', 'fail', 'No rows were found in the index.']]);
  });
});

// A good build of five one-page documents (pages 3 to 7) with its outline written
// again: outline(entries) gives the bookmarks as [{ title, page }].
async function outlinedAs(t, outline) {
  const result = await h.build(h.newMatter(t), h.plainInputs(await h.onePagers(h.tempDir(t), 5)));
  const pdf = await PDFDocument.load(fs.readFileSync(result.files.pdf), { updateMetadata: false });
  pdf.catalog.delete(PDFName.of('Outlines'));
  writeOutline(
    pdf,
    outline(result.record.entries).map((b) => ({ title: b.title, pageIndex: b.page - 1 })),
  );
  const bytes = Buffer.from(await pdf.save());
  return h.withPdf(bytes, async (doc) => [...(await checkBookmarkCount(doc, result.record)), ...(await checkBookmarkNames(doc, result.record))]);
}

const at = (e, page = e.startPage) => ({ title: e.description, page });

test("ST-BM-NAME fails an entry whose bookmark points at another entry's first page, when the counts agree", async (t) => {
  const lines = await outlinedAs(t, (entries) => entries.map((e, i) => at(e, i === 2 ? entries[3].startPage : e.startPage)));
  assert.deepEqual(statusOf(lines), [
    ['ST-BM-COUNT', 'pass', '5 bookmarks, one per index reference.'],
    ['ST-BM-NAME', 'fail', 'Index entry 3: its bookmark points at page 6, not page 5, where the entry starts.'],
  ]);
});

test("ST-BM-NAME fails each entry when every bookmark points at the first document's page", async (t) => {
  const lines = await outlinedAs(t, (entries) => entries.map((e) => at(e, 3)));
  assert.deepEqual(statusOf(lines), [
    ['ST-BM-COUNT', 'pass', '5 bookmarks, one per index reference.'],
    ['ST-BM-NAME', 'fail', 'Index entry 2: its bookmark points at page 3, not page 4, where the entry starts.'],
    ['ST-BM-NAME', 'fail', 'Index entry 3: its bookmark points at page 3, not page 5, where the entry starts.'],
    ['ST-BM-NAME', 'fail', 'Index entry 4: its bookmark points at page 3, not page 6, where the entry starts.'],
    ['ST-BM-NAME', 'fail', 'Index entry 5: its bookmark points at page 3, not page 7, where the entry starts.'],
  ]);
});

test('ST-BM-NAME fails an entry with no bookmark when another entry has two, so the counts agree', async (t) => {
  const lines = await outlinedAs(t, (entries) => [at(entries[0]), at(entries[1]), at(entries[1]), at(entries[2]), at(entries[3])]);
  assert.deepEqual(statusOf(lines), [
    ['ST-BM-COUNT', 'pass', '5 bookmarks, one per index reference.'],
    ['ST-BM-NAME', 'fail', 'Index entry 5: no bookmark points at page 7, where the entry starts.'],
  ]);
});

test('an extra bookmark fails once, under ST-BM-COUNT', async (t) => {
  const lines = await outlinedAs(t, (entries) => [...entries.map((e) => at(e)), { title: 'Extra', page: 1 }]);
  assert.deepEqual(statusOf(lines), [
    ['ST-BM-COUNT', 'fail', '6 bookmarks, 5 index references.'],
    ['ST-BM-NAME', 'pass', 'Each bookmark is named as its index reference.'],
  ]);
});

test('ST-ORIG-COPY pairs each row with the entry of its serial number, so a dropped row fails once, under ST-INDEX-FORM', async (t) => {
  // Copy and Original alternate, so rows 3 to 5 read by place would each be wrong.
  const result = await printedWith(t, (model) => (model.sections[0].rows.splice(1, 1), model), undefined, 5);
  assert.deepEqual(statusOf(result.checks.filter((l) => ['ST-INDEX-FORM', 'ST-ORIG-COPY'].includes(l.ruleId))), [
    ['ST-INDEX-FORM', 'fail', 'The index on page 2: 4 rows, and the build record holds 5 entries.'],
    ['ST-ORIG-COPY', 'pass', 'Each of the 4 rows says "Original" or "Copy", as the build record does.'],
  ]);
});

test('ST-ORIG-COPY leaves a row the record has no entry for to ST-INDEX-FORM', async (t) => {
  const result = await printedWith(t, (model) => (model.sections[0].rows.push({ ...model.sections[0].rows[0], no: 3 }), model));
  assert.deepEqual(statusOf(result.checks.filter((l) => ['ST-INDEX-FORM', 'ST-ORIG-COPY'].includes(l.ruleId))), [
    ['ST-INDEX-FORM', 'fail', 'The index on page 2: 3 rows, and the build record holds 2 entries.'],
    ['ST-ORIG-COPY', 'pass', 'Each of the 3 rows says "Original" or "Copy", as the build record does.'],
  ]);
});

test('ST-INDEX-FORM fails a Form 21 index with a document in dispute and no section "Documents of which authenticity is in dispute"', async (t) => {
  const result = await printedWith(
    t,
    (model) => ((model.sections[1].heading = 'Other documents'), model),
    (inputs) => ({ ...inputs, documents: inputs.documents.map((d, i) => (i ? { ...d, authenticityDisputedBy: 'Defendant' } : d)) }),
  );
  assert.deepEqual(indexForm(result), [['ST-INDEX-FORM', 'fail', 'The index on page 2: no section "Documents of which authenticity is in dispute".']]);
});

test('ST-INDEX-FORM fails an index page without the row of column headings', async (t) => {
  const { disputed } = await goodBuilds(t);
  const r = structuredClone(record(disputed));
  // Page 3, the first document, read as a second index page.
  r.index.pageCount = 2;
  await h.withPdf(disputed, async (doc) => {
    assert.deepEqual(statusOf(await checkIndexForm(doc, r)), [['ST-INDEX-FORM', 'fail', 'The index on pages 2 and 3: a page without the row of column headings.']]);
  });
});
