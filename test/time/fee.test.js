'use strict';

// The late filing fee (spec F4, time rule 7, TIME-LATEFEE): S$50 for every court
// day on any part of which the document was still unfiled after the period
// expired, the fullest reading of O 3 r 2(4)(e) (build issue 167, R2). That is the
// day the period expired on, every court day between, and the filing day
// whatever the time. A due date that is a non-court day counts from the next
// working day, by O 3 r 3(7) (build issue 115, R2). T4.13.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const time = require('../../engine/time');
const { FLAGGED_DOUBT, flaggedCalendar } = require('./helpers');

const fee = (due, filed, calendar) => time.lateFee({ due: { date: due[0], time: due[1] }, filed: { date: filed[0], time: filed[1] } }, { calendar });

// The flag every fee above S$0 carries.
const FULLEST = {
  ruleId: 'TIME-LATEFEE',
  reason:
    'the fee counts every court day on any part of which the document was still unfiled after the period to file it expired: the day the period expired on, every court day between, and the filing day whatever the time of filing. O 3 r 2(4)(e) says "each day that a document remains unfiled after the expiry of the period" and does not say which part days count. This is the fullest reading of the rule, and Court Bundler takes it as the safer reading, so that the fee is not under-estimated. Supreme Court PD 100\'s own example, a document due at 4.00 pm on Monday 4 April 2022 and filed at 4.00 pm on Monday 11 April 2022, gives S$250, and this count gives S$300 for it.',
};

// How time rule 7 names the days counted. `expired` is the time and day the period expired, as the result shows them.
const unfiled = (expired) => `on any part of which the document was still unfiled after the period expired, at ${expired}`;

const april = () => time.createCalendar({ from: '2022-04-01', to: '2022-04-30', rows: [] });

// PD 100's own case. Its example says S$250, and the fullest reading counts the filing day too.
test('T4.13: due 16:00 Mon 4 Apr 2022, filed 16:00 Mon 11 Apr 2022, on a calendar of weekends only, is S$300 (6 court days), and so is a filing at 17:00', () => {
  const r = fee(['2022-04-04', '16:00'], ['2022-04-11', '16:00'], april());
  assert.equal(r.amount, 300);
  assert.equal(r.display, 'S$300');
  assert.equal(r.courtDays, 6);
  // The due day counts, since the document was unfiled after 16:00 on it, and the filing day counts whatever the time.
  assert.deepEqual(r.counted, ['2022-04-04', '2022-04-05', '2022-04-06', '2022-04-07', '2022-04-08', '2022-04-11']);
  assert.equal(r.ruleId, 'TIME-LATEFEE');
  assert.match(r.quote.join(' '), /late filing fee of \$50 for each day/);
  assert.deepEqual(r.timeRules.map((x) => [x.n, x.label]), [[7, 'The safer reading']]);
  assert.equal(r.timeRules[0].effect, `S$50 for each of the 6 court days ${unfiled('16:00 on Mon 4 Apr 2022')}: from Mon 4 Apr 2022 to Mon 11 Apr 2022.`);
  assert.equal(r.movedBy, null);
  assert.deepEqual(r.confirm, [FULLEST]);

  const later = fee(['2022-04-04', '16:00'], ['2022-04-11', '17:00'], april());
  assert.equal(later.display, 'S$300');
  assert.deepEqual(later.counted, r.counted);
});

// Question 3's worked date: the due day after the deadline counts as a day the document remains unfiled.
test('late fee: due 16:00 Mon 30 Nov 2026 and filed 17:00 the same day is S$50, for the due day, flagged confirm as the fullest reading', () => {
  const r = fee(['2026-11-30', '16:00'], ['2026-11-30', '17:00']);
  assert.equal(r.display, 'S$50');
  assert.equal(r.courtDays, 1);
  assert.deepEqual(r.counted, ['2026-11-30']);
  assert.equal(r.movedBy, null);
  assert.deepEqual(r.confirm, [FULLEST]);
  assert.equal(r.timeRules[0].effect, `S$50 for the 1 court day ${unfiled('16:00 on Mon 30 Nov 2026')}: Mon 30 Nov 2026.`);
  // A minute after the due time counts.
  assert.equal(fee(['2026-11-30', '16:00'], ['2026-11-30', '16:01']).display, 'S$50');
});

