'use strict';

// The limits of PD 86(1) (spec F3 and section 2.1, "Limits and submissions"):
// ST-LIMIT-DOCS and ST-LIMIT-SIZE once per submission, ST-LIMIT-PAGES once per
// file, and ST-LIMIT-NOTICE only when one of them fails, with the last working
// day on or before the day before the 14th day before the intended filing date,
// the safer reading of "at least 14 days before" (build issue 167, R1, question 1,
// and R7), flagged confirm, and the option to raise with the Registrar.

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkDocumentCount } = require('../../engine/check/limit-docs');
const { checkPageCount } = require('../../engine/check/limit-pages');
const { checkSize } = require('../../engine/check/limit-size');
const { checkNotice, splitPlan, countedDay, workingDayOnOrBefore, CONFIRM, OPTION, NO_SPLIT_CURE, REGISTRAR_DIRECTS } = require('../../engine/check/limit-notice');
const profile = require('../../engine/profiles/state-civil-efs');
const time = require('../../engine/time');

const MB = 1e6;
const only = (lines) => {
  assert.equal(lines.length, 1);
  return lines[0];
};

test('ST-LIMIT-DOCS: 99 documents pass and 100 fail, each with its count and the limit', () => {
  assert.deepEqual(checkDocumentCount(99), [{ ruleId: 'ST-LIMIT-DOCS', status: 'pass', detail: '99 documents, limit 99.' }]);
  assert.deepEqual(checkDocumentCount(100), [{ ruleId: 'ST-LIMIT-DOCS', status: 'fail', detail: '100 documents, limit 99.' }]);
  assert.equal(only(checkDocumentCount(101)).detail, '101 documents, limit 99.');
  assert.equal(only(checkDocumentCount(1)).detail, '1 document, limit 99.');
});

test('ST-LIMIT-PAGES: 9,999 pages pass and 10,000 fail', () => {
  assert.deepEqual(checkPageCount(9999), [{ ruleId: 'ST-LIMIT-PAGES', status: 'pass', detail: '9,999 pages, limit 9,999.' }]);
  assert.deepEqual(checkPageCount(10000), [{ ruleId: 'ST-LIMIT-PAGES', status: 'fail', detail: '10,000 pages, limit 9,999.' }]);
  assert.equal(only(checkPageCount(1)).detail, '1 page, limit 9,999.');
});

test('ST-LIMIT-SIZE: 400,000,000 bytes pass and one byte more fails, the size in MB and in bytes', () => {
  assert.deepEqual(checkSize(400 * MB), [{ ruleId: 'ST-LIMIT-SIZE', status: 'pass', detail: '400.00 MB (400,000,000 bytes), limit 400 MB, taking 1 MB as 1,000,000 bytes.' }]);
  assert.deepEqual(checkSize(400 * MB + 1), [{ ruleId: 'ST-LIMIT-SIZE', status: 'fail', detail: '400.00 MB (400,000,001 bytes), limit 400 MB, taking 1 MB as 1,000,000 bytes.' }]);
  assert.equal(only(checkSize(420500123)).detail, '420.50 MB (420,500,123 bytes), limit 400 MB, taking 1 MB as 1,000,000 bytes.');
  assert.equal(only(checkSize(1234)).status, 'pass');
});

test('the counted day is the day before the 14th calendar day before the intended filing date, across a month end and a year end', () => {
  assert.equal(countedDay('2026-11-30'), '2026-11-15');
  assert.equal(countedDay('2026-12-10'), '2026-11-25');
  assert.equal(countedDay('2027-01-05'), '2026-12-21');
  assert.equal(countedDay('2028-03-01'), '2028-02-15');
});

const files = (...specs) => specs.map(([name, pageCount, bytes]) => ({ name, pageCount, bytes }));
const passing = [...checkDocumentCount(2), ...checkPageCount(3), ...checkSize(10)];

