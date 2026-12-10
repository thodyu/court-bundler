'use strict';

// Counting, short periods, periods that end on non-court days, the special date
// hearing and the edges of the calendar (spec F4, time rules 2 to 5 and 8): T4.7
// to T4.9, T4.11 and T4.21. The special date hearing counts back on the safer
// reading (build issue 167, R1, question 1).

const test = require('node:test');
const assert = require('node:assert/strict');
const time = require('../../engine/time');
const { FLAGGED_DOUBT, FLAGGED_HOLIDAY, flaggedCalendar } = require('./helpers');

// `calendar` is left out for the seed calendar. The tests of a day the calendar
// flags confirm pass the test calendar, since no seeded row carries the flag (build issue 122).
const period = (from, days, calendar) => {
  const result = time.propose({ trigger: 'period', from, days }, { calendar });
  assert.equal(result.rows.length, 1);
  return result.rows[0];
};
const hearing = (date, calendar) => time.propose({ trigger: 'special-date-hearing', hearing: date }, { calendar }).rows[0];
const ns = (rules) => rules.map((r) => r.n);
// The flag every special date hearing row carries (build issue 167, R1, question 1).
// `first` is the working day before the hearing, as the row shows a date.
const sdhSafer = (first) => ({
  ruleId: 'ST-TIME-SDH',
  reason: `PD 74(1) asks for the bundles "no later than 1 working day in advance of the hearing", and O 3 r 3(4), which PD 4 applies, says the period "ends immediately before that date". Whether a filing on ${first}, the working day before the hearing, is in time is not settled, so Court Bundler takes the safer reading and proposes the working day before it.`,
});

test('T4.7: a 3-day period from Thu 10 Dec 2026 ends Tue 15 Dec 2026', () => {
  const r = period('2026-12-10', 3);
  assert.equal(r.ruleId, 'TIME-SHORT');
  assert.equal(r.ruleCited, 'O 3 r 3(6), digest para 29');
  assert.equal(r.display, 'Tue 15 Dec 2026');
  assert.deepEqual(r.counted, ['2026-12-11', '2026-12-14', '2026-12-15']);
  assert.deepEqual(r.confirm, []);
  assert.deepEqual(ns(r.timeRules), [2, 3]);
});

test('T4.8: a 3-day period from Wed 23 Dec 2026 leaves out Christmas Day and the weekend', () => {
  const r = period('2026-12-23', 3);
  assert.equal(r.display, 'Tue 29 Dec 2026');
  assert.deepEqual(r.counted, ['2026-12-24', '2026-12-28', '2026-12-29']);
});

test('T4.9: a 7-day period from Thu 10 Dec 2026 counts calendar days to Thu 17 Dec 2026', () => {
  const r = period('2026-12-10', 7);
  assert.equal(r.display, 'Thu 17 Dec 2026');
  assert.equal(r.counted, undefined);
});

test('counting: the trigger day is not counted, and 5 weeks is 35 days', () => {
  const defence = time.propose({ trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '10:00' }, where: 'out' }).rows[1];
  assert.equal(defence.days, 35);
  assert.equal(defence.date, period('2026-11-02', 35).date);
  assert.equal(period('2026-11-02', 14).date, '2026-11-16');
  const counting = defence.timeRules.find((r) => r.n === 2);
  assert.equal(counting.label, 'Assumed');
  assert.equal(counting.ruleId, null);
});