test('late fee: a filing at or before the due time on the due day is S$0, with no flag', () => {
  for (const at of ['16:00', '15:59', '00:00']) {
    const r = fee(['2026-11-30', '16:00'], ['2026-11-30', at]);
    assert.equal(r.display, 'S$0', at);
    assert.equal(r.courtDays, 0, at);
    assert.deepEqual(r.counted, [], at);
    assert.deepEqual(r.confirm, [], at);
    assert.equal(r.timeRules[0].effect, 'No court day is counted: the document was filed by 16:00 on the due date.', at);
  }
});

// The words the flag quotes are the rule's own, as the rule table holds them.
test("late fee: the fullest reading's flag quotes O 3 r 2(4)(e) in the words the rule table holds", () => {
  const { reason } = fee(['2026-11-30', '16:00'], ['2026-11-30', '17:00']).confirm[0];
  const quoted = reason.match(/"[^"]+"/g).map((q) => q.slice(1, -1));
  assert.deepEqual(quoted, ['each day that a document remains unfiled after the expiry of the period']);
  assert.ok(time.RULES['TIME-LATEFEE'].quote.join(' ').includes(quoted[0]));
  assert.match(reason, /the fullest reading of the rule/);
});

// Build issue 167, R2: the flag and time rule 7 name PD 100's own example beside the count. The two
// figures they name are the example's, as the spec quotes it, and the engine's for the same case.
test("late fee: the flag and time rule 7 name PD 100's example with its S$250, and the S$300 they give for it is the engine's", () => {
  const spec = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'spec.md'), 'utf8');
  const example = 'where a document is required to be filed by 4.00 p.m. on Monday, 4 April 2022 pursuant to the Court’s order, but is only filed at 4.00 p.m. on Monday, 11 April 2022, the Court may order late filing fees of $250 to be paid by the filing party.';
  assert.ok(spec.includes(`"${example}"`), 'the spec quotes the example of PD 100');
  const engine = fee(['2022-04-04', '16:00'], ['2022-04-11', '16:00'], april()).display;
  assert.equal(engine, 'S$300');
  const rule7 = time.TIME_RULES[6].text;
  for (const [name, words] of [['the flag', FULLEST.reason], ['time rule 7', rule7]]) {
    assert.match(words, /Supreme Court PD 100/, name);
    assert.deepEqual(words.match(/S\$\d+/g).slice(-2), ['S$250', engine], name);
  }
  assert.match(FULLEST.reason, /due at 4\.00 pm on Monday 4 April 2022 and filed at 4\.00 pm on Monday 11 April 2022/);
  assert.match(rule7, /the fullest reading of the rule/);
});

test('late fee: cites O 3 r 2(4)(e) and quotes the Rules of Court 2021 as copied from Singapore Statutes Online', () => {
  const r = fee(['2026-11-16', '16:00'], ['2026-11-17', '09:00']);
  assert.equal(r.ruleCited, 'O 3 r 2(4)(e)');
  assert.equal(r.source.name, 'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026');
  assert.deepEqual(r.quote, [
    'Where there is non‑compliance with these Rules, any other written law, the Court’s orders or directions or any practice directions, the Court may exercise all or any of the following powers:',
    'impose a late filing fee of $50 for each day that a document remains unfiled after the expiry of the period within which the document is required to be filed, excluding non‑court days',
  ]);
  assert.equal(r.quoteNote, 'paragraphs (a) to (d) between the two parts, and the semicolon that ends paragraph (e), are left out');
});

// The eve of a weekend. Build issue 167, R2 names the Monday morning filing: the count before it gave S$50.
test('late fee: due 16:00 Fri 13 Nov 2026, a filing on the Saturday is S$50 for the Friday, and one on the Monday is S$100, at 10:00 as after 16:00', () => {
  const saturday = fee(['2026-11-13', '16:00'], ['2026-11-14', '10:00']);
  assert.equal(saturday.display, 'S$50');
  assert.deepEqual(saturday.counted, ['2026-11-13']);
  // The filing day is left out when it is a non-court day, whatever the time.
  assert.equal(fee(['2026-11-13', '16:00'], ['2026-11-14', '17:00']).display, 'S$50');
  assert.equal(fee(['2026-11-13', '16:00'], ['2026-11-15', '23:59']).display, 'S$50');
  const monday = fee(['2026-11-13', '16:00'], ['2026-11-16', '10:00']);
  assert.equal(monday.display, 'S$100');
  assert.deepEqual(monday.counted, ['2026-11-13', '2026-11-16']);
  assert.equal(monday.timeRules[0].effect, `S$50 for each of the 2 court days ${unfiled('16:00 on Fri 13 Nov 2026')}: from Fri 13 Nov 2026 to Mon 16 Nov 2026.`);
  for (const at of ['00:00', '09:00', '16:00', '16:30']) {
    assert.deepEqual(fee(['2026-11-13', '16:00'], ['2026-11-16', at]).counted, ['2026-11-13', '2026-11-16'], at);
  }
});

