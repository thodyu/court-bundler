'use strict';

// T0.6 (spec section 7.1): the generator run twice with the same seed, into two
// new temporary folders, gives the same SHA-256 for every fixture. A different
// seed changes at least one fixture, and a fixture made alone by name equals the
// same fixture from a full run.

const test = require('node:test');
const assert = require('node:assert/strict');
const { FIXTURES } = require('../../fixtures/lib/registry');
const { POPPLER_SKIP, LARGE_SKIP, tempDir, generate, hashTree, subtree } = require('./helpers');

const light = FIXTURES.filter((f) => !f.poppler && !f.large).map((f) => f.name);
const poppler = FIXTURES.filter((f) => f.poppler && !f.large).map((f) => f.name);

function assertSameRuns(t, names, seed = '7') {
  const a = tempDir(t);
  const b = tempDir(t);
  generate(t, ['--seed', seed, '--out', a, ...names]);
  generate(t, ['--seed', seed, '--out', b, ...names]);
  const ha = hashTree(a);
  const hb = hashTree(b);
  for (const name of names) assert.ok(subtree(ha, name).size > 0, `${name} wrote no file`);
  assert.deepEqual(hb, ha);
  return { dir: a, hashes: ha };
}

function assertAloneEqualsRun(t, names, full, seed = '7') {
  for (const name of names) {
    const alone = tempDir(t);
    generate(t, ['--seed', seed, '--out', alone, name]);
    assert.deepEqual(hashTree(alone), subtree(full, name), `${name} made alone differs from the full run`);
  }
}

test('T0.6 two runs with the same seed give the same SHA-256 for every fixture CI can build, and each made alone equals the run', (t) => {
  const { hashes } = assertSameRuns(t, light);
  assertAloneEqualsRun(t, light, hashes);
});

test('T0.6 a different seed changes at least one fixture', (t) => {
  const a = tempDir(t);
  const b = tempDir(t);
  generate(t, ['--seed', '7', '--out', a, ...light]);
  generate(t, ['--seed', '8', '--out', b, ...light]);
  const ha = hashTree(a);
  const hb = hashTree(b);
  assert.deepEqual([...hb.keys()], [...ha.keys()], 'a different seed wrote different files');
  const changed = [...ha].filter(([key, sha]) => hb.get(key) !== sha).map(([key]) => key);
  assert.ok(changed.length > 0, 'no fixture changed with the seed');
});

test('T0.6 the fixtures made with Poppler are the same in two runs and when made alone', { skip: POPPLER_SKIP }, (t) => {
  const { hashes } = assertSameRuns(t, poppler);
  assertAloneEqualsRun(t, poppler, hashes);
});

test('T0.6 a full run of every fixture, twice, gives the same SHA-256 for every file', { skip: LARGE_SKIP || POPPLER_SKIP }, (t) => {
  const a = tempDir(t);
  const b = tempDir(t);
  generate(t, ['--out', a]);
  generate(t, ['--out', b]);
  const ha = hashTree(a);
  for (const f of FIXTURES) assert.ok(subtree(ha, f.name).size > 0, `${f.name} wrote no file`);
  assert.deepEqual(hashTree(b), ha);
  // The large fixture made alone, against the full run.
  const alone = tempDir(t);
  generate(t, ['--out', alone, 'limits-size']);
  assert.deepEqual(hashTree(alone), subtree(ha, 'limits-size'));
});
