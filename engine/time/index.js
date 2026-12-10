'use strict';

// The deadline proposer's engine (spec F4). Pure Node, with no Electron import.
//
//   calendar.js       the non-court day calendar of section 3.3, each row with its
//                     source
//   firm-calendar.js  the seed calendar with the rows the firm's lawyers added
//   rules.js          the periods shipped in the cut, the time rules 1 to 8 and
//                     the lock
//   compute.js        due dates, consent extensions and the late filing fee
//   deadlines.js      the events in the matter folder, the calendar rows a lawyer
//                     adds, and the screen's view of them
//
// Every date is an ISO string, YYYY-MM-DD, in Singapore time. The proposer runs in
// demo mode until a lawyer lifts the live-use lock.

const dates = require('./dates');
const calendar = require('./calendar');
const firmCalendar = require('./firm-calendar');
const rules = require('./rules');
const compute = require('./compute');
const deadlines = require('./deadlines');
const { Refusal } = require('./refusal');

module.exports = {
  Refusal,
  propose: compute.propose,
  lateFee: compute.lateFee,
  extension: compute.extension,
  singaporeTime: dates.singaporeTime,
  weekdayName: dates.weekdayName,
  displayDate: dates.display,
  seedCalendar: calendar.seedCalendar,
  createCalendar: calendar.createCalendar,
  nonCourtDay: calendar.nonCourtDay,
  withRow: calendar.withRow,
  CALENDAR_NOTICE: calendar.CALENDAR_NOTICE,
  RULES: rules.RULES,
  PERIODS: rules.PERIODS,
  TIME_RULES: rules.TIME_RULES,
  LOCK_ITEMS: rules.LOCK_ITEMS,
  BANNER: rules.BANNER,
  RULE_TABLE_VERSION: rules.RULE_TABLE_VERSION,
  recordProposal: deadlines.recordProposal,
  confirmDeadline: deadlines.confirmDeadline,
  directDeadline: deadlines.directDeadline,
  recordExtension: deadlines.recordExtension,
  liftLock: deadlines.liftLock,
  addRow: deadlines.addRow,
  readCalendar: firmCalendar.readCalendar,
  calendarDigest: firmCalendar.calendarDigest,
  readDeadlines: deadlines.readDeadlines,
  deadlineView: deadlines.deadlineView,
};
