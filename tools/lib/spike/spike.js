'use strict';

// Runs the spike of spec section 4.5 and returns the PC record and the table rows.
// Each row is { step, proves, mark, result, status }, status being pass, fail,
// recorded (the pass mark asks only for a record), needs a person, or waiting.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// Each called through its module, as machine.recordPc, runner.nodeStep and
// electron.steps, so a test can stand in for it.
const machine = require('./pc');
const runner = require('./run');
const electron = require('./electron');
const { NET_CALLS } = require('./net-calls');
const { tamilReorders } = require('./checks');

// Memory pass marks are in 10^9-byte GB, so a figure in MB here is 10^6 bytes.
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const mb = (bytes) => `${Math.round(bytes / 1e6)} MB`;
const SP9_MARK = '60 s or less, peak memory 1.5 GB or less, output 1.1 times the inputs or less';
const sp9Passes = (ms, peak, ratio) => ms <= 60000 && peak <= 1.5e9 && ratio <= 1.1;
// How far a stamp may sit from its design place and still count (spec T1.7 sizes).
const PLACE_MM = 0.5;

async function nodeRows(fixtures, keep) {
  const rows = [];
  const built = await runner.nodeStep('merge-stamp-outline', fixtures, keep);
  const { sp1, sp2, sp3 } = built;
  rows.push({ step: 'SP1', proves: 'Merge 600 pages from 30 files with pdf-lib', mark: 'Time recorded', result: `${sp1.pages} pages from ${sp1.files} files in ${secs(sp1.ms)}, not counting the save`, status: sp1.pages === 600 ? 'recorded' : 'fail' });
  rows.push({ step: 'SP2', proves: 'Stamp all 600 pages at the top right, rotation-aware', mark: 'Time recorded', result: `${sp2.pages} pages in ${secs(sp2.ms)}, not counting the save`, status: sp2.pages === 600 ? 'recorded' : 'fail' });
  rows.push({
    step: 'SP3 (pdf.js)',
    proves: 'Write 30 outline entries by hand-built objects and read them back with pdf.js getOutline()',
    mark: 'All 30 titles and targets correct',
    result: `${sp3.correct} of ${sp3.entries} correct (${sp3.found} read back). Written and saved in ${secs(sp3.writeMs)}, read in ${secs(sp3.readMs)}`,
    status: sp3.correct === 30 && sp3.found === 30 ? 'pass' : 'fail',
  });

  const stamps = await runner.nodeStep('find-stamps', fixtures, keep, built.file);
  const placed = stamps.worstRightMm < PLACE_MM && stamps.worstTopMm < PLACE_MM;
  rows.push({
    step: 'SP5',
    proves: 'Re-read every page with pdf.js and find the stamp',
    mark: `600 of 600 found, each within ${PLACE_MM} mm of its place`,
    result: `${stamps.found} of ${stamps.pages} found in ${secs(stamps.ms)}. Worst placement off by ${stamps.worstRightMm.toFixed(2)} mm from the right edge mark and ${stamps.worstTopMm.toFixed(2)} mm from the top edge mark${stamps.missing.length ? `. Missing: ${stamps.missing.slice(0, 20).join(', ')}` : ''}`,
    status: stamps.found === 600 && placed ? 'pass' : 'fail',
  });

  const run = await runner.nodeStep('pipeline', fixtures, keep);
  const peak = Math.max(run.peakRssSampled, run.peakRssOs);
  rows.push({
    step: 'SP9 (Node)',
    proves: 'Whole pipeline on perf-600, index drawn with pdf-lib',
    mark: SP9_MARK,
    result: `${secs(run.ms)}, peak ${mb(peak)} (rss sampled every 100 ms ${mb(run.peakRssSampled)}, OS peak ${mb(run.peakRssOs)}), output ${mb(run.outputBytes)} for ${mb(run.inputBytes)} in, ${run.ratio.toFixed(3)} times. Lowest free memory ${(run.lowestFreeBytes / 1e9).toFixed(2)} GB`,
    status: sp9Passes(run.ms, peak, run.ratio) ? 'pass' : 'fail',
  });
  return rows;
}

