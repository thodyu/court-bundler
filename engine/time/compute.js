'use strict';

// The proposer's computations (spec F4): the due dates a trigger starts, a consent
// extension and the late filing fee. Each is pure: it reads only its input and a
// calendar, and returns everything a screen shows, each date with its status, its
// rule, quote and source, the next working day where it applies, the reason for
// each confirm flag, and each of time rules 1 to 8 that shaped it.

const { dayNumber, checkDate, minutes, addDays, display } = require('./dates');
const { Refusal } = require('./refusal');
const { seedCalendar, nonCourtDay, skipNonCourt, outside } = require('./calendar');
const { RULES, PERIODS, TRIGGERS, TIME_RULES, RULE_TABLE_VERSION } = require('./rules');

const FIVE_PM = 17 * 60;
const SHORT = 6;
const MAX_EXTENSION = 14;
const LAST_DATE = '9999-12-31';

const quoteOf = (ruleId) => RULES[ruleId].quote.join(' ');

// A time rule as a result names it: the rule, its label, its quote with where the
// words come from, and what it did here.
function timeRule(n, effect) {
  const { title, ruleId, label } = TIME_RULES[n - 1];
  const rule = ruleId ? RULES[ruleId] : null;
  return {
    n,
    title,
    ruleId,
    label,
    quote: rule ? quoteOf(ruleId) : null,
    source: rule ? { ...rule.source } : null,
    quoteNote: rule ? rule.quoteNote : null,
    note: rule ? rule.note : null,
    effect,
  };
}

const flag = (ruleId, reason) => ({ ruleId, reason });

const names = (reasons) => reasons.map((r) => r.holiday).join(', ');
const flagged = (reasons) => reasons.find((r) => r.confirm);
// The calendar's own doubt about a day, for a reason that names the day.
const doubt = (reasons) => (flagged(reasons) ? ` ${flagged(reasons).confirm}` : '');

// The flag on service at exactly 5 pm, which neither paragraph of O 7 r 8 names.
// It also quotes O 28 r 12(11), which applies O 7 r 8 to service through the
// electronic filing service (build issue 167, R6).
const EXACTLY_5PM =
  'service at exactly 5 pm. O 7 r 8(1) deems service "before 5 p.m." to be on that day and O 7 r 8(2) deems service "after 5 p.m." to be on the following day, and neither names 5 pm itself. O 28 r 12(11) says "Order 7, Rule 8 applies to service effected under this Rule", so the same holds for service through the electronic filing service. Court Bundler takes the safer reading, that service is on that day, which gives the earlier due date.';

// Time rule 1. The entered day and time, and the day service is deemed on.
function deemService(served, calendar) {
  if (!served || typeof served !== 'object') throw new Refusal('input', 'The proposer needs the date and time of service.');
  const { date, time } = served;
  checkDate(date, 'date of service');
  const at = minutes(time);
  const confirm = [];
  let deemed = date;
  let effect;
  if (at < FIVE_PM) {
    effect = `Served at ${time}, before 5 pm: served on ${display(date)}.`;
  } else if (at === FIVE_PM) {
    // The earlier day gives the earlier due date, so it is the safer reading
    // (build issue 167, R1, question 4).
    confirm.push(flag('TIME-5PM', EXACTLY_5PM));
    effect = `Served at 17:00 exactly: service stays on ${display(date)}, the safer reading, flagged confirm.`;
  } else {
    deemed = addDays(date, 1);
    effect = `Served at ${time}, after 5 pm: deemed served on ${display(deemed)}, the following day.`;
    const reasons = nonCourtDay(calendar, deemed);
    if (reasons.length) {
      confirm.push(
        flag(
          'TIME-5PM',
          `the deemed day is a non-court day (${display(deemed)}: ${names(reasons)}), and O 7 r 8(2) says only "the following day".${doubt(reasons)} Court Bundler keeps that day, the safer reading, since a later deemed day would give a later due date.`,
        ),
      );
    }
  }
  return { entered: { date, time }, deemed, display: display(deemed), confirm, timeRules: [timeRule(1, effect)] };
}

// The day after `from` that is a working day, with a flag for each non-court day
// it skips that the calendar flags confirm.
function nextWorkingDay(from, calendar, confirm) {
  return skipNonCourt(addDays(from, 1), 1, calendar, (day, row) => {
    confirm.push(flag('TIME-NONCOURT', `the next working day skips ${display(day)}, a non-court day the calendar flags confirm: ${row.confirm}`));
  });
}

