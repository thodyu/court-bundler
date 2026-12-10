'use strict';

// The fold (spec section 4.6, T0.9, T0.10): a matter's state is the fold of its
// events in name order. Also what the fold does with input it cannot use.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const store = require('../../engine/store');
const { tempDir, at, PC_A, PC_B, PC_C, DEPONENT, newMatter } = require('./helpers');

const realReaddir = fsp.readdir;

// A seeded shuffle, so a failure can be run again.
function shuffle(list, seed) {
  const out = [...list];
  let s = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Makes the folder listing come back in a shuffled order.
function shuffleListings(t, seed) {
  t.mock.method(fsp, 'readdir', async (...args) => shuffle(await realReaddir(...args), seed));
}

async function busyMatter(t) {
  const matter = newMatter(t);
  const events = [
    [PC_A, 0, { type: 'field.set', field: 'title', value: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd' }],
    [PC_B, 1, { type: 'field.set', field: 'court', value: 'State Courts' }],
    [PC_C, 2, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e1', mark: 'TAK-1' }],
    [PC_A, 3, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e2', mark: 'TAK-2' }],
    [PC_B, 4, { type: 'field.set', field: 'title', value: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd (amended)' }],
    [PC_C, 5, { type: 'field.set', field: 'case number', value: 'DC/OC 1/2026 (synthetic)' }],
    [PC_A, 6, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e3', mark: 'TAK-3' }],
    [PC_B, 6, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e4', mark: 'TAK-3' }],
    [PC_C, 7, { type: 'field.set', field: 'court', value: 'State Courts (civil)' }],
    [PC_A, 8, { type: 'field.set', field: 'title', value: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd (second amended)' }],
  ];
  for (const [who, s, event] of events) await store.recordMatterEvent(matter, event, { ...who, now: at(s) });
  return matter;
}

test('T0.9: events copied with shuffled file times into a second folder fold to the same state', async (t) => {
  const matter = await busyMatter(t);
  const original = await store.readMatter(matter);

  const copy = path.join(tempDir(t), 'Matter 1 copy');
  const from = store.eventsDir(matter);
  const to = store.eventsDir(copy);
  fs.mkdirSync(to, { recursive: true });
  const names = fs.readdirSync(from);
  shuffle(names, 7).forEach((name, i) => {
    fs.copyFileSync(path.join(from, name), path.join(to, name));
    // File times run against name order, a day apart.
    const time = new Date(Date.UTC(2020, 0, 1) + (names.length - i) * 86400000);
    fs.utimesSync(path.join(to, name), time, time);
  });

  assert.deepEqual(await store.readMatter(copy), original);
  assert.equal(original.fields.title.value, 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd (second amended)');
  assert.equal(original.fields.court.value, 'State Courts (civil)');
});

test('T0.9: the fold does not depend on the order the folder lists its files in', async (t) => {
  const matter = await busyMatter(t);
  const original = await store.readMatter(matter);
  for (const seed of [1, 2, 3, 4, 5]) {
    t.mock.restoreAll();
    shuffleListings(t, seed);
    assert.deepEqual(await store.readMatter(matter), original, `seed ${seed}`);
  }
});

test('T0.9: two events in the same millisecond from two PCs fold in a fixed order, by name', async (t) => {
  const matter = newMatter(t);
  const a = await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'from PC-A' }, { ...PC_A, now: at(0) });
  const b = await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'from PC-B' }, { ...PC_B, now: at(0) });
  assert.ok(a < b);
  for (const seed of [0, 1, 2, 3]) {
    t.mock.restoreAll();
    if (seed) shuffleListings(t, seed);
    const state = await store.readMatter(matter);
    assert.equal(state.fields.title.value, 'from PC-B', `seed ${seed}`);
    assert.deepEqual(state.fields.title.values.map((v) => v.file), [a, b]);
  }
});

test('T0.10: two PCs set the same field a second apart, the later value holds, and both come back with their PCs and times', async (t) => {
  const matter = newMatter(t);
  const a = await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Title from PC-A' }, { ...PC_A, now: at(0) });
  const b = await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Title from PC-B' }, { ...PC_B, now: at(1) });
  const { title } = (await store.readMatter(matter)).fields;
  assert.equal(title.value, 'Title from PC-B');
  assert.equal(title.pc, 'PC-B');
  assert.equal(title.at, '2026-10-19T02:00:01.000Z');
  assert.deepEqual(title.values, [
    { value: 'Title from PC-A', pc: 'PC-A', user: 'test-user-a', at: '2026-10-19T02:00:00.000Z', file: a },
    { value: 'Title from PC-B', pc: 'PC-B', user: 'test-user-b', at: '2026-10-19T02:00:01.000Z', file: b },
  ]);
});

test('T0.10: the later time wins whichever PC wrote it', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Title from PC-B' }, { ...PC_B, now: at(0) });
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Title from PC-A' }, { ...PC_A, now: at(1) });
  const { title } = (await store.readMatter(matter)).fields;
  assert.equal(title.value, 'Title from PC-A');
  assert.deepEqual(title.values.map((v) => v.pc), ['PC-B', 'PC-A']);
});

test('an events folder that does not exist yet gives an empty matter', async (t) => {
  const matter = newMatter(t);
  assert.deepEqual(await store.readMatter(matter), store.emptyMatter());
  assert.deepEqual(store.emptyMatter(), { fields: {}, register: {}, clashes: [], deadlines: [], unknown: [], skipped: [] });
  assert.equal(fs.existsSync(store.eventsDir(matter)), false, 'reading made the folder');
});

test('an event file that does not parse is skipped and reported by file name', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Matter 1' }, { ...PC_A, now: at(0) });
  const broken = store.eventFileName({ pc: 'PC-B', now: at(1) });
  fs.writeFileSync(path.join(store.eventsDir(matter), broken), '{"type": "field.set", "field": "title", "val');
  const state = await store.readMatter(matter);
  assert.equal(state.fields.title.value, 'Matter 1');
  assert.equal(state.skipped.length, 1);
  assert.equal(state.skipped[0].file, broken);
  assert.equal(state.skipped[0].code, 'parse');
  assert.match(state.skipped[0].reason, /does not parse/);
});

test('an event with an unknown type is kept and reported, not dropped in silence', async (t) => {
  const matter = newMatter(t);
  const file = store.eventFileName({ pc: 'PC-B', now: at(1) });
  const event = { type: 'bundle.future-thing', user: 'test-user-b', detail: { n: 1 } };
  fs.mkdirSync(store.eventsDir(matter), { recursive: true });
  fs.writeFileSync(path.join(store.eventsDir(matter), file), JSON.stringify(event));
  const state = await store.readMatter(matter);
  assert.deepEqual(state.unknown, [{ file, pc: 'PC-B', at: '2026-10-19T02:00:01.000Z', event }]);
  assert.deepEqual(state.skipped, []);
  assert.deepEqual(state.fields, {});
});

test('files that are not events are skipped and each is reported by name and reason', async (t) => {
  const matter = newMatter(t);
  const dir = store.eventsDir(matter);
  fs.mkdirSync(path.join(dir, 'a folder'), { recursive: true });
  const named = (n) => store.eventFileName({ pc: 'PC-A', now: at(n), random: '0000000a' });
  const files = {
    'desktop.ini': 'x',
    [named(1)]: '[1, 2]',
    [named(2)]: '{"user": "test-user-a"}',
    [named(3)]: '{"type": "field.set", "user": "test-user-a", "value": "no field"}',
    [`${named(4)}.tmp`]: '{"type": "field.set"',
  };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const state = await store.readMatter(matter);
  const report = Object.fromEntries(state.skipped.map((s) => [s.file, s.code]));
  assert.deepEqual(report, {
    'a folder': 'name',
    'desktop.ini': 'name',
    [named(1)]: 'not-event',
    [named(2)]: 'not-event',
    [named(3)]: 'invalid',
    [`${named(4)}.tmp`]: 'temporary',
  });
  for (const s of state.skipped) assert.ok(s.reason.length > 0, s.file);
  assert.deepEqual(state.fields, {});
});

test('the state names no folder, so a copied matter folds to the same state', async (t) => {
  const matter = await busyMatter(t);
  const text = JSON.stringify(await store.readMatter(matter));
  assert.ok(!text.includes(path.basename(path.dirname(matter))), 'the state holds the temporary folder');
});

// F2 of the review of build issue 8: one writer never gives two events the same millisecond,
// so name order is write order for each PC.
test('fifty events from one PC with the same time fold in the order they were written', async (t) => {
  const matter = newMatter(t);
  const files = [];
  for (let n = 0; n < 50; n += 1) {
    files.push(await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: `title ${n}` }, { ...PC_A, now: at(0) }));
  }
  const { title } = (await store.readMatter(matter)).fields;
  assert.equal(title.value, 'title 49');
  assert.deepEqual(title.values.map((v) => v.value), Array.from({ length: 50 }, (_, n) => `title ${n}`));
  assert.deepEqual([...files].sort(), files);
  assert.equal(title.values[49].at, '2026-10-19T02:00:00.049Z');
});

test('a writer whose clock goes back still writes after its own last event', async (t) => {
  const matter = newMatter(t);
  const later = await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'first' }, { ...PC_A, now: at(5) });
  const earlier = await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'second' }, { ...PC_A, now: at(3) });
  assert.ok(later < earlier, `${earlier} sorts before ${later}`);
  assert.equal((await store.readMatter(matter)).fields.title.value, 'second');
});