test('counting: a 6-day period leaves out non-court days, and a 7-day period does not', () => {
  const six = period('2026-12-10', 6);
  assert.equal(six.display, 'Fri 18 Dec 2026');
  assert.deepEqual(six.counted, ['2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  assert.match(six.timeRules.find((r) => r.n === 3).effect, /6 days or less/);
  const seven = period('2026-12-10', 7);
  assert.equal(seven.display, 'Thu 17 Dec 2026');
  assert.match(seven.timeRules.find((r) => r.n === 3).effect, /7 days or more/);
});

test('counting: a period of 1 day from a Friday ends on the Monday', () => {
  assert.equal(period('2026-11-13', 1).display, 'Mon 16 Nov 2026');
  assert.equal(period('2026-12-11', 1).display, 'Mon 14 Dec 2026');
});

test('counting: a short period that leaves out a day the calendar flags confirm is flagged too', () => {
  // Mon 9 Nov 2026 is the test calendar's flagged row.
  const r = period('2026-11-06', 1, flaggedCalendar());
  assert.equal(r.display, 'Tue 10 Nov 2026');
  assert.equal(r.confirm.length, 1);
  assert.equal(r.confirm[0].reason, `the count left out Mon 9 Nov 2026, a non-court day the calendar flags confirm: ${FLAGGED_DOUBT}`);
});

test('counting: a short period that leaves out a seeded Monday after a Sunday holiday is not flagged', () => {
  const r = period('2026-11-06', 1);
  assert.equal(r.display, 'Tue 10 Nov 2026');
  assert.deepEqual(r.counted, ['2026-11-10']);
  assert.deepEqual(r.confirm, []);
});

test('counting: a period that is not a whole number of days from 1 up is refused', () => {
  for (const days of [0, -1, 1.5, '3', null, undefined]) {
    assert.throws(() => time.propose({ trigger: 'period', from: '2026-12-10', days }), /whole number of days/, String(days));
  }
});

test('non-court day endings: the date is never moved, and the next working day skips the Christmas and New Year weekend', () => {
  const christmas = period('2026-12-18', 7);
  assert.equal(christmas.date, '2026-12-25');
  assert.equal(christmas.nextWorkingDayDisplay, 'Mon 28 Dec 2026');
  assert.deepEqual(christmas.confirm.map((c) => c.ruleId), ['TIME-NONCOURT']);
  assert.deepEqual(ns(christmas.timeRules), [2, 3, 4]);
  const working = christmas.timeRules.find((r) => r.n === 4);
  assert.equal(working.label, 'Flag only');
  assert.match(working.effect, /not moved/);

  // Build issue 115, R6: rule 4's words are O 3 r 3(7) of the Rules of Court 2021.
  assert.match(working.source.name, /^Rules of Court 2021, copied from Singapore Statutes Online/);
  assert.match(working.quote, /^Where the time prescribed by these Rules/);
  assert.equal(working.note, 'Flag only: a proposed date is never moved.');
  const short = christmas.timeRules.find((r) => r.n === 3);
  assert.equal(short.source.para, '29');
  assert.equal(short.note, null);

  const newYear = period('2026-12-25', 7);
  assert.equal(newYear.date, '2027-01-01');
  assert.equal(newYear.nextWorkingDayDisplay, 'Mon 4 Jan 2027');
  // The next working day rests on the glossary's definition of a working day.
  assert.match(newYear.workingDay.quote, /Any day other than a/);
});

test('non-court day endings: a date that ends on a day the calendar flags confirm keeps the calendar\'s doubt in its reason', () => {
  // Mon 9 Nov 2026 is the test calendar's flagged row.
  const calendar = flaggedCalendar();
  const r = period('2026-11-02', 7, calendar);
  assert.equal(r.display, 'Mon 9 Nov 2026');
  assert.equal(r.nextWorkingDayDisplay, 'Tue 10 Nov 2026');
  assert.equal(r.confirm.length, 1);
  assert.equal(r.confirm[0].reason, `Mon 9 Nov 2026 is a non-court day (${FLAGGED_HOLIDAY}). ${FLAGGED_DOUBT} The date is not moved. The next working day is Tue 10 Nov 2026.`);
  const hearing9Nov = hearing('2026-11-09', calendar);
  assert.equal(hearing9Nov.confirm[0].reason, `the hearing day Mon 9 Nov 2026 is a non-court day (${FLAGGED_HOLIDAY}). ${FLAGGED_DOUBT}`);
  assert.deepEqual(hearing9Nov.confirm.slice(1), [sdhSafer('Fri 6 Nov 2026')]);
});

test('non-court day endings: a date that ends on a seeded Monday after a Sunday holiday carries no doubt in its reason', () => {
  const r = period('2026-11-02', 7);
  assert.equal(r.display, 'Mon 9 Nov 2026');
  assert.equal(r.confirm.length, 1);
  assert.equal(r.confirm[0].reason, 'Mon 9 Nov 2026 is a non-court day (Deepavali, day after). The date is not moved. The next working day is Tue 10 Nov 2026.');
  assert.deepEqual(hearing('2026-11-09').confirm.map((c) => c.reason), ['the hearing day Mon 9 Nov 2026 is a non-court day (Deepavali, day after).', sdhSafer('Fri 6 Nov 2026').reason]);
});

test('non-court day endings: a next working day that skips a day flagged confirm says so', () => {
  // Sun 8 Nov 2026: Mon 9 Nov is flagged on the test calendar, so the next working day Tue 10 Nov is too.
  const r = period('2026-11-01', 7, flaggedCalendar());
  assert.equal(r.display, 'Sun 8 Nov 2026');
  assert.equal(r.nextWorkingDayDisplay, 'Tue 10 Nov 2026');
  assert.equal(r.confirm.length, 2);
  assert.equal(r.confirm[1].reason, `the next working day skips Mon 9 Nov 2026, a non-court day the calendar flags confirm: ${FLAGGED_DOUBT}`);
});

test('T4.11: a contested special date hearing on Mon 28 Dec 2026 needs bundles by Wed 23 Dec 2026, the working day before Thu 24 Dec 2026, flagged confirm as the safer reading', () => {
  const r = hearing('2026-12-28');
  assert.equal(r.ruleId, 'ST-TIME-SDH');
  assert.equal(r.ruleCited, 'State Courts PD 74(1)');
  assert.equal(r.date, '2026-12-23');
  assert.equal(r.display, 'Wed 23 Dec 2026');
  assert.match(r.quote.join(' '), /no later than 1 working day in advance of the hearing/);
  assert.equal(r.source.lastUpdated, '15 July 2026');
  assert.deepEqual(ns(r.timeRules), [5]);
  assert.equal(r.timeRules[0].label, 'The safer reading');
  assert.equal(
    r.timeRules[0].effect,
    'Back from the hearing on Mon 28 Dec 2026, which is not counted: Thu 24 Dec 2026 is the 1 working day in advance, and the bundles are due the working day before it, Wed 23 Dec 2026, the safer reading.',
  );
  assert.deepEqual(r.confirm, [sdhSafer('Thu 24 Dec 2026')]);
  assert.equal(r.nextWorkingDay, null);
});

// The words the flag quotes are the rules' own, as the rule table holds them.
test("ST-TIME-SDH: the safer reading's flag quotes PD 74(1) and O 3 r 3(4) in the words the rule table holds", () => {
  const { reason } = hearing('2026-12-28').confirm[0];
  const quoted = reason.match(/"[^"]+"/g).map((q) => q.slice(1, -1));
  assert.deepEqual(quoted, ['no later than 1 working day in advance of the hearing', 'ends immediately before that date']);
  assert.ok(time.RULES['ST-TIME-SDH'].quote.join(' ').includes(quoted[0]));
  assert.ok(time.RULES['TIME-BEFORE'].quote.join(' ').includes(quoted[1]));
});

test('ST-TIME-SDH: before a Tuesday hearing the bundles are due the Friday, and a hearing on a non-court day is flagged', () => {
  assert.equal(hearing('2026-12-15').display, 'Fri 11 Dec 2026');
  const saturday = hearing('2026-12-12');
  assert.equal(saturday.display, 'Thu 10 Dec 2026');
  assert.match(saturday.confirm[0].reason, /hearing day Sat 12 Dec 2026 is a non-court day/);
  assert.deepEqual(saturday.confirm[1], sdhSafer('Fri 11 Dec 2026'));
});

// Holidays Act 1998 s 4(2) makes Mon 9 Nov 2026 a public holiday, the day after Deepavali on a Sunday.
test('ST-TIME-SDH: a hearing on Tue 10 Nov 2026, the day after a public holiday, needs bundles by Thu 5 Nov 2026', () => {
  const r = hearing('2026-11-10');
  assert.equal(r.display, 'Thu 5 Nov 2026');
  assert.deepEqual(r.confirm, [sdhSafer('Fri 6 Nov 2026')]);
  // The count back from Thu 12 Nov 2026 ends on Tue 10 Nov 2026, and from Wed 11 Nov 2026 its second step passes the holiday.
  assert.equal(hearing('2026-11-12').display, 'Tue 10 Nov 2026');
  assert.equal(hearing('2026-11-11').display, 'Fri 6 Nov 2026');
});

test('ST-TIME-SDH: on the eve of a weekend, a Monday hearing needs bundles by the Thursday and a Friday hearing by the Wednesday', () => {
  assert.equal(hearing('2026-12-14').display, 'Thu 10 Dec 2026');
  assert.deepEqual(hearing('2026-12-14').confirm, [sdhSafer('Fri 11 Dec 2026')]);
  assert.equal(hearing('2026-12-18').display, 'Wed 16 Dec 2026');
  assert.deepEqual(hearing('2026-12-18').confirm, [sdhSafer('Thu 17 Dec 2026')]);
});

test('ST-TIME-SDH: a count back whose second step passes a day the calendar flags confirm is flagged too', () => {
  // Mon 9 Nov 2026 is the test calendar's flagged row. Back from Wed 11 Nov: Tue 10 Nov, then past Mon 9 and the weekend to Fri 6 Nov.
  const r = hearing('2026-11-11', flaggedCalendar());
  assert.equal(r.display, 'Fri 6 Nov 2026');
  assert.deepEqual(r.confirm, [
    { ruleId: 'ST-TIME-SDH', reason: `the count back skips Mon 9 Nov 2026, a non-court day the calendar flags confirm: ${FLAGGED_DOUBT}` },
    sdhSafer('Tue 10 Nov 2026'),
  ]);
});

test('calendar edges: a count that needs a day before 1 Nov 2026 is refused, naming the date', () => {
  // Back from Mon 2 Nov 2026: Sun 1 Nov is a non-court day, so the count needs Sat 31 Oct.
  // Back from Tue 3 Nov 2026: Mon 2 Nov is the working day before, and the step before it needs Sat 31 Oct too.
  for (const date of ['2026-11-02', '2026-11-03']) {
    assert.throws(
      () => hearing(date),
      (error) => error instanceof time.Refusal && error.message === 'The non-court day calendar does not cover 31 Oct 2026' && error.timeRule === 8 && error.code === 'outside-calendar',
      date,
    );
  }
  assert.equal(hearing('2026-11-04').display, 'Mon 2 Nov 2026');
});

test('T4.21: a 3-day period from Wed 29 Dec 2027 is refused, since the count needs 1 Jan 2028', () => {
  assert.throws(() => period('2027-12-29', 3), { message: 'The non-court day calendar does not cover 1 Jan 2028' });
  assert.equal(period('2027-12-28', 3).display, 'Fri 31 Dec 2027');
});

// Review L4: a period of any size is a clean refusal, never a raw error.
test('calendar edges: a period far past the calendar is refused with the rule 8 message', () => {
  assert.throws(() => period('2026-11-02', 1e6), { message: 'The non-court day calendar does not cover 29 Sep 4764' });
  for (const days of [3e6, 1e9, Number.MAX_SAFE_INTEGER]) {
    assert.throws(
      () => period('2026-11-02', days),
      (error) => error instanceof time.Refusal && error.code === 'outside-calendar' && error.message === 'The non-court day calendar does not cover 1 Jan 2028',
      String(days),
    );
  }
});

test('calendar edges: a calendar-day period that ends after 31 Dec 2027 is refused, naming the date', () => {
  assert.throws(() => period('2027-12-24', 14), { message: 'The non-court day calendar does not cover 7 Jan 2028' });
  assert.throws(
    () => time.propose({ trigger: 'statement-of-claim', served: { date: '2027-12-31', time: '17:30' }, where: 'in' }),
    { message: 'The non-court day calendar does not cover 1 Jan 2028' },
  );
});
