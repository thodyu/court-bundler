'use strict';

// Spike step SP10: Electron's main process with the network block loaded first,
// then node:sqlite. Writes its result as JSON to the file named by --result=.
// Run: electron.exe tools/spike-electron/sp10.js --result=<file> --data=<folder>

const block = require('./net-block');
const fs = require('node:fs');
const { app } = require('electron');
const { arg, useDataFolder } = require('./args');
const { NET_CALLS, unblocked } = require('../lib/spike/net-calls');

const resultFile = arg('result');
useDataFolder(app);

const result = { started: false, errors: [] };
process.on('uncaughtException', (e) => result.errors.push(String(e && e.stack)));

app.whenReady().then(async () => {
  result.started = true;
  result.versions = { electron: process.versions.electron, node: process.versions.node, chrome: process.versions.chrome };
  // The block's own check, and a list kept apart from it that also sees a
  // function the block never covered.
  result.unblocked = unblocked();
  result.blockIntact = block.intact() && result.unblocked.length === 0;
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (k TEXT PRIMARY KEY, v INTEGER)');
    db.prepare('INSERT INTO t VALUES (?, ?)').run('a', 41);
    const row = db.prepare('SELECT v + 1 AS v FROM t WHERE k = ?').get('a');
    db.close();
    result.sqlite = row && row.v === 42 ? 'works' : `wrong result ${JSON.stringify(row)}`;
  } catch (e) {
    result.sqlite = `fails: ${e.message}`;
  }
  // Each call is tried only while the block is intact, so a broken or incomplete
  // block is reported without a call being made.
  result.blocked = {};
  if (result.blockIntact) {
    for (const [name, call] of NET_CALLS) {
      // Only the block's own error counts. A refused connection would mean the
      // call got past the block.
      try {
        await call();
        result.blocked[name] = false;
      } catch (error) {
        result.blocked[name] = /^network blocked/.test(String(error && error.message));
      }
    }
  }
  result.blockLog = block.log.length;
  fs.writeFileSync(resultFile, JSON.stringify(result));
  app.quit();
});
