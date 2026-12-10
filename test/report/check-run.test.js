'use strict';

// The check run of F3 on one submission: the lines of T1.4b, T3.1, T3.2 and T3.4,
// each with its status, rule ID, paragraph, quoted words and the detail found,
// one line per file or per submission as section 2.3 says, in a fixed order.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r = require('./helpers');
const { tempDir } = require('../tools/helpers');
const profile = require('../../engine/profiles/state-civil-efs');

// The lines a bundle check gives each file of a good build, in order, and the
// submission's.
const FILE_LINES = (agreed, dpi) => [
  ['ST-PAGE', 'pass'],
  ['ST-BM-COUNT', 'pass'],
  ['ST-BM-NAME', 'pass'],
  ['ST-VOL-INDEX', 'pass'],
  ['ST-INDEX-FORM', 'pass'],
  ['ST-ORIG-COPY', 'pass'],
  ['ST-VOL-INDEX', 'needs a lawyer'],
  ...(agreed
    ? [
        ['ST-AUTH-SECTIONS', 'pass'],
        ['ST-AUTH-SECTIONS', 'needs a lawyer'],
      ]
    : []),
  ['ST-LIMIT-PAGES', 'pass'],
  ['ST-DPI', dpi],
  ['ST-RELEVANCE', 'needs a lawyer'],
  ['ST-BUNDLE-GENERAL', 'needs a lawyer'],
];

test('T3.1 broken-state: exactly the five fails, the disputed file\'s index lines not triggered, ST-DPI not triggered, the lawyer lines, and no "changed since" warning', async (t) => {
  const dir = r.h.fixture(t, 'broken-state');
  const files = ['agreed.pdf', 'disputed.pdf'].map((f) => path.join(dir, f));
  const report = await r.check({ matter: r.newMatter(t), files, check: 'bundle' });
  assert.deepEqual(r.withStatus(report.lines, 'fail'), [
    ['agreed.pdf', 'ST-PAGE', 'Page 37: missing.'],
    ['agreed.pdf', 'ST-PAGE', 'Page 50: wrong place, found at the top left.'],
    ['agreed.pdf', 'ST-BM-COUNT', '19 bookmarks, 20 index references.'],
    ['agreed.pdf', 'ST-BM-NAME', 'Index entry 7: bookmark title has a trailing space.'],
    ['disputed.pdf', 'ST-VOL-INDEX', 'No index found at the index pages.'],
  ]);
  assert.deepEqual(
    report.lines.filter((l) => l.ruleId === 'ST-PAGE' && l.status === 'fail').map((l) => l.page),
    [37, 50],
  );
  const of = (file, rule) => report.lines.filter((l) => l.file === file && l.ruleId === rule).map((l) => [l.status, l.detail]);
  assert.deepEqual(of('disputed.pdf', 'ST-INDEX-FORM'), [['not triggered', 'no index to check']]);
  assert.deepEqual(of('disputed.pdf', 'ST-ORIG-COPY'), [['not triggered', 'no index to check']]);
  for (const f of ['agreed.pdf', 'disputed.pdf']) {
    assert.deepEqual(
      of(f, 'ST-DPI').map(([s]) => s),
      ['not triggered'],
    );
    for (const rule of ['ST-RELEVANCE', 'ST-BUNDLE-GENERAL']) assert.deepEqual(of(f, rule).map(([s]) => s), ['needs a lawyer']);
    assert.ok(of(f, 'ST-VOL-INDEX').some(([s]) => s === 'needs a lawyer'));
  }
  assert.deepEqual(
    of('agreed.pdf', 'ST-AUTH-SECTIONS').map(([s]) => s),
    ['pass', 'needs a lawyer'],
  );
  assert.deepEqual(
    report.lines.filter((l) => l.ruleId === null),
    [],
  );
  assert.deepEqual(
    report.files.map((f) => f.record),
    ['used', 'used'],
  );
});