// The Electron steps, each judged from its own value. A value of { error } is a
// failed step, shown with its message, and does not touch the other rows.
const ELECTRON_STEPS = [
  {
    key: 'sp3viewer',
    step: 'SP3 (viewer)',
    proves: "Open the SP3 file in Chromium's PDF viewer and see the 30 bookmarks",
    mark: 'All 30 titles and targets correct',
    judge: (v) => {
      const shot = !v.screenshot
        ? `no screenshot could be taken (${v.screenshotError})`
        : v.screenshotBlank
          ? `the screenshot ${v.screenshot} is blank`
          : `the screenshot is ${v.screenshot}`;
      return {
        result:
          v.read === null
            ? `viewer not read${v.loadError ? ` (load: ${v.loadError})` : ''}, and ${shot}. A person checks the file in Edge`
            : `${v.correct} of 30 correct in the viewer's own bookmark list of ${v.read}, and ${shot}. Edge itself is a person's check`,
        status: v.correct === 30 && v.read === 30 ? 'pass' : 'needs a person',
      };
    },
  },
  {
    key: 'sp4',
    step: 'SP4',
    proves: 'Render a 3-page index with printToPDF and insert it',
    mark: 'Time recorded',
    judge: (v) => ({
      result: `${v.indexPages}-page index${v.indexPages === 3 ? '' : ', not 3,'} rendered in ${secs(v.renderMs)}, inserted in ${secs(v.insertMs)}`,
      status: 'recorded',
    }),
  },
  {
    key: 'sp6',
    step: 'SP6',
    proves: 'Render the same index HTML twice, in two fresh processes, and compare the copied page objects',
    mark: 'Same or not, recorded',
    judge: (v) => ({
      result: `${v.pageObjectsSame ? 'same page objects, so the render cache is not needed' :`page objects differ at byte ${v.firstDifference.offset}, so the render cache is needed`}. The raw files ${v.raw}, rendered ${secs(v.gapMs)} apart`,
      status: 'recorded',
    }),
  },
  {
    key: 'sp7',
    step: 'SP7',
    proves: 'Render the T1.11 description and extract it with pdf.js',
    mark: 'Equal or not, recorded',
    judge: (v) => {
      if (v.equal) return { result: 'equal after NFC', status: 'recorded' };
      const moved = tamilReorders(v.expected, v.extracted);
      const result = moved
        ? `not equal: ${moved.map((m) => `the vowel sign ${m.sign} comes out before its consonant ${m.consonant} in ${m.word}`).join(', ')}, and the text is otherwise equal`
        : `not equal. Extracted ${JSON.stringify(v.extracted)}, code points ${v.extractedPoints.join(' ')}`;
      return { result, status: 'recorded' };
    },
  },
  {
    key: 'sp8',
    step: 'SP8',
    proves: 'Run the glyph probe on a string with one character no installed font covers',
    mark: 'The probe stops the build and names the character',
    judge: (v) => ({
      result: `${v.stopped ? `build stopped: ${v.message}` : 'build not stopped'}${v.written ? ', and a PDF was written' : ''}. The T1.11 description ${v.descriptionPasses ? 'passes the probe' : `fails it: ${v.descriptionMessage}`}`,
      status: v.stopped && /U\+10FFFD/.test(v.message) && !v.written ? 'pass' : 'fail',
    }),
  },
  {
    key: 'sp9electron',
    step: 'SP9 (Electron)',
    proves: 'Whole pipeline on perf-600, index rendered with printToPDF',
    mark: `${SP9_MARK}, memory taken over every Electron process`,
    judge: (v) => {
      const peak = Math.max(v.peakRssMain, v.peakWorkingSetAll);
      return {
        result: `${secs(v.ms)}, peak ${mb(peak)} (main process ${mb(v.peakRssMain)}, all Electron processes ${mb(v.peakWorkingSetAll)}), output ${v.ratio.toFixed(3)} times the inputs, ${v.indexPages}-page index from ${v.renders} renders`,
        status: sp9Passes(v.ms, peak, v.ratio) ? 'pass' : 'fail',
      };
    },
  },
  {
    key: 'sp10',
    step: 'SP10',
    proves: 'Start Electron with net-block.js loaded first, then node:sqlite',
    mark: 'The app starts cleanly with the block in place. node:sqlite works or not, recorded',
    judge: (v) => {
      const calls = Object.entries(v.blocked || {});
      const named = calls.map(([k]) => k).join() === NET_CALLS.map(([k]) => k).join();
      const held = v.blockIntact && named && calls.every(([, ok]) => ok) && v.blockLog === NET_CALLS.length;
      const clean = v.started && v.exit === 0 && v.errors.length === 0;
      return {
        result: `${clean ? 'started cleanly' : `did not start cleanly (exit ${v.exit}, ${v.errors.length} errors)`}, Electron ${v.versions && v.versions.electron}, Node ${v.versions && v.versions.node}. node:sqlite ${v.sqlite}. Block ${held ? 'held' : 'FAILED'}: ${calls.map(([k, ok]) => `${k} ${ok ? 'blocked' : 'NOT blocked'}`).join(', ')}, ${v.blockLog} logged${v.unblocked && v.unblocked.length ? `. Not replaced by the block, so no call was made: ${v.unblocked.join(', ')}` : ''}`,
        status: clean && held ? 'pass' : 'fail',
      };
    },
  },
];

