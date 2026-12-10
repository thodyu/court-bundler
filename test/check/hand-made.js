'use strict';

// Files for the cases that run pdf.js and pdf-lib on the installed version
// (pdf-js.test.js and pdf-lib.test.js).

const path = require('node:path');
const raw = require('../../fixtures/lib/fixtures/raw');
const { DEFAULT_SEED } = require('../../fixtures/lib/generate');
const { manifest } = require('../fixtures/helpers');

// The content stream of the one page of pageWith.
const CONTENT = Buffer.from('BT /F1 12 Tf 72 700 Td (HELLO) Tj ET', 'latin1');

// A PDF of one page, written by hand, whose content stream, object 5, is `data`
// under the stream dictionary entries in `dict`.
function pageWith(dict, data) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    [`<< ${dict} /Length ${data.length} >>`, data],
  ];
  const parts = [Buffer.from('%PDF' + '-1.4\n', 'latin1')];
  const offsets = [];
  let at = parts[0].length;
  const add = (b) => {
    parts.push(b);
    at += b.length;
  };
  objects.forEach((o, i) => {
    offsets.push(at);
    if (typeof o === 'string') return add(Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1'));
    add(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o[0]}\nstream\n`, 'latin1'), o[1], Buffer.from('\nendstream\nendobj\n', 'latin1')]));
  });
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  add(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}

// The encrypted fixture's letter under the user password given, written to
// letter.pdf in dir. Returns its path.
function encryptedLetter(dir, userPassword = '') {
  const m = manifest('encrypted');
  raw.encrypted({ seed: DEFAULT_SEED, dir, manifest: { ...m, userPassword, documents: [{ ...m.documents[0], file: 'letter.pdf' }] } });
  return path.join(dir, 'letter.pdf');
}

module.exports = { CONTENT, pageWith, encryptedLetter };
