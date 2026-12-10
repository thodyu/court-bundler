'use strict';

// Makes one synthetic source document (a letter, invoice, email, minutes, an
// affidavit body or a scan) as PDF bytes, from its manifest entry and the seed.
//
// Every page carries the marker in its text, at the top centre. Content stays out
// of the top and bottom 15% of the page as the reader sees it, so the only whole
// numbers there are the ones a fixture puts there on purpose (a body's own page
// numbers) and the stamps a bundle adds. Page specs in the manifest make a page
// landscape, rotated, cropped, a photo or an image-only scan.

const {
  PDFDocument,
  StandardFonts,
  degrees,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  drawObject,
  beginText,
  endText,
  setFontAndSize,
  setTextRenderingMode,
  setTextMatrix,
  showText,
  TextRenderingMode,
} = require('pdf-lib');
const { Rng } = require('./rng');
const { rasterise } = require('./scan');
const c = require('./content');
// The page as the reader sees it, shared with the engine's stamp.
const { frame, drawAt, A4, MM } = require('../../engine/bundle/frame');

// Pixel sizes of a full A4 scan, kept at or under the stated DPI on both axes, so
// a 300 DPI scan never reads as just above 300.
const SCAN_PIXELS = { 300: [2480, 3507], 400: [3307, 4677] };

// Lays text down a page from below the top band to above the bottom band.
class Writer {
  constructor(page, fonts) {
    this.page = page;
    this.fonts = fonts;
    this.f = frame(page);
    this.left = 25 * MM;
    this.width = this.f.width - 50 * MM;
    this.v = 0.15 * this.f.height + 24;
    this.limit = 0.85 * this.f.height - 8;
  }

  fits(lines, size = 10.5) {
    return this.v + lines * size * 1.35 <= this.limit;
  }

  line(text, { font = this.fonts.regular, size = 10.5, indent = 0, align = 'left' } = {}) {
    if (!this.fits(1, size)) return false;
    let u = this.left + indent;
    if (align === 'center') u = (this.f.width - font.widthOfTextAtSize(text, size)) / 2;
    if (align === 'right') u = this.left + this.width - font.widthOfTextAtSize(text, size);
    drawAt(this.page, this.f, text, u, this.v + size, font, size);
    this.v += size * 1.35;
    return true;
  }

