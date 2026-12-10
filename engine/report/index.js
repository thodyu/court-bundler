'use strict';

// The pre-filing check report (spec F3). Pure Node, with no Electron import: the
// PDF is printed by a renderer passed in, as the bundle index is
// (app/main/index-renderer.js in the app).
//
//   input.js    what a check is given, checked before any file is read
//   records.js  each file's build record, and when it is not used
//   run.js      checkSubmission: the lines of one submission, in a fixed order
//   html.js     the report as HTML, and its stylesheet
//   glyphs.js   a character no installed font covers, printed as its code point
//
// runCheck checks the submission, prints the report and writes it as a PDF and an
// HTML file into <matter>/court-bundler-output/reports/, named "Check report
// <first file name> v<n>", the next version each time. It writes nothing else
// and never files anything.

const path = require('node:path');
const { writeVersioned } = require('../exhibits/outputs');
const { checkSubmission, STATUSES } = require('./run');
const { reportHtml, STYLESHEET, POLICY, NO_RULE } = require('./html');
const { substituted } = require('./glyphs');

const reportsDir = (matter) => path.join(matter, 'court-bundler-output', 'reports');

// The report printed by the renderer, the page held under its own policy:
// { html, bytes }.
async function print(report, renderer) {
  const html = reportHtml(report);
  const bytes = Buffer.from(await renderer.render({ kind: 'report', html, model: report, policy: POLICY }));
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw new Error('the renderer gave no PDF');
  return { html, bytes };
}

// Prints the report and writes it. A character no installed font covers, which
// the renderer refuses, is printed as its code point with a warn line, and the
// report printed again (glyphs.js). Resolves with { report, outputs }: the
// report as printed and the paths.
async function writeReport(report, matter, renderer) {
  let shown = report;
  let printed;
  try {
    printed = await print(shown, renderer);
  } catch (error) {
    if (!(error && error.code === 'character' && Array.isArray(error.characters) && error.characters.length)) throw error;
    shown = substituted(report, error.characters);
    printed = await print(shown, renderer);
  }
  const { html, bytes } = printed;
  const written = await writeVersioned(reportsDir(matter), shown.name, { bytes, extras: (base) => ({ html: [`${base}.html`, html] }) });
  return { report: shown, outputs: { pdf: written.files.pdf, html: written.files.html } };
}

// input: as checkSubmission takes it. options.renderer: { render({ kind, html,
// model, policy }) }, resolving with PDF bytes. Resolves with the report as
// printed, its outputs added as { pdf, html }. Rejects with a Refusal and writes
// nothing.
async function runCheck(input, { renderer } = {}) {
  if (!renderer || typeof renderer.render !== 'function') throw new TypeError('runCheck needs a renderer: { render({ kind, html, model, policy }) }');
  const { report, outputs } = await writeReport(await checkSubmission(input), input.matter, renderer);
  return { ...report, outputs };
}

module.exports = { runCheck, checkSubmission, writeReport, reportHtml, reportsDir, STYLESHEET, POLICY, NO_RULE, STATUSES };
