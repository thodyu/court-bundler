'use strict';

// The deadline proposer's event types in the store (spec F4, section 4.6):
// deadline.propose, deadline.confirm, deadline.direct, deadline.extend and
// lock.lift. Each is checked before it is written and again when it is read, the
// fold keeps every one in name order with who wrote it, and the cache serves them
// only when they pass the check.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const time = require('../../engine/time');
const { tempDir, at, PC_A, PC_B, newMatter } = require('./helpers');
const { firm, AS_STAFF } = require('../time/helpers');

const RESULT = { trigger: { kind: 'period', from: '2026-12-10', days: 3 }, rows: [{ ruleId: 'TIME-SHORT', date: '2026-12-15' }] };
const GOOD = {
  'deadline.propose': { type: 'deadline.propose', role: 'staff', name: 'Test Staff B', input: { trigger: 'period', from: '2026-12-10', days: 3 }, result: RESULT },
  'deadline.confirm': { type: 'deadline.confirm', role: 'lawyer', name: 'Test Lawyer A', proposal: 'p.json', row: 'TIME-SHORT', date: '2026-12-15', confirm: [] },
  'deadline.direct': { type: 'deadline.direct', role: 'lawyer', name: 'Test Lawyer A', proposal: 'p.json', row: 'TIME-SHORT', date: '2026-12-14' },
  'deadline.extend': { type: 'deadline.extend', role: 'staff', name: 'Test Staff B', proposal: 'p.json', row: 'TIME-SHORT', days: 14, from: '2026-12-15', date: '2026-12-29' },
  'lock.lift': { type: 'lock.lift', role: 'lawyer', name: 'Test Lawyer A', read: ['the calendar'], ruleTableMatches: true, ruleTable: 'abc', calendarDigest: 'a'.repeat(64) },
};

test('the store knows each deadline event type and writes a complete one', async (t) => {
  const matter = newMatter(t);
  let s = 0;
  for (const event of Object.values(GOOD)) await store.recordMatterEvent(matter, event, { ...PC_A, now: at((s += 1)) });
  const state = await store.readMatter(matter);
  assert.deepEqual(state.unknown, []);
  assert.deepEqual(state.skipped, []);
  assert.deepEqual(state.deadlines.map((d) => d.type), Object.keys(GOOD));
  const [first] = state.deadlines;
  assert.equal(first.pc, 'PC-A');
  assert.equal(first.user, 'test-user-a');
  assert.equal(first.at, '2026-10-19T02:00:01.000Z');
  assert.equal(first.file, fs.readdirSync(store.eventsDir(matter)).sort()[0]);
  assert.equal(first.role, 'staff');
  assert.equal(first.name, 'Test Staff B');
  assert.deepEqual(first.result, RESULT);
});

test('a deadline event that is not complete, or a lawyer-only event that names another role, is refused before it is written', async (t) => {
  const matter = newMatter(t);
  const bad = [
    [{ ...GOOD['deadline.propose'], role: 'partner' }, /role/],
    [{ ...GOOD['deadline.propose'], name: ' ' }, /name/],
    [{ ...GOOD['deadline.propose'], result: { rows: [] } }, /row/],
    [{ ...GOOD['deadline.propose'], result: { rows: [{ ruleId: 'TIME-SHORT', date: '15 Dec 2026' }] } }, /row/],
    [{ ...GOOD['deadline.confirm'], role: 'staff' }, /lawyer/],
    [{ ...GOOD['deadline.confirm'], proposal: '' }, /proposal/],
    [{ ...GOOD['deadline.confirm'], row: undefined }, /row/],
    [{ ...GOOD['deadline.confirm'], date: '2026-12-32' }, /date/],
    [{ ...GOOD['deadline.direct'], role: 'staff' }, /lawyer/],
    [{ ...GOOD['deadline.extend'], days: 15 }, /days/],
    [{ ...GOOD['deadline.extend'], days: 0 }, /days/],
    [{ ...GOOD['deadline.extend'], from: undefined }, /date/],
    // Review L3: the parts the screen reads beside an extended date.
    [{ ...GOOD['deadline.extend'], confirm: 5 }, /confirm/],
    [{ ...GOOD['deadline.extend'], timeRules: 'x' }, /time rules/],
    [{ ...GOOD['deadline.extend'], nextWorkingDay: '30 Dec 2026' }, /date/],
    [{ ...GOOD['deadline.extend'], workingDay: 'x' }, /working day/],
    [{ ...GOOD['lock.lift'], role: 'staff' }, /lawyer/],
    [{ ...GOOD['lock.lift'], ruleTableMatches: 'yes' }, /rule table/],
    [{ ...GOOD['lock.lift'], read: [] }, /read/],
    [{ ...GOOD['lock.lift'], ruleTable: '' }, /rule table/],
    // Ruled on build issue 9, R2: the digest of the calendar rows a lawyer added.
    [{ ...GOOD['lock.lift'], calendarDigest: undefined }, /calendar/],
    [{ ...GOOD['lock.lift'], calendarDigest: 'abc' }, /calendar/],
  ];
  for (const [event, pattern] of bad) {
    await assert.rejects(store.recordMatterEvent(matter, event, PC_A), (error) => {
      assert.match(error.message, new RegExp(`^The ${event.type.replace('.', '\\.')} event is not complete: `));
      assert.match(error.message, pattern);
      return true;
    }, JSON.stringify(event).slice(0, 80));
  }
  assert.equal(fs.existsSync(store.eventsDir(matter)), false);
});

