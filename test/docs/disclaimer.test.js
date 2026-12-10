'use strict';

// The standing disclaimer (build issue 167, R1, question 7). One paragraph says that
// Court Bundler is free, has no warranty and no liability under sections 7 and 8
// of the Apache License 2.0, gives no legal advice, is meant for use by, or under
// the supervision of, a Singapore-qualified lawyer (build issue 201, ruling 12), that every
// date and check is a proposal a lawyer at the firm confirms, and how to report a
// wrong rule. The
// engine holds it, and the page, the check report and the README each show it
// whole, so the copies cannot drift apart.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DISCLAIMER } = require('../../engine/disclaimer');
const { reportHtml } = require('../../engine/report/html');

const root = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('the disclaimer says each thing the ruling asks for, in these words', () => {
  assert.equal(
    DISCLAIMER,
    'Court Bundler is free software under the Apache License 2.0. It is provided as it is, with no warranty (section 7 of that licence), and its contributors are not liable for damages from its use (section 8). It gives no legal advice. Court Bundler is meant for use by, or under the supervision of, a Singapore-qualified lawyer. Every date and every check it shows is a proposal, which a lawyer at your firm confirms against the Rules of Court and the Practice Directions before anyone relies on it. To report a wrong rule, open an issue on the Court Bundler repository on GitHub and name the rule ID.',
  );
  // No web address, since the app's own source holds none with its scheme (spec T5.4), and none of the marks the screens leave out.
  assert.doesNotMatch(DISCLAIMER, new RegExp(`https?:|www\\.|[${String.fromCharCode(0x2013, 0x2014)};]`));
});

test('sections 7 and 8 of the LICENSE file are the warranty disclaimer and the limit of liability the disclaimer cites, and the package is under that licence', () => {
  const licence = read('LICENSE');
  assert.match(licence, /Apache License\s+Version 2\.0, January 2004/);
  assert.match(licence, /^ {3}7\. Disclaimer of Warranty\. .*\n(?:.*\n)*?.*on an "AS IS" BASIS,\s+WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND/m);
  assert.match(licence, /^ {3}8\. Limitation of Liability\. (?:.*\n)*?.*shall any Contributor be\s+liable to You for damages/m);
  assert.equal(JSON.parse(read('package.json')).license, 'Apache-2.0');
});

test("the app's page shows the disclaimer whole, in its footer", () => {
  const page = read('app', 'renderer', 'index.html');
  const footer = page.slice(page.indexOf('<footer>'), page.indexOf('</footer>'));
  assert.ok(page.indexOf('<footer>') > page.indexOf('</main>'), 'the footer comes after the screens');
  assert.equal(footer.match(/<p id="disclaimer">([^<]*)<\/p>/)[1], DISCLAIMER);
});

test('the check report shows the disclaimer whole, in its footer', () => {
  const file = { name: 'a.pdf', path: 'a.pdf', bytes: 1, pageCount: 1, sha256: 'a'.repeat(64), record: 'none' };
  const html = reportHtml({ name: 'Check report a v1', title: 'Check report', profile: 'STATE-CIVIL-EFS', check: 'bundle', filingDate: null, appVersion: '0.1.0', sources: [], files: [file], lines: [], counts: {} });
  const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
  assert.ok(footer.includes(`<p>${DISCLAIMER}</p>`));
  // The report's own line stays beside it.
  assert.ok(footer.includes('<p>Court Bundler checks and reports. It files nothing and gives no legal advice. Where a line says "needs a lawyer", a lawyer decides.</p>'));
});

test('the README shows the disclaimer whole, under its own heading, before the licence', () => {
  const readme = read('README.md');
  const at = readme.indexOf('\n## Disclaimer\n');
  assert.ok(at > 0, 'the README has a Disclaimer section');
  const section = readme.slice(at, readme.indexOf('\n## ', at + 1));
  assert.ok(section.includes(`\n${DISCLAIMER}\n`));
  assert.ok(readme.indexOf('\n## Licence\n') > at);
});