const workingDay = () => ({ ruleId: 'TIME-WORKING-DAY', quote: quoteOf('TIME-WORKING-DAY'), source: { ...RULES['TIME-WORKING-DAY'].source } });

// Time rules 2, 3 and 4: `days` days after `from`, which is not counted. `start`
// names `from` in rule 2's words. `byConsent` says the days are a consent
// extension's (time rule 6). Then a count of 6 days or less counts calendar days
// too, and rule 3 is not among its rules. And an end on a non-court day says
// that whether O 3 r 3(7) reaches a time set by consent has two readings, and
// that the row keeps the earlier date (build issue 167, R8).
function countForward(from, days, calendar, { weeks = null, start = 'the trigger day', byConsent = false } = {}) {
  if (!Number.isInteger(days) || days < 1) throw new Refusal('period-days', `A period is a whole number of days from 1 up, not ${JSON.stringify(days)}.`);
  const confirm = [];
  const out = { confirm, nextWorkingDay: null };
  const counting = `${display(from)}, ${start}, is not counted${weeks ? `, and ${weeks} weeks is ${days} days` : ''}.`;
  if (days <= SHORT && !byConsent) {
    const counted = [];
    let day = from;
    while (counted.length < days) {
      day = addDays(day, 1);
      const reasons = nonCourtDay(calendar, day);
      if (!reasons.length) counted.push(day);
      else if (flagged(reasons)) confirm.push(flag('TIME-SHORT', `the count left out ${display(day)}, a non-court day the calendar flags confirm: ${flagged(reasons).confirm}`));
    }
    out.date = day;
    out.counted = counted;
    out.timeRules = [timeRule(2, counting), timeRule(3, `A period of ${days} days, 6 days or less: non-court days are left out of the count.`)];
    return out;
  }
  // An end past the calendar is refused before it is computed. A period so long
  // that its end has no four-digit year names the first day past the calendar.
  if (dayNumber(from) + days > dayNumber(calendar.to)) {
    throw outside(dayNumber(from) + days <= dayNumber(LAST_DATE) ? addDays(from, days) : addDays(calendar.to, 1));
  }
  out.date = addDays(from, days);
  out.timeRules = [timeRule(2, counting)];
  if (!byConsent) out.timeRules.push(timeRule(3, `A period of ${days} days, 7 days or more: calendar days are counted.`));
  const reasons = nonCourtDay(calendar, out.date);
  if (reasons.length) {
    const end = flag('TIME-NONCOURT', `${display(out.date)} is a non-court day (${names(reasons)}).${doubt(reasons)} The date is not moved.`);
    confirm.push(end);
    out.nextWorkingDay = nextWorkingDay(out.date, calendar, confirm);
    end.reason += ` The next working day is ${display(out.nextWorkingDay)}.`;
    if (byConsent) {
      end.reason += ` Whether O 3 r 3(7) reaches a time set by consent has two readings: it names "the time prescribed by these Rules, or by any judgment, order or direction", and consent set this date. So the row keeps the earlier date, ${display(out.date)}, the safer reading, and whether an act on ${display(out.nextWorkingDay)} is in time is for a lawyer.`;
    }
    out.workingDay = workingDay();
    out.timeRules.push(timeRule(4, `${display(out.date)} is a non-court day, so the date is flagged confirm and not moved. The next working day, ${display(out.nextWorkingDay)}, is shown beside it.`));
  }
  return out;
}

// Time rule 5: the working day before the 1 working day in advance of the
// hearing, which is not counted. PD 74(1) says "no later than 1 working day in
// advance", and by O 3 r 3(4) that period "ends immediately before" the hearing
// date. Whether a filing on the working day before the hearing is itself in time
// is not settled, so the date is the working day before it, the reading that is
// never late (build issue 167, R1, question 1), and the row is always flagged.
function countBack(hearing, calendar) {
  checkDate(hearing, 'hearing date');
  const confirm = [];
  const onHearing = nonCourtDay(calendar, hearing);
  if (onHearing.length) confirm.push(flag('ST-TIME-SDH', `the hearing day ${display(hearing)} is a non-court day (${names(onHearing)}).${doubt(onHearing)}`));
  const back = (from) =>
    skipNonCourt(addDays(from, -1), -1, calendar, (skipped, row) => {
      confirm.push(flag('ST-TIME-SDH', `the count back skips ${display(skipped)}, a non-court day the calendar flags confirm: ${row.confirm}`));
    });
  const inAdvance = back(hearing);
  const day = back(inAdvance);
  confirm.push(
    flag(
      'ST-TIME-SDH',
      `PD 74(1) asks for the bundles "no later than 1 working day in advance of the hearing", and O 3 r 3(4), which PD 4 applies, says the period "ends immediately before that date". Whether a filing on ${display(inAdvance)}, the working day before the hearing, is in time is not settled, so Court Bundler takes the safer reading and proposes the working day before it.`,
    ),
  );
  return {
    date: day,
    confirm,
    nextWorkingDay: null,
    workingDay: workingDay(),
    timeRules: [
      timeRule(
        5,
        `Back from the hearing on ${display(hearing)}, which is not counted: ${display(inAdvance)} is the 1 working day in advance, and the bundles are due the working day before it, ${display(day)}, the safer reading.`,
      ),
    ],
  };
}

