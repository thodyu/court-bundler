'use strict';

// Proposals, confirmations, court-directed dates, consent extensions and the
// live-use lock, recorded as events in the matter folder through the event store
// (spec F4, section 4.6), and the calendar rows a lawyer adds, in the firm's
// calendar folder (ruled on build issue 9, R2). Each event holds the role and the name the
// firm entered for the user. The store adds the Windows user name, and the
// event's file name holds the PC name and the time.
//
// The acting user is found in the firm's users by the user name the store's
// identity gives: the Windows user name, or the account of the demo's acting
// user, which the app passes as `user` (app/main/api.js, ruled on build issue 22, D2). A
// user with no record is refused. Only a lawyer
// confirms a date, enters a directed date, lifts the lock or adds a calendar row. The demo trusts the
// Windows user name: this is a record of who approved, not a security boundary.

const path = require('node:path');
const store = require('../store');
const { checkDate, display } = require('./dates');
const { Refusal } = require('./refusal');
const { CALENDAR_NOTICE, withRow } = require('./calendar');
const { readCalendar } = require('./firm-calendar');
const { LOCK_ITEMS, BANNER, RULE_TABLE_VERSION } = require('./rules');
const compute = require('./compute');

// The acting user's record, or a refusal. `what` names a lawyer-only action.
async function actor(root, options, what) {
  const { user } = store.identity(options);
  const entry = store.currentUser(await store.readUsers(root), { user });
  if (!entry) throw new Refusal('unknown-user', `The Windows user ${user} has no role record in the firm's users, so is refused as unknown. Ask a lawyer to record the user's role.`);
  if (what && entry.role !== 'lawyer') throw new Refusal('role', `Only a lawyer can ${what}. ${entry.name} is recorded as ${entry.role}. Ask a lawyer to do it.`);
  return entry;
}

const signer = (entry) => ({ role: entry.role, name: entry.name });
const who = (d) => ({ role: d.role, name: d.name, pc: d.pc, user: d.user, at: d.at });
// The firm's calendar, with the rows its lawyers added, or a test's.
const calendarOf = async (root, options) => options.calendar || (await readCalendar(root)).calendar;

// The flag on a consent extension of a date the court set. O 3 r 4(3) allows one
// of a period set "by these Rules, or by any order", and the app cannot tell an
// order from a direction. Applying the extension could show a date later than
// the one that binds, so the row keeps the court's date, the reading that is
// never late (build issue 167, R1, question 8, which replaces build issue 115, R3).
const notApplied = (ext, courtDate) => ({
  ruleId: 'TIME-EXT',
  reason: `a consent extension of ${ext.days} days to ${display(ext.date)} is recorded and not applied. The court set ${display(courtDate)}, and O 3 r 4(3) names a period set "by these Rules, or by any order". Court Bundler cannot tell an order from a direction, so it takes the safer reading and keeps the court's date. Whether the extension applies is for a lawyer.`,
});

// The screen's row from the proposed row and the events on it, in name order. A
// directed date replaces the date and keeps every direction. The first consent
// extension moves a proposed date, flagged confirm with the proposed date's own
// flags after its own, since the extended date rests on that date. On a directed
// date it is recorded and not applied: the row keeps the court's date, flagged
// confirm, until a later direction replaces that date. Either way it is the one
// extension, and any later one is reported and not applied. So is one counted
// from a date other than the one the row shows then, as one counted on a PC that
// had not yet seen a direction would be. A confirmation holds for the date it
// confirmed: a change after it leaves the row Proposed again, and a later
// confirmation of the same date leaves the first approval record as it is.
function viewRow(proposed, events) {
  // The date the row shows now, how it came, and what shows beside it.
  let now = { date: proposed.date, kind: 'proposal', confirm: proposed.confirm, nextWorkingDay: proposed.nextWorkingDay, workingDay: proposed.workingDay };
  let confirmedBy = null;
  let directed = null;
  let ext = null;
  const directions = [];
  const refusedExtensions = [];
  const issues = [];
  for (const d of events) {
    if (d.type === 'deadline.direct') {
      directed = { date: d.date, ...who(d) };
      directions.push(directed);
      now = { date: d.date, kind: 'directed', confirm: [], nextWorkingDay: null, workingDay: null };
      confirmedBy = null;
    } else if (d.type === 'deadline.extend') {
      if (ext || d.from !== now.date) {
        const reason = ext
          ? compute.secondExtension(ext).message
          : `A consent extension of ${d.days} days by ${d.name} on ${d.pc} is counted from ${display(d.from)}, and the row shows ${display(now.date)}, so it is not applied.`;
        refusedExtensions.push({ days: d.days, date: d.date, ...who(d), reason });
        continue;
      }
      ext = { days: d.days, from: d.from, date: d.date, ...who(d), confirm: d.confirm || [], nextWorkingDay: d.nextWorkingDay ?? null, timeRules: d.timeRules || [] };
      if (now.kind === 'directed') {
        now = { ...now, confirm: [notApplied(ext, now.date)] };
        continue;
      }
      ext.confirm = [...ext.confirm, ...now.confirm];
      now = { date: d.date, kind: 'extended', confirm: ext.confirm, nextWorkingDay: ext.nextWorkingDay, workingDay: d.workingDay ?? null };
      confirmedBy = null;
    } else if (d.type === 'deadline.confirm') {
      if (d.date === now.date && now.kind !== 'directed') confirmedBy = confirmedBy || { ...who(d), confirm: d.confirm };
      else issues.push(`A confirmation of ${display(d.date)} by ${d.name} on ${d.pc} no longer matches the row's date.`);
    }
  }
  const status = now.kind === 'directed' ? 'Directed by the court' : confirmedBy ? 'Confirmed' : 'Proposed';
  return {
    ...proposed,
    date: now.date,
    display: display(now.date),
    status,
    // The flags show while the row is Proposed, and on a directed row that holds
    // a consent extension it did not apply. A confirmation keeps them in its record.
    confirm: status === 'Confirmed' ? [] : now.confirm,
    nextWorkingDay: now.nextWorkingDay,
    nextWorkingDayDisplay: now.nextWorkingDay && display(now.nextWorkingDay),
    workingDay: now.workingDay,
    default: now.kind === 'proposal' ? null : { date: proposed.date, display: proposed.display },
    directed: now.kind === 'directed' ? directed : null,
    directions,
    // `applied` says whether the row's date is the extended one.
    extension: ext && { ...ext, applied: now.kind === 'extended' },
    refusedExtensions,
    confirmedBy,
    issues,
  };
}