test('late fee: a filing on a non-court day counts the court days before it and not that day', () => {
  // Due Thu 12 Nov 2026, filed Sat 14 Nov 2026: the Thursday and the Friday.
  const r = fee(['2026-11-12', '16:00'], ['2026-11-14', '10:00']);
  assert.equal(r.display, 'S$100');
  assert.deepEqual(r.counted, ['2026-11-12', '2026-11-13']);
});

// R2's examples of build issue 115. Sat 26 Dec 2026 is a non-court day, so by O 3 r 3(7)
// the act is in time on Mon 28 Dec 2026, the next day that is not one.
const DUE_SATURDAY = ['2026-12-26', '16:00'];

test('late fee: due Sat 26 Dec 2026, a non-court day, and filed Mon 28 Dec 2026 is S$0, with O 3 r 3(7) named as what moved the count', () => {
  const r = fee(DUE_SATURDAY, ['2026-12-28', '10:00']);
  assert.equal(r.display, 'S$0');
  assert.deepEqual(r.counted, []);
  assert.deepEqual(r.confirm, []);
  assert.deepEqual(r.movedBy, { ruleId: 'TIME-NONCOURT', ruleCited: 'O 3 r 3(7)', from: '2026-12-26', to: '2026-12-28', display: 'Mon 28 Dec 2026' });
  assert.deepEqual(r.timeRules.map((x) => x.n), [7, 4]);
  assert.equal(r.timeRules[0].effect, 'Due Sat 26 Dec 2026, a non-court day, so by O 3 r 3(7) a filing on Mon 28 Dec 2026 is in time. No court day is counted: the document was filed by 16:00 on Mon 28 Dec 2026.');
  assert.match(r.timeRules[1].quote, /the act is in time if done on the next day, not being a non‑court day\.$/);
  assert.equal(r.timeRules[1].effect, 'Sat 26 Dec 2026 is a non-court day, so late days are counted from Mon 28 Dec 2026, the next working day, once 16:00 has passed on it.');
  // A filing at exactly the due time on that Monday is in time too.
  assert.equal(fee(DUE_SATURDAY, ['2026-12-28', '16:00']).display, 'S$0');
});

test('late fee: due Sat 26 Dec 2026 and filed Tue 29 Dec 2026 at 10:00 is S$100, for Mon 28 Dec 2026 and the filing day', () => {
  const r = fee(DUE_SATURDAY, ['2026-12-29', '10:00']);
  assert.equal(r.display, 'S$100');
  assert.equal(r.courtDays, 2);
  assert.deepEqual(r.counted, ['2026-12-28', '2026-12-29']);
  assert.equal(r.movedBy.to, '2026-12-28');
  assert.equal(
    r.timeRules[0].effect,
    `Due Sat 26 Dec 2026, a non-court day, so by O 3 r 3(7) a filing on Mon 28 Dec 2026 is in time. S$50 for each of the 2 court days ${unfiled('16:00 on Mon 28 Dec 2026')}: from Mon 28 Dec 2026 to Tue 29 Dec 2026.`,
  );
  assert.deepEqual(r.confirm, [FULLEST]);
});

test('late fee: due on a non-court day, the due time applies on the next working day, so a filing after it that day is S$50', () => {
  const r = fee(DUE_SATURDAY, ['2026-12-28', '16:30']);
  assert.equal(r.display, 'S$50');
  assert.deepEqual(r.counted, ['2026-12-28']);
  assert.deepEqual(r.confirm, [FULLEST]);
  // Filed on the Saturday itself, after the due time, is in time: the act is in time on the Monday.
  const early = fee(DUE_SATURDAY, ['2026-12-26', '17:00']);
  assert.equal(early.display, 'S$0');
  assert.equal(early.movedBy.to, '2026-12-28');
  assert.deepEqual(early.confirm, []);
  // So is a filing on the Sunday between, at any time.
  assert.equal(fee(DUE_SATURDAY, ['2026-12-27', '23:00']).display, 'S$0');
});

