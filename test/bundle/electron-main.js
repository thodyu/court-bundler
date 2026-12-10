'use strict';

// The Electron main process of the hand tests of the bundle builder and the check
// report (test/bundle/electron.test.js, test/report/electron.test.js). It starts
// as the app's main process does (app/main/start.js), with the network block
// loaded first, then runs each job of --jobs with the real index renderer and
// writes what each gave to --result as JSON. It runs only in the pinned
// Electron, by hand on the build machine.
//
//   electron.exe test/bundle/electron-main.js --jobs=<json file> --result=<json file> --data=<folder>
//
// A job is buildBundle's input, or { check } with runCheck's input, whose files,
// when it names none, are the PDFs the jobs before it built. For each job the
// result holds the build's files, record, checks and warnings, or the check's
// lines, counts and outputs, or its refusal, with the time it took and the peak
// memory: process.memoryUsage().rss of this main process sampled every 100 ms
// (spec T1.12), the OS's own peak of it, and the sum over every Electron process.

require('../../app/main/net-block').blockElectron(require('electron'));
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const electron = require('electron');
const { beforeReady, whenReady, NO_PROXY } = require('../../app/main/start');
const { blockLog } = require('../../app/main/session');
const block = require('../../app/main/net-block');
const { buildBundle } = require('../../engine/bundle');
const { runCheck } = require('../../engine/report');

const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').slice(name.length + 3);

const data = arg('data');
if (!data || !path.isAbsolute(data)) throw new Error('--data=<absolute temporary folder> is required');
electron.app.commandLine.appendSwitch(NO_PROXY);
beforeReady(electron, { userData: path.join(data, 'user-data'), temp: path.join(data, 'tmp') });
electron.app.setPath('crashDumps', path.join(data, 'crash-dumps'));
electron.app.setAppLogsPath(path.join(data, 'logs'));
electron.app.on('window-all-closed', () => {});

async function run(job, renderer, before) {
  let peakRss = process.memoryUsage().rss;
  let peakAll = 0;
  const sample = () => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    peakAll = Math.max(peakAll, electron.app.getAppMetrics().reduce((s, m) => s + m.memory.workingSetSize * 1024, 0));
  };
  const sampler = setInterval(sample, 100);
  const started = performance.now();
  let result;
  try {
    if (job.check) {
      const files = job.check.files || before.filter((b) => b.ok && b.files).map((b) => b.files.pdf);
      const r = await runCheck({ ...job.check, files }, { renderer });
      result = { ok: true, lines: r.lines, counts: r.counts, outputs: r.outputs, name: r.name };
    } else {
      const r = await buildBundle(job, { renderer });
      result = { ok: true, files: r.files, record: r.record, checks: r.checks, warnings: r.warnings, pageCount: r.pageCount };
    }
  } catch (error) {
    result = { ok: false, error: { name: error.name, code: error.code, message: error.message, characters: error.characters } };
  } finally {
    clearInterval(sampler);
    sample();
  }
  return { ...result, ms: performance.now() - started, peakRss, peakAll };
}

electron.app.whenReady().then(async () => {
  const out = { electron: process.versions.electron, jobs: [] };
  try {
    const renderer = whenReady(electron);
    for (const job of JSON.parse(fs.readFileSync(arg('jobs'), 'utf8'))) {
      const result = await run(job, renderer, out.jobs);
      // The OS's peak for this process so far, in bytes.
      out.jobs.push({ ...result, osPeakRss: process.resourceUsage().maxRSS * 1024 });
    }
  } catch (error) {
    out.error = String(error && error.stack);
  }
  out.blocked = blockLog;
  out.netBlocked = block.log;
  fs.writeFileSync(arg('result'), JSON.stringify(out));
  electron.app.exit(0);
});