test('ST-LIMIT-NOTICE appears only when a limit line fails', () => {
  const two = files(['a.pdf', 3, 5], ['b.pdf', 3, 5]);
  assert.deepEqual(checkNotice({ limitLines: passing, files: two, filingDate: '2026-11-30' }), []);
  assert.deepEqual(checkNotice({ limitLines: passing, files: two, filingDate: null }), []);
  const failing = [...passing, ...checkPageCount(10000)];
  assert.equal(checkNotice({ limitLines: failing, files: two, filingDate: '2026-11-30' }).length, 1);
});

const many = files(...Array.from({ length: 101 }, (_, i) => [`doc-${i + 1}.pdf`, 1, 1000]));
const noticeFor = (filingDate) => only(checkNotice({ limitLines: checkDocumentCount(101), files: many, filingDate }));

// Question 1's worked date: a filing on Mon 30 Nov 2026 counts to Sun 15 Nov 2026, a day earlier
// than Mon 16 Nov 2026. The line leads with the last working day, the date to act by (R7).
test('with a filing date of Mon 30 Nov 2026, ST-LIMIT-NOTICE leads with Fri 13 Nov 2026, the last working day, then gives Sun 15 Nov 2026, the counted day, flagged confirm as the safer reading', () => {
  const line = noticeFor('2026-11-30');
  assert.equal(line.ruleId, 'ST-LIMIT-NOTICE');
  assert.equal(line.status, 'warn');
  assert.equal(
    line.detail,
    'Inform the Registrar by Fri 13 Nov 2026, the last working day before Sun 15 Nov 2026. Sun 15 Nov 2026, a non-court day (Sunday), is the day before the 14th day before the intended filing date, Mon 30 Nov 2026.',
  );
  assert.ok(line.detail.indexOf('Fri 13 Nov 2026') < line.detail.indexOf('Sun 15 Nov 2026'), 'the working day comes first');
  assert.equal(line.notifyBy, '2026-11-13');
  assert.equal(line.countedDay, '2026-11-15');
  assert.equal(line.confirm, CONFIRM);
  assert.equal(
    CONFIRM,
    'PD 86(4) says "at least 14 days before the intended filing date", and O 3 r 3(4) of the Rules of Court 2021, which PD 4 applies, says such a period "ends immediately before that date". Whether the 14th day before the filing date is itself in time is not settled, so Court Bundler takes the safer reading and counts to the day before it. The date to act by is the last working day on or before that day.',
  );
});

// The words the flag quotes are the rules' own, as the profile and the rule table hold them.
test("ST-LIMIT-NOTICE: the safer reading's flag quotes PD 86(4) and O 3 r 3(4) in the words the profile and the rule table hold", () => {
  const quoted = CONFIRM.match(/"[^"]+"/g).map((q) => q.slice(1, -1));
  assert.deepEqual(quoted, ['at least 14 days before the intended filing date', 'ends immediately before that date']);
  assert.ok(profile.rule('ST-LIMIT-NOTICE').quote.includes(quoted[0]));
  assert.ok(time.RULES['TIME-BEFORE'].quote.join(' ').includes(quoted[1]));
});

test('ST-LIMIT-NOTICE: a counted day that is a working day is the date to act by, and is given alone', () => {
  const line = noticeFor('2027-01-05');
  assert.equal(line.detail, 'Inform the Registrar by Mon 21 Dec 2026, the day before the 14th day before the intended filing date, Tue 5 Jan 2027.');
  assert.equal(line.notifyBy, '2026-12-21');
  assert.equal(line.countedDay, '2026-12-21');
});

