'use strict';

// The generator's guards: free memory before a heavy fixture and while the spike
// runs a step, and a date that must exist before it is printed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { generate } = require('../../fixtures/lib/generate');
const { longDate } = require('../../fixtures/lib/content');
const { watched } = require('../../tools/lib/spike/run');
const { tempDir } = require('./helpers');

const LOW = 1.0e9;
const HIGH = 8.0e9;

for (const name of ['perf-600', 'limits-pages', 'limits-size']) {
  test(`${name} does not start with under 1.9 GB free, and nothing is written`, async (t) => {
    t.mock.method(os, 'freemem', () => LOW);
    const out = tempDir(t);
    await assert.rejects(generate({ out, names: [name] }), /GB free, under the 1\.9 GB needed to start/);
    assert.deepEqual(fs.readdirSync(out), []);
  });
}

test('a light fixture still starts with little memory free', async (t) => {
  t.mock.method(os, 'freemem', () => LOW);
  const out = tempDir(t);
  await generate({ out, names: ['rotation'] });
  assert.deepEqual(fs.readdirSync(path.join(out, 'rotation')), ['rotation.pdf']);
});

test('a watched step is stopped when free memory falls under 1.5 GB', async (t) => {
  let calls = 0;
  t.mock.method(os, 'freemem', () => (calls++ < 2 ? HIGH : LOW));
  const started = Date.now();
  await assert.rejects(
    watched(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { label: 'a test step' }),
    /under the 1\.5 GB floor, so a test step was stopped/,
  );
  assert.ok(Date.now() - started < 10000, 'the step ran on');
});

test('a watched step is stopped when it runs past its time limit', async (t) => {
  t.mock.method(os, 'freemem', () => HIGH);
  const started = Date.now();
  await assert.rejects(
    watched(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { label: 'a test step', timeMs: 300 }),
    /a test step ran past its limit of 0\.3 s and was stopped/,
  );
  assert.ok(Date.now() - started < 10000, 'the step ran on');
});

test('each Electron process of the spike is watched with a time limit of 120 s', async (t) => {
  const runner = require('../../tools/lib/spike/run');
  const seen = [];
  t.mock.method(runner, 'watched', async (command, args, opts) => {
    seen.push(opts);
    return { code: 1, stdout: '', stderr: '' };
  });
  await assert.rejects(require('../../tools/lib/spike/electron').sp10('electron.exe', tempDir(t)), /SP10 wrote no result/);
  assert.deepEqual(seen.map((o) => [o.label, o.timeMs]), [['SP10', 120000]]);
});

test('a missing date throws rather than print as text', () => {
  assert.equal(longDate('2026-11-02'), '2 November 2026');
  assert.throws(() => longDate(undefined), /not a date/);
  assert.throws(() => longDate('2026-02-31'), /not a date/);
});
