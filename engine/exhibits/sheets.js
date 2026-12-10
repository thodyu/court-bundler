'use strict';

// The pages the exhibit set draws itself, with pdf-lib's standard Times fonts
// (spec F2): a dividing sheet per exhibit and the contents table. Every line is
// drawn below the top 15% of the page, except the mark at the top of a dividing
// sheet, so the only whole number in the top band is the stamp.
//
// The standard fonts draw WinAnsi characters only. A character outside them is
// refused before the build, with the help of undrawable, never drawn as a box.

const { StandardFonts, rgb } = require('pdf-lib');
const { frame, drawAt, A4, MM } = require('../bundle/frame');
const { BAND } = require('../check/areas');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "2 November 2026" from "2026-11-02".
function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

const BLANK_DATE = '_'.repeat(20);
const SIGNATURE_LINE = '_'.repeat(30);

async function embedFonts(pdf) {
  return { regular: await pdf.embedFont(StandardFonts.TimesRoman), bold: await pdf.embedFont(StandardFonts.TimesRomanBold) };
}

// The first character of `text` that the fonts cannot draw, or null.
function undrawable(fonts, text) {
  const set = new Set(fonts.regular.getCharacterSet());
  for (const ch of text) if (!set.has(ch.codePointAt(0))) return ch;
  return null;
}

// Splits text into lines no wider than `width`. A word wider than a line is cut
// where it must be, so nothing runs past the margin.
function wrap(text, font, size, width) {
  const lines = [];
  let current = '';
  const fits = (s) => font.widthOfTextAtSize(s, size) <= width;
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (!fits(word)) {
      let cut = word.length - 1;
      while (cut > 1 && !fits(word.slice(0, cut))) cut--;
      if (current) lines.push(current);
      lines.push(word.slice(0, cut));
      current = '';
      word = word.slice(cut);
    }
    const next = current ? `${current} ${word}` : word;
    if (current && !fits(next)) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines;
}

// The words of a dividing sheet: PD 62(4) with its blanks filled and without the
// quotation marks that enclose it in the practice direction.
function dividerText({ mark, deponent, oath, date, sgd }) {
  return {
    mark,
    statement: `This is the exhibit marked ${mark} referred to in the affidavit of ${deponent} and ${oath} before me this ${date ? longDate(date) : BLANK_DATE}.`,
    before: 'Before me,',
    signature: sgd ? 'SGD' : SIGNATURE_LINE,
    commissioner: 'A Commissioner for Oaths',
  };
}

// One A4 page with 35 mm margins: the mark in bold at the top centre, then the
// filled text, then the signature block.
function drawDivider(pdf, fonts, fields) {
  const page = pdf.addPage(A4);
  const f = frame(page);
  const margin = 35 * MM;
  const width = f.width - 2 * margin;
  const t = dividerText(fields);
  const size = 12;
  const lead = 18;

  const markSize = 14;
  const markWidth = fonts.bold.widthOfTextAtSize(t.mark, markSize);
  let v = margin + fonts.bold.heightAtSize(markSize, { descender: false });
  drawAt(page, f, t.mark, (f.width - markWidth) / 2, v, fonts.bold, markSize);

  v = Math.max(v + 3 * lead, BAND * f.height + lead);
  for (const l of wrap(t.statement, fonts.regular, size, width)) {
    drawAt(page, f, l, margin, v, fonts.regular, size);
    v += lead;
  }
  v += lead;
  drawAt(page, f, t.before, margin, v, fonts.regular, size);
  v += 3 * lead;
  drawAt(page, f, t.signature, margin, v, fonts.regular, size);
  v += lead;
  drawAt(page, f, t.commissioner, margin, v, fonts.regular, size);
  return page;
}

// The contents table (spec F2): columns "Reference in affidavit", "Nature of
// exhibit" and "Page No.", the State Courts wording, with no heading of its own,
// since no source gives one. It fits on one A4 page for up to 25 rows: 25 rows a
// page, in 11 pt, or in the largest size down to 8 pt at which every page of 25
// rows fits. Only rows too long to fit 25 to a page in 8 pt run on sooner.
const ROWS_PER_PAGE = 25;
const COLUMNS = { reference: 'Reference in affidavit', nature: 'Nature of exhibit', page: 'Page No.' };
const SIZES = [11, 10, 9, 8];
const HEAD_SIZE = 11;