test('a deadline event written by hand that the store would refuse is skipped and reported when read', async (t) => {
  const matter = newMatter(t);
  const dir = store.eventsDir(matter);
  fs.mkdirSync(dir, { recursive: true });
  const name = store.eventFileName({ pc: 'PC-B', now: at(1) });
  fs.writeFileSync(path.join(dir, name), JSON.stringify({ ...GOOD['deadline.confirm'], role: 'staff', user: 'test-user-b' }));
  const state = await store.readMatter(matter);
  assert.deepEqual(state.deadlines, []);
  assert.deepEqual(state.skipped.map((s) => [s.file, s.code]), [[name, 'invalid']]);
});

test('an extension with its optional parts set to arrays, a date or null is complete', async (t) => {
  const matter = newMatter(t);
  const full = { ...GOOD['deadline.extend'], confirm: [], timeRules: [], nextWorkingDay: null, workingDay: null };
  await store.recordMatterEvent(matter, full, { ...PC_A, now: at(1) });
  await store.recordMatterEvent(matter, { ...full, nextWorkingDay: '2026-12-30', workingDay: { ruleId: 'TIME-WORKING-DAY' } }, { ...PC_A, now: at(2) });
  assert.equal((await store.readMatter(matter)).deadlines.length, 2);
});

// Review L6: the PC, time and file come from the file name, never from the body.
test('a deadline event whose body names another PC, time and file folds with its file name\'s values', async (t) => {
  const matter = newMatter(t);
  const dir = store.eventsDir(matter);
  fs.mkdirSync(dir, { recursive: true });
  const name = store.eventFileName({ pc: 'PC-B', now: at(3) });
  fs.writeFileSync(path.join(dir, name), JSON.stringify({ ...GOOD['deadline.direct'], user: 'test-user-b', pc: 'PC-FORGED', at: '2020-01-01T00:00:00.000Z', file: 'forged.json' }));
  const [entry] = (await store.readMatter(matter)).deadlines;
  assert.equal(entry.pc, 'PC-B');
  assert.equal(entry.at, '2026-10-19T02:00:03.000Z');
  assert.equal(entry.file, name);
});

// Review L6: a cache written by the fold before deadlines (version 2) is never read.
test('a cache of the version 2 fold, with no deadlines, is not served', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, GOOD['deadline.propose'], { ...PC_A, now: at(1) });
  const cacheDir = tempDir(t);
  const fold = require('../../engine/store/fold');
  const version = fold.FOLD_VERSION;
  t.after(() => {
    fold.FOLD_VERSION = version;
  });
  fold.FOLD_VERSION = 2;
  const oldKey = store.cacheKey('matter', store.eventsDir(matter));
  fold.FOLD_VERSION = version;
  const { deadlines: _, ...v2State } = await store.readMatter(matter);
  const { createJsonCache } = require('../../engine/store/cache');
  await createJsonCache(cacheDir).put(oldKey, { format: 1, dir: oldKey, listing: fs.readdirSync(store.eventsDir(matter)).sort(), state: v2State });

  const opened = await store.openMatter(matter, { cacheDir });
  assert.equal(opened.cache, 'missing');
  assert.equal(opened.state.deadlines.length, 1);
});

test('an empty matter has no deadline events', () => {
  assert.deepEqual(store.emptyMatter().deadlines, []);
});

test('the deadline events are cached, and a cached deadline event that names a file not in the folder is rebuilt', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, GOOD['deadline.propose'], { ...PC_A, now: at(1) });
  const cacheDir = tempDir(t);
  const first = await store.openMatter(matter, { cacheDir });
  assert.equal(first.cache, 'missing');
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'hit');

  const [file] = fs.readdirSync(cacheDir).filter((f) => f.endsWith('.json'));
  const full = path.join(cacheDir, file);
  const cached = JSON.parse(fs.readFileSync(full, 'utf8'));
  const good = first.state;
  const [entry] = good.deadlines;
  const { result: _, ...noResult } = entry;
  const forged = [
    null,
    {},
    [{ ...entry, file: 'not-in-the-folder.json' }],
    [{ ...entry, type: 'field.set' }],
    [{ ...entry, pc: 7 }],
    [noResult],
    [{ ...entry, role: 'partner' }],
    [{ ...entry, type: 'deadline.confirm' }],
  ];
  for (const deadlines of forged) {
    fs.writeFileSync(full, JSON.stringify({ ...cached, state: { ...good, deadlines } }));
    const opened = await store.openMatter(matter, { cacheDir });
    assert.equal(opened.cache, 'stale', JSON.stringify(deadlines).slice(0, 60));
    assert.deepEqual(opened.state, good);
  }
});

test('two consent extensions on one document from two PCs, each written before it saw the other, keep the first and report the second with the quote', async (t) => {
  const { root, matter } = await firm(t);
  const { proposal } = await time.recordProposal({ root, matter }, { trigger: 'period', from: '2026-12-10', days: 7 }, { ...AS_STAFF, now: at(1) });
  const extension = (days, date) => ({ type: 'deadline.extend', role: 'staff', name: 'Test Staff B', proposal, row: 'TIME-SHORT', days, from: '2026-12-17', date });
  await store.recordMatterEvent(matter, extension(7, '2026-12-24'), { ...PC_A, now: at(2) });
  await store.recordMatterEvent(matter, extension(14, '2026-12-31'), { ...PC_B, now: at(2) });

  const [row] = (await time.readDeadlines(matter)).proposals[0].rows;
  assert.equal(row.display, 'Thu 24 Dec 2026');
  assert.equal(row.extension.days, 7);
  assert.equal(row.extension.pc, 'PC-A');
  assert.equal(row.refusedExtensions.length, 1);
  assert.equal(row.refusedExtensions[0].pc, 'PC-B');
  assert.match(row.refusedExtensions[0].reason, /extended once by consent in writing/);
});
