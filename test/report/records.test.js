'use strict';

// How a submission reaches the checker (spec F3, critique gap 3): each file's
// build record is sought beside it. With one the checks compare against it, and
// without one each check falls back as section 2.3 says. A file whose SHA-256
// differs from its record gets the warn "This file has changed since Court
// Bundler built it" and is still compared. A record that is not JSON, not a
// bundle's or an exhibit set's, or for another file is not used, and a warn says
// why.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r = require('./helpers');

// One build of state-disputed and one of state-agreed-auth, made once.
let made;
async function builds(t) {
  if (!made) {
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cb-records-'));
    process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
    const matter = path.join(root, 'Matter 1');
    fs.mkdirSync(matter);
    const out = path.join(root, 'fixtures');
    require('../fixtures/helpers').generate(t, ['--out', out, 'state-disputed', 'state-agreed-auth']);
    const of = async (name) => (await r.h.build(matter, r.h.inputsOf(path.join(out, name), r.h.manifest(name)))).files.pdf;
    made = { matter, disputed: await of('state-disputed'), auth: await of('state-agreed-auth') };
  }
  return made;
}

const lineOf = (report, rule) => report.lines.find((l) => l.ruleId === rule);
const recordLines = (report) => report.lines.filter((l) => l.ruleId === null).map((l) => [l.file, l.status, l.detail]);

test('a file with no build record: the bookmark checks list what they found for a person, the index is sought in pages 1 to 3', async (t) => {
  const { disputed } = await builds(t);
  const file = r.copyAs(disputed, r.tempDir(t), 'plain.pdf', { record: false });
  const report = await r.check({ matter: r.newMatter(t), files: [file], check: 'bundle' });
  assert.deepEqual(recordLines(report), []);
  assert.deepEqual(
    report.files.map((f) => f.record),
    ['none'],
  );
  const count = lineOf(report, 'ST-BM-COUNT');
  assert.equal(count.status, 'needs a person');
  assert.match(count.detail, /^No build record to compare with\. Bookmarks found: "Letter from Alpha Synthetic Pte Ltd to Beta Synthetic Pte Ltd dated 1 April 2026" \(page 3\), /);
  assert.equal(lineOf(report, 'ST-BM-NAME').status, 'needs a person');
  assert.deepEqual([lineOf(report, 'ST-VOL-INDEX').status, lineOf(report, 'ST-VOL-INDEX').detail], ['pass', 'Its own index is on page 2.']);
  assert.equal(lineOf(report, 'ST-INDEX-FORM').status, 'needs a person');
  assert.equal(lineOf(report, 'ST-ORIG-COPY').status, 'pass');
  assert.deepEqual(
    report.lines.filter((l) => l.ruleId === 'ST-AUTH-SECTIONS').map((l) => l.status),
    ['needs a person', 'needs a lawyer'],
  );
});

test('a file whose SHA-256 differs from its record: the "changed since" warn, and the checks still compare against the record', async (t) => {
  const { disputed } = await builds(t);
  const file = r.copyAs(disputed, r.tempDir(t), path.basename(disputed));
  fs.appendFileSync(file, '\n% a line added after the build (synthetic)\n');
  const report = await r.check({ matter: r.newMatter(t), files: [file], check: 'bundle' });
  const name = path.basename(file);
  assert.deepEqual(recordLines(report), [[name, 'warn', 'This file has changed since Court Bundler built it. Its SHA-256 differs from the one in its build record, so the lines below compare it with the record as built.']]);
  assert.equal(report.lines[0].ruleId, null);
  assert.equal(report.lines[0].check, 'Build record');
  assert.deepEqual(
    report.files.map((f) => f.record),
    ['changed'],
  );
  assert.equal(lineOf(report, 'ST-BM-COUNT').detail, '8 bookmarks, one per index reference.');
  assert.equal(lineOf(report, 'ST-INDEX-FORM').status, 'pass');
});

test('a record that is not valid JSON is not used, and the file is checked as one with no record', async (t) => {
  const { disputed } = await builds(t);
  const file = r.copyAs(disputed, r.tempDir(t), 'broken record.pdf', { record: false });
  fs.writeFileSync(`${file}.build.json`, '{ "kind": "bundle", ');
  const report = await r.check({ matter: r.newMatter(t), files: [file], check: 'bundle' });
  assert.deepEqual(recordLines(report), [['broken record.pdf', 'warn', 'The build record beside this file, broken record.pdf.build.json, cannot be read as JSON, so it was not used.']]);
  assert.equal(lineOf(report, 'ST-BM-COUNT').status, 'needs a person');
  assert.deepEqual(
    report.files.map((f) => f.record),
    ['not used'],
  );
});

