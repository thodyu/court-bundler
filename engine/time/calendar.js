'use strict';

// The non-court day calendar (spec section 3.3 and F4). The seed holds Saturdays,
// Sundays and the public holidays the Ministry of Manpower publishes, each row
// with its source, from 1 November 2026 to 31 December 2027. A lawyer can add a
// row with its source, which firm-calendar.js reads back from the firm's root. A
// day outside the calendar is refused (time rule 8).

const { checkDate, addDays, isWeekend, weekdayName, shortDate } = require('./dates');
const { Refusal } = require('./refusal');
const { MOM, WEEKENDS } = require('./sources');
const { deepFreeze } = require('./freeze');

const FROM = '2026-11-01';
const TO = '2027-12-31';

// Section 3.3's rows. The 6 and 7 Feb 2027 row is two rows here, one a day. The two
// Mondays after a Sunday public holiday are public holidays by Holidays Act 1998
// s 4(2), as copied from Singapore Statutes Online on 25 October 2026.
const SEED = [
  { date: '2026-11-08', holiday: 'Deepavali' },
  {
    date: '2026-11-09',
    holiday: 'Deepavali, day after',
    note: 'Holidays Act 1998 s 4(2): "Subject to the provisions of this Act, if any day specified in the Schedule falls on a Sunday, the day next following not being itself a public holiday is declared a public holiday in Singapore."',
  },
  { date: '2026-12-25', holiday: 'Christmas Day' },
  { date: '2027-01-01', holiday: "New Year's Day" },
  { date: '2027-02-06', holiday: 'Chinese New Year' },
  { date: '2027-02-07', holiday: 'Chinese New Year' },
  { date: '2027-02-08', holiday: 'Chinese New Year, day after', note: 'As the 9 Nov 2026 row.' },
  { date: '2027-03-10', holiday: 'Hari Raya Puasa' },
  { date: '2027-03-26', holiday: 'Good Friday' },
  { date: '2027-05-01', holiday: 'Labour Day' },
  { date: '2027-05-17', holiday: 'Hari Raya Haji' },
  { date: '2027-05-20', holiday: 'Vesak Day' },
  { date: '2027-08-09', holiday: 'National Day' },
  { date: '2027-10-28', holiday: 'Deepavali' },
  { date: '2027-12-25', holiday: 'Christmas Day' },
];

const CALENDAR_NOTICE =
  'The Rules of Court 2021 define a "non‑court day" as "a Saturday, Sunday or public holiday". This calendar holds Saturdays, Sundays and the public holidays, and a lawyer confirms the calendar before live use.';

const outside = (iso) => new Refusal('outside-calendar', `The non-court day calendar does not cover ${shortDate(iso)}`, { timeRule: 8 });

const covers = (calendar, iso) => iso >= calendar.from && iso <= calendar.to;

function rowOf({ date, holiday, source, note = null, confirm = null, addedBy = null }) {
  return { date, day: weekdayName(date), holiday, source, note, confirm, addedBy };
}

// A calendar from `from` to `to` holding the weekends and the given rows, each
// { date, holiday, source }. The result is frozen: withRow makes a new one.
function createCalendar({ from, to, rows = [] }) {
  checkDate(from, 'first date of the calendar');
  checkDate(to, 'last date of the calendar');
  if (from > to) throw new Refusal('input', `The calendar's first date ${from} is after its last date ${to}.`);
  const calendar = { from, to, rows: [] };
  for (const row of rows) {
    if (!covers(calendar, checkDate(row.date))) throw outside(row.date);
    calendar.rows.push(rowOf(row));
  }
  calendar.rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return deepFreeze(calendar);
}

const SEED_CALENDAR = createCalendar({ from: FROM, to: TO, rows: SEED.map((row) => ({ ...row, source: { ...MOM } })) });

const seedCalendar = () => SEED_CALENDAR;

// Why a day is a non-court day: the weekend first, then each row for it. An empty
// list is a working day. A day outside the calendar is refused.
function nonCourtDay(calendar, iso) {
  checkDate(iso);
  if (!covers(calendar, iso)) throw outside(iso);
  const out = [];
  if (isWeekend(iso)) out.push({ date: iso, day: weekdayName(iso), holiday: weekdayName(iso), source: { ...WEEKENDS }, note: null, confirm: null, addedBy: null });
  for (const row of calendar.rows) if (row.date === iso) out.push(row);
  return out;
}

// The first working day from `day`, stepping by `step` (1 or -1) past non-court
// days. `skipped(day, row)` is called for each one the calendar flags confirm.
function skipNonCourt(day, step, calendar, skipped) {
  for (let reasons = nonCourtDay(calendar, day); reasons.length; reasons = nonCourtDay(calendar, day)) {
    const row = reasons.find((r) => r.confirm);
    if (row) skipped(day, row);
    day = addDays(day, step);
  }
  return day;
}

const blank = (v) => typeof v !== 'string' || v.trim() === '';

// A new calendar with one more row, added by `by`, the adding user's record from
// the firm's users ({ name, role }). Only a lawyer adds a row, and each row needs
// its source. This saves nothing: deadlines.js's addRow checks a row with it,
// then records it in the firm's calendar folder.
function withRow(calendar, { date, holiday, source }, by) {
  if (!by) throw new Refusal('unknown-user', "The user has no role record in the firm's users, so is refused as unknown. Ask a lawyer to record the user's role.");
  if (by.role !== 'lawyer') throw new Refusal('role', `Only a lawyer can add a non-court day. ${by.name} is recorded as ${by.role}. Ask a lawyer to do it.`);
  if (blank(source)) throw new Refusal('calendar-source', 'A non-court day is added only with its source.');
  if (blank(holiday)) throw new Refusal('calendar-name', 'A non-court day is added only with its name.');
  checkDate(date);
  if (!covers(calendar, date)) throw outside(date);
  const row = { date, holiday: holiday.trim(), source: { name: source.trim() }, addedBy: { name: by.name, role: by.role } };
  return createCalendar({ from: calendar.from, to: calendar.to, rows: [...calendar.rows, row] });
}

module.exports = { CALENDAR_NOTICE, createCalendar, seedCalendar, nonCourtDay, skipNonCourt, withRow, outside };