// One proposed row: the date, its status and everything the screen shows beside
// it. `own` holds the row's own confirm flags, after the service's and the count's.
function proposedRow(period, from, count, service, own = []) {
  const rule = RULES[period.ruleId];
  const row = {
    ruleId: period.ruleId,
    document: period.document,
    period: period.period,
    days: period.days ?? null,
    ruleCited: period.ruleCited,
    quote: [...rule.quote],
    quoteNote: rule.quoteNote,
    source: { ...rule.source },
    from,
    date: count.date,
    display: display(count.date),
    status: 'Proposed',
    confirm: [...(service ? service.confirm : []), ...count.confirm, ...own],
    nextWorkingDay: count.nextWorkingDay,
    nextWorkingDayDisplay: count.nextWorkingDay && display(count.nextWorkingDay),
    workingDay: count.workingDay ?? null,
    timeRules: [...(service ? service.timeRules : []), ...count.timeRules],
  };
  if (count.counted) row.counted = count.counted;
  return row;
}

const WHERE = ['in', 'out'];

// The flags of a statement of claim's row (build issue 115, R4), by whose service
// decides it in or out of Singapore. `claimWhere` is null when not given.
function whereFlags(p, claimWhere) {
  if (p.whereOf === 'originating-claim' && claimWhere === null) {
    return [
      flag(
        p.ruleId,
        'where the originating claim was served was not given, so this row follows where the statement of claim was served. O 6 r 6(1) keys the notice on where the originating claim was served: "A defendant who is served an originating claim in Singapore".',
      ),
    ];
  }
  if (p.whereOf === 'statement-of-claim') {
    const ruleWords = p.where === 'in' ? 'O 6 r 7(1) says only "A defendant who is served in Singapore"' : 'O 6 r 7(2) says only "A defendant who is served out of Singapore"';
    return [flag(p.ruleId, `which service decides in or out of Singapore for the defence is open: ${ruleWords}. This row follows where the statement of claim was served.`)];
  }
  return [];
}

// The due dates a trigger starts. `input` is one of:
//   { trigger: 'originating-claim', served: { date, time } }
//   { trigger: 'statement-of-claim', served, where: 'in' or 'out', claimWhere: 'in' or 'out', or left out }
//   { trigger: 'originating-application', served, where: 'in' or 'out' }
//   { trigger: 'special-date-hearing', hearing: date }
//   { trigger: 'period', from: date, days: N }
// For the statement of claim, `where` is where it was served and `claimWhere`
// where the originating claim was served, which the notice follows.
function propose(input, { calendar = seedCalendar() } = {}) {
  const kind = input && input.trigger;
  if (!Object.hasOwn(TRIGGERS, kind)) throw new Refusal('input', `The proposer does not know the trigger ${JSON.stringify(kind)}.`);
  const result = { trigger: { kind, label: TRIGGERS[kind] }, service: null, rows: [], ruleTable: RULE_TABLE_VERSION };
  const periods = PERIODS.filter((p) => p.trigger === kind);

  if (kind === 'special-date-hearing') {
    result.rows.push(proposedRow(periods[0], input.hearing, countBack(input.hearing, calendar), null));
    return result;
  }
  if (kind === 'period') {
    checkDate(input.from, 'start date');
    const days = input.days;
    const count = countForward(input.from, days, calendar);
    result.rows.push(proposedRow({ ...periods[0], period: `${days} ${days === 1 ? 'day' : 'days'}`, days }, input.from, count, null));
    return result;
  }

  let chosen = periods;
  let claimWhere = null;
  if (kind !== 'originating-claim') {
    if (!WHERE.includes(input.where)) throw new Refusal('input', 'Say whether service was in or out of Singapore: where is "in" or "out".');
    result.trigger.where = input.where;
    if (kind === 'statement-of-claim') {
      if (input.claimWhere !== undefined && !WHERE.includes(input.claimWhere)) {
        throw new Refusal('input', `Say whether the originating claim was served in or out of Singapore: claimWhere is "in" or "out", or left out, not ${JSON.stringify(input.claimWhere)}.`);
      }
      claimWhere = input.claimWhere ?? null;
      result.trigger.claimWhere = claimWhere;
    }
    const whereFor = (p) => (p.whereOf === 'originating-claim' && claimWhere !== null ? claimWhere : input.where);
    chosen = periods.filter((p) => p.where === whereFor(p));
  }
  const service = deemService(input.served, calendar);
  result.service = service;
  for (const p of chosen) {
    const weeks = p.period.endsWith('weeks') ? Number.parseInt(p.period, 10) : null;
    result.rows.push(proposedRow(p, service.deemed, countForward(service.deemed, p.days, calendar, { weeks }), service, whereFlags(p, claimWhere)));
  }
  return result;
}