// Holidays Act 1998 s 4(2) makes Mon 9 Nov 2026 a public holiday, the day after Deepavali on a Sunday.
test('ST-LIMIT-NOTICE: a counted day on a public holiday leads with the last working day before it, and names the holiday after', () => {
  const line = noticeFor('2026-11-24');
  assert.equal(
    line.detail,
    'Inform the Registrar by Fri 6 Nov 2026, the last working day before Mon 9 Nov 2026. Mon 9 Nov 2026, a non-court day (Deepavali, day after), is the day before the 14th day before the intended filing date, Tue 24 Nov 2026.',
  );
  assert.equal(line.notifyBy, '2026-11-06');
  assert.equal(line.countedDay, '2026-11-09');
  // Christmas Day, Fri 25 Dec 2026: the working day before it is the Thursday.
  const christmas = noticeFor('2027-01-09');
  assert.equal(christmas.notifyBy, '2026-12-24');
  assert.equal(christmas.countedDay, '2026-12-25');
  assert.match(christmas.detail, /^Inform the Registrar by Thu 24 Dec 2026, the last working day before Fri 25 Dec 2026\. Fri 25 Dec 2026, a non-court day \(Christmas Day\), is the day before/);
});

test('ST-LIMIT-NOTICE: on the eve of a weekend, a counted day on the Friday stands, and one on the Saturday leads with the Friday', () => {
  const friday = noticeFor('2026-11-28');
  assert.equal(friday.notifyBy, '2026-11-13');
  assert.equal(friday.countedDay, '2026-11-13');
  assert.doesNotMatch(friday.detail, /non-court day/);
  const saturday = noticeFor('2026-11-29');
  assert.equal(saturday.notifyBy, '2026-11-13');
  assert.equal(saturday.countedDay, '2026-11-14');
  assert.match(saturday.detail, /^Inform the Registrar by Fri 13 Nov 2026, the last working day before Sat 14 Nov 2026\. Sat 14 Nov 2026, a non-court day \(Saturday\), is the day before/);
});

// For each filing date from 20 Nov 2026 to 20 Jan 2027, the date the line leads with is a working day of the seed calendar (R7).
test('ST-LIMIT-NOTICE: for each filing date of two months, the date the line leads with is a working day on or before the counted day', () => {
  const calendar = time.seedCalendar();
  const addDay = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  for (let filing = '2026-11-20'; filing <= '2027-01-20'; filing = addDay(filing, 1)) {
    const line = noticeFor(filing);
    assert.equal(line.countedDay, addDay(filing, -15), filing);
    assert.ok(line.notifyBy <= line.countedDay, filing);
    assert.deepEqual(time.nonCourtDay(calendar, line.notifyBy), [], filing);
    assert.ok(line.detail.startsWith(`Inform the Registrar by ${time.displayDate(line.notifyBy)}, `), filing);
    // No working day lies between the two.
    for (let day = addDay(line.notifyBy, 1); day <= line.countedDay; day = addDay(day, 1)) assert.notDeepEqual(time.nonCourtDay(calendar, day), [], `${filing} ${day}`);
  }
});

test('ST-LIMIT-NOTICE: when the non-court day calendar does not cover the count, the line leads with the last working day unnamed, gives the counted day and no date to act by', () => {
  // The calendar starts on Sun 1 Nov 2026 and ends on Fri 31 Dec 2027.
  const after = noticeFor('2028-03-01');
  assert.equal(
    after.detail,
    "Inform the Registrar by the last working day on or before Tue 15 Feb 2028, the day before the 14th day before the intended filing date, Wed 1 Mar 2028. Court Bundler's non-court day calendar does not cover 15 Feb 2028, so it cannot name that working day.",
  );
  assert.equal(after.notifyBy, null);
  assert.equal(after.countedDay, '2028-02-15');
  // Sun 1 Nov 2026 is in the calendar, and the working day before it is not.
  const before = noticeFor('2026-11-16');
  assert.equal(before.notifyBy, null);
  assert.equal(before.countedDay, '2026-11-01');
  assert.equal(
    before.detail,
    "Inform the Registrar by the last working day on or before Sun 1 Nov 2026, the day before the 14th day before the intended filing date, Mon 16 Nov 2026. Court Bundler's non-court day calendar does not cover 31 Oct 2026, so it cannot name that working day.",
  );
});