test('every line carries its status, rule ID, paragraph, the quoted words of section 3 and the check, and a page line its page', async (t) => {
  const dir = r.h.fixture(t, 'broken-state');
  const report = await r.check({ matter: r.newMatter(t), files: [path.join(dir, 'agreed.pdf')], check: 'bundle', filingDate: '2026-11-30' });
  for (const l of report.lines) {
    const rule = profile.rule(l.ruleId);
    assert.equal(l.paragraph, rule.paragraph, l.ruleId);
    assert.equal(l.quote, rule.quote, l.ruleId);
    assert.equal(l.note, rule.note, l.ruleId);
    assert.equal(typeof l.check, 'string');
    assert.ok(l.check.length > 0);
    assert.ok(['pass', 'fail', 'warn', 'not triggered', 'needs a lawyer', 'needs a person'].includes(l.status));
  }
  const missing = report.lines.find((l) => l.page === 37);
  assert.deepEqual([missing.paragraph, missing.check, missing.file], ['PD 88', 'Stamp at the top right, equal to the PDF page number', 'agreed.pdf']);
  assert.equal(report.lines.find((l) => l.ruleId === 'ST-LIMIT-DOCS').file, null);
});

test('T3.2 the two T1.4 outputs with an intended filing date: exactly the lines of the spec, no notice, no fail and no warn', { skip: r.fixtureSkip('state-agreed') }, async (t) => {
  const matter = r.newMatter(t);
  const agreed = await r.built(t, matter, 'state-agreed');
  const disputed = await r.built(t, matter, 'state-disputed');
  const report = await r.check({ matter, files: [agreed, disputed], check: 'bundle', filingDate: '2026-11-30' });
  const [a, d] = [path.basename(agreed), path.basename(disputed)];
  assert.deepEqual(r.shape(report.lines), [
    ...FILE_LINES(true, 'pass').map(([rule, s]) => [a, rule, s]),
    ...FILE_LINES(false, 'not triggered').map(([rule, s]) => [d, rule, s]),
    [null, 'ST-LIMIT-DOCS', 'pass'],
    [null, 'ST-LIMIT-SIZE', 'pass'],
  ]);
  // Documents 21 and 25 are the two scans.
  const starts = JSON.parse(fs.readFileSync(`${agreed}.build.json`, 'utf8')).entries.map((e) => e.startPage);
  assert.equal(report.lines.find((l) => l.file === a && l.ruleId === 'ST-DPI').detail, `Pages ${starts[20]} and ${starts[24]}: about 300 DPI, no more than 300 DPI.`);
  assert.equal(report.lines.find((l) => l.ruleId === 'ST-LIMIT-DOCS').detail, '2 documents, limit 99.');
});

test('T1.4b state-disputed built with the cover off, then checked as a submission of one file: the index on page 1, and ST-VOL-INDEX and ST-INDEX-FORM pass', async (t) => {
  const matter = r.newMatter(t);
  const file = await r.built(t, matter, 'state-disputed', { settings: { cover: false } });
  const record = JSON.parse(fs.readFileSync(`${file}.build.json`, 'utf8'));
  const k = record.index.pageCount;
  assert.deepEqual(record.index, { firstPage: 1, pageCount: k });
  assert.equal(record.entries[0].startPage, k + 1);
  const report = await r.check({ matter, files: [file], check: 'bundle' });
  const name = path.basename(file);
  assert.deepEqual(r.shape(report.lines), [...FILE_LINES(false, 'not triggered').map(([rule, s]) => [name, rule, s]), [null, 'ST-LIMIT-DOCS', 'pass'], [null, 'ST-LIMIT-SIZE', 'pass']]);
  assert.equal(report.lines.find((l) => l.ruleId === 'ST-VOL-INDEX').detail, `Its own index is on page 1.`);
  assert.match(report.lines.find((l) => l.ruleId === 'ST-INDEX-FORM').detail, /^The index on page 1 is on Form 22/);
  assert.equal(report.lines.find((l) => l.ruleId === 'ST-PAGE').detail, `Every page from 1 to ${k + 16} is numbered at the top right.`);
});

test('T3.4 dpi-400: warn, "about 400 DPI, above 300 DPI", citing PD 86(3)', { skip: r.fixtureSkip('dpi-400') }, async (t) => {
  const dir = r.h.fixture(t, 'dpi-400');
  const report = await r.check({ matter: r.newMatter(t), files: [path.join(dir, 'dpi-400.pdf')], check: 'bundle' });
  const dpi = report.lines.filter((l) => l.ruleId === 'ST-DPI');
  assert.deepEqual(
    dpi.map((l) => [l.status, l.detail, l.paragraph, l.quote]),
    [['warn', 'Page 1: about 400 DPI, above 300 DPI.', 'PD 86(3)', profile.rule('ST-DPI').quote]],
  );
});

