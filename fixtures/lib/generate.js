'use strict';

// Makes fixtures by name into an output folder, each into <out>/<name>/. A fixture
// is built in a temporary folder beside its target and renamed into place when
// done, so a failed run leaves no half-made fixture. An existing fixture folder is
// never overwritten.

const fs = require('node:fs');
const path = require('node:path');
const { FIXTURES, find } = require('./registry');
const { checkFreeToStart } = require('./memory');

// The heavy fixtures start only with about 2 GB free, since other work shares the
// build machine. limits-size is written by streaming and never held in memory.
const HEAVY = ['perf-600', 'limits-pages', 'limits-size'];

const DEFAULT_SEED = '1';
const DEFAULT_OUT = path.join(__dirname, '..', 'out');

async function generate({ seed = DEFAULT_SEED, out = DEFAULT_OUT, names = [], log = () => {} } = {}) {
  const fixtures = names.length ? names.map(find) : FIXTURES;
  for (const f of fixtures) {
    const target = path.join(out, f.name);
    if (fs.existsSync(target)) throw new Error(`${target} already exists. Remove it or choose another --out`);
  }
  fs.mkdirSync(out, { recursive: true });
  for (const f of fixtures) {
    const target = path.join(out, f.name);
    if (HEAVY.includes(f.name)) checkFreeToStart(f.name);
    const partial = fs.mkdtempSync(`${target}.partial-`);
    try {
      const started = Date.now();
      await f.build({ seed, dir: partial, manifest: f.manifest });
      fs.renameSync(partial, target);
      log(`${f.name}: ${fs.readdirSync(target).length} files in ${Date.now() - started} ms`);
    } catch (error) {
      fs.rmSync(partial, { recursive: true, force: true });
      throw error;
    }
  }
}

module.exports = { generate, DEFAULT_SEED, DEFAULT_OUT };
