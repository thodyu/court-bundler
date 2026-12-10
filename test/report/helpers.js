'use strict';

// Shared by the check report tests (spec F3). Fixtures come from the repository's
// generator, each into a new temporary folder, and bundles are built with the
// plain-Node test renderer. Parties are plainly synthetic.

const fs = require('node:fs');
const path = require('node:path');
const h = require('../bundle/helpers');
const report = require('../../engine/report');
const { reportRenderer } = require('./renderer');

// Builds a bundle fixture into the matter and returns the PDF's path.
async function built(t, matter, name, extra = {}) {
  const dir = h.fixture(t, name);
  return (await h.build(matter, { ...h.inputsOf(dir, h.manifest(name)), ...extra })).files.pdf;
}

// [file, rule ID, status] of each line, in order.
const shape = (lines) => lines.map((l) => [l.file, l.ruleId, l.status]);
// [file, rule ID, detail] of each line of a status.
const withStatus = (lines, status) => lines.filter((l) => l.status === status).map((l) => [l.file, l.ruleId, l.detail]);

const check = (input) => report.checkSubmission(input);
const run = (input, { renderer = reportRenderer() } = {}) => report.runCheck(input, { renderer });

// Copies a file, and its build record when it has one and `record` is true, to
// another name in dir.
function copyAs(file, dir, name, { record = true } = {}) {
  const to = path.join(dir, name);
  fs.copyFileSync(file, to);
  if (record && fs.existsSync(`${file}.build.json`)) fs.copyFileSync(`${file}.build.json`, `${to}.build.json`);
  return to;
}

// A one-page PDF written to dir whose only bookmark is titled `title`.
async function bookmarked(dir, name, title) {
  const { PDFDocument, PDFName, PDFHexString } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const page = pdf.addPage([595.28, 841.89]);
  page.drawText('SYNTHETIC TEST DOCUMENT', { x: 72, y: 400, size: 12 });
  const ctx = pdf.context;
  const outline = ctx.obj({ Type: 'Outlines', Count: 1 });
  const outlineRef = ctx.register(outline);
  const itemRef = ctx.register(ctx.obj({ Title: PDFHexString.fromText(title), Parent: outlineRef, Dest: [page.ref, PDFName.of('Fit')] }));
  outline.set(PDFName.of('First'), itemRef);
  outline.set(PDFName.of('Last'), itemRef);
  pdf.catalog.set(PDFName.of('Outlines'), outlineRef);
  const file = path.join(dir, name);
  fs.writeFileSync(file, await pdf.save());
  return file;
}

module.exports = { ...h, h, report, built, shape, withStatus, check, run, copyAs, reportRenderer, bookmarked };