// A one-page A4 PDF whose only content is an image drawn over the whole page, the
// image a few bytes that claim width by height pixels (as test/check/dpi.test.js
// makes it). It needs no Poppler, so it runs in CI (re-check of build issue 46, L8).
async function scanPdf(dir, name, width, height) {
  const { PDFDocument, PDFName } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const [w, h] = [595.28, 841.89];
  const page = pdf.addPage([w, h]);
  const image = pdf.context.register(pdf.context.stream(new Uint8Array(4), { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  page.node.setXObject(PDFName.of('Im0'), image);
  page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`)));
  const file = path.join(dir, name);
  fs.writeFileSync(file, await pdf.save());
  return file;
}

test("T3.4 in small, with no Poppler: the report's ST-DPI line warns at about 400 DPI and cites PD 86(3), and passes at 300 DPI (re-check of build issue 46, L8)", async (t) => {
  const dir = tempDir(t);
  const dpiLines = async (file) => (await r.check({ matter: r.newMatter(t), files: [file], check: 'bundle' })).lines.filter((l) => l.ruleId === 'ST-DPI');
  assert.deepEqual(
    (await dpiLines(await scanPdf(dir, 'scan-400.pdf', 3307, 4677))).map((l) => [l.status, l.detail, l.paragraph, l.quote]),
    [['warn', 'Page 1: about 400 DPI, above 300 DPI.', 'PD 86(3)', profile.rule('ST-DPI').quote]],
  );
  assert.deepEqual(
    (await dpiLines(await scanPdf(dir, 'scan-300.pdf', 2480, 3507))).map((l) => [l.status, l.paragraph]),
    [['pass', 'PD 86(3)']],
  );
});

test('the same submission checked twice gives the same lines in the same order', async (t) => {
  const dir = r.h.fixture(t, 'broken-state');
  const input = { matter: r.newMatter(t), files: ['disputed.pdf', 'agreed.pdf'].map((f) => path.join(dir, f)), check: 'bundle', filingDate: '2026-11-30' };
  const [x, y] = [await r.check(input), await r.check(input)];
  assert.deepEqual(x.lines, y.lines);
  // Files keep the order given, each file's lines in the order of section 2.3, and
  // the submission's lines come last.
  assert.deepEqual([...new Set(x.lines.map((l) => l.file))], ['disputed.pdf', 'agreed.pdf', null]);
});

// F7 of the review of build issue 19.
const { watchFs } = require('../bundle/watch-fs');
const lower = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

test('F7: each file is read once, and pdf.js and pdf-lib read the bytes its SHA-256 is taken from', async (t) => {
  const files = await r.onePagers(r.tempDir(t), 2);
  const calls = watchFs(t);
  const report = await r.check({ matter: r.newMatter(t), files, check: 'bundle' });
  for (const f of files) {
    assert.deepEqual(calls.filter((c) => lower(c.file) === lower(f)).map((c) => c.name), ['readFile'], f);
  }
  assert.deepEqual(
    report.files.map((f) => f.sha256),
    files.map((f) => require('node:crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex')),
  );
});

test('F7: a file over the size limit on its own is not read, fails ST-LIMIT-SIZE with its size, and is not called unreadable', async (t) => {
  const dir = r.tempDir(t);
  const [small] = await r.onePagers(dir, 1);
  // One byte over 400,000,000, all zeros, and so no PDF: a sparse file on most
  // file systems.
  const big = path.join(dir, 'Big bundle.pdf');
  fs.closeSync(fs.openSync(big, 'w'));
  fs.truncateSync(big, profile.LIMITS.bytes + 1);
  const calls = watchFs(t);
  const report = await r.check({ matter: r.newMatter(t), files: [small, big], check: 'bundle', filingDate: '2026-11-30' });
  assert.deepEqual(calls.filter((c) => lower(c.file) === lower(big)), []);
  assert.deepEqual(report.files[1], { name: 'Big bundle.pdf', path: big, bytes: 400000001, pageCount: null, sha256: null, record: 'not read' });
  assert.deepEqual(
    report.lines.filter((l) => l.fileIndex === 1).map((l) => [l.ruleId, l.status, l.check, l.detail]),
    [[null, 'needs a person', 'The file read', 'Not read: it is 400.00 MB (400,000,001 bytes) on its own, over the 400 MB limit of a submission, so its other checks were not run.']],
  );
  const total = report.files[0].bytes + 400000001;
  const size = report.lines.find((l) => l.ruleId === 'ST-LIMIT-SIZE');
  assert.deepEqual([size.status, size.detail], ['fail', `${(total / 1e6).toFixed(2)} MB (${total.toLocaleString('en-GB')} bytes), limit 400 MB, taking 1 MB as 1,000,000 bytes.`]);
  const notice = report.lines.find((l) => l.ruleId === 'ST-LIMIT-NOTICE');
  assert.equal(notice.option.plan, null);
  assert.match(notice.option.lines[0], /Big bundle\.pdf is over a limit on its own\.$/);
});

test('F7: the report shows a file that was not read as not read', () => {
  const { reportHtml } = require('../../engine/report/html');
  const html = reportHtml({
    title: 'Check report',
    check: 'bundle',
    profile: profile.ID,
    appVersion: '0.0.0',
    filingDate: null,
    sources: [],
    counts: { 'needs a person': 1 },
    files: [{ name: 'Big bundle.pdf', path: 'Big bundle.pdf', bytes: 400000001, pageCount: null, sha256: null, record: 'not read' }],
    lines: [],
  });
  assert.ok(html.includes('<tr><td>Big bundle.pdf</td><td>not read</td><td>400,000,001</td><td class="code">not read</td><td>not sought, since the file was not read</td></tr>'));
});

test('F6 (V31): ST-LIMIT-SIZE sums the sizes of every file of the submission', async (t) => {
  const files = await r.onePagers(r.tempDir(t), 3);
  const report = await r.check({ matter: r.newMatter(t), files, check: 'bundle' });
  const total = files.reduce((n, f) => n + fs.statSync(f).size, 0);
  assert.deepEqual(report.files.map((f) => f.bytes), files.map((f) => fs.statSync(f).size));
  assert.equal(report.lines.find((l) => l.ruleId === 'ST-LIMIT-SIZE').detail, `${(total / 1e6).toFixed(2)} MB (${total.toLocaleString('en-GB')} bytes), limit 400 MB, taking 1 MB as 1,000,000 bytes.`);
});

const LARGE = process.env.CB_LARGE_FIXTURES === '1' && !process.env.CI ? false : 'reads a file of 400 MB. Run by hand with CB_LARGE_FIXTURES=1';

test('F7: a file of exactly 400,000,000 bytes is within the size limit, so it is read', { skip: LARGE, timeout: 600000 }, async (t) => {
  // All zeros, so it is read and then refused as no PDF.
  const file = path.join(r.tempDir(t), 'At the limit.pdf');
  fs.closeSync(fs.openSync(file, 'w'));
  fs.truncateSync(file, profile.LIMITS.bytes);
  await assert.rejects(r.check({ matter: r.newMatter(t), files: [file], check: 'bundle' }), { code: 'unreadable', message: 'At the limit.pdf cannot be read as a PDF' });
});

test('the footer names only the sources the lines cite: the State Courts Practice Directions, and not the Rules of Court digest, which no check line cites', async (t) => {
  const { STATE_COURTS_PD, DIGEST } = require('../../engine/time/sources');
  const { reportHtml } = require('../../engine/report/html');
  const [one] = await r.onePagers(r.tempDir(t), 1);
  for (const check of ['bundle', 'affidavit']) {
    const report = await r.check({ matter: r.newMatter(t), files: [one], check });
    assert.deepEqual(report.sources, [STATE_COURTS_PD], check);
    const html = reportHtml(report);
    assert.ok(html.includes(STATE_COURTS_PD.name), check);
    assert.ok(!html.includes(DIGEST.name) && !html.includes(DIGEST.address), check);
  }
  // Each rule of the profile names the page it was read from.
  for (const rule of Object.values(profile.RULES)) assert.equal(rule.page, STATE_COURTS_PD, rule.ruleId);
});
