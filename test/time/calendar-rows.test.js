'use strict';

// The calendar rows a lawyer adds, saved (spec F4, ruled on build issue 9, R2): addRow
// writes each row as a calendar.add event in <root>/.court-bundler/calendar/
// through the event store, every computation of the firm's matters counts it,
// the deadline view shows it with its source and who added it, and the live-use
// lock's record holds a digest of the added rows, so a row added or changed after
// the lift puts the lock on again.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const time = require('../../engine/time');
const { firm, clock, AS_LAWYER, AS_STAFF, AS_NOBODY } = require('./helpers');

const ROW = { date: '2026-11-10', holiday: 'Synthetic court closure', source: 'Test notice 1 (synthetic)' };
const RECORD = { read: time.LOCK_ITEMS, ruleTableMatches: true };

const refused = (code, pattern) => (error) => {
  assert.ok(error instanceof time.Refusal, error.stack);
  assert.equal(error.code, code);
  if (pattern) assert.match(error.message, pattern);
  return true;
};

const files = (root) => (fs.existsSync(store.calendarDir(root)) ? fs.readdirSync(store.calendarDir(root)) : []);

test('a row a lawyer adds is saved, read back with its source and who added it, and counted in a proposal', async (t) => {
  const { root, matter } = await firm(t);
  const where = { root, matter };
  const now = clock();
  const file = await time.addRow(where, { ...ROW, holiday: '  Synthetic court closure ', source: ' Test notice 1 (synthetic)' }, { ...AS_LAWYER, now: now() });
  assert.deepEqual(files(root), [file]);
  const body = JSON.parse(fs.readFileSync(path.join(store.calendarDir(root), file), 'utf8'));
  assert.deepEqual(body, { type: 'calendar.add', role: 'lawyer', name: 'Test Lawyer A', ...ROW, user: 'test-lawyer-a' });

  const { calendar } = await time.readDeadlines(matter);
  assert.equal(calendar.notice, time.CALENDAR_NOTICE);
  assert.deepEqual([calendar.from, calendar.to], ['2026-11-01', '2027-12-31']);
  assert.equal(calendar.added, 1);
  assert.deepEqual(calendar.issues, []);
  const row = calendar.rows.find((r) => r.date === '2026-11-10');
  assert.equal(row.holiday, 'Synthetic court closure');
  assert.deepEqual(row.source, { name: 'Test notice 1 (synthetic)' });
  assert.deepEqual(row.addedBy, { name: 'Test Lawyer A', role: 'lawyer', pc: 'PC-A', at: '2026-10-19T02:00:11.000Z' });
  assert.equal(calendar.rows.length, time.seedCalendar().rows.length + 1);

  // Thu 5 Nov 2026 plus 2 court days: Fri 6, then Sat 7 to Tue 10 are non-court
  // days with the row, so Wed 11 Nov.
  const { result } = await time.recordProposal(where, { trigger: 'period', from: '2026-11-05', days: 2 }, { ...AS_STAFF, now: now() });
  assert.equal(result.rows[0].display, 'Wed 11 Nov 2026');
});

test('a row is refused to staff and to an unknown user, and without a source, a name or a date in the calendar, and nothing is saved', async (t) => {
  const { root, matter } = await firm(t);
  const where = { root, matter };
  const now = clock();
  await assert.rejects(time.addRow(where, ROW, { ...AS_STAFF, now: now() }), refused('role', /Only a lawyer can add a non-court day\. Test Staff B is recorded as staff\./));
  await assert.rejects(time.addRow(where, ROW, { ...AS_NOBODY, now: now() }), refused('unknown-user'));
  for (const source of [undefined, '', '   ', 7]) await assert.rejects(time.addRow(where, { ...ROW, source }, { ...AS_LAWYER, now: now() }), refused('calendar-source'));
  for (const holiday of [undefined, '', ' ']) await assert.rejects(time.addRow(where, { ...ROW, holiday }, { ...AS_LAWYER, now: now() }), refused('calendar-name'));
  await assert.rejects(time.addRow(where, { ...ROW, date: '2028-01-03' }, { ...AS_LAWYER, now: now() }), { message: 'The non-court day calendar does not cover 3 Jan 2028' });
  await assert.rejects(time.addRow(where, { ...ROW, date: '2026-11-31' }, { ...AS_LAWYER, now: now() }), refused('input'));
  await assert.rejects(time.addRow(where, undefined, { ...AS_LAWYER, now: now() }), refused('calendar-source'));
  assert.deepEqual(files(root), []);
});

