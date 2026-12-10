'use strict';

// The check report printed with the real renderer, Electron's printToPDF, as the
// app prints it: T3.2's two bundles built in the pinned Electron, then checked as
// one submission and the report printed, with nothing stopped by the session or
// the network block. Runs only with CB_ELECTRON set to the pinned electron.exe,
// by hand on the build machine.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r = require('./helpers');
const { SKIP, inElectron } = require('../bundle/in-electron');

test('T3.2 with printToPDF: the report of the two T1.4 outputs is printed and written, its lines those of T3.2', { skip: SKIP || r.fixtureSkip('state-agreed') }, async (t) => {
  const matter = r.newMatter(t);
  const jobs = ['state-agreed', 'state-disputed'].map((n) => ({ matter, ...r.inputsOf(r.h.fixture(t, n), r.manifest(n)) }));
  const result = await inElectron(t, [...jobs, { check: { matter, check: 'bundle', filingDate: '2026-11-30' } }], { timeMs: 180000, label: 'check report in Electron' });
  const [a, d, c] = result.jobs;
  assert.equal(c.ok, true, JSON.stringify(c.error));
  const names = [a, d].map((j) => path.basename(j.files.pdf));
  assert.deepEqual(
    [...new Set(c.lines.map((l) => l.file))],
    [...names, null],
  );
  assert.deepEqual(
    c.lines.filter((l) => ['fail', 'warn'].includes(l.status)),
    [],
  );
  assert.equal(c.lines.filter((l) => l.ruleId === 'ST-LIMIT-NOTICE').length, 0);
  assert.equal(c.lines.length, 13 + 11 + 2);
  const html = fs.readFileSync(c.outputs.html, 'utf8');
  const pdf = fs.readFileSync(c.outputs.pdf);
  await r.withPdf(pdf, async (doc) => {
    const text = (await (await doc.getPage(1)).getTextContent()).items.map((it) => it.str).join(' ');
    assert.match(text, /Check report/);
    t.diagnostic(`report: ${doc.numPages} pages, ${pdf.length} bytes PDF, ${Buffer.byteLength(html)} bytes HTML, ${c.lines.length} lines, checked and printed in ${(c.ms / 1000).toFixed(1)} s, main process peak ${(c.peakRss / 1e6).toFixed(0)} MB, every Electron process ${(c.peakAll / 1e6).toFixed(0)} MB`);
  });
  assert.deepEqual(r.listTree(path.join(matter, 'court-bundler-output', 'reports')), [`${c.name} v1.html`, `${c.name} v1.pdf`]);
});

test('F5 with printToPDF: a bookmark titled with U+E000, which no installed font covers, is printed as [U+E000] with one warn naming the file, and the report is written', { skip: SKIP }, async (t) => {
  const matter = r.newMatter(t);
  const file = await r.bookmarked(r.tempDir(t), 'private-use.pdf', 'Item \uE000 synthetic');
  const result = await inElectron(t, [{ check: { matter, check: 'bundle', files: [file] } }], { timeMs: 120000, label: 'check report with an uncovered character in Electron' });
  const [c] = result.jobs;
  assert.equal(c.ok, true, JSON.stringify(c.error));
  assert.deepEqual(
    c.lines.filter((l) => l.check === 'Characters no installed font covers').map((l) => [l.file, l.ruleId, l.status, l.detail]),
    [['private-use.pdf', null, 'warn', 'private-use.pdf holds a character no installed font covers: U+E000. The report prints it as its code point in square brackets, as [U+E000].']],
  );
  const html = fs.readFileSync(c.outputs.html, 'utf8');
  assert.ok(html.includes('Item [U+E000] synthetic'));
  assert.ok(!html.includes('\uE000'));
  const pdf = fs.readFileSync(c.outputs.pdf);
  await r.withPdf(pdf, async (doc) => {
    let text = '';
    for (let n = 1; n <= doc.numPages; n++) text += (await (await doc.getPage(n)).getTextContent()).items.map((it) => it.str).join(' ');
    assert.match(text, /\[U\+E000\]/);
    assert.ok(!text.includes('\uE000'));
    t.diagnostic(`report: ${doc.numPages} pages, ${pdf.length} bytes PDF, ${Buffer.byteLength(html)} bytes HTML, ${c.lines.length} lines, checked and printed in ${(c.ms / 1000).toFixed(1)} s, main process peak ${(c.peakRss / 1e6).toFixed(0)} MB, every Electron process ${(c.peakAll / 1e6).toFixed(0)} MB`);
  });
});