// Rows from the Electron steps' values, keyed as ELECTRON_STEPS.
function electronRowsFrom(values) {
  return ELECTRON_STEPS.map(({ key, step, proves, mark, judge }) => {
    const v = values[key];
    if (!v || v.error) return { step, proves, mark, result: `error: ${v ? v.error : 'no result'}`, status: 'fail' };
    return { step, proves, mark, ...judge(v) };
  });
}

const attempt = (fn) => fn().catch((error) => ({ error: error.message }));

async function electronValues(exe, fixtures, keep, work) {
  let values = await attempt(() => electron.steps(exe, fixtures, keep, work));
  // The steps process writes one result for all its steps. If it wrote none, each
  // of its steps carries that error.
  if (values.error) values = Object.fromEntries(['sp3viewer', 'sp4', 'sp7', 'sp8', 'sp9electron'].map((k) => [k, { error: values.error }]));
  values.sp6 = await attempt(() => electron.sp6(exe, work));
  values.sp10 = await attempt(() => electron.sp10(exe, work));
  return values;
}

// The line printed under the table. The spike removes only fixtures it made.
function closingNote({ keep, generated }) {
  const fixtures = generated ? 'The generated fixtures were removed.' : 'The fixtures folder given was left as it was.';
  return `The outputs stay in ${keep} for a person to open. Remove the folder when done. ${fixtures}`;
}

// opts: { fixtures, keep, electron }. Returns { pc, rows, keep, cancelled, netBlocked, generated }.
// The temporary work folder is removed at the end, except the outputs when they
// were kept there (no --keep), since SP3's file is for a person to open in Edge.
async function runSpike(opts, log = () => {}) {
  // An electron.exe that was named but cannot run stops the spike before any step.
  const exe = opts.electron && path.resolve(opts.electron);
  const waiting = electron.waitingReason(exe);
  if (exe && waiting) throw new Error(waiting);
  const pc = machine.recordPc();
  log({ pc });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-spike-'));
  const keep = opts.keep ? path.resolve(opts.keep) : path.join(work, 'keep');
  fs.mkdirSync(keep, { recursive: true });
  try {
    let fixtures = opts.fixtures && path.resolve(opts.fixtures);
    const generated = !fixtures;
    if (generated) {
      fixtures = path.join(work, 'fixtures');
      await runner.generateWatched(fixtures, ['perf-600']);
    }
    log({ fixtures, keep });

    const rows = await nodeRows(fixtures, keep);
    let cancelled = [];
    let netBlocked = [];
    if (waiting) {
      for (const { step, proves, mark } of ELECTRON_STEPS) rows.push({ step, proves, mark, result: waiting, status: 'waiting' });
    } else {
      const values = await electronValues(exe, fixtures, keep, work);
      rows.push(...electronRowsFrom(values));
      cancelled = values.blocked || [];
      netBlocked = values.netBlocked || [];
    }
    return { pc, rows, keep, cancelled, netBlocked, generated };
  } finally {
    for (const entry of fs.readdirSync(work)) {
      if (path.join(work, entry) !== keep) fs.rmSync(path.join(work, entry), { recursive: true, force: true });
    }
    if (fs.readdirSync(work).length === 0) fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { runSpike, electronRowsFrom, closingNote, ELECTRON_STEPS };