test("the lock record holds the added rows' digest, which changes with each row, and a row added after the lift puts the lock on again", async (t) => {
  const { root, matter } = await firm(t);
  const where = { root, matter };
  const now = clock();
  const digests = [];
  for (let n = 0; n < 3; n += 1) {
    if (n) await time.addRow(where, { ...ROW, date: `2026-11-${10 + n}`, holiday: `Synthetic closure ${n}` }, { ...AS_LAWYER, now: now() });
    const before = await time.readDeadlines(matter);
    assert.equal(before.lock.lifted, false, `row ${n}`);
    if (n) assert.match(before.lock.note, /calendar's added rows have changed since the lock was lifted/);
    const file = await time.liftLock(where, RECORD, { ...AS_LAWYER, now: now() });
    const event = JSON.parse(fs.readFileSync(path.join(store.eventsDir(matter), file), 'utf8'));
    const after = await time.readDeadlines(matter);
    assert.equal(after.lock.lifted, true, `row ${n}`);
    assert.equal(event.calendarDigest, after.calendar.digest);
    assert.equal(after.lock.record.calendarDigest, after.calendar.digest);
    assert.equal(event.calendarDigest, time.calendarDigest((await store.readCalendar(root)).rows));
    digests.push(event.calendarDigest);
  }
  assert.equal(new Set(digests).size, 3, digests.join());
  for (const d of digests) assert.match(d, /^[0-9a-f]{64}$/);
});

test('a row file changed after the lift is refused by the digest: the lock is on again until the file is as it was', async (t) => {
  const { root, matter } = await firm(t);
  const where = { root, matter };
  const now = clock();
  const file = await time.addRow(where, ROW, { ...AS_LAWYER, now: now() });
  await time.liftLock(where, RECORD, { ...AS_LAWYER, now: now() });
  assert.equal((await time.readDeadlines(matter)).lock.lifted, true);

  const full = path.join(store.calendarDir(root), file);
  const original = fs.readFileSync(full, 'utf8');
  for (const change of [{ holiday: 'Changed synthetic closure' }, { date: '2026-11-12' }, { source: 'Another notice (synthetic)' }, { name: 'Test Lawyer C' }, { user: 'test-other' }]) {
    fs.writeFileSync(full, JSON.stringify({ ...JSON.parse(original), ...change }));
    const { lock } = await time.readDeadlines(matter);
    assert.equal(lock.lifted, false, JSON.stringify(change));
    assert.match(lock.note, /calendar's added rows have changed since the lock was lifted/);
    assert.equal(lock.banner, time.BANNER);
  }
  // A row file made incomplete is skipped and named, and the digest refuses it too.
  fs.writeFileSync(full, JSON.stringify({ ...JSON.parse(original), source: '' }));
  const view = await time.readDeadlines(matter);
  assert.equal(view.lock.lifted, false);
  assert.match(view.calendar.issues[0], new RegExp(`${file.replace(/\./g, '\\.')}.*source`));
  // A second row file put beside it is refused the same way.
  fs.writeFileSync(full, original);
  assert.equal((await time.readDeadlines(matter)).lock.lifted, true);
  await store.recordCalendarRow(root, { role: 'lawyer', name: 'Test Lawyer A', date: '2026-11-13', holiday: 'Written by hand (synthetic)', source: 'Test notice 2 (synthetic)' }, { ...AS_LAWYER, now: now() });
  assert.equal((await time.readDeadlines(matter)).lock.lifted, false);
});

test('a row file outside the calendar is named and not counted, and the rest of the calendar still works', async (t) => {
  const { root, matter } = await firm(t);
  const now = clock();
  await store.recordCalendarRow(root, { role: 'lawyer', name: 'Test Lawyer A', date: '2028-01-03', holiday: 'Past the calendar (synthetic)', source: 'Test notice (synthetic)' }, { ...AS_LAWYER, now: now() });
  const { calendar } = await time.readDeadlines(matter);
  assert.equal(calendar.added, 0);
  assert.equal(calendar.issues.length, 1);
  assert.match(calendar.issues[0], /3 Jan 2028.*outside the calendar/);
  const { result } = await time.recordProposal({ root, matter }, { trigger: 'period', from: '2026-11-05', days: 2 }, { ...AS_STAFF, now: now() });
  // Fri 6, then Sat 7 to Mon 9 are non-court days, so Tue 10 Nov.
  assert.equal(result.rows[0].display, 'Tue 10 Nov 2026');
});
