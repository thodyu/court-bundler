'use strict';

// The event types the store knows, and the parts each must hold. An event is
// checked before it is written and again when it is read, so the store never
// writes an event its own fold would skip.
//
//   field.set    { field, value }                    sets one field of the matter
//   mark.assign  { deponent, exhibit, mark }         gives an exhibit its mark
//   mark.resolve { deponent, mark, keep, moves }     settles a mark held twice:
//                                                    keep holds the mark, and each
//                                                    move { exhibit, mark } gives
//                                                    another exhibit a new mark
//   user.set     { account, name, role }             a user's display name and role
//
// The deadline proposer's events (spec F4). Each holds the role and the name the
// firm entered for the user who recorded it. A row is named by its proposal, the
// file name of the deadline.propose event, and its rule ID.
//
//   deadline.propose  { role, name, input, result }        the due dates a trigger
//                                                         starts, as computed
//   deadline.confirm  { role, name, proposal, row, date,   a lawyer confirms the
//                       confirm }                         date, keeping its flags
//   deadline.direct   { role, name, proposal, row, date }  a lawyer enters a date
//                                                         the court has directed
//   deadline.extend   { role, name, proposal, row, days,   a consent extension of
//                       from, date }                      1 to 14 days, with what
//                                                         the screen shows beside
//                                                         the date (confirm,
//                                                         nextWorkingDay,
//                                                         workingDay, timeRules)
//   lock.lift         { role, name, read,                  a lawyer lifts the
//                       ruleTableMatches, ruleTable,      live-use lock, with the
//                       calendarDigest }                  digest of the calendar
//                                                         rows added by then
//
// The calendar rows a lawyer adds (spec F4, ruled on build issue 9, R2), in
// <root>/.court-bundler/calendar/, one file a row.
//
//   calendar.add      { role, name, date, holiday, source } a non-court day
//
// Every event also holds `user`, the Windows user name of the person who wrote it.

const ROLES = ['lawyer', 'staff'];
const MARK = /^\S+-[1-9]\d*$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DIGEST = /^[0-9a-f]{64}$/;
const DEADLINE_TYPES = ['deadline.propose', 'deadline.confirm', 'deadline.direct', 'deadline.extend', 'lock.lift'];

const filled = (v) => typeof v === 'string' && v.trim() !== '';
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// A real date of the form YYYY-MM-DD.
function isDay(v) {
  const m = typeof v === 'string' && DAY.exec(v);
  return Boolean(m) && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === v;
}
const dateProblem = (v) => (isDay(v) ? null : `the date ${JSON.stringify(v)} is not a date of the form YYYY-MM-DD`);

// The parts every deadline event holds, and the parts of one that names a row.
const signed = (e) => (!ROLES.includes(e.role) ? `the role ${JSON.stringify(e.role)} is not lawyer or staff` : !filled(e.name) ? 'no name' : null);
const lawyerOnly = (e) => (e.role !== 'lawyer' ? `the role ${JSON.stringify(e.role)} is not lawyer, and only a lawyer records a ${e.type} event` : null);
const onRow = (e) => (!filled(e.proposal) ? 'no proposal' : !filled(e.row) ? 'no row' : null);
const rowsOf = (result) => isObject(result) && Array.isArray(result.rows) && result.rows.length > 0 && result.rows.every((r) => isObject(r) && filled(r.ruleId) && isDay(r.date));
// A mark is upper case, as spec F2 gives initials, so tak-12 cannot stand beside
// TAK-12 as a second mark.
const isMark = (v) => typeof v === 'string' && MARK.test(v) && v === v.toUpperCase();

