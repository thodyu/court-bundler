'use strict';

// Writing event files (spec section 4.6, T0.8): the file name, the write to a
// temporary name and the rename, the PC and user each event records, and a
// temporary file left by a writer that was killed.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const store = require('../../engine/store');
const { tempDir, at, PC_A, PC_B, newMatter, withoutSkipped, run, lastJson, waitFor } = require('./helpers');

const read = (dir, file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));

test('an event file is named <UTC time>_<PC name>_<8 hex>.json and holds the event and its user', async (t) => {
  const dir = tempDir(t);
  const file = await store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'Matter 1' }, { ...PC_A, now: Date.UTC(2026, 9, 19, 2, 3, 4, 56) });
  assert.match(file, /^20261019T020304056Z_PC-A_[0-9a-f]{8}\.json$/);
  assert.deepEqual(fs.readdirSync(dir), [file]);
  assert.deepEqual(read(dir, file), { type: 'field.set', user: 'test-user-a', field: 'title', value: 'Matter 1' });
});

test('a matter event goes in <matter>/.court-bundler/events/, made if it is not there', async (t) => {
  const matter = newMatter(t);
  const file = await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'x' }, PC_A);
  assert.deepEqual(fs.readdirSync(path.join(matter, '.court-bundler', 'events')), [file]);
  assert.equal(store.eventsDir(matter), path.join(matter, '.court-bundler', 'events'));
});

test('the PC name and the user name come from os.hostname() and os.userInfo() unless a caller sets them', async (t) => {
  t.mock.method(os, 'hostname', () => 'PC-MOCK');
  t.mock.method(os, 'userInfo', () => ({ username: 'test-user-mock' }));
  const dir = tempDir(t);
  const file = await store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' });
  assert.match(file, /^\d{8}T\d{9}Z_PC-MOCK_[0-9a-f]{8}\.json$/);
  assert.equal(read(dir, file).user, 'test-user-mock');
  assert.deepEqual(store.identity(), { pc: 'PC-MOCK', user: 'test-user-mock' });
  assert.deepEqual(store.identity({ pc: 'PC-B', user: 'test-user-b' }), PC_B);
});

