'use strict';

// The HTML the renderer prints with printToPDF (spec F1): the cover and the index,
// A4 portrait, in the font stack of the spec. Times New Roman has no Chinese or
// Tamil glyphs, so Chromium falls back to Nirmala UI for Tamil and Microsoft YaHei
// for Chinese. Every entered text is escaped. The page loads its one stylesheet,
// bundle.css, from its own origin and runs no script, under its own policy.
//
// The columns keep fixed widths, so a "Page" value never moves a line break, and
// every cell sits on the baseline of its row's first line, so a check finds a
// row's number, Original/Copy and page on one line.

const { DISPUTED_BY } = require('./index-model');

const FONT_STACK = '"Times New Roman", "Nirmala UI", "Microsoft YaHei", serif';

const CSP = "default-src 'none'; style-src 'self'";

const STYLESHEET = `@page { size: A4 portrait; margin: 22mm 18mm 20mm; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body { font-family: ${FONT_STACK}; font-size: 11pt; line-height: 1.25; }
h1 { text-align: center; font-size: 12pt; font-weight: bold; margin: 0 0 1.5mm; }
p.scope { margin: 5mm 0 4mm; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 4mm; }
col.no { width: 22mm; }
col.copy { width: 22mm; }
col.page { width: 16mm; }
th, td { border: 0.75pt solid #000; padding: 2pt 4pt; text-align: left; vertical-align: baseline; }
th { font-weight: bold; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
td.description { white-space: pre-wrap; overflow-wrap: anywhere; }
td.page { text-align: right; white-space: nowrap; }
tr.section td.description { font-weight: bold; }
.disputed { font-style: italic; }
body.cover { text-align: center; }
body.cover p { margin: 0; }
.court { margin-top: 25mm; font-size: 13pt; font-weight: bold; }
.case { margin-top: 8mm; }
.title { margin-top: 18mm; font-size: 13pt; }
.name { margin-top: 30mm; font-size: 16pt; font-weight: bold; }
.volume { margin-top: 4mm; font-size: 14pt; font-weight: bold; }
.party { margin-top: 22mm; }
.date { margin-top: 3mm; }
.firm { margin-top: 28mm; white-space: pre-line; }
`;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (s) => String(s).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

function page(kind, title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<link rel="stylesheet" href="bundle.css">
<title>${escape(title)}</title>
</head>
<body class="${kind}">
${body}
</body>
</html>
`;
}

const cells = (no, description, copy, pageNo) => `<td class="no">${no}</td><td class="description">${description}</td><td class="copy">${copy}</td><td class="page">${pageNo}</td>`;

// model: from indexModel.
function indexHtml(model) {
  const rows = model.sections.flatMap((s) => [
    ...(s.heading ? [`<tr class="section">${cells('', escape(s.heading), '', '')}</tr>`] : []),
    ...s.rows.map((r) => {
      const disputed = r.disputedBy ? `<div class="disputed">${escape(DISPUTED_BY + r.disputedBy)}</div>` : '';
      return `<tr>${cells(r.no, escape(r.description) + disputed, escape(r.originalCopy), r.page)}</tr>`;
    }),
  ]);
  const [no, description, copy, pageHead] = model.columns.map(escape);
  return page(
    'index',
    model.form.heading,
    [
      `<h1>${escape(model.form.volume)}</h1>`,
      `<h1>${escape(model.form.heading)}</h1>`,
      ...(model.scope !== undefined ? [`<p class="scope">Scope of agreement: ${escape(model.scope)}</p>`] : []),
      '<table>',
      '<colgroup><col class="no"><col class="description"><col class="copy"><col class="page"></colgroup>',
      `<thead><tr><th class="no">${no}</th><th class="description">${description}</th><th class="copy">${copy}</th><th class="page">${pageHead}</th></tr></thead>`,
      '<tbody>',
      ...rows,
      '</tbody>',
      '</table>',
    ].join('\n'),
  );
}

// model: from coverModel.
function coverHtml(model) {
  return page(
    'cover',
    model.name,
    [
      `<p class="court">${escape(model.court)}</p>`,
      `<p class="case">${escape(model.caseNumber)}</p>`,
      `<p class="title">${escape(model.title)}</p>`,
      `<p class="name">${escape(model.name)}</p>`,
      `<p class="volume">${escape(model.volume)}</p>`,
      `<p class="party">Filed by the ${escape(model.filingParty)}</p>`,
      `<p class="date">Dated ${escape(model.date)}</p>`,
      `<p class="firm">${escape(model.firm)}</p>`,
    ].join('\n'),
  );
}

module.exports = { FONT_STACK, CSP, STYLESHEET, indexHtml, coverHtml, escape };
