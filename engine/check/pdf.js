'use strict';

// Reads PDFs with pdf.js in plain Node, for the checks of F3, the exhibit set's
// body checks, the fixture tests and the spike. This is the only place pdf.js
// opens a document, always with isEvalSupported: false (spec section 4.2, T5.6
// (j)), and with no canvas.

const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

let loading;

// pdf.js warns when its optional canvas package is missing. It needs no canvas to
// read text, outlines and page counts, so those import-time lines are held back.
function pdfjs() {
  if (!loading) {
    loading = (async () => {
      const warn = console.warn;
      console.warn = (...args) => {
        if (!/^Warning: Cannot (load "@napi-rs\/canvas"|polyfill)/.test(String(args[0]))) warn(...args);
      };
      try {
        return await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
      } finally {
        console.warn = warn;
      }
    })();
  }
  return loading;
}

// Files larger than this are read through pdf.js's own file reader, in ranges,
// rather than held in memory whole.
const STREAM_ABOVE = 64 * 1024 * 1024;

async function openPdf({ file, data, password }) {
  const lib = await pdfjs();
  const params = { isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0, password };
  if (data) params.data = new Uint8Array(data);
  else if (fs.statSync(file).size > STREAM_ABOVE) Object.assign(params, { url: file, disableAutoFetch: true, disableStream: true });
  else params.data = new Uint8Array(fs.readFileSync(file));
  return lib.getDocument(params).promise;
}

function closePdf(doc) {
  return doc.loadingTask.destroy();
}

// The text items of a page in the reader's view: left and top (the baseline,
// down from the visible top) in points, the item's width and height, the
// visible page size, and whether the text reads upright.
async function pageItems(page) {
  const lib = await pdfjs();
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  return content.items
    .filter((it) => typeof it.str === 'string' && it.str.trim() !== '')
    .map((it) => {
      const m = lib.Util.transform(viewport.transform, it.transform);
      return {
        str: it.str,
        left: m[4],
        top: m[5],
        width: it.width,
        height: it.height,
        pageWidth: viewport.width,
        pageHeight: viewport.height,
        upright: m[0] > 0 && Math.abs(m[1]) < 1e-6,
      };
    });
}

async function pageText(page) {
  const content = await page.getTextContent();
  return content.items.map((it) => it.str || '').join(' ');
}

// The outline's top-level entries as { title, page }, page counted from 1.
async function outlineEntries(doc) {
  const outline = (await doc.getOutline()) || [];
  const out = [];
  for (const item of outline) {
    const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
    out.push({ title: item.title, page: dest ? (await doc.getPageIndex(dest[0])) + 1 : null });
  }
  return out;
}

module.exports = { pdfjs, openPdf, closePdf, pageItems, pageText, outlineEntries };
