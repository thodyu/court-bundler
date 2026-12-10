'use strict';

// What makes a rebuild byte-identical (spec section 2.1): pages copied without
// their source's Info dictionary, an Info dictionary the builder sets itself, and
// a trailer /ID taken from the build record's inputs written as canonical JSON.

const crypto = require('node:crypto');
const { PDFDocument, PDFHexString, PDFName, PDFString } = require('pdf-lib');
const { version } = require('../../package.json');

const PRODUCER = `Court Bundler ${version}`;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Canonical JSON: keys sorted at every level, no spaces.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

// Copies every page of each source into pdf, in order. Returns the index in pdf of
// each source's first page. sources: PDF bytes, or documents pdf-lib has loaded.
async function mergeDocuments(pdf, sources) {
  const starts = [];
  for (const source of sources) {
    const src = source instanceof PDFDocument ? source : await PDFDocument.load(source, { updateMetadata: false });
    const pages = await pdf.copyPages(src, src.getPageIndices());
    starts.push(pdf.getPageCount());
    for (const page of pages) pdf.addPage(page);
  }
  return starts;
}

// Sets Title and Producer, and CreationDate and ModDate to 00:00 Singapore time on
// `date` (YYYY-MM-DD) when one is given. No Creator and no Author. The dates are
// written with Singapore's offset, so the dictionary reads the bundle date itself:
// pdf-lib's own setter writes UTC, which is 16:00 the day before.
function setInfo(pdf, { title, date }) {
  pdf.setTitle(title);
  pdf.setProducer(PRODUCER);
  if (date) {
    const midnight = PDFString.of(`D:${date.replace(/-/g, '')}000000+08'00'`);
    const info = pdf.getInfoDict();
    info.set(PDFName.of('CreationDate'), midnight);
    info.set(PDFName.of('ModDate'), midnight);
  }
}

// Both /ID entries are the first 16 bytes of the SHA-256 of the inputs.
function setTrailerId(pdf, inputs) {
  const id = crypto.createHash('sha256').update(canonical(inputs)).digest().subarray(0, 16).toString('hex');
  pdf.context.trailerInfo.ID = pdf.context.obj([PDFHexString.of(id), PDFHexString.of(id)]);
}

module.exports = { PRODUCER, sha256, canonical, mergeDocuments, setInfo, setTrailerId };