test('ST-LIMIT-NOTICE: only a day the calendar does not cover gives the line to check, and any other error of the calendar surfaces as itself', () => {
  const calendar = time.seedCalendar();
  assert.deepEqual(workingDayOnOrBefore('2026-11-15', calendar), { workingDay: '2026-11-13', nonCourt: 'Sunday', notCovered: null });
  assert.deepEqual(workingDayOnOrBefore('2026-11-13', calendar), { workingDay: '2026-11-13', nonCourt: null, notCovered: null });
  assert.deepEqual(workingDayOnOrBefore('2026-11-01', calendar), { workingDay: null, nonCourt: 'Sunday', notCovered: '2026-10-31' });
  assert.deepEqual(workingDayOnOrBefore('2028-02-15', calendar), { workingDay: null, nonCourt: null, notCovered: '2028-02-15' });
  // A calendar whose rows cannot be read is not a day outside the calendar.
  assert.throws(() => workingDayOnOrBefore('2026-11-13', { from: '2026-11-01', to: '2027-12-31', rows: null }), TypeError);
  assert.throws(() => workingDayOnOrBefore('13 Nov 2026', calendar), { code: 'input' });
});

test('without a filing date, ST-LIMIT-NOTICE shows the rule with no date and asks for one', () => {
  const big = files(['big.pdf', 10000, 5]);
  const line = only(checkNotice({ limitLines: checkPageCount(10000), files: big, filingDate: null }));
  assert.equal(line.detail, 'No intended filing date is set. Enter one to see the date by which to inform the Registrar.');
  assert.equal(line.notifyBy, null);
  assert.equal(line.countedDay, null);
  assert.equal(line.confirm, CONFIRM);
  assert.doesNotMatch(line.detail, /\d/);
});

test('the option: 101 documents give a plan of two submissions, of 99 and 2 documents, in the order given', () => {
  const many = files(...Array.from({ length: 101 }, (_, i) => [`doc-${i + 1}.pdf`, 1, 1000 + (i % 7)]));
  const { option } = only(checkNotice({ limitLines: checkDocumentCount(101), files: many, filingDate: '2026-11-30' }));
  assert.equal(option.heading, 'An option to raise with the Registrar');
  assert.equal(OPTION, option.heading);
  assert.deepEqual(
    option.plan.map((s) => s.files.length),
    [99, 2],
  );
  assert.deepEqual(option.plan[1].files, ['doc-100.pdf', 'doc-101.pdf']);
  assert.deepEqual(option.lines, ['2 submissions, of 99 and 2 documents, each within the limits of PD 86(1). Court Bundler shows this plan and builds nothing from it.', NO_SPLIT_CURE]);
  assert.equal(NO_SPLIT_CURE, 'PD 86(4) names no split as the cure.');
});

test('the option: one document over the pages or the size limit cannot be split, so no plan, and the Registrar line', () => {
  assert.equal(REGISTRAR_DIRECTS, 'Under PD 86(4), the solicitor will then be asked to attend before the Registrar for directions on how such documents should be filed.');
  const pages = only(checkNotice({ limitLines: checkPageCount(10000), files: files(['limits-pages.pdf', 10000, 5 * MB]), filingDate: '2026-11-30' }));
  assert.equal(pages.option.plan, null);
  assert.deepEqual(pages.option.lines, ['No plan: one document cannot be split into submissions, and limits-pages.pdf is over a limit on its own.', REGISTRAR_DIRECTS]);
  const size = only(checkNotice({ limitLines: checkSize(420 * MB), files: files(['limits-size.pdf', 49, 420 * MB]), filingDate: '2026-11-30' }));
  assert.equal(size.option.plan, null);
  assert.deepEqual(size.option.lines, ['No plan: one document cannot be split into submissions, and limits-size.pdf is over a limit on its own.', REGISTRAR_DIRECTS]);
  const both = only(checkNotice({ limitLines: [...checkDocumentCount(100), ...checkSize(500 * MB)], files: files(...Array.from({ length: 98 }, (_, i) => [`d${i}.pdf`, 1, 10]), ['x.pdf', 10000, 1], ['y.pdf', 1, 401 * MB]), filingDate: null }));
  assert.equal(both.option.plan, null);
  assert.equal(both.option.lines[0], 'No plan: one document cannot be split into submissions, and x.pdf and y.pdf are over a limit on their own.');
});

