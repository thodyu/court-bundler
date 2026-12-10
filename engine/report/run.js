'use strict';

// The check run of F3 on one submission, as a bundle check or an affidavit check,
// against profile STATE-CIVIL-EFS. Pure Node, with no Electron import. Each file is
// read once, refused if it cannot be read as a PDF or if a stream or its content
// decodes past the cap, matched with its build record, and checked. A file over
// the size limit on its own is not read, and fails the size line. A
// password-protected file is found before pdf.js opens it, is not checked, and
// gets one line for a person. Its lines come in the order of the table in spec
// section 2.3, then the submission's: ST-LIMIT-DOCS, ST-LIMIT-SIZE and, when a
// limit fails, ST-LIMIT-NOTICE. Files keep the order given, so the same
// submission always gives the same lines.
// Nothing is written, and every file is only read.
//
// Each line is { file, fileIndex, check, ruleId, status, detail, paragraph, quote,
// note } and what its check adds: the page of a stamp line, the pages of an
// ST-DPI line, and the confirm flag, the date and the option of ST-LIMIT-NOTICE.
// fileIndex is the file's place in the submission, from 0, and file its name as
// the report shows it, both null for a line of the submission. A file's name is
// its own, or, where two files of the submission share it, its path in the matter
// folder, or its full path outside it (F3 of the review of build issue 19). paragraph, quote
// and note come from the profile, and are null for a line that cites no rule.

const fsp = require('node:fs/promises');
const path = require('node:path');
const profile = require('../profiles/state-civil-efs');
const { version } = require('../../package.json');
const { Refusal } = require('../exhibits/refusal');
const { loadPdf } = require('../exhibits/inputs');
const { sha256 } = require('../bundle/output');
const { readMatter } = require('../store');
const check = require('../check');
const { refuseOverCap } = require('../check/decode-cap');
const { checkInput } = require('./input');
const { recordFor } = require('./records');
const { count, megabytes } = require('../check/numbers');

const PAGE = 'Stamp at the top right, equal to the PDF page number';
const PAGES = 'Pages per document';
const DPI = 'Scan resolution';

// The steps of each kind of check for one file: the check's name in section
// 2.3's table, or a function of the line for a step that gives two kinds of line,
// the rule it cites, and the step. c holds doc (pdf.js), pdf (pdf-lib), record
// and state.
const STEPS = {
  bundle: [
    [PAGE, 'ST-PAGE', (c) => check.checkStamps(c.doc)],
    ['Bookmark count equals index references', 'ST-BM-COUNT', (c) => check.checkBookmarkCount(c.doc, c.record)],
    ['Bookmark names equal index references', 'ST-BM-NAME', (c) => check.checkBookmarkNames(c.doc, c.record)],
    ['Each bundle file has its own index', 'ST-VOL-INDEX', (c) => check.checkOwnIndex(c.doc, c.record)],
    ['The index is on the form', 'ST-INDEX-FORM', (c) => check.checkIndexForm(c.doc, c.record)],
    ['Each index row says original or copy', 'ST-ORIG-COPY', (c) => check.checkOriginalCopy(c.doc, c.record)],
    ['Index of all volumes at the start of Volume I', 'ST-VOL-INDEX', () => check.allVolumesLine()],
    [(l) => (l.status === 'needs a lawyer' ? 'The content of the scope and of the sections of authenticity' : 'Scope of agreement stated'), 'ST-AUTH-SECTIONS', (c) => check.checkScope(c.record)],
    [PAGES, 'ST-LIMIT-PAGES', (c) => check.checkPageCount(c.doc.numPages)],
    [DPI, 'ST-DPI', (c) => check.checkDpi(c.doc, c.pdf)],
    ['Relevance of documents', 'ST-RELEVANCE', () => check.relevanceLine()],
    ['Order of documents', 'ST-BUNDLE-GENERAL', () => check.orderLine()],
  ],
  affidavit: [
    [PAGE, 'ST-EXH-PAGE', (c) => check.checkStamps(c.doc, { ruleId: 'ST-EXH-PAGE', first: c.record ? c.record.stamps.first : 1 })],
    ['Contents table before the first exhibit', 'ST-EXH-TOC', (c) => check.checkContents(c.doc, c.record)],
    ['Each exhibit has a dividing sheet', 'ST-EXH-DIVIDER', (c) => check.checkDividers(c.doc, c.record)],
    ['Each exhibit is bookmarked with its mark', 'ST-EXH-BM', (c) => check.checkBookmarks(c.doc, c.record)],
    ["Exhibit marks run on across the deponent's affidavits", 'ST-EXH-RUN', (c) => check.checkRun(c.state, c.record)],
    ['Exhibits follow the order of first reference', 'ST-EXH-ORDER', (c) => check.checkOrder(c.doc, c.record)],
    [PAGES, 'ST-LIMIT-PAGES', (c) => check.checkPageCount(c.doc.numPages)],
    [DPI, 'ST-DPI', (c) => check.checkDpi(c.doc, c.pdf)],
  ],
};

const STATUSES = ['fail', 'warn', 'needs a lawyer', 'needs a person', 'not triggered', 'pass'];

// The count of each status among the lines.
const countsOf = (lines) => Object.fromEntries(STATUSES.map((s) => [s, lines.filter((l) => l.status === s).length]));

// A check's line as the report shows it, with the rule it cites. at: the file's
// { name, index }, or null for a line of the submission.
function cited(line, name, at) {
  return {
    file: at ? at.name : null,
    fileIndex: at ? at.index : null,
    check: typeof name === 'function' ? name(line) : name,
    ...profile.cite(line),
  };
}

const caseless = process.platform === 'win32';
const nameKey = (file) => (caseless ? path.basename(file).toLowerCase() : path.basename(file));

