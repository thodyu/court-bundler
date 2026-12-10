'use strict';

// Shared by the event store tests. Every PC name, user name and person here is
// plainly synthetic. Times are fixed so names and folds are the same on every run.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const store = require('../../engine/store');
const { tempDir } = require('../tools/helpers');

// 19 October 2026, 02:00:00.000 UTC.
const T0 = Date.UTC(2026, 9, 19, 2, 0, 0, 0);
const at = (seconds, ms = 0) => T0 + seconds * 1000 + ms;

const PC_A = { pc: 'PC-A', user: 'test-user-a' };
const PC_B = { pc: 'PC-B', user: 'test-user-b' };
const PC_C = { pc: 'PC-C', user: 'test-user-c' };

const DEPONENT = 'Test Alpha Kappa';

// A matter folder with no events yet.
function newMatter(t) {
  const matter = path.join(tempDir(t), 'Matter 1');
  fs.mkdirSync(matter);
  return matter;
}

// The matter as T2.5 leaves it: TAK-1 to TAK-11 assigned from PC-A.
async function matterAfterT25(t) {
  const matter = newMatter(t);
  for (let n = 1; n <= 11; n += 1) {
    await store.recordMatterEvent(
      matter,
      { type: 'mark.assign', deponent: DEPONENT, exhibit: `aff-1-exhibit-${n}`, mark: `TAK-${n}` },
      { ...PC_A, now: at(n) },
    );
  }
  return matter;
}

// The state with its report of skipped files cleared, to compare two folds
// whose folders differ only in what was skipped.
const withoutSkipped = (state) => ({ ...state, skipped: [] });

// Runs a Node script and resolves with its exit code, signal and output.
function run(script, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, script), ...args]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

// The last line of a child's stdout, as JSON.
function lastJson(r) {
  const lines = r.stdout.trim().split(/\r?\n/);
  try {
    return JSON.parse(lines[lines.length - 1]);
  } catch {
    throw new Error(`no JSON result (exit ${r.code})\n${r.stdout}${r.stderr}`);
  }
}

// Waits until a file exists, polling every 5 ms, or fails after the limit.
async function waitFor(file, limitMs = 20000) {
  const until = Date.now() + limitMs;
  while (!fs.existsSync(file)) {
    if (Date.now() > until) throw new Error(`timed out waiting for ${path.basename(file)}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

module.exports = { tempDir, T0, at, PC_A, PC_B, PC_C, DEPONENT, newMatter, matterAfterT25, withoutSkipped, run, lastJson, waitFor };
