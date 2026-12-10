'use strict';

// Builds one affidavit exhibit set (spec F2): one PDF of the body (when a body PDF
// is given), the contents table (over 10 exhibits, or by setting), and for each
// exhibit a dividing sheet and then its pages. One bookmark per exhibit, titled
// with its mark, to its dividing sheet with /Fit. Every page stamped from 1, or
// from the body's page count plus 1 when only a count is given, except body pages
// that already carry their own number at the top right.
//
// In order: every input is checked and every file read (a refusal writes
// nothing), the marks are taken and recorded, the final build is refused while a
// mark clashes, the PDF is made in memory and checked for the order of reference
// and the run of marks, and only then are the files written.

const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const { mergeDocuments, setInfo, setTrailerId, sha256 } = require('../bundle/output');
const { stampPages } = require('../bundle/stamp');
const { writeOutline } = require('../bundle/outline');
const { sourceOf } = require('../bundle/source');
const { openPdf, closePdf } = require('../check/pdf');
const { checkOrder } = require('../check/exh-order');
const { checkRun } = require('../check/exh-run');
const { version } = require('../../package.json');
const { preflight, paintedLine } = require('./inputs');
const { markExhibits } = require('./register');
const { embedFonts, drawDivider, layOutContents, drawContents } = require('./sheets');
const { checkName, writeOutputs } = require('./outputs');
const { nextMark } = require('../store');
const { cite } = require('../profiles/state-civil-efs');

const PROFILE = 'STATE-CIVIL-EFS';

// input:
//   matter, cacheDir      the matter folder, and the cache folder (defaultCacheDir() in the app)
//   affidavit             the affidavit's name in the matter, so a rebuild keeps its marks
//   deponent, initials    the name as entered, and an override of its initials
//   oath, date            "sworn" or "affirmed", and the date of swearing (YYYY-MM-DD) or none
//   body                  { file } or { pageCount }
//   exhibits              [{ file, nature, reference }], in the order the affidavit refers to them
//   settings              { contents, sgd }: add a contents table for 10 or fewer, print "SGD"
//   name, outputDir       the output's name, and its folder (<matter>/court-bundler-output/)
//   pc, user, now         who writes the mark events, as the store takes them
//
// Resolves with { files, pageCount, marks, contents, next, checks, warnings,
// record }, the pages in marks and contents as stamped, and next the deponent's
// next mark in the register once this set's marks are recorded. checks holds the
// lines the build makes (ST-EXH-PAGE for a body corner it cannot see, ST-EXH-ORDER
// and ST-EXH-RUN), each with its rule's paragraph, quote and note from the
// profile, and warnings those that are a warn or a fail. Rejects with a Refusal.
async function buildExhibitSet(input) {
  const scratch = await PDFDocument.create({ updateMetadata: false });
  const got = await preflight(input, await embedFonts(scratch));
  const name = checkName(input.name === undefined ? `Exhibits of ${got.deponent}` : input.name);
  return assemble(input, name, got);
}

async function assemble(input, name, got) {
  const { deponent, initials, settings, date, body, exhibits } = got;
  const identity = { pc: input.pc, user: input.user, now: input.now };
  const { marks, state } = await markExhibits({ matter: input.matter, cacheDir: input.cacheDir, affidavit: input.affidavit, deponent, initials, count: exhibits.length, identity });

  const pdf = await PDFDocument.create({ updateMetadata: false });
  const fonts = await embedFonts(pdf);
  if (body.file) await mergeDocuments(pdf, [body.pdf]);
  const offset = body.file ? 0 : body.pageCount;

  // Where every page goes, before any is drawn, since the contents table shows
  // the pages of the dividing sheets.
  const rows = exhibits.map((e) => ({ reference: e.reference, nature: e.nature }));
  const laid = settings.contents || exhibits.length > 10 ? layOutContents(fonts, rows) : null;
  const contents = laid ? { firstPage: pdf.getPageCount() + 1, pageCount: laid.pages.length } : null;
  let page = pdf.getPageCount() + (laid ? laid.pages.length : 0) + 1;
  const placed = exhibits.map((e, i) => {
    const at = { exhibit: marks[i].exhibit, mark: marks[i].mark, dividerPage: page, firstPage: page + 1, lastPage: page + e.pageCount };
    page = at.lastPage + 1;
    return at;
  });

  if (laid) drawContents(pdf, fonts, laid, placed.map((p) => p.dividerPage + offset));
  for (const [i, e] of exhibits.entries()) {
    drawDivider(pdf, fonts, { mark: placed[i].mark, deponent, oath: input.oath, date, sgd: settings.sgd });
    await mergeDocuments(pdf, [e.pdf]);
  }
  stampPages(pdf, fonts.regular, { first: offset + 1, skip: body.own });
  writeOutline(
    pdf,
    placed.map((p) => ({ title: p.mark, pageIndex: p.dividerPage - 1 })),
  );

  // The build record's inputs, every page the page in the file as written.
  const inputs = {
    appVersion: version,
    profile: PROFILE,
    kind: 'exhibit set',
    affidavit: input.affidavit,
    deponent,
    initials,
    oath: input.oath,
    date,
    settings,
    body: { source: body.file ? sourceOf(input.matter, body.file, body.sha256) : null, pageCount: body.pageCount, ownNumbers: body.own },
    stamps: { first: offset + 1 },
    contents,
    exhibits: exhibits.map((e, i) => ({ ...placed[i], nature: e.nature, reference: e.reference, source: sourceOf(input.matter, e.file, e.sha256), pageCount: e.pageCount })),
  };
  const title = `Exhibits to the affidavit of ${deponent}`;
  setInfo(pdf, { title, date });
  // The ID takes each source by its content, so the same files in another folder
  // give the same bytes.
  const byContent = (source) => source && { sha256: source.sha256 };
  setTrailerId(pdf, {
    ...inputs,
    body: { ...inputs.body, source: byContent(inputs.body.source) },
    exhibits: inputs.exhibits.map((e) => ({ ...e, source: byContent(e.source) })),
  });
  const bytes = Buffer.from(await pdf.save());
  const record = { ...inputs, output: { file: null, sha256: sha256(bytes) } };

  // The checks the build can make before the files are written: the body's
  // corners, the order of reference and the run of marks.
  const checks = body.painted.length ? [paintedLine(body.painted)] : [];
  const built = await openPdf({ data: bytes });
  try {
    checks.push(...(await checkOrder(built, record)));
  } finally {
    await closePdf(built);
  }
  checks.push(...checkRun(state, record));
  const cited = checks.map(cite);

  const asStamped = (p) => ({ ...p, dividerPage: p.dividerPage + offset, firstPage: p.firstPage + offset, lastPage: p.lastPage + offset });
  const shown = placed.map(asStamped);
  const outputDir = input.outputDir || path.join(input.matter, 'court-bundler-output');
  const written = await writeOutputs(outputDir, name, { bytes, record, marks: shown, title });
  return {
    files: written.files,
    pageCount: pdf.getPageCount(),
    marks: shown,
    contents: contents && { firstPage: contents.firstPage + offset, pageCount: contents.pageCount },
    next: nextMark(state, deponent, initials),
    checks: cited,
    warnings: cited.filter((l) => l.status === 'warn' || l.status === 'fail'),
    record: written.record,
  };
}

module.exports = { buildExhibitSet, PROFILE };