test('a PC name that cannot go in a file name is refused before anything is written', async (t) => {
  const dir = tempDir(t);
  for (const pc of ['', 'PC/A', 'PC\\A', 'PC A', 'PC:A', '..']) {
    await assert.rejects(store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' }, { pc, user: 'test-user-a' }), /PC name/, pc);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('an event the store does not know, or one missing a part, is refused before anything is written', async (t) => {
  const dir = tempDir(t);
  const bad = [
    { type: 'no.such.type' },
    { type: 'field.set', value: 'x' },
    { type: 'field.set', field: 'title' },
    { type: 'field.set', field: 'title', value: undefined },
    { type: 'mark.assign', deponent: 'Test Alpha Kappa', exhibit: 'e1', mark: 'TAK' },
    { type: 'mark.assign', deponent: '', exhibit: 'e1', mark: 'TAK-1' },
    { type: 'mark.resolve', deponent: 'Test Alpha Kappa', mark: 'TAK-12', keep: 'e1', moves: [] },
    { type: 'user.set', account: 'test-user-a', name: 'Test Lawyer A', role: 'partner' },
  ];
  for (const event of bad) {
    await assert.rejects(store.writeEvent(dir, event, PC_A), /event/, JSON.stringify(event));
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('an existing event file is never written over: a name already taken gets a new random part', async (t) => {
  const dir = tempDir(t);
  const now = at(0);
  const taken = store.eventFileName({ pc: 'PC-A', now, random: '00000000' });
  fs.writeFileSync(path.join(dir, taken), 'the first event');
  // Random parts count up from 00000000, so the first name tried is the one taken.
  let n = 0;
  t.mock.method(crypto, 'randomBytes', (size) => Buffer.from([0, 0, 0, n++]).subarray(4 - size));
  const file = await store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' }, { ...PC_A, now });
  assert.notEqual(file, taken);
  assert.equal(file.slice(0, -14), taken.slice(0, -14));
  assert.equal(fs.readFileSync(path.join(dir, taken), 'utf8'), 'the first event');
  assert.deepEqual(fs.readdirSync(dir).sort(), [taken, file].sort());
});

// T0.8. Each event carries 64 KB, so writing it in place would leave a window in
// which a reader sees part of it.
const SIZE = 65536;
const big = (n) => ({ type: 'field.set', field: `note-${n}`, value: { size: SIZE, text: 'x'.repeat(SIZE) } });

// The lister's poll, as T0.8 gives it.
const EVERY = 1;

// Runs the lister while `write` runs, and resolves with its result. The lister
// times its own poll before it starts (the baseline, in ms), and `write` is given
// that baseline. The lister is stopped even when `write` fails, and killed when
// the test ends.
async function withLister(t, events, write) {
  const control = tempDir(t);
  const child = spawn(process.execPath, [path.join(__dirname, 'lister.js'), events, control, String(EVERY)]);
  t.after(() => child.kill());
  let stdout = '';
  child.stdout.on('data', (d) => (stdout += d));
  const closed = new Promise((resolve) => child.on('close', (code) => resolve(code)));
  let baseline;
  try {
    await waitFor(path.join(control, 'ready'));
    ({ baseline } = JSON.parse(fs.readFileSync(path.join(control, 'ready'), 'utf8')));
    await write(baseline);
  } finally {
    fs.writeFileSync(path.join(control, 'stop'), '');
  }
  const code = await closed;
  return { ...lastJson({ code, stdout, stderr: '' }), baseline };
}

test('T0.8: a second process listing every 1 ms never sees an event under its final name before its content is complete', async (t) => {
  const events = path.join(tempDir(t), 'events');
  const written = [];
  const result = await withLister(t, events, async () => {
    for (let n = 0; n < 100; n += 1) written.push(await store.writeEvent(events, big(n), PC_A));
  });
  assert.deepEqual(result.bad, []);
  assert.deepEqual(result.seen.sort(), written.sort());
});

test('T0.8: the same lister catches a writer that writes in place under the final name', async (t) => {
  const events = path.join(tempDir(t), 'events');
  fs.mkdirSync(events);
  // The in-place writer leaves its window open for ten polls, as timed in this run,
  // and never less than ten of the polls T0.8 asks for.
  let gap;
  const result = await withLister(t, events, async (baseline) => {
    gap = 10 * Math.max(EVERY, baseline);
    for (let n = 0; n < 20; n += 1) {
      const text = JSON.stringify({ type: 'field.set', user: 'test-user-a', ...big(n) });
      const handle = await fsp.open(path.join(events, store.eventFileName({ pc: 'PC-A', now: at(n) })), 'wx');
      await handle.write(text.slice(0, SIZE / 2));
      await new Promise((r) => setTimeout(r, gap));
      await handle.write(text.slice(SIZE / 2));
      await handle.close();
    }
  });
  // A slow lister could miss the window, so the poll during the run must stay
  // under three quarters of it.
  const mean = result.ms / result.polls;
  assert.ok(mean < (3 / 4) * gap, `the lister polled every ${mean.toFixed(2)} ms on average, too slow for a ${gap.toFixed(2)} ms window`);
  assert.ok(result.bad.length > 0, `the lister saw no partial file in ${result.polls} polls`);
});

test('T0.8: a temporary file left by a killed writer is skipped and reported, and a later fold is not changed by it', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Matter 1' }, { ...PC_A, now: at(0) });
  const before = await store.readMatter(matter);

  const r = await run('killed-writer.js', ['event', matter]);
  assert.notEqual(r.code, 0, `the writer was not killed\n${r.stdout}${r.stderr}`);
  const left = fs.readdirSync(store.eventsDir(matter)).filter((f) => f.endsWith('.tmp'));
  assert.equal(left.length, 1, 'the killed writer left no temporary file');

  const after = await store.readMatter(matter);
  assert.deepEqual(withoutSkipped(after), withoutSkipped(before));
  assert.deepEqual(
    after.skipped.map((s) => [s.file, s.code]),
    [[left[0], 'temporary']],
  );

  // A later event folds as it would with no temporary file in the folder.
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Matter 1A' }, { ...PC_B, now: at(5) });
  const clean = path.join(tempDir(t), 'clean');
  fs.mkdirSync(path.join(clean, '.court-bundler', 'events'), { recursive: true });
  for (const f of fs.readdirSync(store.eventsDir(matter)).filter((f) => !f.endsWith('.tmp'))) {
    fs.copyFileSync(path.join(store.eventsDir(matter), f), path.join(store.eventsDir(clean), f));
  }
  const later = await store.readMatter(matter);
  assert.equal(later.fields.title.value, 'Matter 1A');
  assert.deepEqual(withoutSkipped(later), await store.readMatter(clean));
});

// F5 of the review of build issue 8: a computer name may hold characters a file name here
// does not take, and such a PC must still be able to write.
test('a host name with characters outside A-Z, 0-9, dot, dash and underscore has each replaced with a dash', async (t) => {
  t.mock.method(os, 'hostname', () => 'PC~1(é)');
  t.mock.method(os, 'userInfo', () => ({ username: 'test-user-mock' }));
  assert.equal(store.identity().pc, 'PC-1---');
  const dir = tempDir(t);
  const file = await store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' });
  assert.match(file, /_PC-1---_[0-9a-f]{8}\.json$/);
  // A name the caller passes is not changed, and is checked as before.
  await assert.rejects(store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' }, { pc: 'PC~1', user: 'test-user-a' }), /PC name/);
});

test('a PC name over 63 characters is refused with a clear message', async (t) => {
  const dir = tempDir(t);
  await store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' }, { pc: 'P'.repeat(63), user: 'test-user-a' });
  await assert.rejects(store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' }, { pc: 'P'.repeat(64), user: 'test-user-a' }), /PC name .* 63/);
});

// F8 and F9 of the review of build issue 8: the rename is retried while Windows or a share
// holds the file for a moment, and a rename that fails leaves no temporary file.
test('a rename refused for a moment with EBUSY, EPERM or EACCES is tried again and succeeds', async (t) => {
  const real = fsp.rename;
  for (const code of ['EBUSY', 'EPERM', 'EACCES']) {
    t.mock.restoreAll();
    let fails = 2;
    t.mock.method(fsp, 'rename', async (...args) => {
      if (fails-- > 0) throw Object.assign(new Error(code), { code });
      return real(...args);
    });
    const dir = tempDir(t);
    const file = await store.writeEvent(dir, { type: 'field.set', field: 'title', value: code }, PC_A);
    assert.deepEqual(fs.readdirSync(dir), [file], code);
  }
});

test('a rename that answers ENOENT while the temporary file is still there is tried once more', async (t) => {
  const real = fsp.rename;
  let fails = 1;
  t.mock.method(fsp, 'rename', async (...args) => {
    if (fails-- > 0) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return real(...args);
  });
  const dir = tempDir(t);
  const file = await store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' }, PC_A);
  assert.deepEqual(fs.readdirSync(dir), [file]);
});

test('a rename that keeps failing leaves no temporary file and the error reaches the caller', async (t) => {
  t.mock.method(fsp, 'rename', async () => {
    throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
  });
  const dir = tempDir(t);
  await assert.rejects(store.writeEvent(dir, { type: 'field.set', field: 'title', value: 'x' }, PC_A), /EBUSY/);
  assert.deepEqual(fs.readdirSync(dir), []);
});
