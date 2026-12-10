'use strict';

// T1.6 (spec F1 and F3): three submissions, each with intended filing date Mon 30
// Nov 2026, each failing one limit of PD 86(1), each with ST-LIMIT-NOTICE and the
// option to raise with the Registrar. No file is written except the report.
// limits-size is over 50 MB, so it runs by hand with CB_LARGE_FIXTURES=1.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r = require('./helpers');
const { hashTree } = require('../fixtures/helpers');
const { REGISTRAR_DIRECTS, NO_SPLIT_CURE, CONFIRM } = require('../../engine/check/limit-notice');

const DATE = '2026-11-30';
// The safer reading of PD 86(4), a day before the 14th day before (build issue 167, R1, question 1),
// led by the last working day, the date to act by (R7).
const NOTICE =
  'Inform the Registrar by Fri 13 Nov 2026, the last working day before Sun 15 Nov 2026. Sun 15 Nov 2026, a non-court day (Sunday), is the day before the 14th day before the intended filing date, Mon 30 Nov 2026.';

// Runs the check with the report written, and returns the report with what the
// matter and the fixture folder hold after.
async function checked(t, name, files) {
  const dir = r.h.fixture(t, name);
  const before = hashTree(dir);
  const matter = r.newMatter(t);
  const report = await r.run({ matter, files: files(dir), check: 'bundle', filingDate: DATE });
  assert.deepEqual(hashTree(dir), before, 'the fixture folder changed');
  assert.deepEqual(r.listTree(matter), [`court-bundler-output/reports/${report.name} v1.html`, `court-bundler-output/reports/${report.name} v1.pdf`]);
  return report;
}

const notice = (report) => {
  const lines = report.lines.filter((l) => l.ruleId === 'ST-LIMIT-NOTICE');
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].status, lines[0].detail, lines[0].confirm, lines[0].file], ['warn', NOTICE, CONFIRM, null]);
  assert.deepEqual([lines[0].notifyBy, lines[0].countedDay], ['2026-11-13', '2026-11-15']);
  assert.equal(lines[0].option.heading, 'An option to raise with the Registrar');
  return lines[0];
};

test('T1.6 (a) limits-docs: 101 documents fail ST-LIMIT-DOCS, with the notice and a plan of 99 and 2 documents', async (t) => {
  const m = r.manifest('limits-docs');
  const report = await checked(t, 'limits-docs', (dir) => m.documents.map((d) => path.join(dir, d.file)));
  assert.deepEqual(r.withStatus(report.lines, 'fail').filter(([, rule]) => rule.startsWith('ST-LIMIT')), [[null, 'ST-LIMIT-DOCS', '101 documents, limit 99.']]);
  const n = notice(report);
  assert.deepEqual(
    n.option.plan.map((s) => s.files.length),
    [99, 2],
  );
  assert.deepEqual(n.option.plan[1].files, ['doc-100.pdf', 'doc-101.pdf']);
  assert.deepEqual(n.option.lines, ['2 submissions, of 99 and 2 documents, each within the limits of PD 86(1). Court Bundler shows this plan and builds nothing from it.', NO_SPLIT_CURE]);
  // The notice and the submission's limit lines come last, after every file's.
  assert.deepEqual(
    report.lines.slice(-3).map((l) => l.ruleId),
    ['ST-LIMIT-DOCS', 'ST-LIMIT-SIZE', 'ST-LIMIT-NOTICE'],
  );
  assert.equal(report.lines.filter((l) => l.ruleId === 'ST-LIMIT-PAGES').length, 101);
});

test('T1.6 (b) limits-pages: 10,000 pages fail ST-LIMIT-PAGES, with the notice, no plan and the Registrar line', { timeout: 600000 }, async (t) => {
  const report = await checked(t, 'limits-pages', (dir) => [path.join(dir, 'limits-pages.pdf')]);
  assert.deepEqual(r.withStatus(report.lines, 'fail').filter(([, rule]) => rule.startsWith('ST-LIMIT')), [['limits-pages.pdf', 'ST-LIMIT-PAGES', '10,000 pages, limit 9,999.']]);
  const n = notice(report);
  assert.equal(n.option.plan, null);
  assert.deepEqual(n.option.lines, ['No plan: one document cannot be split into submissions, and limits-pages.pdf is over a limit on its own.', REGISTRAR_DIRECTS]);
});

test('T1.6 (c) limits-size: the size in MB and "limit 400 MB", with the notice, no plan and the Registrar line', { skip: r.fixtureSkip('limits-size'), timeout: 900000 }, async (t) => {
  const started = Date.now();
  const report = await checked(t, 'limits-size', (dir) => [path.join(dir, 'limits-size.pdf')]);
  const size = report.lines.find((l) => l.ruleId === 'ST-LIMIT-SIZE');
  assert.equal(size.status, 'fail');
  const bytes = report.files[0].bytes;
  assert.equal(bytes, fs.statSync(report.files[0].path).size);
  assert.ok(bytes > 420e6);
  assert.equal(size.detail, `${(bytes / 1e6).toFixed(2)} MB (${bytes.toLocaleString('en-GB')} bytes), limit 400 MB, taking 1 MB as 1,000,000 bytes.`);
  const n = notice(report);
  assert.equal(n.option.plan, null);
  assert.deepEqual(n.option.lines, ['No plan: one document cannot be split into submissions, and limits-size.pdf is over a limit on its own.', REGISTRAR_DIRECTS]);
  t.diagnostic(`limits-size: ${report.files[0].bytes} bytes, ${report.files[0].pageCount} pages, checked and reported in ${((Date.now() - started) / 1000).toFixed(1)} s, peak resident ${(process.resourceUsage().maxRSS / 1024).toFixed(0)} MB`);
});

test('without an intended filing date the notice asks for one, and with no failing limit there is no notice', async (t) => {
  const files = await r.onePagers(r.tempDir(t), 2);
  const none = await r.check({ matter: r.newMatter(t), files, check: 'bundle', filingDate: DATE });
  assert.deepEqual(
    none.lines.filter((l) => l.ruleId === 'ST-LIMIT-NOTICE'),
    [],
  );
  const many = await r.onePagers(r.tempDir(t), 100);
  const report = await r.check({ matter: r.newMatter(t), files: many, check: 'bundle' });
  const [line] = report.lines.filter((l) => l.ruleId === 'ST-LIMIT-NOTICE');
  assert.equal(line.detail, 'No intended filing date is set. Enter one to see the date by which to inform the Registrar.');
  assert.equal(line.notifyBy, null);
  assert.equal(report.filingDate, null);
});