// Each returns the first problem with the event's parts, or null.
const CHECKS = {
  'field.set': (e) => (!filled(e.field) ? 'no field name' : e.value === undefined ? 'no value' : null),
  'mark.assign': (e) => (!filled(e.deponent) ? 'no deponent' : !filled(e.exhibit) ? 'no exhibit' : !isMark(e.mark) ? `the mark ${JSON.stringify(e.mark)} is not an upper case mark of the form TAK-1` : null),
  'mark.resolve': (e) => {
    if (!filled(e.deponent)) return 'no deponent';
    if (!isMark(e.mark)) return `the mark ${JSON.stringify(e.mark)} is not an upper case mark of the form TAK-1`;
    if (!filled(e.keep)) return 'no exhibit to keep the mark';
    if (!Array.isArray(e.moves) || e.moves.length === 0) return 'no exhibit to move to a new mark';
    for (const m of e.moves) {
      if (!m || !filled(m.exhibit) || !isMark(m.mark)) return 'a move without an exhibit and a mark';
      if (m.exhibit === e.keep) return 'the exhibit that keeps the mark is also moved';
      if (m.mark === e.mark) return 'a move to the mark being settled';
    }
    return null;
  },
  'user.set': (e) => (!filled(e.account) ? 'no account' : !filled(e.name) ? 'no display name' : !ROLES.includes(e.role) ? `the role ${JSON.stringify(e.role)} is not lawyer or staff` : null),
  'deadline.propose': (e) => signed(e) || (!rowsOf(e.result) ? 'no row with a rule ID and a date' : null),
  'deadline.confirm': (e) => signed(e) || lawyerOnly(e) || onRow(e) || dateProblem(e.date) || (!Array.isArray(e.confirm) ? 'no list of confirm reasons' : null),
  'deadline.direct': (e) => signed(e) || lawyerOnly(e) || onRow(e) || dateProblem(e.date),
  'deadline.extend': (e) =>
    signed(e) ||
    onRow(e) ||
    (!Number.isInteger(e.days) || e.days < 1 || e.days > 14 ? `the extension of ${JSON.stringify(e.days)} days is not a whole number of days from 1 to 14` : null) ||
    dateProblem(e.from) ||
    dateProblem(e.date) ||
    (e.confirm !== undefined && !Array.isArray(e.confirm) ? 'confirm is not a list of confirm reasons' : null) ||
    (e.timeRules !== undefined && !Array.isArray(e.timeRules) ? 'timeRules is not a list of time rules' : null) ||
    (e.nextWorkingDay != null ? dateProblem(e.nextWorkingDay) : null) ||
    (e.workingDay != null && !isObject(e.workingDay) ? 'workingDay is not a working day rule' : null),
  'lock.lift': (e) =>
    signed(e) ||
    lawyerOnly(e) ||
    (!Array.isArray(e.read) || e.read.length === 0 || !e.read.every(filled) ? 'no list of what was read' : null) ||
    (e.ruleTableMatches !== true ? 'no record that the rule table matches' : null) ||
    (!filled(e.ruleTable) ? 'no rule table version' : null) ||
    (typeof e.calendarDigest !== 'string' || !DIGEST.test(e.calendarDigest) ? 'no digest of the calendar rows added' : null),
  'calendar.add': (e) =>
    signed(e) ||
    lawyerOnly(e) ||
    dateProblem(e.date) ||
    (!filled(e.holiday) ? 'no holiday name' : null) ||
    (!filled(e.source) ? 'no source' : null),
};

const known = (type) => Object.hasOwn(CHECKS, type);

// Where a read event came from: its PC, user, time and file, as the fold records
// beside every value it keeps.
const provenance = (e) => ({ pc: e.pc, user: e.body.user, at: e.at, file: e.file });

// An event of a type this version does not know, kept whole for the report.
const unknownEntry = (e) => ({ file: e.file, pc: e.pc, at: e.at, event: e.body });

// The first problem with a known event, or null.
function problem(event) {
  if (!filled(event.user)) return 'no user';
  return CHECKS[event.type](event);
}

module.exports = { ROLES, DEADLINE_TYPES, isObject, known, problem, provenance, unknownEntry };