// A due date on a public holiday under the Holidays Act 1998: Fri 25 Dec 2026, Christmas Day.
test('late fee: due 16:00 on Christmas Day, Fri 25 Dec 2026, a filing by 16:00 on Mon 28 Dec 2026 is S$0 and one after it is S$50', () => {
  const inTime = fee(['2026-12-25', '16:00'], ['2026-12-28', '15:00']);
  assert.equal(inTime.display, 'S$0');
  assert.equal(inTime.movedBy.display, 'Mon 28 Dec 2026');
  const late = fee(['2026-12-25', '16:00'], ['2026-12-28', '17:00']);
  assert.equal(late.display, 'S$50');
  assert.deepEqual(late.counted, ['2026-12-28']);
  // The Monday after a Sunday holiday, by Holidays Act 1998 s 4(2): due Mon 9 Nov 2026, in time on Tue 10 Nov 2026.
  const dayAfter = fee(['2026-11-09', '16:00'], ['2026-11-11', '10:00']);
  assert.equal(dayAfter.movedBy.display, 'Tue 10 Nov 2026');
  assert.deepEqual(dayAfter.counted, ['2026-11-10', '2026-11-11']);
});

// Build issue 115, R12: the due date is looked up in the calendar only when the filing
// is after the due date and time, so a filing by then on a due date outside the calendar is S$0.
test('late fee: a filing on or before a due date outside the calendar, by the due time, is S$0, with no lookup of the due date', () => {
  for (const [due, filed] of [
    ['2026-10-15', '2026-10-10'],
    ['2026-10-15', '2026-10-15'],
    ['2028-01-01', '2027-12-31'],
  ]) {
    const r = fee([due, '16:00'], [filed, '10:00']);
    assert.equal(r.display, 'S$0', `${due} ${filed}`);
    assert.deepEqual(r.counted, [], `${due} ${filed}`);
    assert.equal(r.movedBy, null, `${due} ${filed}`);
    assert.deepEqual(r.confirm, [], `${due} ${filed}`);
  }
  // A filing before the due date is in time whatever its time of day.
  assert.equal(fee(['2026-10-15', '16:00'], ['2026-10-14', '23:00']).display, 'S$0');
  // A filing at exactly the due time on the due date is by the due time: no lookup, and no move off a non-court day.
  assert.equal(fee(['2026-10-15', '16:00'], ['2026-10-15', '16:00']).display, 'S$0');
  const saturday = fee(['2026-11-14', '16:00'], ['2026-11-14', '16:00']);
  assert.deepEqual([saturday.display, saturday.movedBy, saturday.timeRules.map((r) => r.n)], ['S$0', null, [7]]);
});

test('late fee: a filing after a due date outside the calendar, or after the due time on it, is refused, naming the due date', () => {
  const refusal = { code: 'outside-calendar', message: 'The non-court day calendar does not cover 31 Oct 2026' };
  assert.throws(() => fee(['2026-10-31', '16:00'], ['2026-11-02', '10:00']), refusal);
  // The due day itself may count, so it is looked up for a filing after the due time on it.
  assert.throws(() => fee(['2026-10-31', '16:00'], ['2026-10-31', '16:30']), refusal);
});

test('late fee: a due date on a non-court day whose next working day passes a day the calendar flags confirm carries that flag', () => {
  // Sun 8 Nov 2026 is a weekend, and Mon 9 Nov 2026 is the test calendar's flagged row, so the act is in time on Tue 10 Nov 2026.
  const r = fee(['2026-11-08', '16:00'], ['2026-11-11', '10:00'], flaggedCalendar());
  assert.equal(r.movedBy.to, '2026-11-10');
  assert.deepEqual(r.counted, ['2026-11-10', '2026-11-11']);
  assert.deepEqual(r.confirm, [FULLEST, { ruleId: 'TIME-NONCOURT', reason: `the next working day skips Mon 9 Nov 2026, a non-court day the calendar flags confirm: ${FLAGGED_DOUBT}` }]);
});

test('late fee: a due date on the Sunday before a seeded Monday after a Sunday holiday moves past the Monday with no flag of the calendar', () => {
  const r = fee(['2026-11-08', '16:00'], ['2026-11-11', '10:00']);
  assert.equal(r.movedBy.to, '2026-11-10');
  assert.deepEqual(r.counted, ['2026-11-10', '2026-11-11']);
  assert.deepEqual(r.confirm, [FULLEST]);
});

