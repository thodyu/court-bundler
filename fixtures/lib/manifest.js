'use strict';

// Reads a fixture's committed manifest, fixtures/<name>/manifest.json (spec section 2).

const fs = require('node:fs');
const path = require('node:path');

function readManifest(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', name, 'manifest.json'), 'utf8'));
}

module.exports = { readManifest };
