'use strict';

// Shared by the exhibit set tests (spec F2). Fixtures come from the repository's
// generator, each into a new temporary folder. Deponents, PCs and users are
// plainly synthetic. Expected strings come from the fixture manifests and
// expected numbers from the spec.

const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { frame } = require('../../engine/bundle/frame');
const exhibits = require('../../engine/exhibits');
const store = require('../../engine/store');
const { openPdf, closePdf, pageItems } = require('../../engine/check/pdf');
const { tempDir, generate, manifest } = require('../fixtures/helpers');

const PC_A = { pc: 'PC-A', user: 'test-user-a' };
const PC_B = { pc: 'PC-B', user: 'test-user-b' };

// 19 October 2026, 03:00:00.000 UTC, so event names are the same on every run.
const T0 = Date.UTC(2026, 9, 19, 3, 0, 0, 0);

// Generates one fixture into a new temporary folder and returns its folder.
function fixture(t, name) {
  const out = tempDir(t);
  generate(t, ['--out', out, name]);
  return path.join(out, name);
}

// A new matter folder and a cache folder of its own.
function newMatter(t) {
  const root = tempDir(t);
  const matter = path.join(root, 'Matter 1');
  fs.mkdirSync(matter);
  return { root, matter, cacheDir: path.join(root, 'cache') };
}

// The inputs of an exhibit set from an affidavit fixture's manifest. body: 'pdf'
// adds the body PDF, 'count' enters its page count only.
function inputsOf(dir, m, { body = 'pdf', bodyFile } = {}) {
  const b = m.body || m.bodies[0];
  return {
    deponent: m.deponent,
    oath: m.oath,
    date: m.date,
    body: body === 'pdf' ? { file: bodyFile || path.join(dir, b.file) } : { pageCount: b.pages },
    exhibits: m.exhibits.map((e) => ({ file: path.join(dir, e.file), nature: e.nature, reference: e.reference })),
  };
}

// Builds a set into the matter from PC-A.
function build(where, inputs, extra = {}) {
  return exhibits.buildExhibitSet({ matter: where.matter, cacheDir: where.cacheDir, affidavit: 'aff-1', name: 'Exhibits', ...PC_A, ...inputs, ...extra });
}

async function withPdf(file, fn) {
  const doc = await openPdf({ file });
  try {
    return await fn(doc);
  } finally {
    await closePdf(doc);
  }
}

const isStampLike = (it) => /^\d+$/.test(it.str) && it.top < 0.15 * it.pageHeight;

// A page's text without the whole numbers in its top 15%, whitespace collapsed.
async function textOf(doc, n) {
  const items = await pageItems(await doc.getPage(n));
  return items
    .filter((it) => !isStampLike(it))
    .map((it) => it.str)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The whole numbers in a page's top 15%.
async function topNumbers(doc, n) {
  return (await pageItems(await doc.getPage(n))).filter(isStampLike).map((it) => it.str);
}

// The text of a dividing sheet as F2 gives it, with the signature line and a
// blank date as patterns.
function dividerPattern({ mark, deponent, oath, date, sgd = false }) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const when = date ? esc(date) : '_{10,}';
  const sign = sgd ? 'SGD' : '_{10,}';
  return new RegExp(`^${esc(mark)} This is the exhibit marked ${esc(mark)} referred to in the affidavit of ${esc(deponent)} and ${oath} before me this ${when}\\. Before me, ${sign} A Commissioner for Oaths$`);
}

// A PDF of the given pages of a source PDF, in the order given.
async function pagesOf(file, numbers, out) {
  const src = await PDFDocument.load(fs.readFileSync(file), { updateMetadata: false });
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const p of await pdf.copyPages(src, numbers.map((n) => n - 1))) pdf.addPage(p);
  fs.writeFileSync(out, await pdf.save());
  return out;
}

// A 4-page body cut from aff-state-11's unnumbered body, with draw(page, n, ctx)
// run on each page n: ctx holds the frame, Times Roman and the document, so a
// test can put a header, a number, an image or a rule where it wants.
async function drawnBody(t, draw) {
  const dir = fixture(t, 'aff-state-11');
  const src = await PDFDocument.load(fs.readFileSync(path.join(dir, 'body.pdf')), { updateMetadata: false });
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  for (const p of await pdf.copyPages(src, [0, 1, 2, 3])) pdf.addPage(p);
  for (const [i, page] of pdf.getPages().entries()) await draw(page, i + 1, { f: frame(page), font, pdf });
  const out = path.join(tempDir(t), 'drawn-body.pdf');
  fs.writeFileSync(out, await pdf.save());
  return out;
}

// Every file under a folder, as relative paths with forward slashes.
function listTree(dir) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      out.push(child);
      if (e.isDirectory()) walk(child);
    }
  };
  walk('');
  return out.sort();
}

// The marks each exhibit of the deponent holds in the register.
async function registerMarks(matter, deponent) {
  const state = await store.readMatter(matter);
  const entry = state.register[store.deponentKey(deponent)];
  return entry ? Object.fromEntries(Object.entries(entry.exhibits).map(([k, v]) => [k, v.mark])) : {};
}

// 16 + 3(n - 1), and so on: the n-th of a run of pages that starts at `first`
// and steps by `step`.
const nth = (first, step) => (n) => first + step * (n - 1);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

module.exports = {
  PC_A,
  PC_B,
  T0,
  tempDir,
  fixture,
  manifest,
  newMatter,
  inputsOf,
  build,
  withPdf,
  textOf,
  topNumbers,
  dividerPattern,
  pagesOf,
  drawnBody,
  listTree,
  registerMarks,
  nth,
  range,
};
