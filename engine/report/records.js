'use strict';

// The build record beside a checked file, `<file>.build.json` (spec sections 1.2
// and 2.3). With a record of the check's kind and profile, made for this file,
// the checks compare against it. A file whose SHA-256 differs from the record's
// gets the warn "This file has changed since Court Bundler built it" and is still
// compared, as the spec says. A record that cannot be read, is not JSON, is of the
// other kind or another profile, does not hold what a record holds, lists no
// exhibit, names a page this file does not have (F4 of the review of build issue 19), or
// names another file whose SHA-256 is not this one's, is not used: a warn says
// why, and the file is checked as one with no record. A renamed file, whose
// SHA-256 is its record's, keeps its record. These lines cite no rule, so their
// rule ID is null.

const fsp = require('node:fs/promises');
const path = require('node:path');
const { ID } = require('../profiles/state-civil-efs');
const { count } = require('../check/numbers');

const KINDS = { bundle: 'bundle', affidavit: 'exhibit set' };
const KIND_WORDS = { bundle: 'a bundle file', 'exhibit set': 'an exhibit set' };
const CHECK_WORDS = { bundle: 'a bundle check', affidavit: 'an affidavit check' };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = Number.isInteger;
const text = (v) => typeof v === 'string';

const SHAPES = {
  bundle: (r) =>
    ['agreed', 'disputed'].includes(r.bundle) &&
    isObject(r.index) &&
    whole(r.index.firstPage) &&
    whole(r.index.pageCount) &&
    Array.isArray(r.entries) &&
    r.entries.every((e) => isObject(e) && whole(e.no) && text(e.description) && whole(e.startPage) && text(e.originalCopy)),
  'exhibit set': (r) =>
    text(r.deponent) &&
    text(r.initials) &&
    isObject(r.stamps) &&
    whole(r.stamps.first) &&
    r.stamps.first >= 1 &&
    isObject(r.body) &&
    whole(r.body.pageCount) &&
    r.body.pageCount >= 1 &&
    (r.contents === null || (isObject(r.contents) && whole(r.contents.firstPage) && whole(r.contents.pageCount))) &&
    Array.isArray(r.exhibits) &&
    r.exhibits.every((e) => isObject(e) && text(e.mark) && whole(e.dividerPage) && (text(e.exhibit) || whole(e.exhibit))),
};

// Whether every page the record names is a page of the file, of n pages: a page
// from 1 to n, and a run of pages from its first for its count, at least one. A
// bundle's index may have no pages, where a build left it out (spec section 5.2,
// broken-state), and its first page is still a page of the file.
const page = (p, n) => p >= 1 && p <= n;
const run = (first, count, n) => count >= 1 && page(first, n) && page(first + count - 1, n);
const PAGES = {
  bundle: (r, n) => (r.index.pageCount === 0 ? page(r.index.firstPage, n) : run(r.index.firstPage, r.index.pageCount, n)) && r.entries.every((e) => page(e.startPage, n)),
  'exhibit set': (r, n) =>
    (r.contents === null || run(r.contents.firstPage, r.contents.pageCount, n)) &&
    r.exhibits.every((e) => page(e.dividerPage, n)) &&
    // A body given as a PDF is in the file, and its pages are read.
    (!r.body.source || r.body.pageCount <= n),
};

const warn = (detail) => ({ ruleId: null, status: 'warn', detail });
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

// file: the checked file. check: "bundle" or "affidavit". sha256 and pageCount:
// the file's. Resolves with { record, use, lines }: the record to compare with or
// null, how it was used ("none", "used", "changed" or "not used"), and the lines
// to show.
async function recordFor(file, { check, sha256, pageCount }) {
  const name = `${path.basename(file)}.build.json`;
  const beside = `The build record beside this file, ${name},`;
  const notUsed = (detail) => ({ record: null, use: 'not used', lines: [warn(detail)] });
  let raw;
  try {
    raw = await fsp.readFile(`${file}.build.json`, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { record: null, use: 'none', lines: [] };
    return notUsed(`${beside} cannot be read (${error.code || error.message}), so it was not used.`);
  }
  let r;
  try {
    r = JSON.parse(raw);
  } catch {
    return notUsed(`${beside} cannot be read as JSON, so it was not used.`);
  }
  const kind = KINDS[check];
  const shapeless = notUsed(`${beside} does not hold what a build record of ${KIND_WORDS[kind]} holds, so it was not used.`);
  if (!isObject(r)) return shapeless;
  if (r.kind !== kind && Object.hasOwn(SHAPES, r.kind)) return notUsed(`${beside} is the record of ${KIND_WORDS[r.kind]}, and this is ${CHECK_WORDS[check]}, so it was not used.`);
  if (r.kind === kind && r.profile !== ID) return notUsed(`${beside} is for profile ${r.profile}, not ${ID}, so it was not used.`);
  if (r.kind !== kind || !SHAPES[kind](r) || !isObject(r.output) || !text(r.output.sha256)) return shapeless;
  if (r.output.sha256 !== sha256 && text(r.output.file) && !same(r.output.file, path.basename(file))) return notUsed(`The build record beside this file is for ${r.output.file}, so it was not used.`);
  if (kind === 'exhibit set' && r.exhibits.length === 0) return notUsed(`${beside} lists no exhibit, so it was not used.`);
  if (!PAGES[kind](r, pageCount)) return notUsed(`${beside} gives a page or a count of pages beyond this file's ${count(pageCount, 'page')}, so it was not used.`);
  if (r.output.sha256 === sha256) return { record: r, use: 'used', lines: [] };
  return { record: r, use: 'changed', lines: [warn('This file has changed since Court Bundler built it. Its SHA-256 differs from the one in its build record, so the lines below compare it with the record as built.')] };
}

module.exports = { recordFor };
