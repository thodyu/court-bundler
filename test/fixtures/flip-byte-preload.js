'use strict';

// Loaded into a child process with NODE_OPTIONS=--require. When the generator moves
// the fixture named in CB_FLIP_FIXTURE into place, it changes the last byte of the
// file CB_FLIP_FILE in it, so a test can give the generator code that changed one
// byte of one file, and no more.

const fs = require('node:fs');
const path = require('node:path');

const rename = fs.renameSync;
fs.renameSync = function renameSync(from, to) {
  if (path.basename(to) === process.env.CB_FLIP_FIXTURE) {
    const file = path.join(from, process.env.CB_FLIP_FILE);
    const bytes = fs.readFileSync(file);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(file, bytes);
  }
  return rename.apply(this, arguments);
};