// What each refusal of a consent extension holds of its rule: the quote with its
// source beside it (ruled on build issue 25, R1), and time rule 6.
const extensionRule = () => ({ ruleId: 'TIME-EXT', quote: quoteOf('TIME-EXT'), source: { ...RULES['TIME-EXT'].source }, timeRule: 6 });
// TIME-EXT as a refusal's words cite it.
const extensionCite = () => `TIME-EXT, ${RULES['TIME-EXT'].ruleCited}: "${quoteOf('TIME-EXT')}"`;

// Time rule 6: the date a consent extension of `days` days moves a due date to,
// counted in calendar days from that date, whatever its length. O 3 r 4(3) does
// not say how an extension is counted. Leaving non-court days out of one of 6
// days or less, as O 3 r 3(6) does for a period, can only give a later date, so
// calendar days are the reading that is never late (build issue 167, R1, question
// 2), and the date is always flagged confirm. Counted so, an extension of any
// length can end on a non-court day. That date is not moved, and its flag says
// why (countForward, build issue 167, R8).
const EXTENSION_COUNT =
  'the extended date counts the extension in calendar days from the due date. O 3 r 4(3) does not say how an extension is counted, and leaving non-court days out of one of 6 days or less, as O 3 r 3(6) does for a period, can give a later date, so Court Bundler takes the safer reading.';

function extension(from, days, { calendar = seedCalendar() } = {}) {
  if (!Number.isInteger(days) || days < 1) throw new Refusal('extension-days', `A consent extension is a whole number of days from 1 up, not ${JSON.stringify(days)}.`, { ruleId: 'TIME-EXT' });
  if (days > MAX_EXTENSION) {
    throw new Refusal('extension-max', `A consent extension of ${days} days is refused. ${extensionCite()}`, extensionRule());
  }
  checkDate(from);
  const count = countForward(from, days, calendar, { start: 'the due date', byConsent: true });
  return {
    days,
    from,
    date: count.date,
    confirm: [flag('TIME-EXT', EXTENSION_COUNT), ...count.confirm],
    nextWorkingDay: count.nextWorkingDay,
    workingDay: count.workingDay ?? null,
    timeRules: [timeRule(6, `A consent extension of ${days} days from ${display(from)}, counted in calendar days, the safer reading, and recorded once for this document.`), ...count.timeRules],
  };
}

// The refusal of a second consent extension on one document (time rule 6).
function secondExtension(first) {
  return new Refusal('extension-once', `A consent extension is already recorded for this document, by ${first.name} on ${first.pc}. ${extensionCite()}`, extensionRule());
}

// The flag on every fee above S$0 (build issue 167, R2): what the count is, the
// rule's words, that this is the fullest reading of them, and the example of
// Supreme Court PD 100 beside it. test/time/fee.test.js holds the S$300 to what
// lateFee gives for the example, and the S$250 to the example as the spec
// quotes it.
const FEE_COUNT =
  'the fee counts every court day on any part of which the document was still unfiled after the period to file it expired: the day the period expired on, every court day between, and the filing day whatever the time of filing. O 3 r 2(4)(e) says "each day that a document remains unfiled after the expiry of the period" and does not say which part days count. This is the fullest reading of the rule, and Court Bundler takes it as the safer reading, so that the fee is not under-estimated. Supreme Court PD 100\'s own example, a document due at 4.00 pm on Monday 4 April 2022 and filed at 4.00 pm on Monday 11 April 2022, gives S$250, and this count gives S$300 for it.';

