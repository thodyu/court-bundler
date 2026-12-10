'use strict';

// Shared by the fixture tests (T0.6, T0.7 and the fixture shapes). The generator
// runs as a child process, as a person or the spike runs it.

const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { hasPdftoppm } = require('../../fixtures/lib/scan');
const { sha256File, hashTree } = require('../../fixtures/lib/pin');
const { readManifest: manifest } = require('../../fixtures/lib/manifest');
const { GB, START_FREE } = require('../../fixtures/lib/memory');
const { tempDir } = require('../tools/helpers');

const root = path.join(__dirname, '..', '..');
const GENERATE = path.join(root, 'fixtures', 'generate');

// CI runs on Ubuntu with no Poppler and must stay fast, so two kinds of test are
// left to a run by hand on the build machine. Each skip says why in plain words.
const POPPLER_SKIP = process.env.CI
  ? 'needs Poppler, which CI does not install. Run by hand on the build machine'
  : hasPdftoppm()
    ? false
    : "needs Poppler's pdftoppm on the PATH. Run by hand on the build machine";
const LARGE_SKIP =
  process.env.CB_LARGE_FIXTURES === '1' && !process.env.CI
    ? false
    : 'builds a fixture over 50 MB. Run by hand with CB_LARGE_FIXTURES=1';

function skipFor(fixture) {
  if (fixture.large && LARGE_SKIP) return LARGE_SKIP;
  if (fixture.poppler && POPPLER_SKIP) return POPPLER_SKIP;
  return false;
}

// The generator's own words when its memory guard stops it (fixtures/lib/memory.js).
// Matched at the start of a line of stderr, after the generator's own "generate: ".
const GUARD_STOP = new RegExp(`^generate: ((\\d+\\.\\d+) GB free, under the ${START_FREE / GB} GB needed to start (\\S+))$`, 'm');

// Runs the generator for the test t. When the generator stops on its memory guard
// the test is marked skipped, with the guard's figures in the reason, unless the run
// is on GitHub's runner, which has the memory, where a stop fails the test. Any other
// non-zero exit fails the test with the generator's output. opts.env is added to the
// environment of the child and read for GITHUB_ACTIONS. opts.script is another script
// that runs the generator and passes its stderr on, as fixtures/hash-pin does. With
// opts.allowFailure a non-zero exit that is not a guard stop is returned, not thrown.
function generate(t, args, { env = {}, script = GENERATE, allowFailure = false } = {}) {
  const childEnv = { ...process.env, ...env };
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: childEnv });
  if (r.status === 0) return r;
  const message = `${path.basename(script)} ${args.join(' ')} exited ${r.status}\n${r.error || ''}${r.stdout}${r.stderr}`;
  const stop = GUARD_STOP.exec(r.stderr);
  if (!stop && allowFailure) return r;
  if (!stop || childEnv.GITHUB_ACTIONS) throw new Error(message);
  const reason = `${stop[1]}, so the generator stopped. Run where memory is free`;
  t.skip(reason);
  throw new Error(`skipped: ${reason}`);
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// sha256File and hashTree live in fixtures/lib/pin.js, which fixtures/hash-pin uses too.

function subtree(map, prefix) {
  return new Map([...map].filter(([key]) => key.startsWith(`${prefix}/`)));
}

module.exports = {
  root,
  POPPLER_SKIP,
  LARGE_SKIP,
  skipFor,
  tempDir,
  generate,
  GUARD_STOP,
  sha256,
  sha256File,
  hashTree,
  subtree,
  manifest,
};
