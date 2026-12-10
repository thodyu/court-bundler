'use strict';

// What a check run is given, checked before any file is read, so a refusal checks
// nothing and writes nothing: one or more PDFs, each chosen once, a bundle check
// or an affidavit check, an intended filing date or none, and the matter folder
// the report is written into. The report's name, "Check report <first file
// name>", must be one a file can take.

const fsp = require('node:fs/promises');
const path = require('node:path');
const { Refusal } = require('../exhibits/refusal');
const { checkName } = require('../exhibits/outputs');
const { isDate } = require('../time/dates');

const CHECKS = ['bundle', 'affidavit'];

const input = (message) => new Refusal('input', message);
const filled = (v) => typeof v === 'string' && v.trim() !== '';
const key = (file) => (process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file));

// input: { matter, files, check, filingDate }. Returns them checked, with the
// report's name.
async function checkInput(i) {
  if (!i || !Array.isArray(i.files) || i.files.length === 0 || !i.files.every(filled)) throw input('Choose at least one PDF to check.');
  if (!CHECKS.includes(i.check)) throw input(`Choose a bundle check or an affidavit check, not ${JSON.stringify(i.check)}.`);
  const filingDate = i.filingDate === undefined || i.filingDate === null ? null : i.filingDate;
  if (filingDate !== null && !isDate(filingDate)) throw input(`The intended filing date ${JSON.stringify(filingDate)} is not a date. Enter it as YYYY-MM-DD, or leave it out.`);
  const seen = new Set();
  for (const f of i.files) {
    if (seen.has(key(f))) throw input(`${path.basename(f)} is chosen twice. Choose each file once.`);
    seen.add(key(f));
  }
  const name = checkName(`Check report ${path.parse(i.files[0]).name}`);
  const stat = filled(i.matter) ? await fsp.stat(i.matter).catch(() => null) : null;
  if (!stat || !stat.isDirectory()) throw new Refusal('matter', `The matter folder ${i.matter} does not exist. Choose the matter folder again.`);
  return { matter: i.matter, files: [...i.files], check: i.check, filingDate, name };
}

module.exports = { checkInput, CHECKS };
