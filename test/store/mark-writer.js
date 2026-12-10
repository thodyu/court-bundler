'use strict';

// One of the two writers of T2.4. It opens the matter with its own cache, reads
// the next mark from the register, writes read-done-<PC name> in the handshake
// folder, waits until the other writer's file exists, then assigns the mark to
// its exhibit. So both read before either writes, on every run.
//
// Usage: node mark-writer.js <matter> <handshake folder> <cache folder> <PC name> <other PC name> <exhibit> <time in ms>
// Its result is the last line of stdout, as JSON.

const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const { DEPONENT, waitFor } = require('./helpers');

const [matter, handshake, cacheDir, pc, other, exhibit, now] = process.argv.slice(2);
const who = { pc, user: `test-user-${pc.slice(-1).toLowerCase()}`, now: Number(now) };

(async () => {
  const { state } = await store.openMatter(matter, { cacheDir });
  const mark = store.nextMark(state, DEPONENT, 'TAK');
  fs.writeFileSync(path.join(handshake, `read-done-${pc}`), '');
  await waitFor(path.join(handshake, `read-done-${other}`));
  const file = await store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit, mark }, who);
  process.stdout.write(`${JSON.stringify({ mark, file })}\n`);
})().catch((error) => {
  process.stdout.write(`${JSON.stringify({ error: error.stack })}\n`);
  process.exitCode = 1;
});