test('names sort by UTF-16 code unit, so upper case comes before lower case and a dash before an underscore', async (t) => {
  const matter = newMatter(t);
  for (const pc of ['pc-C', 'PC_1', 'PC-a', 'PC-B']) {
    await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: pc }, { pc, user: 'test-user-x', now: at(0) });
  }
  const { title } = (await store.readMatter(matter)).fields;
  assert.deepEqual(title.values.map((v) => v.pc), ['PC-B', 'PC-a', 'PC_1', 'pc-C']);
});

test('a field may be set to an empty string, zero, false or null', async (t) => {
  const matter = newMatter(t);
  for (const [n, value] of ['', 0, false, null].entries()) {
    await store.recordMatterEvent(matter, { type: 'field.set', field: `f${n}`, value }, { ...PC_A, now: at(n) });
  }
  const { fields } = await store.readMatter(matter);
  assert.deepEqual([fields.f0.value, fields.f1.value, fields.f2.value, fields.f3.value], ['', 0, false, null]);
});

test('an event file that cannot be read is reported as read, apart from one that does not parse', async (t) => {
  const matter = newMatter(t);
  const name = store.eventFileName({ pc: 'PC-A', now: at(0) });
  fs.mkdirSync(path.join(store.eventsDir(matter), name), { recursive: true });
  const [skipped] = (await store.readMatter(matter)).skipped;
  assert.equal(skipped.file, name);
  assert.equal(skipped.code, 'read');
  assert.match(skipped.reason, /cannot be read/);
});
