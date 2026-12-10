'use strict';

// The calendar rows a lawyer adds (spec F4, ruled on build issue 9, R2): calendar.add events
// in <root>/.court-bundler/calendar/, one file a row, each checked before it is
// written and again when it is read, and read back in name order with who wrote
// it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const { tempDir, at, PC_A } = require('./helpers');

const ROW = { role: 'lawyer', name: 'Test Lawyer A', date: '2026-11-10', holiday: 'Synthetic court closure', source: 'Test notice 1 (synthetic)' };

test('a calendar row goes in <root>/.court-bundler/calendar/ and reads back with who wrote it', async (t) => {
  const root = tempDir(t);
  const file = await store.recordCalendarRow(root, ROW, { ...PC_A, now: at(1) });
  assert.equal(store.calendarDir(root), path.join(root, '.court-bundler', 'calendar'));
  assert.deepEqual(fs.readdirSync(store.calendarDir(root)), [file]);
  const second = await store.recordCalendarRow(root, { ...ROW, date: '2026-11-11', holiday: 'Second synthetic closure' }, { ...PC_A, now: at(2) });
  const read = await store.readCalendar(root);
  assert.deepEqual(read.skipped, []);
  assert.deepEqual(read.unknown, []);
  assert.deepEqual(read.rows, [
    { date: '2026-11-10', holiday: 'Synthetic court closure', source: 'Test notice 1 (synthetic)', role: 'lawyer', name: 'Test Lawyer A', pc: 'PC-A', user: 'test-user-a', at: '2026-10-19T02:00:01.000Z', file },
    { date: '2026-11-11', holiday: 'Second synthetic closure', source: 'Test notice 1 (synthetic)', role: 'lawyer', name: 'Test Lawyer A', pc: 'PC-A', user: 'test-user-a', at: '2026-10-19T02:00:02.000Z', file: second },
  ]);
  // A root with no calendar folder has no rows.
  assert.deepEqual((await store.readCalendar(tempDir(t))).rows, []);
});

test('a calendar row that is not complete, or from a role other than lawyer, is refused before it is written', async (t) => {
  const root = tempDir(t);
  const bad = [
    [{ ...ROW, role: 'staff' }, /lawyer/],
    [{ ...ROW, role: 'partner' }, /role/],
    [{ ...ROW, name: ' ' }, /name/],
    [{ ...ROW, date: '10 Nov 2026' }, /date/],
    [{ ...ROW, date: '2026-02-30' }, /date/],
    [{ ...ROW, holiday: '' }, /holiday/],
    [{ ...ROW, holiday: 7 }, /holiday/],
    [{ ...ROW, source: '   ' }, /source/],
    [{ ...ROW, source: { name: 'Test notice' } }, /source/],
  ];
  for (const [event, pattern] of bad) {
    await assert.rejects(store.recordCalendarRow(root, event, { ...PC_A, now: at(1) }), pattern, JSON.stringify(event));
  }
  assert.equal(fs.existsSync(store.calendarDir(root)), false);
  // The event holds only a row's own parts.
  const file = await store.recordCalendarRow(root, { ...ROW, type: 'field.set', note: 'x' }, { ...PC_A, now: at(1) });
  const body = JSON.parse(fs.readFileSync(path.join(store.calendarDir(root), file), 'utf8'));
  assert.deepEqual(body, { type: 'calendar.add', role: 'lawyer', name: 'Test Lawyer A', date: '2026-11-10', holiday: 'Synthetic court closure', source: 'Test notice 1 (synthetic)', user: 'test-user-a' });
});

test('a row file changed on disk so that it is no longer complete is skipped and reported, and another event type is kept as unknown', async (t) => {
  const root = tempDir(t);
  const file = await store.recordCalendarRow(root, ROW, { ...PC_A, now: at(1) });
  const full = path.join(store.calendarDir(root), file);
  fs.writeFileSync(full, JSON.stringify({ ...JSON.parse(fs.readFileSync(full, 'utf8')), source: '' }));
  const other = await store.writeEvent(store.calendarDir(root), { type: 'field.set', field: 'x', value: 1 }, { ...PC_A, now: at(2) });
  const read = await store.readCalendar(root);
  assert.deepEqual(read.rows, []);
  assert.deepEqual(read.skipped.map((s) => [s.file, s.code]), [[file, 'invalid']]);
  assert.match(read.skipped[0].reason, /source/);
  assert.deepEqual(read.unknown.map((u) => u.file), [other]);
});
