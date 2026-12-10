'use strict';

// The plain-Node test renderer CI uses for the check report in place of
// Electron's printToPDF. It reads the report's model and never its HTML: it draws
// the title and, under each file's name, each line's status, rule ID, paragraph,
// check and detail, with its quote, in pdf-lib's Times Roman on A4 pages, a
// character outside WinAnsi drawn as "?". It is never reachable from the app. It
// records each call and the texts each printed, so a test can see what was
// printed.

const { PDFDocument, StandardFonts } = require('pdf-lib');
const { NO_RULE } = require('../../engine/report/html');
const { missingGlyphs } = require('../../app/main/index-renderer');

const A4 = [595.28, 841.89];
const MARGIN = 56;
const SIZE = 9;
const LEAD = 11;

// uncovered: characters to treat as no installed font covers, refused as the
// app's renderer refuses them when its glyph probe finds one in the page.
function reportRenderer({ uncovered = [] } = {}) {
  const calls = [];
  const printed = [];
  return {
    calls,
    printed,
    async render(job) {
      calls.push(job);
      const texts = [];
      if (job.kind !== 'report') throw new Error(`the report renderer prints reports, not ${job.kind}`);
      const missing = uncovered.filter((ch) => job.html.includes(ch)).map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
      if (missing.length) throw missingGlyphs(job.kind, missing);
      const pdf = await PDFDocument.create({ updateMetadata: false });
      const font = await pdf.embedFont(StandardFonts.TimesRoman);
      const known = new Set(font.getCharacterSet());
      const drawable = (s) => Array.from(String(s), (ch) => (known.has(ch.codePointAt(0)) ? ch : '?')).join('');
      const width = A4[0] - 2 * MARGIN;
      let page = null;
      let y = 0;
      const put = (text) => {
        texts.push(text);
        const words = drawable(text).split(' ');
        let line = '';
        const flush = () => {
          if (!page || y < MARGIN) {
            page = pdf.addPage(A4);
            y = A4[1] - MARGIN;
          }
          page.drawText(line, { x: MARGIN, y, size: SIZE, font });
          y -= LEAD;
          line = '';
        };
        for (const w of words) {
          const next = line ? `${line} ${w}` : w;
          if (line && font.widthOfTextAtSize(next, SIZE) > width) {
            flush();
            line = w;
          } else line = next;
        }
        flush();
      };
      const m = job.model;
      put(`${m.title}: ${m.check} check, profile ${m.profile}`);
      // Each file's lines under its name, by the file's place in the submission,
      // then the submission's.
      for (const [i, heading] of [...m.files.map((f, n) => [n, f.name]), [null, 'The submission']]) {
        put(heading);
        for (const l of m.lines.filter((x) => x.fileIndex === i)) {
          put(`${l.status}  ${l.ruleId || NO_RULE}  ${l.paragraph || ''}  ${l.check}: ${l.detail}`);
          if (l.quote) put(l.quote);
        }
      }
      printed.push(texts);
      return pdf.save();
    },
  };
}

module.exports = { reportRenderer };
