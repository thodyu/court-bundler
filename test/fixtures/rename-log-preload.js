'use strict';

// Loaded into a child process with NODE_OPTIONS=--require. It appends to the file
// CB_RENAME_LOG the folder the generator moves each finished fixture into, one per
// line, so a test can see where a run built its fixtures.

const fs = require('node:fs');

const rename = fs.renameSync;
fs.renameSync = function renameSync(from, to) {
  fs.appendFileSync(process.env.CB_RENAME_LOG, `${to}\n`);
  return rename.apply(this, arguments);
};
