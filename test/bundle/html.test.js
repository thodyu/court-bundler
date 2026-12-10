'use strict';

// The HTML the renderer prints (spec F1): the cover and the index on Form 21 or 22,
// in the font stack of the spec, A4 portrait, with every entered text escaped.

const test = require('node:test');
const assert = require('node:assert/strict');
const { indexHtml, coverHtml, STYLESHEET, FONT_STACK, CSP } = require('../../engine/bundle/html');
const { indexModel, coverModel } = require('../../engine/bundle/index-model');

const shape = {
  bundle: 'agreed',
  scope: 'Agreed as to <authenticity> & "copies" only',
  details: { court: 'IN THE STATE COURTS OF THE REPUBLIC OF SINGAPORE', caseNumber: 'DC/OC 0000/2026 (synthetic)', title: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd', filingParty: 'Claimant', firm: 'Example Firm (synthetic)\n1 Synthetic Road\nSingapore 000000' },
  bundleDate: '2026-09-01',
};
const entries = [
  { no: 1, description: '  Letter <b>bold</b> & co ', originalCopy: 'Copy', section: 'Documents of which authenticity is not in dispute' },
  { no: 2, description: 'Email', originalCopy: 'Original', section: 'Documents of which authenticity is in dispute', authenticityDisputedBy: 'Defendant & co' },
];

test('the font stack and the page are as the spec sets them, A4 portrait', () => {
  assert.equal(FONT_STACK, '"Times New Roman", "Nirmala UI", "Microsoft YaHei", serif');
  assert.match(STYLESHEET, /font-family: "Times New Roman", "Nirmala UI", "Microsoft YaHei", serif;/);
  assert.match(STYLESHEET, /@page \{ size: A4 portrait;/);
  // Descriptions keep their spaces as entered.
  assert.match(STYLESHEET, /td\.description \{[^}]*white-space: pre-wrap;/);
  assert.match(STYLESHEET, /\.disputed \{[^}]*font-style: italic;/);
});

test('the index on Form 21: its heading lines, the scope line, the four columns, the two sections and the disputed line, all escaped', () => {
  const html = indexHtml(indexModel(shape, entries, [3, 4]));
  for (const part of [
    '<h1>VOLUME II</h1>',
    '<h1>INDEX TO AGREED BUNDLE OF DOCUMENTS</h1>',
    '<p class="scope">Scope of agreement: Agreed as to &lt;authenticity&gt; &amp; &quot;copies&quot; only</p>',
    '<th class="no">No. (To be numbered serially)</th><th class="description">Description</th><th class="copy">Original/Copy</th><th class="page">Page</th>',
    '<tr class="section"><td class="no"></td><td class="description">Documents of which authenticity is not in dispute</td><td class="copy"></td><td class="page"></td></tr>',
    '<tr><td class="no">1</td><td class="description">  Letter &lt;b&gt;bold&lt;/b&gt; &amp; co </td><td class="copy">Copy</td><td class="page">3</td></tr>',
    '<tr class="section"><td class="no"></td><td class="description">Documents of which authenticity is in dispute</td><td class="copy"></td><td class="page"></td></tr>',
    '<tr><td class="no">2</td><td class="description">Email<div class="disputed">Authenticity disputed by: Defendant &amp; co</div></td><td class="copy">Original</td><td class="page">4</td></tr>',
  ]) {
    assert.ok(html.includes(part), `missing ${part}`);
  }
  assert.doesNotMatch(html, /With effect from|<script|\sstyle=|\son\w+=/);
  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`));
  assert.equal(CSP, "default-src 'none'; style-src 'self'");
  assert.ok(html.includes('<link rel="stylesheet" href="bundle.css">'));
});

test('the index on Form 22: its heading lines, no scope line, and both sections even when one is empty', () => {
  const disputed = { ...shape, bundle: 'disputed', scope: undefined };
  const rows = [{ no: 1, description: 'Letter', originalCopy: 'Copy', section: "Claimant's Documents" }];
  const html = indexHtml(indexModel(disputed, rows, [3]));
  assert.ok(html.includes('<h1>VOLUME III</h1>'));
  assert.ok(html.includes('<h1>INDEX TO DISPUTED BUNDLE OF DOCUMENTS</h1>'));
  assert.doesNotMatch(html, /Scope of agreement/);
  assert.ok(html.includes("<td class=\"description\">Claimant&#39;s Documents</td>"));
  assert.ok(html.includes("<td class=\"description\">Defendant&#39;s Documents</td>"));
});

test('Form 21 with nothing in dispute has no section rows', () => {
  const html = indexHtml(indexModel(shape, [{ no: 1, description: 'Letter', originalCopy: 'Copy', section: null }], [3]));
  assert.doesNotMatch(html, /class="section"/);
});

test('the cover holds the court line, case number, title, bundle name, volume, filing party, date and firm block', () => {
  const html = coverHtml(coverModel(shape));
  for (const part of [
    '<p class="court">IN THE STATE COURTS OF THE REPUBLIC OF SINGAPORE</p>',
    '<p class="case">DC/OC 0000/2026 (synthetic)</p>',
    '<p class="title">Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd</p>',
    '<p class="name">AGREED BUNDLE OF DOCUMENTS</p>',
    '<p class="volume">VOLUME II</p>',
    '<p class="party">Filed by the Claimant</p>',
    '<p class="date">Dated 1 September 2026</p>',
    '<p class="firm">Example Firm (synthetic)\n1 Synthetic Road\nSingapore 000000</p>',
  ]) {
    assert.ok(html.includes(part), `missing ${part}`);
  }
  assert.match(STYLESHEET, /\.firm \{[^}]*white-space: pre-line;/);
});

test('the court line defaults to the State Courts', () => {
  const html = coverHtml(coverModel({ ...shape, details: { ...shape.details, court: undefined } }));
  assert.ok(html.includes('<p class="court">IN THE STATE COURTS OF THE REPUBLIC OF SINGAPORE</p>'));
});