test('a record for another file is not used, and a renamed file keeps its own record', async (t) => {
  const { disputed, auth } = await builds(t);
  const dir = r.tempDir(t);
  const file = r.copyAs(auth, dir, 'other.pdf', { record: false });
  fs.copyFileSync(`${disputed}.build.json`, `${file}.build.json`);
  const report = await r.check({ matter: r.newMatter(t), files: [file], check: 'bundle' });
  assert.deepEqual(recordLines(report), [['other.pdf', 'warn', `The build record beside this file is for ${path.basename(disputed)}, so it was not used.`]]);
  assert.equal(lineOf(report, 'ST-BM-COUNT').status, 'needs a person');

  const renamed = r.copyAs(disputed, dir, 'renamed.pdf');
  const again = await r.check({ matter: r.newMatter(t), files: [renamed], check: 'bundle' });
  assert.deepEqual(recordLines(again), []);
  assert.equal(lineOf(again, 'ST-BM-COUNT').status, 'pass');
});

test('a record of the other kind, of another profile or of the wrong shape is not used, with its reason', async (t) => {
  const { disputed } = await builds(t);
  const dir = r.tempDir(t);
  const record = JSON.parse(fs.readFileSync(`${disputed}.build.json`, 'utf8'));
  const cases = [
    ['an affidavit check of a bundle', record, 'affidavit', 'The build record beside this file, k1.pdf.build.json, is the record of a bundle file, and this is an affidavit check, so it was not used.'],
    ['another profile', { ...record, profile: 'SC-EFS' }, 'bundle', 'The build record beside this file, k2.pdf.build.json, is for profile SC-EFS, not STATE-CIVIL-EFS, so it was not used.'],
    ['entries that are not a list', { ...record, entries: 'none' }, 'bundle', 'The build record beside this file, k3.pdf.build.json, does not hold what a build record of a bundle file holds, so it was not used.'],
    ['an entry with no description', { ...record, entries: [{ ...record.entries[0], description: 7 }, ...record.entries.slice(1)] }, 'bundle', 'The build record beside this file, k4.pdf.build.json, does not hold what a build record of a bundle file holds, so it was not used.'],
    ['an array', [1, 2], 'bundle', 'The build record beside this file, k5.pdf.build.json, does not hold what a build record of a bundle file holds, so it was not used.'],
  ];
  for (const [i, [label, rec, check, words]] of cases.entries()) {
    const file = r.copyAs(disputed, dir, `k${i + 1}.pdf`, { record: false });
    fs.writeFileSync(`${file}.build.json`, JSON.stringify(rec));
    const matter = check === 'affidavit' ? r.newMatter(t) : r.newMatter(t);
    const report = await r.check({ matter, files: [file], check });
    assert.deepEqual(
      recordLines(report).map((l) => l[2]),
      [words],
      label,
    );
  }
});

const x = require('../exhibits/helpers');
const pagesOf = async (file) => (await require('pdf-lib').PDFDocument.load(fs.readFileSync(file))).getPageCount();

// Writes each case's record beside its own copy of `file` and checks it.
async function notUsed(t, { file, record, check, matter, cases }) {
  const dir = r.tempDir(t);
  for (const [i, [label, change, words]] of cases.entries()) {
    const name = `c${i + 1}.pdf`;
    const copy = r.copyAs(file, dir, name, { record: false });
    const rec = JSON.parse(JSON.stringify(record));
    change(rec);
    fs.writeFileSync(`${copy}.build.json`, JSON.stringify(rec));
    const report = await r.check({ matter, files: [copy], check });
    assert.equal(report.files[0].record, 'not used', label);
    assert.deepEqual(
      recordLines(report).map((l) => l[2]),
      [words(`The build record beside this file, ${name}.build.json,`)],
      label,
    );
  }
}

