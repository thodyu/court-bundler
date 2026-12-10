'use strict';

// Runs the body check on one file in a worker thread, for paint.test.js, so that
// a check that never ends can be stopped from the test's own thread. Posts the
// pages painted, or the refusal's code, pages and cause.

const fs = require('node:fs');
const { parentPort, workerData } = require('node:worker_threads');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { checkBody } = require('../../engine/exhibits/inputs');
const { openPdf, closePdf } = require('../../engine/check/pdf');

(async () => {
  const bytes = fs.readFileSync(workerData.file);
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.TimesRoman);
  const doc = await openPdf({ data: bytes });
  const lib = await PDFDocument.load(bytes, { updateMetadata: false });
  try {
    parentPort.postMessage({ painted: (await checkBody(doc, font, workerData.file, lib)).painted });
  } catch (e) {
    parentPort.postMessage({ code: e.code, pages: e.pages, cause: e.cause, message: e.message });
  } finally {
    await closePdf(doc);
  }
})();
