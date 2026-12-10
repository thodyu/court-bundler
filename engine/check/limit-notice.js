'use strict';

// ST-LIMIT-NOTICE (spec F3 and section 2.1, "Limits and submissions", and PD 86(4),
// open fact 1). Shown only when a limit line fails. With an intended filing date
// it counts to the day before the 14th calendar day before it, flagged confirm,
// and without one it asks for one. PD 86(4) says "at least 14 days before the
// intended filing date", and by O 3 r 3(4), which PD 4 applies, that period
// "ends immediately before that date". Whether the 14th day before is itself in
// time is not settled, so the count ends on the day before it, the safer
// reading (build issue 167, R1, question 1). The line leads with the date to act by,
// the last working day on or before that counted day, and gives the counted day
// after it (R7): a reader who took a counted Sunday as the date could carry it
// on to the Monday. The working day is found by the seed calendar: a check run
// reads no firm, so the non-court days a firm's lawyer added are not counted
// here. Under the heading
// "An option to raise with the Registrar" it offers a plan that groups the files
// into the fewest submissions that each meet the limits, shown and never built,
// or, when one document is over a limit on its own, no plan and PD 86(4)'s line
// on how such documents are filed.

const { LIMITS, NOTICE_DAYS } = require('../profiles/state-civil-efs');
const { addDays, display, shortDate } = require('../time/dates');
const { seedCalendar, nonCourtDay, skipNonCourt } = require('../time/calendar');

const RULE = 'ST-LIMIT-NOTICE';

const CONFIRM =
  'PD 86(4) says "at least 14 days before the intended filing date", and O 3 r 3(4) of the Rules of Court 2021, which PD 4 applies, says such a period "ends immediately before that date". Whether the 14th day before the filing date is itself in time is not settled, so Court Bundler takes the safer reading and counts to the day before it. The date to act by is the last working day on or before that day.';
const OPTION = 'An option to raise with the Registrar';
const NO_SPLIT_CURE = 'PD 86(4) names no split as the cure.';
const REGISTRAR_DIRECTS = 'Under PD 86(4), the solicitor will then be asked to attend before the Registrar for directions on how such documents should be filed.';

// The day the count ends on: the day before the 14th day before the filing date.
const countedDay = (filingDate) => addDays(filingDate, -(NOTICE_DAYS + 1));

// The last working day on or before `date`, by `calendar`. Resolves with
// { workingDay, nonCourt, notCovered }: nonCourt names why `date` is a non-court
// day, or is null for a working day, and notCovered is the first day the count
// needed that the calendar does not cover, with workingDay null then. Only that
// refusal is caught: any other error is the calendar's own and surfaces.
function workingDayOnOrBefore(date, calendar) {
  let nonCourt = null;
  try {
    const reasons = nonCourtDay(calendar, date);
    if (reasons.length) nonCourt = reasons.map((r) => r.holiday).join(', ');
    return { workingDay: skipNonCourt(date, -1, calendar, () => {}), nonCourt, notCovered: null };
  } catch (error) {
    if (error.code !== 'outside-calendar') throw error;
    // `date` itself is refused before its reasons are read. A day the calendar
    // covers is walked back from, and that walk leaves the calendar only at the
    // day before its first.
    return { workingDay: null, nonCourt, notCovered: nonCourt ? addDays(calendar.from, -1) : date };
  }
}

// The line's words for a filing date. They lead with the date to act by, the
// last working day on or before the counted day, and give the counted day after
// it. When the calendar cannot name that working day, they say so and lead with
// no date.
function noticeWords(filingDate, counted, found) {
  const count = `the day before the ${NOTICE_DAYS}th day before the intended filing date, ${display(filingDate)}`;
  if (found.notCovered) {
    return `Inform the Registrar by the last working day on or before ${display(counted)}, ${count}. Court Bundler's non-court day calendar does not cover ${shortDate(found.notCovered)}, so it cannot name that working day.`;
  }
  if (found.nonCourt) {
    return `Inform the Registrar by ${display(found.workingDay)}, the last working day before ${display(counted)}. ${display(counted)}, a non-court day (${found.nonCourt}), is ${count}.`;
  }
  return `Inform the Registrar by ${display(counted)}, ${count}.`;
}

const fits = (s, f, limits) => s.files.length < limits.documents && s.bytes + f.bytes <= limits.bytes;

// Puts files, in the order given, into submissions, filling one until the next
// file does not fit.
function pack(files, limits) {
  const out = [];
  for (const f of files) {
    let s = out[out.length - 1];
    if (!s || !fits(s, f, limits)) {
      s = { files: [], bytes: 0 };
      out.push(s);
    }
    s.files.push(f);
    s.bytes += f.bytes;
  }
  return out;
}