  wrap(text, { font = this.fonts.regular, size = 10.5, indent = 0 } = {}) {
    const lines = [];
    let current = '';
    for (const word of text.split(/\s+/)) {
      const next = current ? `${current} ${word}` : word;
      if (current && font.widthOfTextAtSize(next, size) > this.width - indent) {
        lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  // Writes the whole paragraph or nothing.
  para(text, opts = {}) {
    const lines = this.wrap(text, opts);
    if (!this.fits(lines.length + 0.6, opts.size)) return false;
    for (const l of lines) this.line(l, opts);
    this.gap(0.6 * (opts.size || 10.5));
    return true;
  }

  gap(points) {
    this.v += points;
  }

  // Fills the rest of the page with seeded paragraphs.
  fill(rng, opts = {}) {
    while (this.para(c.paragraph(rng), opts));
  }
}

function senderOf(doc) {
  return doc.description && doc.description.includes(`from ${c.DEFENDANT}`) ? c.DEFENDANT : c.CLAIMANT;
}
const otherParty = (p) => (p === c.CLAIMANT ? c.DEFENDANT : c.CLAIMANT);
const mailbox = (p) => `records@${p === c.CLAIMANT ? 'alpha' : 'beta'}-synthetic.example`;

// The first-page heading of each kind of document.
const HEADS = {
  letter(w, rng, doc) {
    const from = senderOf(doc);
    w.line(from, { font: w.fonts.bold, size: 14 });
    w.line('Synthetic Business Park, Unit A, Singapore');
    w.gap(10);
    w.line(c.longDate(doc.date));
    w.line(`To: ${otherParty(from)}`);
    w.line(`Our ref: SYN/${rng.between(100, 999)}`);
    w.gap(8);
    w.line('Dear Sirs,');
    w.gap(4);
  },
  invoice(w, rng, doc) {
    const from = senderOf(doc);
    w.line('TAX INVOICE (SYNTHETIC)', { font: w.fonts.bold, size: 14 });
    w.line(from);
    w.line(`Invoice no. SYN-${rng.between(1000, 9999)}    Date: ${c.longDate(doc.date)}`);
    w.line(`Bill to: ${otherParty(from)}`);
    w.gap(8);
    let sum = 0;
    for (const l of c.invoiceLines(rng)) {
      w.line(`${l.item}, ${l.qty} at ${c.money(l.unit)}: ${c.money(l.total)}`);
      sum += l.total;
    }
    w.line(`Total due: ${c.money(sum)}`, { font: w.fonts.bold });
    w.gap(8);
  },
  email(w, rng, doc) {
    const from = senderOf(doc);
    w.line(`From: ${mailbox(from)}`);
    w.line(`To: ${mailbox(otherParty(from))}`);
    w.line(`Sent: ${c.longDate(doc.date)} ${rng.between(8, 17)}:${String(rng.between(0, 59)).padStart(2, '0')}`);
    w.line(`Subject: ${c.sentence(rng).replace(/\.$/, '')}`);
    w.gap(10);
  },
  minutes(w, rng, doc) {
    w.line('MINUTES OF SITE MEETING (SYNTHETIC)', { font: w.fonts.bold, size: 13 });
    w.line(`Date: ${c.longDate(doc.date)}`);
    w.line('Present: site manager, quantity surveyor, contractor representative');
    w.gap(8);
    let item = 1;
    while (item <= 4 && w.para(`${item}. ${c.sentence(rng)}`)) item++;
  },
  scan(w, rng, doc) {
    w.line('DELIVERY ORDER (SYNTHETIC)', { font: w.fonts.bold, size: 14 });
    w.line(`Date: ${c.longDate(doc.date)}`);
    w.line(`Delivered to: ${c.DEFENDANT}`);
    w.gap(8);
    for (const l of c.invoiceLines(rng)) w.line(`${l.qty} x ${l.item}`);
    w.gap(8);
  },
};

// An affidavit body page. Paragraph numbers run on across pages and sit inside
// the body text, so the page itself carries no page number.
function affidavitPage(w, rng, n, mentions, state) {
  if (n === 1) {
    w.line('AFFIDAVIT (SYNTHETIC)', { font: w.fonts.bold, size: 13, align: 'center' });
    w.gap(6);
    w.para(`I, ${c.DEPONENT}, of an address withheld for this synthetic document, affirm and say as follows:`);
  }
  for (const mark of mentions) {
    w.para(`${state.para++}. A copy of the document I refer to is now produced and shown to me marked ${mark}.`);
  }
  while (w.para(`${state.para}. ${c.paragraph(rng, 2, 4)}`)) state.para++;
}

function marker(page, fonts) {
  const f = frame(page);
  const size = 9;
  const u = (f.width - fonts.bold.widthOfTextAtSize(c.MARKER, size)) / 2;
  drawAt(page, f, c.MARKER, u, 24, fonts.bold, size);
}

// A number drawn as a body's own page number, at the bottom centre or where a
// stamp goes at the top right.
function ownNumber(page, fonts, n, at) {
  const f = frame(page);
  const text = String(n);
  const size = 12;
  const width = fonts.times.widthOfTextAtSize(text, size);
  if (at === 'bottom-centre') drawAt(page, f, text, (f.width - width) / 2, f.height - 15 * MM, fonts.times, size);
  else drawAt(page, f, text, f.width - 10 * MM - width, 8 * MM + fonts.times.heightAtSize(size, { descender: false }), fonts.times, size);
}

async function embedFonts(pdf) {
  return {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    times: await pdf.embedFont(StandardFonts.TimesRoman),
  };
}

// Draws page n of doc on a new page of pdf, as its spec says, apart from a scan.
async function drawPage(pdf, fonts, doc, n, spec, rng, state) {
  const page = pdf.addPage(spec.landscape ? [A4[1], A4[0]] : A4);
  if (spec.rotate) page.setRotation(degrees(spec.rotate));
  if (spec.cropBox) {
    const [x0, y0, x1, y1] = spec.cropBox;
    page.setCropBox(x0, y0, x1 - x0, y1 - y0);
  }
  marker(page, fonts);
  const w = new Writer(page, fonts);
  if (doc.kind === 'affidavit') {
    affidavitPage(w, rng, n, spec.mentions || [], state);
    if (doc.numberAt) ownNumber(page, fonts, n, doc.numberAt);
    return page;
  }
  if (spec.photo) {
    const img = await pdf.embedPng(c.photoPng(rng));
    w.line('Photograph taken at the site inspection (synthetic)', { font: fonts.bold });
    const width = Math.min(360, w.width);
    const height = (width * img.height) / img.width;
    const [x, y] = w.f.map(w.left, w.v + height);
    page.drawImage(img, { x, y, width, height, rotate: degrees(w.f.angle) });
    w.gap(height + 12);
  } else if (n === 1) {
    HEADS[doc.kind](w, rng, doc);
  }
  const signs = n === doc.pages && doc.kind === 'letter';
  // Room for the sign-off on a letter's last page.
  if (signs) w.limit -= 3 * 10.5 * 1.35;
  w.fill(rng);
  if (signs) {
    w.limit += 3 * 10.5 * 1.35;
    w.line('Yours faithfully,');
    w.line(senderOf(doc));
  }
  return page;
}

// An image-only page: the page drawn on its own, rasterised with pdftoppm at the
// spec's DPI, and placed over the whole A4 page, with the marker in an invisible
// text layer as a scan with OCR would carry it.
async function scanPage(pdf, fonts, doc, n, spec, rng, state) {
  const original = await PDFDocument.create({ updateMetadata: false });
  await drawPage(original, await embedFonts(original), { ...doc, kind: n === 1 ? doc.kind : 'letter' }, n, {}, rng, state);
  const [width, height] = SCAN_PIXELS[spec.scanDpi];
  const jpg = await pdf.embedJpg(rasterise(await original.save(), width, height));
  const page = pdf.addPage(A4);
  const image = page.node.newXObject('Scan', jpg.ref);
  const font = page.node.newFontDictionary(fonts.regular.name, fonts.regular.ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(A4[0], 0, 0, A4[1], 0, 0),
    drawObject(image),
    popGraphicsState(),
    beginText(),
    setTextRenderingMode(TextRenderingMode.Invisible),
    setFontAndSize(font, 10),
    setTextMatrix(1, 0, 0, 1, 72, A4[1] - 60),
    showText(fonts.regular.encodeText(c.MARKER)),
    endText(),
  );
  return page;
}

// Returns the document's bytes. seed and fixture key its randomness, so the same
// document comes out whichever fixture or run asks for it.
async function makeDocument({ seed, fixture, doc }) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const fonts = await embedFonts(pdf);
  const specs = new Map((doc.pageSpecs || []).map((s) => [s.page, s]));
  const state = { para: 1 };
  for (let n = 1; n <= doc.pages; n++) {
    const spec = specs.get(n) || {};
    const rng = new Rng(seed, `${fixture}/${doc.file}/page ${n}`);
    if (spec.scanDpi) await scanPage(pdf, fonts, doc, n, spec, rng, state);
    else await drawPage(pdf, fonts, doc, n, spec, rng, state);
  }
  return Buffer.from(await pdf.save());
}

// Whether making the document needs Poppler.
const needsPoppler = (doc) => (doc.pageSpecs || []).some((s) => s.scanDpi);

module.exports = { makeDocument, needsPoppler, frame, drawAt, marker, embedFonts, A4, MM };
