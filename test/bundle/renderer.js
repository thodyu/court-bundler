'use strict';

// The plain-Node test renderer that CI uses in place of Electron's printToPDF. It
// draws the cover and the index from the engine's models with pdf-lib, through the
// fixture generator's drawing, so a test build and broken-state lay out alike. It
// is never reachable from the app.
//
// How it differs from the real renderer (app/main/index-renderer.js):
//   - it reads the model and never the HTML, so the HTML and its CSS are not used
//   - it draws in pdf-lib's Times Roman, WinAnsi only: a character outside it is
//     drawn as "?", and no glyph probe runs
//   - its line and page breaks are its own, so its page counts can differ from
//     Chromium's for the same rows
//   - like printToPDF, it writes its own Producer, dates, trailer ID and an XMP
//     metadata stream, which the builder must not copy
//
// growOn: the call (counted from 1) whose index render gets one extra page, so a
// test can make the second render's page count differ from the first.

const crypto = require('node:crypto');
const { PDFDocument, PDFName, PDFHexString, StandardFonts } = require('pdf-lib');
const { pdfLibRenderer } = require('../../fixtures/lib/bundle');

let charset;
async function winAnsi() {
  if (!charset) {
    const pdf = await PDFDocument.create();
    charset = new Set((await pdf.embedFont(StandardFonts.TimesRoman)).getCharacterSet());
  }
  return charset;
}

// Every string in value with each character Times Roman cannot draw as "?".
function drawable(value, set) {
  if (typeof value === 'string') return Array.from(value, (ch) => (set.has(ch.codePointAt(0)) ? ch : '?')).join('');
  if (Array.isArray(value)) return value.map((v) => drawable(v, set));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, drawable(v, set)]));
  return value;
}

// What printToPDF leaves in its own file: a Producer, the time of the render, a
// trailer ID and an XMP stream.
async function asChromiumWould(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  pdf.setProducer('Skia/PDF m144 (test renderer)');
  pdf.setCreator('Chromium (test renderer)');
  pdf.setCreationDate(new Date());
  const xmp = pdf.context.stream('<x:xmpmeta xmlns:x="adobe:ns:meta/">test renderer metadata</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' });
  pdf.catalog.set(PDFName.of('Metadata'), pdf.context.register(xmp));
  const id = crypto.randomBytes(16).toString('hex');
  pdf.context.trailerInfo.ID = pdf.context.obj([PDFHexString.of(id), PDFHexString.of(id)]);
  return pdf.save();
}

function testRenderer({ growOn = null } = {}) {
  const drawing = pdfLibRenderer({ marker: false });
  const calls = [];
  return {
    calls,
    async render(job) {
      calls.push(job);
      let bytes = await drawing.render({ kind: job.kind, model: drawable(job.model, await winAnsi()) });
      if (job.kind === 'index' && calls.length === growOn) {
        const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
        pdf.addPage([595.28, 841.89]);
        bytes = await pdf.save();
      }
      return asChromiumWould(bytes);
    },
  };
}

module.exports = { testRenderer };