test('the plan: the fewest submissions within both limits, by size where the order given would take more', () => {
  // 300, 300, 100 and 100 MB in this order take three in order, two by size.
  const plan = splitPlan(files(['a', 1, 300 * MB], ['b', 1, 300 * MB], ['c', 1, 100 * MB], ['d', 1, 100 * MB]));
  assert.deepEqual(
    plan.map((s) => s.files),
    [
      ['a', 'c'],
      ['b', 'd'],
    ],
  );
  assert.deepEqual(
    plan.map((s) => s.bytes),
    [400 * MB, 400 * MB],
  );
  // 401 MB in all over two files: two submissions in order.
  assert.deepEqual(
    splitPlan(files(['a', 1, 200 * MB], ['b', 1, 201 * MB])).map((s) => s.files),
    [['a'], ['b']],
  );
  // Every submission it gives meets both limits.
  const many = files(...Array.from({ length: 250 }, (_, i) => [`f${i}`, 1, (i % 5) * MB]));
  const got = splitPlan(many);
  assert.equal(got.length, 3);
  for (const s of got) {
    assert.ok(s.files.length <= 99);
    assert.ok(s.bytes <= 400 * MB);
  }
  assert.equal(got.reduce((n, s) => n + s.files.length, 0), 250);
});

test('the plan places the largest first where first fit in the order given cannot reach the fewest', () => {
  // 100, 100, 300 and 300 MB: in order, first fit cannot make two, largest first can.
  assert.deepEqual(
    splitPlan(files(['a', 1, 100 * MB], ['b', 1, 100 * MB], ['c', 1, 300 * MB], ['d', 1, 300 * MB])).map((s) => s.files),
    [
      ['a', 'c'],
      ['b', 'd'],
    ],
  );
});

test('the plan is the fewest submissions where neither the order given nor largest first finds it', () => {
  // 160, 160 and four of 120 MB: two submissions of 160 + 120 + 120. Largest first
  // makes three.
  const six = files(['a', 1, 160 * MB], ['b', 1, 160 * MB], ['c', 1, 120 * MB], ['d', 1, 120 * MB], ['e', 1, 120 * MB], ['f', 1, 120 * MB]);
  const plan = splitPlan(six);
  assert.equal(plan.length, 2);
  for (const s of plan) assert.ok(s.bytes <= 400 * MB);
  assert.deepEqual(
    plan.flatMap((s) => s.files).sort(),
    ['a', 'b', 'c', 'd', 'e', 'f'],
  );
  // Within the document limit too: 150 files of 1 MB and two of 390 MB. The
  // limits alone ask for 3, but each 390 MB file leaves room for 10 small ones, so
  // 130 are left for two more: the search finds no 3 and keeps 4.
  const mixed = files(...Array.from({ length: 150 }, (_, i) => [`s${i}`, 1, MB]), ['big1', 1, 390 * MB], ['big2', 1, 390 * MB]);
  const got = splitPlan(mixed);
  assert.equal(got.length, 4);
  for (const s of got) assert.ok(s.files.length <= 99 && s.bytes <= 400 * MB);
});

test('F6 (V11, V12): a file of exactly 9,999 pages or 400,000,000 bytes is not over a limit on its own, so 101 documents still get a plan', () => {
  const others = Array.from({ length: 100 }, (_, i) => [`d${i}.pdf`, 1, 10]);
  for (const edge of [['pages.pdf', 9999, 10], ['bytes.pdf', 1, 400000000]]) {
    const n = only(checkNotice({ limitLines: checkDocumentCount(101), files: files(...others, edge), filingDate: '2026-11-30' }));
    assert.ok(Array.isArray(n.option.plan), edge[0]);
    assert.equal(n.option.plan.flatMap((s) => s.files).length, 101, edge[0]);
    for (const s of n.option.plan) assert.ok(s.files.length <= 99 && s.bytes <= 400000000, edge[0]);
  }
});
