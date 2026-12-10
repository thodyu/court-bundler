'use strict';

// The check report as HTML (spec F3), the page the renderer prints and the HTML
// file written beside the PDF. Every entered or found text is escaped. The page
// runs no script. Its stylesheet sits in its one style element, so the file reads
// styled when a lawyer opens it on its own (ruling R-d on build issue 19), and its policy
// allows that element by its SHA-256 alone: default-src 'none', and no
// unsafe-inline. The renderer serves the page under the same policy.
//
// A line that cites no rule (a line on the build record, ruling R-c) says so
// where the rule would be.

const crypto = require('node:crypto');
const { FONT_STACK, escape } = require('../bundle/html');
const { display } = require('../time/dates');
const { count } = require('../check/numbers');
const { DISCLAIMER } = require('../disclaimer');

const STYLESHEET = `@page { size: A4 portrait; margin: 18mm 16mm 18mm; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body { font-family: ${FONT_STACK}; font-size: 10pt; line-height: 1.3; }
h1 { font-size: 15pt; margin: 0 0 2mm; }
h2 { font-size: 12pt; margin: 6mm 0 2mm; break-after: avoid; }
h3 { font-size: 11pt; margin: 3mm 0 1mm; }
p { margin: 0 0 1.5mm; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 3mm; }
th, td { border: 0.5pt solid #555; padding: 2pt 4pt; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
th { font-weight: bold; background: #eee; }
thead { display: table-header-group; }
tbody.line { break-inside: avoid; }
col.status { width: 22mm; }
col.rule { width: 34mm; }
col.check { width: 42mm; }
col.pages { width: 14mm; }
col.bytes { width: 24mm; }
col.sha { width: 72mm; }
col.record { width: 30mm; }
td.status { font-weight: bold; }
tbody.fail td.status { color: #a00; }
tbody.warn td.status { color: #8a5a00; }
tr.quote td { font-style: italic; font-size: 9pt; color: #333; border-top: 0; }
p.confirm { font-weight: bold; }
.code { font-family: Consolas, "Courier New", monospace; font-size: 8pt; }
footer { margin-top: 6mm; font-size: 9pt; }
`;

// The policy of the page: nothing but its own style element.
const POLICY = `default-src 'none'; style-src 'sha256-${crypto.createHash('sha256').update(STYLESHEET, 'utf8').digest('base64')}'`;

const NO_RULE = "No court rule. Court Bundler's own check.";

const CHECK_NAMES = { bundle: 'Bundle check', affidavit: 'Affidavit check' };
const USE = { none: 'none beside the file', used: 'found and used', changed: 'found, and the file has changed since', 'not used': 'found and not used', 'not read': 'not sought, since the file was not read' };
const NOT_READ = 'not read';

const quoteOf = (l) => [l.quote, l.note].filter(Boolean).map(escape).join(' ');

// One line as a group of rows: its status, rule and paragraph, check and detail,
// then its quote, and for the notice its flag and the option.
function lineRows(l) {
  const rule = l.ruleId ? `${escape(l.ruleId)}<br>${escape(l.paragraph)}` : escape(NO_RULE);
  const extra = [];
  if (l.confirm) extra.push(`<p class="confirm">confirm: ${escape(l.confirm)}</p>`);
  if (l.option) {
    extra.push(`<h3>${escape(l.option.heading)}</h3>`);
    if (l.option.plan) {
      const items = l.option.plan.map((s, i) => `<li>Submission ${i + 1}, ${count(s.files.length, 'document')}, ${count(s.bytes)} bytes: ${s.files.map(escape).join(', ')}</li>`);
      extra.push(`<ol>${items.join('')}</ol>`);
    }
    extra.push(...l.option.lines.map((t) => `<p>${escape(t)}</p>`));
  }
  const status = l.status.replace(/ /g, '-');
  return [
    `<tbody class="line ${status}">`,
    `<tr><td class="status">${escape(l.status)}</td><td class="rule">${rule}</td><td class="check">${escape(l.check)}</td><td class="detail">${escape(l.detail)}${extra.join('')}</td></tr>`,
    ...(l.quote ? [`<tr class="quote"><td></td><td colspan="3">${quoteOf(l)}</td></tr>`] : []),
    '</tbody>',
  ].join('\n');
}

const table = (lines) =>
  [
    '<table>',
    '<colgroup><col class="status"><col class="rule"><col class="check"><col class="detail"></colgroup>',
    '<thead><tr><th>Status</th><th>Rule</th><th>Check</th><th>Found</th></tr></thead>',
    ...lines.map(lineRows),
    '</table>',
  ].join('\n');

// report: from checkSubmission.
function reportHtml(report) {
  const counts = Object.entries(report.counts)
    .filter(([, n]) => n)
    .map(([s, n]) => `${n} ${escape(s)}`)
    .join(', ');
  const files = report.files.map((f) => `<tr><td>${escape(f.name)}</td><td>${f.pageCount === null ? NOT_READ : count(f.pageCount)}</td><td>${count(f.bytes)}</td><td class="code">${escape(f.sha256 || NOT_READ)}</td><td>${escape(USE[f.record])}</td></tr>`);
  const sections = report.files.map((f, i) => [`<h2>${escape(f.name)}</h2>`, table(report.lines.filter((l) => l.fileIndex === i))].join('\n'));
  const sources = report.sources.map((s) => `<li>${escape(s.name)}, ${escape(s.address)}, the page showing last updated ${escape(s.lastUpdated)}</li>`);
  const body = [
    `<h1>${escape(report.title)}: ${escape(report.files[0].name)}</h1>`,
    `<p>${escape(CHECK_NAMES[report.check])} against profile ${escape(report.profile)}, by Court Bundler ${escape(report.appVersion)}.</p>`,
    `<p>Intended filing date: ${report.filingDate ? escape(display(report.filingDate)) : 'not set'}.</p>`,
    `<p>Lines: ${counts}.</p>`,
    '<h2>The files</h2>',
    '<table>',
    '<colgroup><col class="file"><col class="pages"><col class="bytes"><col class="sha"><col class="record"></colgroup>',
    '<thead><tr><th>File</th><th>Pages</th><th>Bytes</th><th>SHA-256</th><th>Build record</th></tr></thead>',
    '<tbody>',
    ...files,
    '</tbody>',
    '</table>',
    ...sections,
    '<h2>The submission</h2>',
    table(report.lines.filter((l) => l.fileIndex === null)),
    '<footer>',
    '<p>The rules are cited from these pages:</p>',
    `<ul>${sources.join('')}</ul>`,
    '<p>Court Bundler checks and reports. It files nothing and gives no legal advice. Where a line says "needs a lawyer", a lawyer decides.</p>',
    `<p>${escape(DISCLAIMER)}</p>`,
    '</footer>',
  ].join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<style>${STYLESHEET}</style>
<title>${escape(`${report.title}: ${report.files[0].name}`)}</title>
</head>
<body class="report">
${body}
</body>
</html>
`;
}

module.exports = { reportHtml, STYLESHEET, POLICY, NO_RULE };
