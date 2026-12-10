'use strict';

// A stop of the generator on its memory guard skips the test that called it, with
// the guard's figures in the reason. Any other failure of the generator fails the
// test as before, and on GitHub's runner, which has the memory, so does a guard stop.
// The guard is forced in a child of its own, through a preload that makes
// os.freemem read 1.00 GB, so the real generator and the real guard run.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { generate, tempDir, root, GUARD_STOP } = require('./helpers');

// NODE_OPTIONS reads a backslash as an escape, so the path has forward slashes.
const PRELOAD = path.join(__dirname, 'low-memory-preload.js').replaceAll('\\', '/');
const LOW = { NODE_OPTIONS: `--require "${PRELOAD}"` };
const LOCAL = { ...LOW, GITHUB_ACTIONS: '' };

test('only the generator\'s own line about the guard counts as a stop', () => {
  const line = 'generate: 1.00 GB free, under the 1.9 GB needed to start limits-pages';
  assert.equal(GUARD_STOP.exec(`${line}\n`)[1], line.slice('generate: '.length));
  assert.equal(GUARD_STOP.exec(`Error: ${line}\n`), null);
  assert.equal(GUARD_STOP.exec(`generate: x. ${line.slice('generate: '.length)}\n`), null);
  assert.equal(GUARD_STOP.exec('generate: 1.00 GB free, under the 1.5 GB floor, so a step was stopped\n'), null);
});

// A stand-in for the test context that records a skip. The real one is checked below.
function fakeT() {
  return { skipped: undefined, skip(reason) { this.skipped = reason; } };
}

test('a guard stop skips the calling test, with the figure and "GB free" in the reason', (t) => {
  const ctx = fakeT();
  const out = tempDir(t);
  assert.throws(() => generate(ctx, ['--out', out, 'limits-pages'], { env: LOCAL }), /skipped/);
  assert.match(ctx.skipped, /1\.00 GB free, under the 1\.9 GB needed to start limits-pages/);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('another non-zero exit of the generator still fails the test, with its output', (t) => {
  const ctx = fakeT();
  assert.throws(
    () => generate(ctx, ['--out', tempDir(t), 'no-such-fixture'], { env: LOCAL }),
    /generate --out .* no-such-fixture exited 1\n[^]*generate: /,
  );
  assert.equal(ctx.skipped, undefined);
});

// A generator failure (an unknown option, exit 2) whose output also holds the decoy line.
const withDecoy = (decoy) => ({
  env: { NODE_OPTIONS: `--require "${path.join(__dirname, 'decoy-line-preload.js').replaceAll('\\', '/')}"`, CB_DECOY: decoy, GITHUB_ACTIONS: '' },
});

test('a failure whose output only mentions "GB free" still fails the test', (t) => {
  const ctx = fakeT();
  const decoy = 'Error: 1.00 GB free, under the 1.9 GB needed to start limits-pages';
  assert.throws(() => generate(ctx, ['--bogus'], withDecoy(decoy)), /exited 2\n[^]*Error: 1\.00 GB free[^]*unknown option --bogus/);
  assert.equal(ctx.skipped, undefined);
});

test('a guard line with extra text after the fixture name is not a stop', (t) => {
  const ctx = fakeT();
  const decoy = 'generate: 1.00 GB free, under the 1.9 GB needed to start limits-pages, then more';
  assert.throws(() => generate(ctx, ['--bogus'], withDecoy(decoy)), /exited 2\n[^]*then more[^]*unknown option --bogus/);
  assert.equal(ctx.skipped, undefined);
});

test('a usage error of the generator still fails the test', (t) => {
  const ctx = fakeT();
  assert.throws(() => generate(ctx, ['--bogus'], { env: LOCAL }), /exited 2\n[^]*unknown option --bogus/);
  assert.equal(ctx.skipped, undefined);
});

test('with GITHUB_ACTIONS set a guard stop still fails the test', (t) => {
  const ctx = fakeT();
  assert.throws(
    () => generate(ctx, ['--out', tempDir(t), 'limits-pages'], { env: { ...LOW, GITHUB_ACTIONS: 'true' } }),
    /exited 1\n[^]*1\.00 GB free, under the 1\.9 GB needed to start limits-pages/,
  );
  assert.equal(ctx.skipped, undefined);
});

test('with CI=1 and no GITHUB_ACTIONS a guard stop is a skip', (t) => {
  const ctx = fakeT();
  assert.throws(() => generate(ctx, ['--out', tempDir(t), 'limits-pages'], { env: { ...LOCAL, CI: '1' } }), /skipped/);
  assert.match(ctx.skipped, /1\.00 GB free/);
});

// fixtures/hash-pin runs the generator and passes its stderr on, so the same helper
// skips for it when the guard stops the generator, and fails on GitHub's runner.
const HASH_PIN = path.join(root, 'fixtures', 'hash-pin');

test('a guard stop of the hash pin skips the calling test, and with GITHUB_ACTIONS set it fails', (t) => {
  const ctx = fakeT();
  assert.throws(() => generate(ctx, [], { script: HASH_PIN, env: LOCAL }), /skipped/);
  assert.match(ctx.skipped, /1\.00 GB free, under the 1\.9 GB needed to start limits-pages/);
  const failing = fakeT();
  assert.throws(
    () => generate(failing, [], { script: HASH_PIN, env: { ...LOW, GITHUB_ACTIONS: 'true' } }),
    /hash-pin {2}exited 1\n[^]*1\.00 GB free, under the 1\.9 GB needed to start limits-pages/,
  );
  assert.equal(failing.skipped, undefined);
});

test('a run that passes is not skipped and writes its files', (t) => {
  const ctx = fakeT();
  const out = tempDir(t);
  const r = generate(ctx, ['--out', out, 'rotation'], { env: LOCAL });
  assert.equal(r.status, 0);
  assert.equal(ctx.skipped, undefined);
  assert.deepEqual(fs.readdirSync(path.join(out, 'rotation')), ['rotation.pdf']);
});

// The reporter's own account of a test, so the skip is seen as Node's runner shows it.
function runTests(file, pattern, env) {
  const clean = { ...process.env, ...env };
  if (!env.GITHUB_ACTIONS) delete clean.GITHUB_ACTIONS;
  delete clean.NODE_TEST_CONTEXT; // set inside a test run, and makes a nested run print nothing
  return spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern', pattern, file], { cwd: root, env: clean, encoding: 'utf8' });
}

test('under the real runner a guard stop shows as a skip with the figure, and the run passes', (t) => {
  const file = path.join(tempDir(t), 'one.test.js');
  fs.writeFileSync(file, `const test = require('node:test');\nconst { generate, tempDir } = require(${JSON.stringify(path.join(__dirname, 'helpers.js'))});\ntest('heavy', (t) => { generate(t, ['--out', tempDir(t), 'limits-pages']); });\n`);
  const r = runTests(file, 'heavy', LOW);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /# SKIP .*1\.00 GB free, under the 1\.9 GB needed to start limits-pages/);
  assert.match(r.stdout, /# skipped 1\n/);
  assert.match(r.stdout, /# fail 0\n/);
});

test('T1.6 (b) skips the same way when the guard stops it', { timeout: 120000 }, (t) => {
  const r = runTests(path.join(root, 'test', 'report', 'limits.test.js'), 'T1\\.6 \\(b\\)', LOW);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /# SKIP .*1\.00 GB free, under the 1\.9 GB needed to start limits-pages/);
  assert.match(r.stdout, /# fail 0\n/);
});
