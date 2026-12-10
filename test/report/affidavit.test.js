'use strict';

// An affidavit check (spec F3): the exhibit set's lines, ST-EXH-PAGE from its
// record's first stamp, then ST-EXH-TOC, ST-EXH-DIVIDER, ST-EXH-BM, ST-EXH-RUN
// from the matter's register, ST-EXH-ORDER, and the lines both kinds share.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const r = require('./helpers');
const x = require('../exhibits/helpers');

const EXHIBIT_LINES = (dpi) => [
  ['ST-EXH-PAGE', 'pass'],
  ['ST-EXH-TOC', 'pass'],
  ['ST-EXH-DIVIDER', 'pass'],
  ['ST-EXH-BM', 'pass'],
  ['ST-EXH-RUN', 'pass'],
  ['ST-EXH-ORDER', 'pass'],
  ['ST-LIMIT-PAGES', 'pass'],
  ['ST-DPI', dpi],
];

test('aff-state-11 built and checked as an affidavit check: every exhibit line passes, in order', async (t) => {
  const dir = x.fixture(t, 'aff-state-11');
  const where = x.newMatter(t);
  const set = await x.build(where, x.inputsOf(dir, x.manifest('aff-state-11')));
  const report = await r.check({ matter: where.matter, files: [set.files.pdf], check: 'affidavit', filingDate: '2026-11-30' });
  const name = path.basename(set.files.pdf);
  assert.deepEqual(r.shape(report.lines), [...EXHIBIT_LINES('not triggered').map(([rule, s]) => [name, rule, s]), [null, 'ST-LIMIT-DOCS', 'pass'], [null, 'ST-LIMIT-SIZE', 'pass']]);
  assert.equal(report.lines[0].detail, 'Every page from 1 to 48 is numbered at the top right.');
  assert.equal(report.lines.find((l) => l.ruleId === 'ST-EXH-RUN').detail, 'TAK-1 to TAK-11 start the register of Test Alpha Kappa.');
});

test('an exhibit set built from a body page count is stamped from that count plus 1, and checked so', async (t) => {
  const dir = x.fixture(t, 'aff-state-10');
  const where = x.newMatter(t);
  const set = await x.build(where, x.inputsOf(dir, x.manifest('aff-state-10'), { body: 'count' }));
  const report = await r.check({ matter: where.matter, files: [set.files.pdf], check: 'affidavit' });
  assert.equal(report.lines[0].ruleId, 'ST-EXH-PAGE');
  assert.equal(report.lines[0].detail, `Every page from 15 to ${14 + set.pageCount} is numbered at the top right.`);
  assert.equal(report.lines.find((l) => l.ruleId === 'ST-EXH-TOC').detail, 'not triggered (10 or fewer)');
});

test('an affidavit check without a record leaves the exhibit lines to a person', async (t) => {
  const dir = x.fixture(t, 'aff-state-11');
  const where = x.newMatter(t);
  const set = await x.build(where, x.inputsOf(dir, x.manifest('aff-state-11')));
  const file = r.copyAs(set.files.pdf, r.tempDir(t), 'set.pdf', { record: false });
  const report = await r.check({ matter: where.matter, files: [file], check: 'affidavit' });
  const status = (rule) => report.lines.find((l) => l.ruleId === rule).status;
  for (const rule of ['ST-EXH-TOC', 'ST-EXH-DIVIDER', 'ST-EXH-BM', 'ST-EXH-RUN', 'ST-EXH-ORDER']) assert.equal(status(rule), 'needs a person', rule);
  assert.equal(status('ST-EXH-PAGE'), 'pass');
});
