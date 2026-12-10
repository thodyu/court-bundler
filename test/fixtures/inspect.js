'use strict';

// Reads the structure of a fixture PDF with pdf-lib: each page's boxes, rotation,
// image XObjects and decoded content stream. The fixture shapes test uses it.

const fs = require('node:fs');
const { PDFDocument, PDFName, PDFArray, PDFDict, PDFRawStream, PDFNumber, decodePDFRawStream } = require('pdf-lib');

const box = (arr) => arr.asArray().map((n) => n.asNumber());

function decode(stream) {
  return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
}

function contentOf(page) {
  const contents = page.node.Contents();
  if (!contents) return '';
  if (contents instanceof PDFArray) {
    return contents
      .asArray()
      .map((ref) => decode(page.doc.context.lookup(ref)))
      .join('\n');
  }
  return decode(contents);
}

function imagesOf(page) {
  const resources = page.node.Resources();
  const xobjects = resources && resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xobjects) return [];
  const images = [];
  for (const [, ref] of xobjects.entries()) {
    const stream = page.doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) continue;
    if (stream.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    const num = (key) => stream.dict.lookup(PDFName.of(key), PDFNumber).asNumber();
    images.push({ width: num('Width'), height: num('Height') });
  }
  return images;
}

async function inspect(file) {
  const doc = await PDFDocument.load(fs.readFileSync(file), { updateMetadata: false });
  return doc.getPages().map((page) => {
    const crop = page.node.CropBox();
    return {
      mediaBox: box(page.node.MediaBox()),
      cropBox: crop ? box(crop) : null,
      rotate: page.getRotation().angle,
      images: imagesOf(page),
      content: contentOf(page),
    };
  });
}

// An image-only page: one image, drawn over the whole page, and text only in
// render mode 3 (invisible), as a scan with a text layer.
function isImageOnly(info) {
  if (info.images.length !== 1) return false;
  const [, , w, h] = info.mediaBox;
  const draws = new RegExp(`(^|\\s)${fmt(w)} 0 0 ${fmt(h)} 0 0 cm\\s+/\\S+ Do`);
  if (!draws.test(info.content)) return false;
  const modes = [...info.content.matchAll(/(\d+) Tr\b/g)].map((m) => m[1]);
  return modes.length > 0 && modes.every((m) => m === '3') && /Tj/.test(info.content);
}

// pdf-lib writes numbers as JavaScript prints them.
const fmt = (n) => String(n).replace('.', '\\.');

module.exports = { inspect, isImageOnly };
