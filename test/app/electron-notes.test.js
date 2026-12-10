'use strict';

// Three facts of the pinned Electron that docs/notes/libraries.md states, run in
// it by hand: CB_ELECTRON names the pinned electron.exe, which is checked
// against tools/electron-pin.json first.
//
//   - an ELECTRON_RUN_AS_NODE that is set to an empty value still makes
//     electron.exe run as Node, so a harness removes the variable
//   - Chromium makes an empty <GUID>.tmp in the temporary folder named by TEMP
//     at start for a window, and removes it when the window is destroyed
//   - printToPDF writes its own CreationDate and ModDate, to the second, so two
//     prints 2.1 s apart differ in both

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { watched } = require('../../tools/lib/spike/run');
const { waitingReason } = require('../../tools/lib/spike/electron');
const { tempDir } = require('../tools/helpers');

const ELECTRON = process.env.CB_ELECTRON;
const SKIP = process.env.CI ? 'needs Electron, which CI does not have. Run by hand on the build machine' : !ELECTRON ? 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>' : false;
const MAIN = path.join(__dirname, 'electron-notes-main.js');

async function probe(t, probeName, env, extra = []) {
  assert.equal(waitingReason(ELECTRON), null, 'CB_ELECTRON must be the pinned electron.exe');
  const dir = tempDir(t);
  const result = path.join(dir, 'result.json');
  const r = await watched(ELECTRON, [MAIN, `--result=${result}`, `--probe=${probeName}`, ...extra], { label: `electron notes (${probeName})`, env, timeMs: 60000 });
  assert.ok(fs.existsSync(result), `no result (exit ${r.code})\n${r.stderr.slice(-2000)}`);
  return JSON.parse(fs.readFileSync(result, 'utf8'));
}

test('ELECTRON_RUN_AS_NODE set to an empty value still runs electron.exe as Node, and removed it runs as the browser process', { skip: SKIP }, async (t) => {
  const withEmpty = { ...process.env, ELECTRON_RUN_AS_NODE: '' };
  const removed = { ...process.env };
  delete removed.ELECTRON_RUN_AS_NODE;
  assert.deepEqual(await probe(t, 'type', withEmpty), { type: 'undefined', electron: 'MODULE_NOT_FOUND' });
  assert.deepEqual(await probe(t, 'type', removed), { type: 'browser', electron: 'object' });
});

test('Chromium makes an empty <GUID>.tmp in the folder TEMP names for a window and removes it when the window is destroyed', { skip: SKIP }, async (t) => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const temp = tempDir(t);
  const out = await probe(t, 'tmp', env, [`--temp=${temp}`]);
  assert.equal(out.error, undefined, out.error);
  assert.equal(out.type, 'browser');
  assert.equal(out.open.length, 1, JSON.stringify(out.open));
  assert.match(out.open[0].name, /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\.tmp$/i);
  assert.equal(out.open[0].bytes, 0);
  assert.deepEqual(out.closed, []);
});

test('printToPDF writes a CreationDate and a ModDate of its own, to the second', { skip: SKIP }, async (t) => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const out = await probe(t, 'print', env);
  assert.equal(out.error, undefined, out.error);
  for (const dates of [out.first, out.second]) {
    assert.equal(dates.length, 2);
    for (const date of dates) assert.match(date, /^D:\d{14}/);
  }
  assert.notEqual(out.first[0], out.second[0]);
  assert.notEqual(out.first[1], out.second[1]);
});
