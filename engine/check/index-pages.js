'use strict';

// Reads a bundle file's index for the index checks of F3 (ST-VOL-INDEX,
// ST-INDEX-FORM, ST-ORIG-COPY): which pages it is on, its text, its section
// headings and its rows, each { no, description, originalCopy, page, section,
// disputedBy }.
//
// The pages read are those of the build record (the index's first page for its
// page count), or without a record pages 1 to 3, where the index starts on the
// first page with a form heading and runs on while each next page has the column
// headings. The rows are read by position, as the reader sees the page: the column
// headings' row gives where each column starts, and each whole number in the
// "No." column below it starts a row, whose Original/Copy and "Page" values sit on
// its line. Its description is the text of the "Description" column from its line
// to the next row's, less the "Authenticity disputed by" line and any section
// heading.

const { pageItems } = require('./pdf');
const { isWhole } = require('./areas');
const { FORMS, SECTIONS: BY_FORM, DISPUTED_BY } = require('../bundle/index-model');

const HEADINGS = Object.values(FORMS).map((f) => f.heading);
const SECTIONS = [...BY_FORM.agreed, ...BY_FORM.disputed];
const DISPUTED = new RegExp(`\\s*${DISPUTED_BY.trim()}\\s*(.*)$`);
// How far apart two baselines may be and still be one line, in points.
const LINE = 3;

// Text with all white space taken out, to compare headings that wrap.
const compact = (s) => s.replace(/\s+/g, '');
const words = (s) => s.replace(/\s+/g, ' ').trim();

// The column headings' row of a page: where each column starts, and its baseline.
function columnsOf(items) {
  const description = items.find((it) => it.str.trim() === 'Description');
  if (!description) return null;
  const onLine = (test) => items.find((it) => Math.abs(it.top - description.top) <= LINE && test(it.str.trim()));
  const no = onLine((s) => s.startsWith('No.'));
  const copy = onLine((s) => s.startsWith('Original'));
  const page = onLine((s) => s === 'Page');
  if (!no || !copy || !page) return null;
  return { top: description.top, description: description.left, copy: copy.left, page: page.left };
}

function columnOf(it, cols) {
  const at = it.left + 2;
  if (at < cols.description) return 'no';
  if (at < cols.copy) return 'description';
  if (at < cols.page) return 'copy';
  return 'page';
}

// The rows on one page, with the section each falls under (carried in from the
// page before), and the section headings found.
function rowsOf(items, cols, carried) {
  const below = items.filter((it) => it.top > cols.top + 1).map((it) => ({ ...it, column: columnOf(it, cols) }));
  const serials = below.filter((it) => it.column === 'no' && isWhole(it.str.trim())).sort((a, b) => a.top - b.top);
  const headings = below.filter((it) => it.column === 'description' && SECTIONS.includes(words(it.str))).sort((a, b) => a.top - b.top);
  const sectionAt = (top) => {
    const last = headings.filter((s) => s.top < top - LINE).pop();
    return last ? words(last.str) : carried;
  };
  const rows = serials.map((s, i) => {
    const next = i + 1 < serials.length ? serials[i + 1].top : Infinity;
    const on = (column) => below.filter((it) => it.column === column && Math.abs(it.top - s.top) <= LINE);
    const text = words(
      below
        .filter((it) => it.column === 'description' && it.top >= s.top - LINE && it.top < next - LINE && !headings.includes(it))
        .sort((a, b) => a.top - b.top || a.left - b.left)
        .map((it) => it.str)
        .join(' '),
    );
    const disputed = DISPUTED.exec(text);
    const pages = on('page').filter((it) => isWhole(it.str.trim()));
    return {
      no: Number(s.str.trim()),
      description: disputed ? text.slice(0, disputed.index) : text,
      originalCopy: words(
        on('copy')
          .map((it) => it.str)
          .join(' '),
      ),
      page: pages.length ? Number(pages[0].str.trim()) : null,
      section: sectionAt(s.top),
      disputedBy: disputed ? disputed[1].trim() : null,
    };
  });
  return { rows, headings: headings.map((h) => words(h.str)), last: headings.length ? words(headings[headings.length - 1].str) : carried };
}

// doc: a pdf.js document. record: the file's build record, or null.
async function readIndex(doc, record) {
  const read = async (n) => {
    const items = (await pageItems(await doc.getPage(n))).filter((it) => it.upright);
    return { n, items, text: words(items.map((it) => it.str).join(' ')), cols: columnsOf(items) };
  };
  // With a record, the heading of its own form. Without one, either.
  const sought = record ? [FORMS[record.bundle].heading] : HEADINGS;
  const hasHeading = (p) => sought.some((h) => compact(p.text).includes(compact(h)));

  let pages = [];
  if (record) {
    const { firstPage, pageCount } = record.index;
    for (let n = firstPage; n < firstPage + pageCount && n <= doc.numPages; n++) if (n >= 1) pages.push(await read(n));
    if (!pages.some(hasHeading)) pages = [];
  } else {
    for (let n = 1; n <= Math.min(3, doc.numPages); n++) {
      const p = await read(n);
      if (hasHeading(p)) {
        pages.push(p);
        break;
      }
    }
    while (pages.length && pages[pages.length - 1].n < doc.numPages) {
      const p = await read(pages[pages.length - 1].n + 1);
      if (!p.cols || hasHeading(p)) break;
      pages.push(p);
    }
  }

  const text = pages.map((p) => p.text).join(' ');
  const rows = [];
  const sections = [];
  let section = null;
  for (const p of pages) {
    if (!p.cols) continue;
    const got = rowsOf(p.items, p.cols, section);
    rows.push(...got.rows);
    sections.push(...got.headings);
    section = got.last;
  }
  return {
    pages: pages.map((p) => p.n),
    found: pages.length > 0,
    columns: pages.every((p) => p.cols),
    text,
    compact: compact(text),
    sections,
    rows,
  };
}

module.exports = { readIndex, compact, words, HEADINGS, SECTIONS };
