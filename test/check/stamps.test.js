'use strict';

// The stamp check of F3 (ST-PAGE, ST-EXH-PAGE): a whole number in the top 15% of
// the visible page, equal to the page number, in the right 30%. One line per
// failing page, "missing", "wrong place" or "wrong number". The pages are made
// here from a fixture page, with the shared stamp and the frame of the page as
// the reader sees it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const check = require('../../engine/check');
const { openPdf, closePdf } = require('../../engine/check/pdf');
const { stampPage } = require('../../engine/bundle/stamp');
const { frame, drawAt, MM } = require('../../engine/bundle/frame');
const { tempDir, generate } = require('../fixtures/helpers');

async function pages(t, draw) {
  const out = tempDir(t);
  generate(t, ['--out', out, 'rotation']);
  const dir = path.join(out, 'rotation');
  const src = await PDFDocument.load(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.pdf')))), { updateMetadata: false });
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  for (const p of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(p);
  draw(pdf, font);
  return openPdf({ data: await pdf.save() });
}

test('the stamp check passes stamps drawn by the shared stamp on portrait, landscape, rotated and cropped pages', async (t) => {
  const doc = await pages(t, (pdf, font) => pdf.getPages().forEach((p, i) => stampPage(p, i + 7, font)));
  try {
    assert.deepEqual(await check.checkStamps(doc, { ruleId: 'ST-PAGE', first: 7 }), [
      { ruleId: 'ST-PAGE', status: 'pass', detail: `Every page from 7 to ${6 + doc.numPages} is numbered at the top right.` },
    ]);
  } finally {
    await closePdf(doc);
  }
});

test('the stamp check gives one line per failing page: missing, wrong place with where it was found, and wrong number', async (t) => {
  const doc = await pages(t, (pdf, font) => {
    const [a, , c, d] = pdf.getPages();
    stampPage(a, 1, font);
    // Page 2 has no stamp. Page 3 has its number at the top left, page 4 the
    // number 9 at the top right.
    const f = frame(c);
    drawAt(c, f, '3', 10 * MM, 8 * MM + font.heightAtSize(12, { descender: false }), font, 12);
    stampPage(d, 9, font);
  });
  try {
    assert.deepEqual(await check.checkStamps(doc, { ruleId: 'ST-EXH-PAGE', first: 1 }), [
      { ruleId: 'ST-EXH-PAGE', status: 'fail', page: 2, detail: 'Page 2: missing.' },
      { ruleId: 'ST-EXH-PAGE', status: 'fail', page: 3, detail: 'Page 3: wrong place, found at the top left.' },
      { ruleId: 'ST-EXH-PAGE', status: 'fail', page: 4, detail: 'Page 4: wrong number, found 9.' },
    ]);
  } finally {
    await closePdf(doc);
  }
});

test('engine/bundle, engine/check and engine/exhibits have no Electron import and no network module', () => {
  const root = path.join(__dirname, '..', '..', 'engine');
  for (const sub of ['bundle', 'check', 'exhibits']) {
    for (const name of fs.readdirSync(path.join(root, sub))) {
      const text = fs.readFileSync(path.join(root, sub, name), 'utf8');
      assert.doesNotMatch(text, /require\(['"]electron['"]\)|from ['"]electron['"]/, `${sub}/${name}`);
      assert.doesNotMatch(text, /https?:|fetch\(|require\(['"](node:)?(http|https|net|tls|dgram|dns)['"]\)/, `${sub}/${name}`);
    }
  }
});

test('T5.6 (j): pdf.js opens a document in one place in the repository, with isEvalSupported: false', () => {
  const root = path.join(__dirname, '..', '..');
  // The name is looked for whole, so a renamed or destructured getDocument is found
  // as well as a call. A folder is skipped by name before it is read as a folder, since
  // a junction (a copy's link to node_modules) is not a directory to readdir.
  // node_modules and .git are skipped at any depth, out and docs at the root only.
  const skipped = (rel, name) => ['node_modules', '.git'].includes(name) || (rel === '' && ['out', 'docs'].includes(name));
  // The lines of t5-static.test.js that name getDocument in the other T5.6 (j) test, each
  // matched whole. Any other line of that file is read.
  const PATTERN_LINES = [
    "test('T5.6 (j): every pdf.js getDocument call in engine/ passes isEvalSupported: false', () => {",
    "const calls = shipped().filter(([file]) => file.startsWith('engine/')).flatMap(([file, text]) => [...text.matchAll(/getDocument\\(\\s*([A-Za-z_$][\\w$]*)\\s*\\)/g)].map((m) => [file, text, m[1]]));",
    "const all = shipped().flatMap(([file, text]) => [...text.matchAll(/getDocument\\(/g)].map(() => file));",
    "assert.ok(calls.length > 0, 'no getDocument call found');",
    "assert.equal(calls.length, all.filter((f) => f.startsWith('engine/')).length, 'a getDocument call not given a named options object');",
  ];
  // The files that name getDocument for another reason, each with only the part that
  // does so taken out before the search. engine/ and app/ have none.
  const OTHER = {
    // The DevTools protocol's DOM.getDocument command, not pdf.js.
    'test/app/electron-main.js': (text) => text.replaceAll('DOM.getDocument', ''),
    // The same command, where the screen run reads the fonts a name is drawn with (build issue 201).
    'test/app/screens-main.js': (text) => text.replaceAll('DOM.getDocument', ''),
    // The other T5.6 (j) test, which names the call in its patterns and messages.
    'test/app/t5-static.test.js': (text) => text.split('\n').filter((line) => !PATTERN_LINES.includes(line.trim())).join('\n'),
    // This file names the call in its patterns.
    'test/check/stamps.test.js': () => '',
  };
  // The one app file that opens a document, and the one test that reaches pdf.js's
  // getDocument itself, for its data rule (checked below).
  const OPENS = ['engine/check/pdf.js', 'test/check/pdf-js.test.js'];
  // The one line of pdf-js.test.js that names it: a helper that sets isEvalSupported
  // false itself, after any options the test gives.
  const HELPER = 'const openRaw = (lib, options) => lib.getDocument({ ...options, isEvalSupported: false });';
  const found = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (skipped(rel, e.name)) continue;
      if (e.isDirectory()) walk(child);
      else if (/\.(c|m)?js$/.test(e.name) || !e.name.includes('.')) {
        const text = fs.readFileSync(path.join(root, child), 'utf8');
        const rest = OTHER[child] ? OTHER[child](text) : text;
        if (/\bgetDocument\b/.test(rest)) found.push(child);
      }
    }
  };
  walk('');
  assert.deepEqual(found, OPENS);
  const text = fs.readFileSync(path.join(root, 'engine', 'check', 'pdf.js'), 'utf8');
  assert.equal(text.match(/\bgetDocument\b/g).length, 1);
  assert.match(text, /const params = \{ isEvalSupported: false,/);
  assert.match(text, /getDocument\(params\)/);
  assert.doesNotMatch(text, /isEvalSupported\s*=|params\.isEvalSupported|isEvalSupported: true/);
  const naming = fs.readFileSync(path.join(root, 'test', 'check', 'pdf-js.test.js'), 'utf8').split('\n').filter((line) => /\bgetDocument\b/.test(line));
  assert.deepEqual(naming.map((line) => line.trim()), [HELPER]);
});