test('late fee: a filing on the next court day is S$100, for the due day and the filing day, at any time of that day', () => {
  for (const at of ['00:00', '09:00', '16:00', '23:59']) {
    const next = fee(['2026-11-16', '16:00'], ['2026-11-17', at]);
    assert.equal(next.display, 'S$100', at);
    assert.deepEqual(next.counted, ['2026-11-16', '2026-11-17'], at);
  }
});

test('late fee: non-court days between the due date and the filing are not counted', () => {
  // Due Thu 24 Dec 2026, filed Mon 28 Dec 2026: the due day and the filing day count, and Christmas Day and the weekend are left out.
  for (const at of ['10:00', '17:00']) {
    const r = fee(['2026-12-24', '16:00'], ['2026-12-28', at]);
    assert.equal(r.display, 'S$100', at);
    assert.deepEqual(r.counted, ['2026-12-24', '2026-12-28'], at);
  }
});

// A period that spans the New Year. Fri 1 Jan 2027 is New Year's Day, a public holiday
// in the Schedule to the Holidays Act 1998, and Sat 2 and Sun 3 Jan 2027 are the weekend.
test("late fee: due 16:00 Thu 31 Dec 2026 and filed 10:00 Mon 4 Jan 2027 is S$100, for the due day and the filing day, with New Year's Day and the weekend left out", () => {
  const r = fee(['2026-12-31', '16:00'], ['2027-01-04', '10:00']);
  assert.equal(r.display, 'S$100');
  assert.equal(r.courtDays, 2);
  assert.deepEqual(r.counted, ['2026-12-31', '2027-01-04']);
  assert.equal(r.movedBy, null);
  assert.deepEqual(r.confirm, [FULLEST]);
  assert.equal(r.timeRules[0].effect, `S$50 for each of the 2 court days ${unfiled('16:00 on Thu 31 Dec 2026')}: from Thu 31 Dec 2026 to Mon 4 Jan 2027.`);
  const days = time.seedCalendar().rows.filter((row) => row.date >= '2026-12-31' && row.date <= '2027-01-04').map((row) => [row.date, row.holiday]);
  assert.deepEqual(days, [['2027-01-01', "New Year's Day"]]);
});

test('late fee: a non-court day the calendar flags confirm is left out of the count, and the fee is flagged', () => {
  // Due Fri 6 Nov 2026, filed Tue 10 Nov 2026: the weekend and Mon 9 Nov (the test calendar's flagged row) are left out.
  const r = fee(['2026-11-06', '16:00'], ['2026-11-10', '10:00'], flaggedCalendar());
  assert.equal(r.display, 'S$100');
  assert.deepEqual(r.counted, ['2026-11-06', '2026-11-10']);
  assert.deepEqual(r.confirm, [FULLEST, { ruleId: 'TIME-LATEFEE', reason: `the count left out Mon 9 Nov 2026, a non-court day the calendar flags confirm: ${FLAGGED_DOUBT}` }]);
});

test('late fee: a seeded Monday after a Sunday holiday is left out of the count with no flag of the calendar', () => {
  const r = fee(['2026-11-06', '16:00'], ['2026-11-10', '10:00']);
  assert.equal(r.display, 'S$100');
  assert.deepEqual(r.counted, ['2026-11-06', '2026-11-10']);
  assert.deepEqual(r.confirm, [FULLEST]);
});

test('late fee: a filing before the due date is S$0, and a count past the calendar is refused', () => {
  assert.equal(fee(['2026-11-16', '16:00'], ['2026-11-12', '16:00']).amount, 0);
  assert.throws(() => fee(['2027-12-30', '16:00'], ['2028-01-03', '16:00']), {
    message: 'The non-court day calendar does not cover 1 Jan 2028',
  });
});

test('late fee: a due time or a filing time that is not a 24-hour time is refused, whatever the dates', () => {
  for (const bad of ['4pm', '24:00', '16:60', '', null, undefined]) {
    assert.throws(() => fee(['2026-11-16', bad], ['2026-11-18', '10:00']), { code: 'input', message: /is not a 24-hour time of the form HH:MM/ }, `due ${bad}`);
    assert.throws(() => fee(['2026-11-16', '16:00'], ['2026-11-12', bad]), { code: 'input', message: /is not a 24-hour time of the form HH:MM/ }, `filed ${bad}`);
  }
});