// The name the report shows for each file: its own, or, where two files share
// it, its path in the matter folder, or its full path when it is outside.
function shownNames(files, matter) {
  const times = new Map();
  for (const f of files) times.set(nameKey(f), (times.get(nameKey(f)) || 0) + 1);
  return files.map((f) => {
    if (times.get(nameKey(f)) === 1) return path.basename(f);
    const inMatter = path.relative(path.resolve(matter), path.resolve(f));
    return inMatter && !path.isAbsolute(inMatter) && inMatter.split(path.sep)[0] !== '..' ? inMatter : path.resolve(f);
  });
}

// A step's lines, or, when it throws, one line for a person naming the step and
// the file, so one check that cannot run never stops the report (F4 of the
// review of build issue 19).
async function stepLines(step, c, { label, ruleId, name }) {
  try {
    return await step(c);
  } catch (error) {
    const line = { ruleId, status: 'needs a person' };
    const check = typeof label === 'function' ? label(line) : label;
    return [{ ...line, detail: `Court Bundler could not run the check "${check}" on ${name} (${error.message}). A person checks it.` }];
  }
}

// Reads and checks one file. at: its { name, index }. Resolves with its lines and
// what the submission's lines need of it.
async function checkFile(file, kind, state, at) {
  const { name } = at;
  const unreadable = (error) => new Refusal('unreadable', `${name} cannot be read (${error.code || error.message})`, { file });
  // A file over the size limit on its own fails it, and is not read (F7 of the
  // review of build issue 19): Node reads no file over 2 GiB, and its size is all the
  // submission's line needs.
  let size;
  try {
    ({ size } = await fsp.stat(file));
  } catch (error) {
    throw unreadable(error);
  }
  const { bytes: most, bytesPerMegabyte, megabytes: limit } = profile.LIMITS;
  if (size > most) {
    const line = { ruleId: null, status: 'needs a person', detail: `Not read: it is ${megabytes(size, bytesPerMegabyte)} MB (${count(size)} bytes) on its own, over the ${count(limit)} MB limit of a submission, so its other checks were not run.` };
    return { lines: [cited(line, 'The file read', at)], file: { name, path: file, bytes: size, pageCount: null, sha256: null, record: 'not read' } };
  }
  let bytes;
  try {
    bytes = await fsp.readFile(file);
  } catch (error) {
    throw unreadable(error);
  }
  const hash = sha256(bytes);
  let found;
  try {
    ({ found } = await loadPdf(bytes, file, async (doc, pdf) => {
      refuseOverCap(pdf, file);
      const { record, use, lines: recordLines } = await recordFor(file, { check: kind, sha256: hash, pageCount: doc.numPages });
      const c = { doc, pdf, record, state };
      const lines = recordLines.map((l) => cited(l, 'Build record', at));
      for (const [label, ruleId, step] of STEPS[kind]) for (const l of await stepLines(step, c, { label, ruleId, name })) lines.push(cited(l, label, at));
      return { lines, use, pageCount: doc.numPages };
    }));
  } catch (error) {
    // A password-protected file is not read, and the rest of the submission is
    // still checked.
    if (!error.encrypted) throw error;
    const line = { ruleId: null, status: 'needs a person', detail: `Not read: ${name} is password-protected, so its checks were not run. Remove the password and check it again.` };
    return { lines: [cited(line, 'The file read', at)], file: { name, path: file, bytes: bytes.length, pageCount: null, sha256: hash, record: 'not read' } };
  }
  return { lines: found.lines, file: { name, path: file, bytes: bytes.length, pageCount: found.pageCount, sha256: hash, record: found.use } };
}

// input: { matter, files, check: "bundle" | "affidavit", filingDate: YYYY-MM-DD or
// none }. Resolves with the report as data: its title and name, the profile, the
// check, the filing date, the app version, the pages the lines' rules were read
// from, each file ({ name, path, bytes, pageCount, sha256, record }, with
// pageCount null and record "not read" for a file over the size limit or
// password-protected, and sha256 null too for the first), the lines and the count
// of each status. Rejects with a Refusal ({ code, message, ruleId, file }).
async function checkSubmission(input) {
  const given = await checkInput(input);
  const state = given.check === 'affidavit' ? await readMatter(given.matter) : null;
  const lines = [];
  const files = [];
  const names = shownNames(given.files, given.matter);
  for (const [index, file] of given.files.entries()) {
    const got = await checkFile(file, given.check, state, { name: names[index], index });
    lines.push(...got.lines);
    files.push(got.file);
  }
  const limits = [
    ...check.checkDocumentCount(files.length).map((l) => cited(l, 'Documents per submission', null)),
    ...check.checkSize(files.reduce((n, f) => n + f.bytes, 0)).map((l) => cited(l, 'Size per submission', null)),
  ];
  const notice = check.checkNotice({
    limitLines: [...lines.filter((l) => l.ruleId === 'ST-LIMIT-PAGES'), ...limits],
    files: files.map((f) => ({ name: f.name, pageCount: f.pageCount, bytes: f.bytes })),
    filingDate: given.filingDate,
  });
  lines.push(...limits, ...notice.map((l) => cited(l, 'Notice to the Registrar', null)));
  const counts = countsOf(lines);
  return {
    title: 'Check report',
    name: given.name,
    profile: profile.ID,
    check: given.check,
    filingDate: given.filingDate,
    appVersion: version,
    sources: profile.SOURCES.filter((page) => lines.some((l) => l.ruleId && profile.rule(l.ruleId).page === page)),
    files,
    lines,
    counts,
  };
}

module.exports = { checkSubmission, countsOf, STATUSES };