// The files placed, largest first, into `bins` submissions, or null when they do
// not fit. Each file is tried in each submission in turn, and a submission that
// holds as many files and bytes as one already tried for this file is passed
// over, since it would fare the same. steps.left bounds the search: past it the
// search stops with STOPPED.
const STOPPED = new Error('the search for the fewest submissions stopped');
function search(largest, limits, bins, steps) {
  const out = Array.from({ length: bins }, () => ({ files: [], bytes: 0 }));
  const place = (i) => {
    if (i === largest.length) return true;
    steps.left -= 1;
    if (steps.left < 0) throw STOPPED;
    const f = largest[i];
    const tried = new Set();
    for (const s of out) {
      const key = `${s.files.length} ${s.bytes}`;
      if (tried.has(key) || !fits(s, f, limits)) continue;
      tried.add(key);
      s.files.push(f);
      s.bytes += f.bytes;
      if (place(i + 1)) return true;
      s.files.pop();
      s.bytes -= f.bytes;
    }
    return false;
  };
  return place(0) ? out.filter((s) => s.files.length) : null;
}

// Search steps for one plan, past which the fewest found so far stands.
const SEARCH_STEPS = 200000;

// The fewest submissions that each hold at most the documents and the bytes of
// PD 86(1), each listing its files in the order given. The files in order are
// kept when that already takes the fewest any grouping could: the larger of the
// counts the two limits need. Otherwise a search tries that count, then one more
// at a time, below what the files in order take. A submission large enough for
// the search to stop keeps the fewest it found. Each file must meet the limits
// alone.
function splitPlan(files, limits = LIMITS) {
  const total = files.reduce((n, f) => n + f.bytes, 0);
  const least = Math.max(1, Math.ceil(files.length / limits.documents), Math.ceil(total / limits.bytes));
  let plan = pack(files, limits);
  if (plan.length > least) {
    const largest = [...files].sort((a, b) => b.bytes - a.bytes);
    const steps = { left: SEARCH_STEPS };
    try {
      for (let k = least; k < plan.length; k++) {
        const found = search(largest, limits, k, steps);
        if (found) {
          plan = found;
          break;
        }
      }
    } catch (error) {
      if (error !== STOPPED) throw error;
    }
  }
  const order = new Map(files.map((f, i) => [f, i]));
  return plan.map((s) => ({ files: [...s.files].sort((a, b) => order.get(a) - order.get(b)).map((f) => f.name), bytes: s.bytes }));
}

const listed = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0]);

function option(files, limits) {
  const alone = files.filter((f) => f.pageCount > limits.pages || f.bytes > limits.bytes).map((f) => f.name);
  if (alone.length) {
    const one = alone.length === 1;
    return { heading: OPTION, plan: null, lines: [`No plan: one document cannot be split into submissions, and ${listed(alone)} ${one ? 'is' : 'are'} over a limit on ${one ? 'its' : 'their'} own.`, REGISTRAR_DIRECTS] };
  }
  const plan = splitPlan(files, limits);
  const sizes = listed(plan.map((s) => String(s.files.length)));
  return { heading: OPTION, plan, lines: [`${plan.length} submissions, of ${sizes} documents, each within the limits of PD 86(1). Court Bundler shows this plan and builds nothing from it.`, NO_SPLIT_CURE] };
}

// limitLines: the submission's ST-LIMIT-DOCS, ST-LIMIT-PAGES and ST-LIMIT-SIZE
// lines. files: [{ name, pageCount, bytes }], in the order given. filingDate:
// YYYY-MM-DD or null. The line holds countedDay, the day the count ends on, and
// notifyBy, the date to act by, which is the last working day on or before it.
// Each is null with no filing date, and notifyBy is null too when the calendar
// does not cover the count.
function checkNotice({ limitLines, files, filingDate }, limits = LIMITS) {
  if (!limitLines.some((l) => l.status === 'fail')) return [];
  const counted = filingDate ? countedDay(filingDate) : null;
  const found = counted ? workingDayOnOrBefore(counted, seedCalendar()) : null;
  const detail = counted ? noticeWords(filingDate, counted, found) : 'No intended filing date is set. Enter one to see the date by which to inform the Registrar.';
  return [{ ruleId: RULE, status: 'warn', detail, confirm: CONFIRM, notifyBy: found ? found.workingDay : null, countedDay: counted, option: option(files, limits) }];
}

module.exports = { checkNotice, splitPlan, countedDay, workingDayOnOrBefore, CONFIRM, OPTION, NO_SPLIT_CURE, REGISTRAR_DIRECTS };
