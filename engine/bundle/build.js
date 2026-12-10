'use strict';

// Builds one bundle file (spec F1): the agreed bundle on Form 21 or the disputed
// bundle on Form 22, each one volume. In order: every input is checked and every
// file read (a refusal writes nothing and renders nothing), the plan is made with
// the renderer given, the file is drawn in memory, the checks a T1 test reads are
// run on it, and only then are the PDF and its build record written, as the next
// version in the output folder.

const fsp = require('node:fs/promises');
const path = require('node:path');
const { Refusal } = require('../exhibits/refusal');
const { checkName, writeVersioned } = require('../exhibits/outputs');
const { openPdf, closePdf } = require('../check/pdf');
const { checkStamps } = require('../check/stamps');
const { checkOwnIndex } = require('../check/vol-index');
const { checkIndexForm } = require('../check/index-form');
const { checkOriginalCopy } = require('../check/orig-copy');
const { checkBookmarkCount } = require('../check/bm-count');
const { checkBookmarkNames } = require('../check/bm-name');
const { checkScope } = require('../check/auth-sections');
const { checkShape, readSource } = require('./documents');
const { planBundle, assemble, finish } = require('./plan');
const { sourceOf } = require('./source');
const { cite } = require('../profiles/state-civil-efs');
const { FORMS } = require('./index-model');

const NAMES = { agreed: 'Agreed Bundle', disputed: 'Disputed Bundle' };

// The checks a T1 test reads, run on the file as built, in the order of F3.
async function checkBuilt(bytes, record) {
  const doc = await openPdf({ data: bytes });
  try {
    return [
      ...(await checkStamps(doc)),
      ...(await checkOwnIndex(doc, record)),
      ...(await checkIndexForm(doc, record)),
      ...(await checkOriginalCopy(doc, record)),
      ...(await checkBookmarkCount(doc, record)),
      ...(await checkBookmarkNames(doc, record)),
      ...checkScope(record),
    ];
  } finally {
    await closePdf(doc);
  }
}

// input:
//   matter               the matter folder, which must exist
//   outputDir, name      the output folder (<matter>/court-bundler-output/) and the
//                        output's name ("Agreed Bundle" or "Disputed Bundle")
//   bundle               "agreed" (Form 21) or "disputed" (Form 22)
//   settings             { cover }: the cover page, on unless set false
//   details              the cover's matter settings: { court, caseNumber, title,
//                        filingParty, firm }, the court line by default the State
//                        Courts'. Each but the court is needed with the cover on.
//   bundleDate           YYYY-MM-DD, printed on the cover and set as the Info dates
//   scope                the scope of agreement, for the agreed bundle
//   documents            [{ id, file, description, date, originalCopy, party,
//                        authenticityDisputedBy }]: party ("Claimant" or
//                        "Defendant") for the disputed bundle only, and
//                        authenticityDisputedBy for the agreed bundle only. An id
//                        is the document's place in the list, from 1, if not given.
//   order                the user's reorder as a list of ids, or none for the
//                        proposed chronological order
// options:
//   renderer             { render({ kind, html, model }) }, resolving with PDF bytes
//
// Resolves with { files: { pdf, record }, form, pageCount, record, checks,
// warnings }: the paths written, the form the index follows ("Form 21" or
// "Form 22"), the build record as written, the check lines the build ran
// ({ ruleId, status, detail }, each with its rule's paragraph, quote and note
// from the profile), and those that are a warn or a fail. Rejects with
// a Refusal ({ code, message, ruleId, file }) and writes nothing.
async function buildBundle(input, { renderer } = {}) {
  if (!renderer || typeof renderer.render !== 'function') throw new TypeError('buildBundle needs a renderer: { render({ kind, html, model }) }');
  const shape = checkShape(input);
  const stat = await fsp.stat(input.matter).catch(() => null);
  if (!stat || !stat.isDirectory()) throw new Refusal('matter', `The matter folder ${input.matter} does not exist. Choose the matter folder again.`);
  const name = checkName(input.name === undefined ? NAMES[shape.bundle] : input.name);

  const documents = [];
  for (const d of shape.documents) {
    const loaded = await readSource(d.file);
    documents.push({ ...d, ...loaded, source: sourceOf(input.matter, d.file, loaded.sha256) });
  }
  const plan = await planBundle({ ...shape, documents }, renderer);
  const pdf = await assemble(plan);
  const { bytes, record } = await finish(pdf, plan);
  const checks = (await checkBuilt(bytes, record)).map(cite);

  const outputDir = input.outputDir || path.join(input.matter, 'court-bundler-output');
  const written = await writeVersioned(outputDir, name, { bytes, record });
  return {
    files: written.files,
    form: FORMS[shape.bundle].label,
    pageCount: pdf.getPageCount(),
    record: written.record,
    checks,
    warnings: checks.filter((l) => l.status === 'warn' || l.status === 'fail'),
  };
}

module.exports = { buildBundle, checkBuilt, NAMES };
