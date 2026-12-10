'use strict';

// The fixtures that are sets of source documents: each manifest entry becomes one
// PDF. An affidavit fixture's body or bodies and its exhibits are entries too.

const fs = require('node:fs');
const path = require('node:path');
const { makeDocument, needsPoppler } = require('../documents');

// The entries of a manifest that are files to make, in manifest order.
function entriesOf(manifest) {
  if (manifest.documents) return manifest.documents;
  const bodies = manifest.bodies || (manifest.body ? [manifest.body] : []);
  return [...bodies, ...(manifest.exhibits || [])];
}

async function documentSet({ seed, dir, manifest }) {
  for (const doc of entriesOf(manifest)) {
    fs.writeFileSync(path.join(dir, doc.file), await makeDocument({ seed, fixture: manifest.name, doc }));
  }
}

const setNeedsPoppler = (manifest) => entriesOf(manifest).some(needsPoppler);

module.exports = { documentSet, setNeedsPoppler };
