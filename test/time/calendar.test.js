'use strict';

// The non-court day calendar (spec section 3.3 and F4): its seed rows, each with
// its source, its range, and the rows a lawyer adds.

const test = require('node:test');
const assert = require('node:assert/strict');
const time = require('../../engine/time');
const { LAWYER, STAFF, FLAGGED_DOUBT, FLAGGED_HOLIDAY, flaggedCalendar } = require('./helpers');

const SEED = [
  ['2026-11-08', 'Sunday', 'Deepavali'],
  ['2026-11-09', 'Monday', 'Deepavali, day after'],
  ['2026-12-25', 'Friday', 'Christmas Day'],
  ['2027-01-01', 'Friday', "New Year's Day"],
  ['2027-02-06', 'Saturday', 'Chinese New Year'],
  ['2027-02-07', 'Sunday', 'Chinese New Year'],
  ['2027-02-08', 'Monday', 'Chinese New Year, day after'],
  ['2027-03-10', 'Wednesday', 'Hari Raya Puasa'],
  ['2027-03-26', 'Friday', 'Good Friday'],
  ['2027-05-01', 'Saturday', 'Labour Day'],
  ['2027-05-17', 'Monday', 'Hari Raya Haji'],
  ['2027-05-20', 'Thursday', 'Vesak Day'],
  ['2027-08-09', 'Monday', 'National Day'],
  ['2027-10-28', 'Thursday', 'Deepavali'],
  ['2027-12-25', 'Saturday', 'Christmas Day'],
];

test('the seed calendar covers 1 Nov 2026 to 31 Dec 2027 and holds the public holidays of section 3.3, each with its source', () => {
  const calendar = time.seedCalendar();
  assert.equal(calendar.from, '2026-11-01');
  assert.equal(calendar.to, '2027-12-31');
  assert.deepEqual(
    calendar.rows.map((r) => [r.date, r.day, r.holiday]),
    SEED,
  );
  for (const r of calendar.rows) {
    assert.equal(time.weekdayName(r.date), r.day, r.date);
    assert.equal(r.source.name, 'Ministry of Manpower, public holidays');
    assert.equal(r.source.lastUpdated, '19 June 2026');
    assert.equal(r.source.address, 'www.mom.gov.sg/employment-practices/public-holidays');
  }
});

// Build issue 122, R2 and R7: Holidays Act 1998 s 4(2) settles the two Mondays.
const SECTION_4_2 = 'Subject to the provisions of this Act, if any day specified in the Schedule falls on a Sunday, the day next following not being itself a public holiday is declared a public holiday in Singapore.';

test('no seeded row carries a confirm flag', () => {
  const rows = time.seedCalendar().rows;
  assert.equal(rows.length, SEED.length);
  for (const r of rows) assert.equal(r.confirm, null, r.date);
});

test('the two Mondays after a Sunday holiday are still non-court days, and the 9 Nov 2026 row quotes Holidays Act 1998 s 4(2)', () => {
  const calendar = time.seedCalendar();
  const ninth = time.nonCourtDay(calendar, '2026-11-09');
  assert.deepEqual(ninth.map((r) => [r.holiday, r.confirm]), [['Deepavali, day after', null]]);
  assert.equal(ninth[0].note, `Holidays Act 1998 s 4(2): "${SECTION_4_2}"`);
  const eighth = time.nonCourtDay(calendar, '2027-02-08');
  assert.deepEqual(eighth.map((r) => [r.holiday, r.confirm]), [['Chinese New Year, day after', null]]);
  assert.equal(eighth[0].note, 'As the 9 Nov 2026 row.');
  // Each Monday follows a Sunday that is a Schedule holiday.
  assert.deepEqual(time.nonCourtDay(calendar, '2026-11-08').map((r) => r.holiday), ['Sunday', 'Deepavali']);
  assert.deepEqual(time.nonCourtDay(calendar, '2027-02-07').map((r) => r.holiday), ['Sunday', 'Chinese New Year']);
});

test('a row given a confirm flag keeps it, so a calendar row the engine meets flagged still reads as flagged', () => {
  const rows = flaggedCalendar().rows;
  assert.deepEqual(rows.map((r) => [r.date, r.holiday, r.confirm]), [['2026-11-09', FLAGGED_HOLIDAY, FLAGGED_DOUBT]]);
  assert.deepEqual(time.nonCourtDay(flaggedCalendar(), '2026-11-09').map((r) => r.confirm), [FLAGGED_DOUBT]);
});

