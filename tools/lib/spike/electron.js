'use strict';

// The parent side of the spike's Electron steps. They run only with the pinned
// Electron: tools/electron-pin.json must exist, and the electron.exe given must
// hash to the pin's electronExeSha256. Nothing is downloaded.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
// Called as runner.watched, so a test can stand in for it.
const runner = require('./run');
const { indexHtml } = require('./index-html');
const { sleep, STEP_MARK } = require('./checks');
const { readManifest } = require('../../../fixtures/lib/manifest');

const PIN = path.join(__dirname, '..', '..', 'electron-pin.json');
const APP = path.join(__dirname, '..', '..', 'spike-electron');

// Hashes a file in 1 MB reads, without holding it whole.
function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const buf = Buffer.alloc(1 << 20);
  const fd = fs.openSync(file, 'r');
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) hash.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

// Why the Electron steps cannot run yet, or null when they can.
function waitingReason(exe, pinPath = PIN) {
  if (!fs.existsSync(pinPath)) return 'waiting: tools/electron-pin.json does not exist yet';
  if (!exe) return 'waiting: pass --electron <path to the pinned electron.exe>';
  if (!fs.existsSync(exe)) return `refused: ${exe} does not exist`;
  if (!fs.statSync(exe).isFile()) return `refused: ${exe} is not a file`;
  let pin;
  try {
    pin = JSON.parse(fs.readFileSync(pinPath, 'utf8'));
  } catch (error) {
    return `refused: tools/electron-pin.json is not JSON (${error.message})`;
  }
  if (sha256File(exe) !== (pin && pin.electronExeSha256)) return `refused: ${exe} does not match the pinned hash in tools/electron-pin.json`;
  return null;
}

// The longest an Electron process of the spike may run before it is stopped, as
// for low memory. The steps process has this limit for each of its five steps,
// timed from the STEP_MARK line it prints as each starts.
const ELECTRON_STEP_MS = 120000;

// Runs one of the spike's Electron scripts, never as plain Node. stepMark is
// passed to watched for a script that runs several steps.
function runElectron(exe, script, args, label, stepMark) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return runner.watched(exe, [path.join(APP, script), ...args], { label, env, timeMs: ELECTRON_STEP_MS, stepMark });
}

function readResult(file, label, run) {
  if (!fs.existsSync(file)) throw new Error(`${label} wrote no result (exit ${run.code})\n${run.stderr.slice(-2000)}`);
  const result = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (result.error) throw new Error(`${label} failed: ${result.error}`);
  return result;
}

// Copies the pages of a PDF into a fresh document and saves it without object
// streams, so two renders can be compared by their page objects alone, without
// the renderer's Info dictionary, trailer ID or metadata.
async function pageObjects(bytes) {
  const src = await PDFDocument.load(bytes, { updateMetadata: false });
  const dst = await PDFDocument.create({ updateMetadata: false });
  for (const page of await dst.copyPages(src, src.getPageIndices())) dst.addPage(page);
  return Buffer.from(await dst.save({ useObjectStreams: false }));
}

// printToPDF writes CreationDate and ModDate to the second, so two renders a
// second or more apart differ there even when nothing else does.
const DATES = /\/(CreationDate|ModDate)\s*\(D:[^)]*\)/g;
function compareRaw(a, b) {
  if (a.equals(b)) return 'identical';
  const undated = (buf) => buf.toString('latin1').replace(DATES, '/$1 ()');
  return undated(a) === undated(b) ? 'differ only in their dates' : 'differ beyond their dates';
}

async function comparePageObjects(a, b) {
  // Compared before loading, since loading may take over the input's memory.
  const raw = compareRaw(Buffer.from(a), Buffer.from(b));
  const [pa, pb] = [await pageObjects(a), await pageObjects(b)];
  const same = pa.equals(pb);
  let firstDifference = null;
  if (!same) {
    let i = 0;
    while (i < pa.length && pa[i] === pb[i]) i++;
    firstDifference = { offset: i, a: pa.subarray(Math.max(0, i - 40), i + 40).toString('latin1'), b: pb.subarray(Math.max(0, i - 40), i + 40).toString('latin1') };
  }
  return { raw, pageObjectsSame: same, firstDifference };
}

// The least time between the two renders of SP6, so their dates differ.
const SP6_GAP_MS = 2000;

// SP6: the same index HTML rendered in two fresh Electron processes, at least
// SP6_GAP_MS apart, so that a match of the raw files is not one of the clock.
// wait(ms) is the pause between them, given so a test can stand in for it.
async function sp6(exe, work, { wait = sleep } = {}) {
  const rows = readManifest('perf-600').documents.map((d, i) => ({ no: i + 1, description: d.description, originalCopy: d.originalCopy, page: 4 + 20 * i }));
  const html = path.join(work, 'sp6-index.html');
  fs.writeFileSync(html, indexHtml({ scope: readManifest('state-agreed').scope, rows }));
  const outs = [];
  const done = [];
  for (const run of ['a', 'b']) {
    if (run === 'b') await wait(SP6_GAP_MS);
    const out = path.join(work, `sp6-${run}.pdf`);
    const data = fs.mkdtempSync(path.join(work, `sp6-${run}-data-`));
    const r = await runElectron(exe, 'main.js', ['--mode=render', `--html=${html}`, `--out=${out}`, `--data=${data}`], `SP6 render ${run}`);
    if (!fs.existsSync(out)) throw new Error(`SP6 render ${run} wrote no PDF (exit ${r.code})\n${r.stderr.slice(-2000)}`);
    outs.push(fs.readFileSync(out));
    done.push(Date.now());
  }
  return { ...(await comparePageObjects(outs[0], outs[1])), gapMs: done[1] - done[0] };
}

async function sp10(exe, work) {
  const result = path.join(work, 'sp10.json');
  const data = fs.mkdtempSync(path.join(work, 'sp10-data-'));
  const run = await runElectron(exe, 'sp10.js', [`--result=${result}`, `--data=${data}`], 'SP10');
  return { ...readResult(result, 'SP10', run), exit: run.code, stderr: run.stderr.trim().slice(-2000) };
}

async function steps(exe, fixtures, keep, work) {
  const result = path.join(work, 'steps.json');
  const data = fs.mkdtempSync(path.join(work, 'steps-data-'));
  const run = await runElectron(exe, 'main.js', ['--mode=steps', `--fixtures=${fixtures}`, `--keep=${keep}`, `--data=${data}`, `--result=${result}`], 'Electron steps', STEP_MARK);
  return readResult(result, 'Electron steps', run);
}

module.exports = { waitingReason, sp6, sp10, steps, comparePageObjects, SP6_GAP_MS, ELECTRON_STEP_MS };