// The lock is lifted only by a lift recorded for this rule table's version that
// records every reading liftLock asks for, so a lift written by hand counts for no
// more than one written through liftLock, and only while the calendar's added
// rows are the ones the lawyer confirmed: their digest (firm-calendar.js) is the
// one the lift recorded.
const readsAll = (d) => LOCK_ITEMS.every((item) => d.read.includes(item));

function lockState(lifts, calendarDigest) {
  const full = lifts.filter((d) => d.ruleTable === RULE_TABLE_VERSION && readsAll(d));
  const current = full.filter((d) => d.calendarDigest === calendarDigest);
  if (current.length) {
    const d = current[current.length - 1];
    return { lifted: true, banner: null, note: null, record: { ...who(d), ruleTable: d.ruleTable, read: d.read, calendarDigest: d.calendarDigest } };
  }
  let note = null;
  if (full.length) note = "The calendar's added rows have changed since the lock was lifted, so it is on again until a lawyer confirms the calendar.";
  else if (lifts.some((d) => d.ruleTable !== RULE_TABLE_VERSION)) note = 'The lock was lifted for an earlier rule table, so it is on again until a lawyer confirms this one.';
  else if (lifts.length) note = 'A lift of the lock in this matter does not record every reading, so the lock stays on.';
  return { lifted: false, banner: BANNER, note, record: null };
}

// The deadlines of a matter's folded state, for the screen: each proposal in name
// order with its rows, the lock, the firm's calendar as readCalendar gives it,
// and any event that names a deadline the matter does not hold (a clock on
// another PC behind this one can do that).
function deadlineView(state, calendar) {
  const proposals = [];
  const byId = new Map();
  const lifts = [];
  const issues = [];
  for (const d of state.deadlines) {
    if (d.type === 'deadline.propose') {
      const p = { id: d.file, input: d.input, trigger: d.result.trigger, service: d.result.service ?? null, ruleTable: d.result.ruleTable, by: who(d), rows: d.result.rows, events: new Map() };
      for (const r of p.rows) p.events.set(r.ruleId, []);
      proposals.push(p);
      byId.set(d.file, p);
    } else if (d.type === 'lock.lift') {
      lifts.push(d);
    } else {
      const events = byId.has(d.proposal) && byId.get(d.proposal).events.get(d.row);
      if (events) events.push(d);
      else issues.push(`The event ${d.file} names the deadline ${d.row} of ${d.proposal}, which the matter does not hold.`);
    }
  }
  return {
    proposals: proposals.map(({ events, ...p }) => ({ ...p, rows: p.rows.map((r) => viewRow(r, events.get(r.ruleId))) })),
    lock: lockState(lifts, calendar.digest),
    calendar: { notice: CALENDAR_NOTICE, from: calendar.from, to: calendar.to, rows: calendar.rows, added: calendar.added, digest: calendar.digest, issues: calendar.issues },
    issues,
  };
}

