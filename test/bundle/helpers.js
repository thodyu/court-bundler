'use strict';

// Shared by the bundle builder tests (spec F1). Fixtures come from the repository's
// generator, each into a new temporary folder. Parties are plainly synthetic.
// Expected strings come from the fixture manifests and expected numbers from the
// spec.

const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const bundle = require('../../engine/bundle');
const { openPdf, closePdf, pageItems } = require('../../engine/check/pdf');
const { tempDir, generate, manifest, skipFor } = require('../fixtures/helpers');
const { find } = require('../../fixtures/lib/registry');
const { testRenderer } = require('./renderer');

// Generates one fixture into a new temporary folder and returns its folder.
function fixture(t, name) {
  const out = tempDir(t);
  generate(t, ['--out', out, name]);
  return path.join(out, name);
}

// Why a fixture cannot be made here (no Poppler, or too large), or false.
const fixtureSkip = (name) => skipFor(find(name));

// A new matter folder.
function newMatter(t) {
  const matter = path.join(tempDir(t), 'Matter 1');
  fs.mkdirSync(matter);
  return matter;
}

// The cover's details and the bundle date the tests use.
function detailsOf(m) {
  return { court: m.matter.court, caseNumber: m.matter.caseNumber, title: m.matter.title, filingParty: 'Claimant', firm: m.matter.firm };
}

// The inputs of a bundle from a bundle fixture's manifest, its documents in the
// manifest's order.
function inputsOf(dir, m, { documents = m.documents } = {}) {
  return {
    bundle: m.bundle,
    ...(m.bundle === 'agreed' ? { scope: m.scope } : {}),
    details: detailsOf(m),
    bundleDate: '2026-09-01',
    documents: documents.map((d) => ({
      file: path.join(dir, d.file),
      description: d.description,
      date: d.date,
      originalCopy: d.originalCopy,
      ...(d.party ? { party: d.party } : {}),
      ...(d.authenticityDisputedBy ? { authenticityDisputedBy: d.authenticityDisputedBy } : {}),
    })),
  };
}

// Builds a bundle into the matter with the test renderer, or the one given.
function build(matter, inputs, { renderer = testRenderer(), ...extra } = {}) {
  return bundle.buildBundle({ matter, ...inputs, ...extra }, { renderer });
}

async function withPdf(file, fn) {
  const doc = await openPdf(Buffer.isBuffer(file) ? { data: file } : { file });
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

// The text of page n of a source PDF file.
async function sourceText(file, n) {
  return withPdf(file, (doc) => textOf(doc, n));
}

// Every file under a folder, as relative paths with forward slashes.
function listTree(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(child);
      else out.push(child);
    }
  };
  walk('');
  return out.sort();
}

// n one-page synthetic PDFs written to dir, each with its own text.
async function onePagers(dir, n, prefix = 'Synthetic page') {
  const files = [];
  for (let i = 1; i <= n; i++) {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    pdf.addPage([595.28, 841.89]).drawText(`SYNTHETIC TEST DOCUMENT ${prefix} ${i}`, { x: 72, y: 400, size: 12 });
    const file = path.join(dir, `p-${String(i).padStart(3, '0')}.pdf`);
    fs.writeFileSync(file, await pdf.save());
    files.push(file);
  }
  return files;
}

// Bundle inputs over the files given, one document each, a day apart from 1 June
// 2026, odd ones Copy and even ones Original.
function plainInputs(files, extra = {}) {
  return {
    bundle: 'agreed',
    scope: 'Agreed as to authenticity only (synthetic)',
    details: { caseNumber: 'DC/OC 0000/2026 (synthetic)', title: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd', filingParty: 'Claimant', firm: 'Example Firm (synthetic)' },
    bundleDate: '2026-09-01',
    documents: files.map((file, i) => ({
      file,
      description: `Synthetic document ${i + 1}`,
      date: new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10),
      originalCopy: i % 2 ? 'Original' : 'Copy',
    })),
    ...extra,
  };
}

module.exports = { fixture, fixtureSkip, newMatter, detailsOf, inputsOf, build, withPdf, textOf, sourceText, listTree, onePagers, plainInputs, tempDir, manifest, bundle };