test('F4: an exhibit set record with a page outside the file, or no exhibit, or stamps from below 1, is not used, with its reason', async (t) => {
  const where = x.newMatter(t);
  const [one] = await r.onePagers(r.tempDir(t), 1);
  const set = await x.build(where, { deponent: 'Test Alpha Kappa', oath: 'sworn', body: { pageCount: 2 }, exhibits: [{ file: one, nature: 'Synthetic letter', reference: 'Paragraph 3' }] });
  const pages = await pagesOf(set.files.pdf);
  const outside = (beside) => `${beside} gives a page or a count of pages beyond this file's ${pages} pages, so it was not used.`;
  await notUsed(t, {
    file: set.files.pdf,
    record: JSON.parse(fs.readFileSync(`${set.files.pdf}.build.json`, 'utf8')),
    check: 'affidavit',
    matter: where.matter,
    cases: [
      ['a contents table of 1e9 pages from page 0', (rec) => { rec.contents = { firstPage: 0, pageCount: 1e9 }; }, outside],
      ['a contents table running past the last page', (rec) => { rec.contents = { firstPage: 1, pageCount: pages + 1 }; }, outside],
      ['a dividing sheet on page 0', (rec) => { rec.exhibits[0].dividerPage = 0; }, outside],
      ['a dividing sheet past the last page', (rec) => { rec.exhibits[0].dividerPage = pages + 1; }, outside],
      ['no exhibit', (rec) => { rec.exhibits = []; }, (beside) => `${beside} lists no exhibit, so it was not used.`],
      ['stamps from -50', (rec) => { rec.stamps.first = -50; }, (beside) => `${beside} does not hold what a build record of an exhibit set holds, so it was not used.`],
    ],
  });
});

test('F4: a bundle record with a page outside the file is not used, with its reason', async (t) => {
  const { matter, disputed } = await builds(t);
  const pages = await pagesOf(disputed);
  const outside = (beside) => `${beside} gives a page or a count of pages beyond this file's ${pages} pages, so it was not used.`;
  await notUsed(t, {
    file: disputed,
    record: JSON.parse(fs.readFileSync(`${disputed}.build.json`, 'utf8')),
    check: 'bundle',
    matter,
    cases: [
      ['the index from page 0', (rec) => { rec.index.firstPage = 0; }, outside],
      ['an index of no pages from page 0', (rec) => { rec.index.firstPage = 0; rec.index.pageCount = 0; }, outside],
      ['an index of -1 pages', (rec) => { rec.index.pageCount = -1; }, outside],
      ['an index of 1e9 pages', (rec) => { rec.index.pageCount = 1e9; }, outside],
      ['an index running past the last page', (rec) => { rec.index.pageCount = pages; rec.index.firstPage = 2; }, outside],
      ['an entry starting past the last page', (rec) => { rec.entries[0].startPage = pages + 1; }, outside],
      ['an entry starting on page 0', (rec) => { rec.entries[0].startPage = 0; }, outside],
    ],
  });
});

test('F4: a check step that throws gives a "needs a person" line naming the step and the file, and the run goes on', async (t) => {
  const check = require('../../engine/check');
  const was = check.checkBookmarkCount;
  check.checkBookmarkCount = async () => {
    throw new Error('a synthetic failure');
  };
  t.after(() => {
    check.checkBookmarkCount = was;
  });
  const files = await r.onePagers(r.tempDir(t), 1);
  const report = await r.check({ matter: r.newMatter(t), files, check: 'bundle' });
  const line = report.lines.find((l) => l.check === 'Bookmark count equals index references');
  assert.deepEqual(
    [line.file, line.ruleId, line.status, line.detail],
    ['p-001.pdf', 'ST-BM-COUNT', 'needs a person', 'Court Bundler could not run the check "Bookmark count equals index references" on p-001.pdf (a synthetic failure). A person checks it.'],
  );
  assert.equal(line.paragraph, require('../../engine/profiles/state-civil-efs').rule('ST-BM-COUNT').paragraph);
  assert.ok(report.lines.some((l) => l.ruleId === 'ST-BM-NAME'));
});

test('F6 (V16): a changed file whose name differs from its record\'s in case only keeps its record on Windows, where names ignore case', async (t) => {
  const { disputed } = await builds(t);
  const upper = path.basename(disputed).toUpperCase();
  const file = r.copyAs(disputed, r.tempDir(t), upper);
  fs.appendFileSync(file, '\n% a line added after the build (synthetic)\n');
  const report = await r.check({ matter: r.newMatter(t), files: [file], check: 'bundle' });
  if (process.platform === 'win32') {
    assert.equal(report.files[0].record, 'changed');
    assert.match(recordLines(report)[0][2], /^This file has changed since Court Bundler built it\./);
  } else {
    assert.deepEqual(recordLines(report), [[upper, 'warn', `The build record beside this file is for ${path.basename(disputed)}, so it was not used.`]]);
  }
});
