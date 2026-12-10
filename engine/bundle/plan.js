'use strict';

// The build plan of one bundle file (spec F1) and the two steps that turn it into
// bytes. A bundle file is one volume, in this order: the cover (page 1, unless the
// setting turns it off), the index on Form 21 or 22, then the documents in index
// order.
//
//   planBundle  renders the cover and the index and fixes where every document
//               starts. The index is rendered once to count its pages, then again
//               with its "Page" values in, and a second render of another length
//               stops the build. The plan is data: the rendered pages, the entries
//               with their start pages, a stamp for every page and a bookmark for
//               every index row.
//   assemble    draws the file the plan describes: the pages copied in, then the
//               stamps and the outline.
//   finish      sets the Info dictionary and the trailer ID, saves, and gives the
//               build record.
//
// buildBundle runs the three in turn. The fixture generator edits a plan between
// them to make broken-state (spec section 5.2), and that editing lives in
// fixtures/ only, never reachable from the app.
//
// The renderer is passed in, so the engine needs no Electron: render({ kind, html,
// model }) resolves with PDF bytes, kind being "cover" or "index". The app's is
// app/main/index-renderer.js. Only the page objects of what it returns are copied,
// never its Info dictionary, trailer ID or XMP metadata stream.

const { PDFDocument, StandardFonts } = require('pdf-lib');
const { Refusal } = require('../exhibits/refusal');
const { version } = require('../../package.json');
const { A4 } = require('./frame');
const { mergeDocuments, setInfo, setTrailerId, sha256 } = require('./output');
const { stampPage } = require('./stamp');
const { writeOutline } = require('./outline');
const { indexOrder } = require('./order');
const { FORMS, indexModel, coverModel } = require('./index-model');
const { indexHtml, coverHtml } = require('./html');

const PROFILE = 'STATE-CIVIL-EFS';

const pageWords = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`;

async function render(renderer, kind, model) {
  const html = kind === 'cover' ? coverHtml(model) : indexHtml(model);
  const pdf = await PDFDocument.load(await renderer.render({ kind, html, model }), { updateMetadata: false });
  return { pdf, pageCount: pdf.getPageCount() };
}

// Sets each entry's start page, the first at `first` and each next one after the
// last page of the one before.
function placeEntries(entries, first) {
  let start = first;
  for (const e of entries) {
    e.startPage = start;
    start += e.pageCount;
  }
  return entries;
}

// The stamps and bookmarks of a plan: every page numbered from 1, and one bookmark
// per index row, its title the description as entered, at the row's first page.
function derive(plan) {
  const total = (plan.cover ? 1 : 0) + plan.index.pageCount + plan.entries.reduce((n, e) => n + e.pageCount, 0);
  return {
    ...plan,
    stamps: Array.from({ length: total }, (_, i) => ({ page: i + 1, number: i + 1 })),
    bookmarks: plan.entries.map((e) => ({ title: e.description, page: e.startPage })),
  };
}

// shape: the checked inputs (documents.js), each document loaded, as { ...fields,
// source: { path, sha256 }, kind, pageCount, pdf | image }.
async function planBundle(shape, renderer) {
  const entries = indexOrder(shape);
  let cover = null;
  if (shape.settings.cover) {
    cover = await render(renderer, 'cover', coverModel(shape));
    if (cover.pageCount !== 1) throw new Refusal('render', `The cover took ${pageWords(cover.pageCount)}, not 1. Court Bundler stopped the build.`);
  }
  const firstPage = cover ? 2 : 1;
  const counted = await render(renderer, 'index', indexModel(shape, entries, entries.map(() => 0)));
  placeEntries(entries, firstPage + counted.pageCount);
  const index = await render(
    renderer,
    'index',
    indexModel(
      shape,
      entries,
      entries.map((e) => e.startPage),
    ),
  );
  if (index.pageCount !== counted.pageCount) {
    throw new Refusal('render', `The index took ${pageWords(counted.pageCount)} on its first render and ${pageWords(index.pageCount)} on its second, so its page numbers would be wrong. Court Bundler stopped the build.`);
  }
  return derive({ shape, entries, cover: cover && cover.pdf, index: { pdf: index.pdf, firstPage, pageCount: index.pageCount } });
}

// An image as one page: A4, landscape when the image is wider than tall, the
// image fitted to the page and centred. Design choice.
async function addImagePage(pdf, image) {
  const embedded = image.kind === 'png' ? await pdf.embedPng(image.bytes) : await pdf.embedJpg(image.bytes);
  const [w, h] = image.width > image.height ? [A4[1], A4[0]] : A4;
  const scale = Math.min(w / image.width, h / image.height);
  const [dw, dh] = [image.width * scale, image.height * scale];
  pdf.addPage([w, h]).drawImage(embedded, { x: (w - dw) / 2, y: (h - dh) / 2, width: dw, height: dh });
}

async function assemble(plan) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  await mergeDocuments(pdf, [plan.cover, plan.index.pdf].filter(Boolean));
  for (const e of plan.entries) {
    if (pdf.getPageCount() + 1 !== e.startPage) throw new Error(`entry ${e.no} would start on page ${pdf.getPageCount() + 1}, not ${e.startPage}`);
    if (e.pdf) await mergeDocuments(pdf, [e.pdf]);
    else await addImagePage(pdf, e.image);
  }
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  for (const s of plan.stamps) stampPage(pdf.getPage(s.page - 1), s.number, font);
  writeOutline(
    pdf,
    plan.bookmarks.map((b) => ({ title: b.title, pageIndex: b.page - 1 })),
  );
  return pdf;
}

// The build record's inputs (spec section 1.2). Every page in it is the page in
// the file as written.
function recordOf(plan) {
  const { shape } = plan;
  return {
    appVersion: version,
    profile: PROFILE,
    kind: 'bundle',
    bundle: shape.bundle,
    settings: shape.settings,
    details: shape.details,
    bundleDate: shape.bundleDate,
    ...(shape.bundle === 'agreed' ? { scope: shape.scope } : {}),
    index: { firstPage: plan.index.firstPage, pageCount: plan.index.pageCount },
    entries: plan.entries.map((e) => ({
      no: e.no,
      description: e.description,
      date: e.date,
      originalCopy: e.originalCopy,
      ...(e.party ? { party: e.party } : {}),
      ...(e.authenticityDisputedBy ? { authenticityDisputedBy: e.authenticityDisputedBy } : {}),
      source: e.source,
      pageCount: e.pageCount,
      startPage: e.startPage,
    })),
  };
}

// Sets Info and the trailer ID, saves, and resolves with { bytes, record }. The ID
// takes each source by its content, so the same files in another folder give the
// same bytes.
async function finish(pdf, plan) {
  const inputs = recordOf(plan);
  setInfo(pdf, { title: FORMS[plan.shape.bundle].name, date: plan.shape.bundleDate });
  setTrailerId(pdf, { ...inputs, entries: inputs.entries.map((e) => ({ ...e, source: { sha256: e.source.sha256 } })) });
  const bytes = Buffer.from(await pdf.save());
  return { bytes, record: { ...inputs, output: { file: null, sha256: sha256(bytes) } } };
}

module.exports = { PROFILE, planBundle, placeEntries, derive, assemble, finish };
