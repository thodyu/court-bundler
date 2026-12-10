'use strict';

// The fixtures' and the spike's bundle maker, through the engine's build plan
// (engine/bundle/plan.js), so the generator and the app's builder agree on what a
// build plan and a build record are. It differs from the app's builder in two
// ways only:
//
//   - its cover and index are drawn with pdf-lib (pdfLibRenderer below), or by the
//     spike's renderIndex, in place of the app's printToPDF renderer
//   - the generator edits the plan before the file is drawn, to make broken-state
//     (spec section 5.2): stamps left out or drawn at the top left, bookmarks left
//     out or retitled, the index left out
//
// The plan editing lives here in fixtures/ and is never reachable from the app.
// pdfLibRenderer is also what the tests' plain-Node renderer draws with.

const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { frame, drawAt, marker, embedFonts, A4, MM } = require('./documents');
const { loadSource } = require('../../engine/bundle/documents');
const { planBundle, placeEntries, derive, assemble, finish } = require('../../engine/bundle/plan');
const { stampPage } = require('../../engine/bundle/stamp');
const { DISPUTED_BY } = require('../../engine/bundle/index-model');

// broken-state's misplaced stamp: the engine's stamp drawn 10 mm from the visible
// left edge in place of the right. It lives here only, never in the engine.
function stampTopLeft(page, number, font) {
  const f = frame(page);
  const size = 12;
  drawAt(page, f, String(number), 10 * MM, 8 * MM + font.heightAtSize(size, { descender: false }), font, size);
}

// Stamps every page from 1, except the pages in skip, with the pages in topLeft
// stamped at the top left. The spike's merge step stamps with it.
function stampAll(pdf, font, { skip = [], topLeft = [] } = {}) {
  pdf.getPages().forEach((page, i) => {
    const n = i + 1;
    if (!skip.includes(n)) (topLeft.includes(n) ? stampTopLeft : stampPage)(page, n, font);
  });
}

function centred(page, f, text, v, font, size) {
  drawAt(page, f, text, (f.width - font.widthOfTextAtSize(text, size)) / 2, v, font, size);
}

// model: the engine's coverModel.
function drawCover(pdf, fonts, model) {
  const page = pdf.addPage(A4);
  const f = frame(page);
  const lines = [
    [model.court, fonts.timesBold, 13, 0.2],
    [model.caseNumber, fonts.times, 12, 0.26],
    [model.title, fonts.times, 12, 0.34],
    [model.name, fonts.timesBold, 16, 0.5],
    [model.volume, fonts.timesBold, 14, 0.55],
    [`Filed by the ${model.filingParty}`, fonts.times, 12, 0.63],
    [`Dated ${model.date}`, fonts.times, 12, 0.67],
    ...model.firm.split('\n').map((l, i) => [l, fonts.times, 12, 0.75 + i * 0.02]),
  ];
  for (const [text, font, size, at] of lines) centred(page, f, text, at * f.height, font, size);
  return page;
}