// root: the firm's root, which holds the matter folder (spec 4.6).
async function readDeadlines(matter, { root = path.dirname(matter) } = {}) {
  const [state, calendar] = await Promise.all([store.readMatter(matter), readCalendar(root)]);
  return deadlineView(state, calendar);
}

async function findRow({ matter, root }, { proposal, row } = {}) {
  const view = await readDeadlines(matter, { root });
  const p = view.proposals.find((x) => x.id === proposal);
  const found = p && p.rows.find((r) => r.ruleId === row);
  if (!found) throw new Refusal('no-deadline', `The matter holds no deadline ${row} in the proposal ${proposal}.`);
  return found;
}

// Each of these takes `where` { matter, root }, the matter folder and the firm's
// root, and the store's options { pc, user, now }, with `calendar` for a test.

// Computes the proposal and records it. Resolves with { proposal, result }, where
// proposal is the event's file name, by which later events name it.
async function recordProposal({ matter, root }, input, options = {}) {
  const entry = await actor(root, options);
  const result = compute.propose(input, { calendar: await calendarOf(root, options) });
  const proposal = await store.recordMatterEvent(matter, { type: 'deadline.propose', ...signer(entry), input, result }, options);
  return { proposal, result };
}

async function confirmDeadline({ matter, root }, ref, options = {}) {
  const entry = await actor(root, options, 'confirm a date');
  const row = await findRow({ matter, root }, ref);
  if (row.status === 'Directed by the court') throw new Refusal('directed', 'The court directed this date, so it needs no confirmation.');
  if (row.status === 'Confirmed') {
    const by = row.confirmedBy;
    throw new Refusal('already-confirmed', `${row.display} is already confirmed by ${by.name} on ${by.pc} at ${by.at}, and that approval record stands.`);
  }
  return store.recordMatterEvent(matter, { type: 'deadline.confirm', ...signer(entry), proposal: ref.proposal, row: ref.row, date: row.date, confirm: row.confirm }, options);
}

// The court's date is entered as given, so time rule 8 does not apply: entering a
// date is not a computation, and a direction may name a day past the calendar.
async function directDeadline({ matter, root }, ref, date, options = {}) {
  const entry = await actor(root, options, 'enter a date the court has directed');
  checkDate(date, 'directed date');
  await findRow({ matter, root }, ref);
  return store.recordMatterEvent(matter, { type: 'deadline.direct', ...signer(entry), proposal: ref.proposal, row: ref.row, date }, options);
}

async function recordExtension({ matter, root }, ref, days, options = {}) {
  const entry = await actor(root, options);
  const row = await findRow({ matter, root }, ref);
  if (row.extension) throw compute.secondExtension(row.extension);
  const ext = compute.extension(row.date, days, { calendar: await calendarOf(root, options) });
  return store.recordMatterEvent(matter, { type: 'deadline.extend', ...signer(entry), proposal: ref.proposal, row: ref.row, ...ext }, options);
}

// `record` is { read, ruleTableMatches }: every item of LOCK_ITEMS read at source,
// and that the rule table matches. The event holds the rule table's version and
// the digest of the calendar rows the firm's lawyers have added.
async function liftLock({ matter, root }, record, options = {}) {
  const entry = await actor(root, options, 'lift the live-use lock');
  const intro = 'The live-use lock is lifted only with a record that a lawyer has read at source';
  if (!record || typeof record !== 'object' || !Array.isArray(record.read)) {
    throw new Refusal('lock-record', `${intro}: ${LOCK_ITEMS.join(', ')}, and that the rule table matches.`);
  }
  const missing = LOCK_ITEMS.filter((item) => !record.read.includes(item));
  if (missing.length) throw new Refusal('lock-record', `${intro}. The record does not say these were read: ${missing.join(', ')}.`);
  if (record.ruleTableMatches !== true) throw new Refusal('lock-record', `${intro}. The record does not say the rule table matches.`);
  const { digest } = await readCalendar(root);
  return store.recordMatterEvent(matter, { type: 'lock.lift', ...signer(entry), read: [...LOCK_ITEMS], ruleTableMatches: true, ruleTable: RULE_TABLE_VERSION, calendarDigest: digest }, options);
}

// Saves a non-court day a lawyer adds, { date, holiday, source }, in the firm's
// calendar folder, once withRow has taken it. Resolves with the event's file name.
// Every matter of the firm counts it from then on, and a lift of the lock made
// before it no longer holds.
async function addRow({ root }, row, options = {}) {
  const entry = await actor(root, options, 'add a non-court day');
  const { date, holiday, source } = row || {};
  withRow((await readCalendar(root)).calendar, { date, holiday, source }, entry);
  return store.recordCalendarRow(root, { ...signer(entry), date, holiday: holiday.trim(), source: source.trim() }, options);
}

module.exports = { deadlineView, readDeadlines, recordProposal, confirmDeadline, directDeadline, recordExtension, liftLock, addRow };