// Time rule 7: S$50 for every court day on any part of which the document was
// still unfiled after the period expired. `due` and `filed` are { date, time }.
// O 3 r 2(4)(e) charges "each day that a document remains unfiled after the
// expiry of the period" and does not say which part days count. The count
// takes the fullest reading (build issue 167, R2): the day the period expired on,
// since the document was unfiled after the due time on it, every court day
// between, and the filing day whatever the time. A reading that counts fewer
// part days leaves one of these days out, so this one does not under-estimate
// the cost (R1, question 3). It gives S$300 where the worked example in Supreme
// Court PD 100 says S$250, and the flag says so. A due date that is a non-court
// day gives way to the next working day, on which O 3 r 3(7) makes the act in
// time (build issue 115, R2), and the due time applies on that day.
function lateFee({ due, filed }, { calendar = seedCalendar() } = {}) {
  checkDate(due && due.date, 'due date');
  checkDate(filed && filed.date, 'filing date');
  const dueAt = minutes(due.time);
  const filedAt = minutes(filed.time);
  const moves = [];
  const leftOut = [];
  const counted = [];
  // The due date is looked up only for a filing after the due date and time, so
  // a filing by then on a due date outside the calendar is S$0 with no refusal
  // (build issue 115, R12).
  const late = filed.date > due.date || (filed.date === due.date && filedAt > dueAt);
  const moved = late && nonCourtDay(calendar, due.date).length > 0;
  // The last day the act is in time on, and how the result names it.
  const inTimeOn = moved ? nextWorkingDay(due.date, calendar, moves) : due.date;
  const inTimeDay = moved ? display(inTimeOn) : 'the due date';
  // The period expired with the document unfiled: the filing is after the due
  // time on the last day the act is in time on. Then every court day from that
  // day to the filing day is counted, whatever the time of filing.
  const expired = filed.date > inTimeOn || (filed.date === inTimeOn && filedAt > dueAt);
  for (let day = inTimeOn; expired && day <= filed.date; day = addDays(day, 1)) {
    const reasons = nonCourtDay(calendar, day);
    if (!reasons.length) counted.push(day);
    else if (flagged(reasons)) leftOut.push(flag('TIME-LATEFEE', `the count left out ${display(day)}, a non-court day the calendar flags confirm: ${flagged(reasons).confirm}`));
  }
  const confirm = [];
  if (counted.length) confirm.push(flag('TIME-LATEFEE', FEE_COUNT));
  confirm.push(...moves, ...leftOut);
  const amount = 50 * counted.length;
  const rule = RULES['TIME-LATEFEE'];
  const unfiled = `on any part of which the document was still unfiled after the period expired, at ${due.time} on ${display(inTimeOn)}`;
  let count = `No court day is counted: the document was filed by ${due.time} on ${inTimeDay}.`;
  if (counted.length === 1) count = `S$50 for the 1 court day ${unfiled}: ${display(counted[0])}.`;
  if (counted.length > 1) count = `S$50 for each of the ${counted.length} court days ${unfiled}: from ${display(counted[0])} to ${display(counted[counted.length - 1])}.`;
  const timeRules = [timeRule(7, moved ? `Due ${display(due.date)}, a non-court day, so by O 3 r 3(7) a filing on ${inTimeDay} is in time. ${count}` : count)];
  if (moved) timeRules.push(timeRule(4, `${display(due.date)} is a non-court day, so late days are counted from ${inTimeDay}, the next working day, once ${due.time} has passed on it.`));
  return {
    ruleId: 'TIME-LATEFEE',
    ruleCited: rule.ruleCited,
    quote: [...rule.quote],
    quoteNote: rule.quoteNote,
    source: { ...rule.source },
    amount,
    display: `S$${amount}`,
    courtDays: counted.length,
    counted,
    // What moved the start of the count, or null for a due date that is a court day.
    movedBy: moved ? { ruleId: 'TIME-NONCOURT', ruleCited: RULES['TIME-NONCOURT'].ruleCited, from: due.date, to: inTimeOn, display: inTimeDay } : null,
    confirm,
    timeRules,
  };
}

module.exports = { propose, extension, secondExtension, lateFee };
