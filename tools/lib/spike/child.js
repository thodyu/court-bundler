'use strict';

// Runs one spike step in its own Node process, so its memory figures are its own.
// It samples process.memoryUsage().rss every 100 ms (spec T1.12) and also reports
// the peak the operating system saw, since a long synchronous stretch can hold
// back the sampling timer. The result is the last line of stdout, as JSON.
//
// Usage: node child.js <step> <fixtures folder> <keep folder> [file]

const steps = require('./steps');

const [step, fixtures, keep, file] = process.argv.slice(2);
const RUN = {
  'merge-stamp-outline': () => steps.mergeStampOutline(fixtures, keep),
  'find-stamps': () => steps.findStamps(file),
  pipeline: () => steps.wholePipeline(fixtures, keep),
};

let peak = 0;
const sample = () => {
  peak = Math.max(peak, process.memoryUsage().rss);
};
sample();
const timer = setInterval(sample, 100);

RUN[step]()
  .then((result) => {
    clearInterval(timer);
    sample();
    const out = { ...result, peakRssSampled: peak, peakRssOs: process.resourceUsage().maxRSS * 1024 };
    process.stdout.write(`SPIKE-RESULT ${JSON.stringify(out)}\n`);
  })
  .catch((error) => {
    clearInterval(timer);
    process.stdout.write(`SPIKE-RESULT ${JSON.stringify({ error: error.stack || String(error) })}\n`);
    process.exitCode = 1;
  });