// Draws the index on the form's layout, from the top of a new page, and returns
// its pages. model: the engine's indexModel.
function drawIndex(pdf, fonts, model) {
  const size = 10.5;
  const lead = 13.5;
  const left = 20 * MM;
  const right = A4[0] - 20 * MM;
  const widths = [
    [left, 58],
    [left + 64, 290],
    [left + 362, 62],
    [right - 40, 40],
  ];
  const cols = model.columns.map((head, i) => ({ x: widths[i][0], w: widths[i][1], head }));
  const wrap = (text, width, font = fonts.times) => {
    const lines = [];
    let cur = '';
    for (const word of text.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && font.widthOfTextAtSize(next, size) > width) {
        lines.push(cur);
        cur = word;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines;
  };

  const drawn = [];
  let page;
  let f;
  let v;
  const limit = 0.85 * A4[1] - 8;
  const newPage = () => {
    page = pdf.addPage(A4);
    drawn.push(page);
    f = frame(page);
    v = 0.15 * A4[1] + 24;
    if (drawn.length === 1) {
      centred(page, f, model.form.volume, v, fonts.timesBold, 12);
      v += 18;
      centred(page, f, model.form.heading, v, fonts.timesBold, 12);
      v += 24;
      if (model.scope !== undefined) {
        for (const l of wrap(`Scope of agreement: ${model.scope}`, right - left)) {
          drawAt(page, f, l, left, v, fonts.times, size);
          v += lead;
        }
        v += 8;
      }
    }
    const heads = cols.map((col) => wrap(col.head, col.w, fonts.timesBold));
    heads.forEach((lines, i) => lines.forEach((l, j) => drawAt(page, f, l, cols[i].x, v + j * lead, fonts.timesBold, size)));
    v += Math.max(...heads.map((h) => h.length)) * lead - 6;
    const [x0, y] = f.map(left, v);
    page.drawLine({ start: { x: x0, y }, end: { x: right, y }, thickness: 0.6, color: rgb(0, 0, 0) });
    v += lead + 4;
  };

  newPage();
  for (const section of model.sections) {
    if (section.heading) {
      if (v + 2 * lead > limit) newPage();
      drawAt(page, f, section.heading, cols[1].x, v, fonts.timesBold, size);
      v += lead + 4;
    }
    for (const row of section.rows) {
      const desc = wrap(row.description, cols[1].w);
      const disputed = row.disputedBy ? wrap(DISPUTED_BY + row.disputedBy, cols[1].w, fonts.timesItalic) : [];
      if (v + (desc.length + disputed.length) * lead > limit) newPage();
      drawAt(page, f, String(row.no), cols[0].x, v, fonts.times, size);
      desc.forEach((l, j) => drawAt(page, f, l, cols[1].x, v + j * lead, fonts.times, size));
      disputed.forEach((l, j) => drawAt(page, f, l, cols[1].x, v + (desc.length + j) * lead, fonts.timesItalic, size));
      drawAt(page, f, row.originalCopy, cols[2].x, v, fonts.times, size);
      const pageText = String(row.page);
      drawAt(page, f, pageText, right - fonts.times.widthOfTextAtSize(pageText, size), v, fonts.times, size);
      v += (desc.length + disputed.length) * lead + 6;
    }
  }
  return drawn;
}

// A renderer for the engine's plan that draws with pdf-lib: render({ kind, model })
// resolves with PDF bytes. marker puts the fixtures' "SYNTHETIC TEST DOCUMENT" line
// on each page it draws, as every fixture page carries it (spec section 5.1).
function pdfLibRenderer({ marker: withMarker = true } = {}) {
  return {
    async render({ kind, model }) {
      const pdf = await PDFDocument.create({ updateMetadata: false });
      const fonts = await embedFonts(pdf);
      fonts.timesBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
      fonts.timesItalic = await pdf.embedFont(StandardFonts.TimesRomanItalic);
      const pages = kind === 'cover' ? [drawCover(pdf, fonts, model)] : drawIndex(pdf, fonts, model);
      if (withMarker) for (const p of pages) marker(p, fonts);
      return pdf.save();
    },
  };
}

// The plan with its index left out: the documents start where the index would
// have, and the record gives the index's first page with a page count of 0.
function withoutIndex(plan) {
  return derive({ ...plan, entries: placeEntries(plan.entries, plan.index.firstPage), index: { pdf: null, firstPage: plan.index.firstPage, pageCount: 0 } });
}

// Builds one bundle file and its build record, as the app's builder does from the
// same plan.
//
// sources: [{ path, bytes, doc }], doc being the manifest entry and path the
// source's path in the build record. matter: a fixture manifest's matter. edits,
// which only the fixture generator sets: { omitIndex, noStamp: [page],
// stampTopLeft: [page], omitBookmarks: [entry no], titleSuffix: { [entry no]: text } }.
// renderIndex, which the spike's Electron run sets, renders the index's sections
// as PDF bytes (with printToPDF) in place of drawing them with pdf-lib.
async function buildBundle({ bundle, matter, scope, bundleDate, filingParty, cover = true, sources, outputFile, plan: edits = {}, renderIndex }) {
  const drawing = pdfLibRenderer();
  const renderer = renderIndex ? { render: (job) => (job.kind === 'index' ? renderIndex({ bundle, scope, groups: job.model.sections }) : drawing.render(job)) } : drawing;
  const documents = [];
  for (const [i, s] of sources.entries()) {
    const loaded = await loadSource(s.bytes, s.path);
    documents.push({
      id: String(i + 1),
      description: s.doc.description,
      date: s.doc.date,
      originalCopy: s.doc.originalCopy,
      ...(s.doc.party ? { party: s.doc.party } : {}),
      ...(s.doc.authenticityDisputedBy ? { authenticityDisputedBy: s.doc.authenticityDisputedBy } : {}),
      ...loaded,
      source: { path: s.path, sha256: loaded.sha256 },
    });
  }
  const shape = {
    bundle,
    settings: { cover },
    details: { court: matter.court, caseNumber: matter.caseNumber, title: matter.title, filingParty, firm: matter.firm },
    bundleDate,
    ...(bundle === 'agreed' ? { scope } : {}),
    documents,
  };

  let plan = await planBundle(shape, renderer);
  if (edits.omitIndex) plan = withoutIndex(plan);
  const skipped = [...(edits.noStamp || []), ...(edits.stampTopLeft || [])];
  const suffix = edits.titleSuffix || {};
  plan = {
    ...plan,
    stamps: plan.stamps.filter((s) => !skipped.includes(s.page)),
    bookmarks: plan.bookmarks.map((b, i) => ({ ...b, title: b.title + (suffix[plan.entries[i].no] || '') })).filter((_, i) => !(edits.omitBookmarks || []).includes(plan.entries[i].no)),
  };
  const pdf = await assemble(plan);
  if (edits.stampTopLeft && edits.stampTopLeft.length) {
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    for (const n of edits.stampTopLeft) stampTopLeft(pdf.getPage(n - 1), n, font);
  }
  const { bytes, record } = await finish(pdf, plan);
  record.output.file = outputFile;
  return { bytes, record };
}

module.exports = { buildBundle, stampAll, pdfLibRenderer };
