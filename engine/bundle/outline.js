'use strict';

// Bookmarks. pdf-lib has no bookmark API, so the outline is written as hand-built
// objects (spec section 2.1): /Outlines with /First, /Last and /Count, and one
// item per entry with /Title (UTF-16BE with a byte order mark), /Parent, /Prev,
// /Next and /Dest [page /Fit]. The spike proved it against pdf.js (SP3).

const { PDFName, PDFHexString } = require('pdf-lib');

// entries: [{ title, pageIndex }], pageIndex counted from 0.
function writeOutline(pdf, entries) {
  if (entries.length === 0) return;
  const ctx = pdf.context;
  const pages = pdf.getPages();
  const root = ctx.nextRef();
  const refs = entries.map(() => ctx.nextRef());
  entries.forEach((e, i) => {
    const item = ctx.obj({
      Title: PDFHexString.fromText(e.title),
      Parent: root,
      Dest: [pages[e.pageIndex].ref, 'Fit'],
    });
    if (i > 0) item.set(PDFName.of('Prev'), refs[i - 1]);
    if (i < entries.length - 1) item.set(PDFName.of('Next'), refs[i + 1]);
    ctx.assign(refs[i], item);
  });
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: entries.length }));
  pdf.catalog.set(PDFName.of('Outlines'), root);
}

module.exports = { writeOutline };
