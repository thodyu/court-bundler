'use strict';

// HTML for the spike's index renders with printToPDF: a Form 21 style index in the
// font stack of spec section 2.1, A4 portrait. It is the spike's stand-in for the
// index the app prints (engine/bundle/html.js), not that index.

const FONT_STACK = '"Times New Roman", "Nirmala UI", "Microsoft YaHei", serif';

const escape = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

function page(body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
@page { size: A4 portrait; margin: 20mm; }
body { font-family: ${FONT_STACK}; font-size: 11pt; margin: 0; }
.marker { text-align: center; font-size: 8pt; margin: 0 0 6mm; }
h1 { text-align: center; font-size: 12pt; margin: 0 0 2mm; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; vertical-align: top; padding: 3pt 5pt; border-bottom: 0.5pt solid #000; }
th.page, td.page { text-align: right; }
thead { display: table-header-group; }
</style></head><body>
<p class="marker">SYNTHETIC TEST DOCUMENT</p>
${body}
</body></html>
`;
}

// rows: [{ no, description, originalCopy, page }]
function indexHtml({ scope, rows }) {
  const body = rows
    .map((r) => `<tr><td>${r.no}</td><td>${escape(r.description)}</td><td>${escape(r.originalCopy)}</td><td class="page">${r.page}</td></tr>`)
    .join('\n');
  return page(`<h1>VOLUME II</h1>
<h1>INDEX TO AGREED BUNDLE OF DOCUMENTS</h1>
<p>Scope of agreement: ${escape(scope)}</p>
<table>
<thead><tr><th>No. (To be numbered serially)</th><th>Description</th><th>Original/Copy</th><th class="page">Page</th></tr></thead>
<tbody>
${body}
</tbody></table>`);
}

// One line of text, for the T1.11 extraction check (SP7) and the glyph probe (SP8).
function textHtml(text) {
  return page(`<p id="text">${escape(text)}</p>`);
}

module.exports = { indexHtml, textHtml, FONT_STACK };