test('Saturdays and Sundays are non-court days, with the weekend\'s source, and a public holiday gives its row', () => {
  const calendar = time.seedCalendar();
  const saturday = time.nonCourtDay(calendar, '2026-11-07');
  assert.deepEqual(saturday.map((r) => r.holiday), ['Saturday']);
  // Build issue 122, R4: the weekend rests on the Rules' definition, copied on 25 October 2026.
  assert.equal(saturday[0].source.label, 'Sourced');
  assert.equal(
    saturday[0].source.note,
    'The Rules of Court 2021, copied from Singapore Statutes Online on 25 October 2026, define a "non‑court day" as "a Saturday, Sunday or public holiday".',
  );
  assert.deepEqual(time.nonCourtDay(calendar, '2026-11-10'), []);
  assert.deepEqual(time.nonCourtDay(calendar, '2026-12-25').map((r) => r.holiday), ['Christmas Day']);
  assert.deepEqual(time.nonCourtDay(calendar, '2027-02-06').map((r) => r.holiday), ['Saturday', 'Chinese New Year']);
  assert.deepEqual(time.nonCourtDay(calendar, '2027-03-10').map((r) => r.holiday), ['Hari Raya Puasa']);
});

// The hyphen in "non‑court" is the source's own (U+2011).
test('the calendar screen\'s notice quotes the Rules\' definition of "non-court day" and says a lawyer confirms the calendar', () => {
  assert.equal(
    time.CALENDAR_NOTICE,
    'The Rules of Court 2021 define a "non‑court day" as "a Saturday, Sunday or public holiday". This calendar holds Saturdays, Sundays and the public holidays, and a lawyer confirms the calendar before live use.',
  );
});

test('a day outside the calendar is refused with the spec\'s message', () => {
  const calendar = time.seedCalendar();
  assert.throws(() => time.nonCourtDay(calendar, '2026-10-31'), { message: 'The non-court day calendar does not cover 31 Oct 2026' });
  assert.throws(() => time.nonCourtDay(calendar, '2028-01-01'), { message: 'The non-court day calendar does not cover 1 Jan 2028' });
  assert.deepEqual(time.nonCourtDay(calendar, '2026-11-01').map((r) => r.holiday), ['Sunday']);
  assert.deepEqual(time.nonCourtDay(calendar, '2027-12-31'), []);
});

test('a lawyer can add a row with a source, and it counts in every computation that uses the new calendar', () => {
  const seed = time.seedCalendar();
  const added = time.withRow(seed, { date: '2026-11-10', holiday: 'Synthetic court closure', source: 'Test notice 1 (synthetic)' }, LAWYER);
  assert.deepEqual(time.nonCourtDay(seed, '2026-11-10'), [], 'the seed calendar is not changed');
  const row = time.nonCourtDay(added, '2026-11-10')[0];
  assert.equal(row.holiday, 'Synthetic court closure');
  assert.equal(row.source.name, 'Test notice 1 (synthetic)');
  assert.deepEqual(row.addedBy, { name: 'Test Lawyer A', role: 'lawyer' });
  // Thu 5 Nov 2026 plus 2 court days: Fri 6, then Sat 7 to Tue 10 are all non-court days now.
  assert.equal(time.propose({ trigger: 'period', from: '2026-11-05', days: 2 }, { calendar: added }).rows[0].display, 'Wed 11 Nov 2026');
});

test('a row added without a source, by a user who is not a lawyer, or outside the calendar is refused', () => {
  const seed = time.seedCalendar();
  for (const source of [undefined, '', '   ']) {
    assert.throws(() => time.withRow(seed, { date: '2026-11-10', holiday: 'Closure', source }, LAWYER), /source/);
  }
  assert.throws(() => time.withRow(seed, { date: '2026-11-10', holiday: 'Closure', source: 'Test notice' }, STAFF), /Only a lawyer.*staff/);
  assert.throws(() => time.withRow(seed, { date: '2026-11-10', holiday: 'Closure', source: 'Test notice' }, null), /no role record/);
  assert.throws(() => time.withRow(seed, { date: '2028-01-03', holiday: 'Closure', source: 'Test notice' }, LAWYER), { message: 'The non-court day calendar does not cover 3 Jan 2028' });
  assert.throws(() => time.withRow(seed, { date: '2026-11-10', holiday: '', source: 'Test notice' }, LAWYER), /name/);
});
