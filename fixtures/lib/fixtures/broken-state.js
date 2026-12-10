'use strict';

// broken-state (spec section 5.2): two bundle files with their build records.
// The agreed file builds the first 20 documents of state-agreed with its build
// plan edited before rendering: no stamp on page 37, the stamp on page 50 at the
// top left, no bookmark for index entry 20, and a trailing space on the bookmark
// title of index entry 7. The disputed file builds state-disputed with its index
// pages left out. Each record holds the full index entries, where each entry
// starts in the file as written, and the SHA-256 of the file as written.

const fs = require('node:fs');
const path = require('node:path');
const { makeDocument } = require('../documents');
const { buildBundle } = require('../bundle');
const { readManifest } = require('../manifest');

const PLANS = {
  'stamp-missing': (plan, f) => plan.noStamp.push(f.page),
  'stamp-top-left': (plan, f) => plan.stampTopLeft.push(f.page),
  'bookmark-missing': (plan, f) => plan.omitBookmarks.push(f.entry),
  'bookmark-trailing-space': (plan, f) => {
    plan.titleSuffix[f.entry] = ' ';
  },
  'index-left-out': (plan) => {
    plan.omitIndex = true;
  },
};

async function brokenState({ seed, dir, manifest }) {
  for (const spec of manifest.files) {
    const source = readManifest(spec.source);
    const plan = { noStamp: [], stampTopLeft: [], omitBookmarks: [], titleSuffix: {} };
    for (const fault of spec.faults) PLANS[fault.kind](plan, fault);
    const sources = [];
    for (const doc of source.documents.slice(0, spec.documents)) {
      sources.push({ path: `${source.name}/${doc.file}`, doc, bytes: await makeDocument({ seed, fixture: source.name, doc }) });
    }
    const { bytes, record } = await buildBundle({
      bundle: source.bundle,
      matter: manifest.matter,
      scope: source.scope,
      bundleDate: spec.bundleDate,
      filingParty: spec.filingParty,
      cover: spec.cover,
      sources,
      outputFile: spec.file,
      plan,
    });
    fs.writeFileSync(path.join(dir, spec.file), bytes);
    fs.writeFileSync(path.join(dir, spec.buildRecord), `${JSON.stringify(record, null, 2)}\n`);
  }
}

module.exports = { brokenState };
