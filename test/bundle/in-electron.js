'use strict';

// Runs jobs in one fresh pinned Electron process through electron-main.js, for the
// hand tests of the bundle builder and the check report. Each process is watched
// for free memory and stopped past its time limit, and its session and network
// block must have stopped nothing.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('./helpers');
const { watched } = require('../../tools/lib/spike/run');
const { waitingReason } = require('../../tools/lib/spike/electron');

const ELECTRON = process.env.CB_ELECTRON;
const SKIP = process.env.CI
  ? 'needs Electron, which CI does not have. Run by hand on the build machine'
  : !ELECTRON
    ? 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>'
    : false;
const HARNESS = path.join(__dirname, 'electron-main.js');

// Runs the jobs in one fresh Electron process and returns its result.
async function inElectron(t, jobs, { timeMs = 120000, label = 'bundle build in Electron' } = {}) {
  const reason = waitingReason(ELECTRON);
  assert.equal(reason, null, `the Electron tests cannot run: ${reason}`);
  const dir = h.tempDir(t);
  const files = { jobs: path.join(dir, 'jobs.json'), result: path.join(dir, 'result.json'), data: path.join(dir, 'data') };
  fs.writeFileSync(files.jobs, JSON.stringify(jobs));
  fs.mkdirSync(files.data);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = await watched(ELECTRON, [HARNESS, `--jobs=${files.jobs}`, `--result=${files.result}`, `--data=${files.data}`], { label, env, timeMs });
  assert.ok(fs.existsSync(files.result), `Electron wrote no result (exit ${run.code})\n${run.stderr.slice(-2000)}`);
  const result = JSON.parse(fs.readFileSync(files.result, 'utf8'));
  assert.equal(result.error, undefined, result.error);
  assert.deepEqual(result.blocked, [], 'the session cancelled a request');
  assert.deepEqual(result.netBlocked, [], 'the network block stopped a call');
  return result;
}

module.exports = { SKIP, inElectron };
