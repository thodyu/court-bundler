'use strict';

// The second process of T0.8. It lists the events folder every <every> ms (1 ms in
// T0.8) and reads each event file the first time it sees its final name. A file
// whose content is not a complete event when first read is recorded as bad. It
// spins for each pause, since a timer on Windows can sleep far longer than 1 ms.
//
// Usage: node lister.js <events folder> <control folder> <every>
// It first times BASELINE polls of the folder, then writes <control>/ready holding
// their mean in ms as {"baseline": n}. Once <control>/stop exists it lists the
// folder one last time, so it sees every event written before the stop, and stops.
// Its result is the last line of stdout, as JSON, with the polls it made and the
// time they took, so a test can check the poll ran as often as asked.

const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { parseEventFileName } = require('../../engine/store/names');

const [dir, control, every] = process.argv.slice(2);
const BASELINE = 200;
const seen = new Set();
const bad = [];
let polls = 0;

function pause() {
  const until = performance.now() + Number(every);
  while (performance.now() < until) {
    // Spin until the next poll.
  }
}

// The baseline polls list the folder as the real ones do, and read nothing.
const timing = performance.now();
for (let i = 0; i < BASELINE; i += 1) {
  try {
    fs.readdirSync(dir);
  } catch {
    // The folder is not there yet.
  }
  pause();
}
const baseline = (performance.now() - timing) / BASELINE;
// Renamed into place, so the test never reads it half written.
fs.writeFileSync(path.join(control, 'ready.part'), JSON.stringify({ baseline }));
fs.renameSync(path.join(control, 'ready.part'), path.join(control, 'ready'));
const started = performance.now();
for (;;) {
  const stopping = fs.existsSync(path.join(control, 'stop'));
  polls += 1;
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    // The folder is not there yet.
  }
  for (const name of names) {
    if (!parseEventFileName(name) || seen.has(name)) continue;
    seen.add(name);
    let text;
    try {
      text = fs.readFileSync(path.join(dir, name), 'utf8');
    } catch (error) {
      bad.push({ name, reason: `read failed: ${error.code}` });
      continue;
    }
    try {
      const event = JSON.parse(text);
      if (event.value.text.length !== event.value.size) bad.push({ name, reason: 'short content' });
    } catch {
      bad.push({ name, reason: `incomplete, ${text.length} characters` });
    }
  }
  if (stopping) break;
  pause();
}
const ms = performance.now() - started;
process.stdout.write(`${JSON.stringify({ seen: [...seen], bad, polls, ms })}\n`);