// The table sits below the top band and 20 mm above the bottom edge. The stamp
// check reads only the top band, so the table may use the bottom one.
function contentsGeometry() {
  const left = 20 * MM;
  const right = A4[0] - 20 * MM;
  const refCol = 105;
  const pageCol = 45;
  const gap = 10;
  return {
    left,
    right,
    ref: { x: left, w: refCol },
    nature: { x: left + refCol + gap, w: right - pageCol - gap - (left + refCol + gap) },
    top: BAND * A4[1] + 24,
    limit: A4[1] - 20 * MM,
  };
}

const leadOf = (size) => size * 1.27;
const gapOf = (size) => size * 0.4;
const rowHeight = (row, size) => Math.max(row.reference.length, row.nature.length, 1) * leadOf(size) + gapOf(size);
const firstRowAt = (g) => g.top + leadOf(HEAD_SIZE) + gapOf(HEAD_SIZE) + 4;

// Splits rows into pages at `size`: 25 a page, or fewer where a page is full.
function paginate(fonts, rows, size, g) {
  const pages = [];
  let current = null;
  let v = 0;
  for (const row of rows) {
    const laid = { reference: wrap(row.reference, fonts.regular, size, g.ref.w), nature: wrap(row.nature, fonts.regular, size, g.nature.w) };
    const height = rowHeight(laid, size);
    if (!current || current.length >= ROWS_PER_PAGE || v + height > g.limit) {
      current = [];
      pages.push(current);
      v = firstRowAt(g);
    }
    current.push(laid);
    v += height;
  }
  return pages;
}

// Where each row goes: { size, pages: [[{ reference: [lines], nature: [lines] }]] }.
// It depends on the text only, so the page count is known before any page number is.
function layOutContents(fonts, rows) {
  const g = contentsGeometry();
  const full = (pages) => pages.every((p, i) => i === pages.length - 1 || p.length === ROWS_PER_PAGE);
  const smallest = SIZES[SIZES.length - 1];
  for (const size of SIZES.slice(0, -1)) {
    const pages = paginate(fonts, rows, size, g);
    if (full(pages)) return { size, pages };
  }
  return { size: smallest, pages: paginate(fonts, rows, smallest, g) };
}

// Draws the laid-out pages, each row with its page number, at the end of pdf.
function drawContents(pdf, fonts, { size, pages }, pageNumbers) {
  const g = contentsGeometry();
  const lead = leadOf(size);
  let n = 0;
  for (const rows of pages) {
    const page = pdf.addPage(A4);
    const f = frame(page);
    let v = g.top;
    drawAt(page, f, COLUMNS.reference, g.ref.x, v, fonts.bold, HEAD_SIZE);
    drawAt(page, f, COLUMNS.nature, g.nature.x, v, fonts.bold, HEAD_SIZE);
    drawAt(page, f, COLUMNS.page, g.right - fonts.bold.widthOfTextAtSize(COLUMNS.page, HEAD_SIZE), v, fonts.bold, HEAD_SIZE);
    const [x0, y] = f.map(g.left, v + 5);
    page.drawLine({ start: { x: x0, y }, end: { x: f.map(g.right, 0)[0], y }, thickness: 0.6, color: rgb(0, 0, 0) });
    v = firstRowAt(g);
    for (const row of rows) {
      row.reference.forEach((l, j) => drawAt(page, f, l, g.ref.x, v + j * lead, fonts.regular, size));
      row.nature.forEach((l, j) => drawAt(page, f, l, g.nature.x, v + j * lead, fonts.regular, size));
      const text = String(pageNumbers[n++]);
      drawAt(page, f, text, g.right - fonts.regular.widthOfTextAtSize(text, size), v, fonts.regular, size);
      v += rowHeight(row, size);
    }
  }
}

module.exports = { embedFonts, undrawable, longDate, dividerText, drawDivider, layOutContents, drawContents, ROWS_PER_PAGE };
