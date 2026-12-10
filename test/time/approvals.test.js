'use strict';

// Proposals, confirmations, court-directed dates, consent extensions and the
// live-use lock, recorded as events in the matter folder (spec F4): T4.14, T4.15,
// T4.16 and T4.20, with the roles, directed dates and extensions around them.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const time = require('../../engine/time');
const { firm, clock, AS_LAWYER, AS_STAFF, AS_NOBODY } = require('./helpers');

const SOC_IN = { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '10:00' }, where: 'in', claimWhere: 'in' };
const SDH = { trigger: 'special-date-hearing', hearing: '2026-12-28' };

// The flag every consent extension carries (build issue 167, R1, question 2).
const EXTENSION_SAFER = {
  ruleId: 'TIME-EXT',
  reason: 'the extended date counts the extension in calendar days from the due date. O 3 r 4(3) does not say how an extension is counted, and leaving non-court days out of one of 6 days or less, as O 3 r 3(6) does for a period, can give a later date, so Court Bundler takes the safer reading.',
};

const refused = (code, pattern) => (error) => {
  assert.ok(error instanceof time.Refusal, error.stack);
  assert.equal(error.code, code);
  if (pattern) assert.match(error.message, pattern);
  return true;
};

async function setUp(t, input = SOC_IN) {
  const { root, matter } = await firm(t);
  const where = { root, matter };
  const now = clock();
  const { proposal } = await time.recordProposal(where, input, { ...AS_STAFF, now: now() });
  const rowOf = async (ruleId) => (await time.readDeadlines(matter)).proposals.find((p) => p.id === proposal).rows.find((r) => r.ruleId === ruleId);
  return { root, matter, where, now, proposal, rowOf };
}

const body = (matter, file) => JSON.parse(fs.readFileSync(path.join(store.eventsDir(matter), file), 'utf8'));

test('a proposal is recorded as an event in the matter folder, with the role, name, PC and time', async (t) => {
  const { matter, proposal } = await setUp(t);
  const event = body(matter, proposal);
  assert.equal(event.type, 'deadline.propose');
  assert.equal(event.role, 'staff');
  assert.equal(event.name, 'Test Staff B');
  assert.equal(event.user, 'test-staff-b');
  assert.match(proposal, /^20261019T020011000Z_PC-B_[0-9a-f]{8}\.json$/);

  const view = await time.readDeadlines(matter);
  assert.equal(view.proposals.length, 1);
  const [p] = view.proposals;
  assert.equal(p.id, proposal);
  assert.deepEqual(p.by, { role: 'staff', name: 'Test Staff B', pc: 'PC-B', user: 'test-staff-b', at: '2026-10-19T02:00:11.000Z' });
  assert.deepEqual(p.rows.map((r) => [r.ruleId, r.display, r.status]), [
    ['TIME-NOI-SG', 'Mon 16 Nov 2026', 'Proposed'],
    ['TIME-DEF-SG', 'Mon 23 Nov 2026', 'Proposed'],
  ]);
  assert.match(p.rows[0].quote.join(' '), /notice of intention/);
});

test('T4.15: a staff user cannot confirm a date, and a lawyer can, recording role, name, PC and time', async (t) => {
  const { where, matter, now, proposal, rowOf } = await setUp(t);
  const ref = { proposal, row: 'TIME-NOI-SG' };
  await assert.rejects(time.confirmDeadline(where, ref, { ...AS_STAFF, now: now() }), refused('role', /^Only a lawyer can confirm a date\. Test Staff B is recorded as staff\. Ask a lawyer to do it\.$/));
  assert.equal((await rowOf('TIME-NOI-SG')).status, 'Proposed');

  const file = await time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() });
  const event = body(matter, file);
  assert.equal(event.type, 'deadline.confirm');
  assert.equal(event.role, 'lawyer');
  assert.equal(event.name, 'Test Lawyer A');
  assert.equal(event.date, '2026-11-16');

  const r = await rowOf('TIME-NOI-SG');
  assert.equal(r.status, 'Confirmed');
  assert.deepEqual(r.confirmedBy, { role: 'lawyer', name: 'Test Lawyer A', pc: 'PC-A', user: 'test-lawyer-a', at: '2026-10-19T02:00:13.000Z', confirm: [] });
  assert.equal((await rowOf('TIME-DEF-SG')).status, 'Proposed');
});

test('a confirmed row keeps the confirm reasons in the approval record and stops showing them', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, { ...SOC_IN, served: { date: '2026-12-11', time: '10:00' } });
  const before = await rowOf('TIME-NOI-SG');
  assert.equal(before.confirm.length, 1);
  await time.confirmDeadline(where, { proposal, row: 'TIME-NOI-SG' }, { ...AS_LAWYER, now: now() });
  const after = await rowOf('TIME-NOI-SG');
  assert.equal(after.status, 'Confirmed');
  assert.deepEqual(after.confirm, []);
  assert.deepEqual(after.confirmedBy.confirm, before.confirm);
  assert.equal(after.nextWorkingDayDisplay, 'Mon 28 Dec 2026');
});

test('roles: a user with no role record is refused as unknown, for every deadline event', async (t) => {
  const { where, now, proposal } = await setUp(t);
  const ref = { proposal, row: 'TIME-NOI-SG' };
  const unknown = refused('unknown-user', /test-nobody has no role record in the firm's users, so is refused as unknown\. Ask a lawyer to record the user's role\.$/);
  await assert.rejects(time.recordProposal(where, SOC_IN, { ...AS_NOBODY, now: now() }), unknown);
  await assert.rejects(time.confirmDeadline(where, ref, { ...AS_NOBODY, now: now() }), unknown);
  await assert.rejects(time.directDeadline(where, ref, '2026-11-13', { ...AS_NOBODY, now: now() }), unknown);
  await assert.rejects(time.recordExtension(where, ref, 7, { ...AS_NOBODY, now: now() }), unknown);
  await assert.rejects(time.liftLock(where, { read: time.LOCK_ITEMS, ruleTableMatches: true }, { ...AS_NOBODY, now: now() }), unknown);
});

test('roles: a staff user cannot direct a date or lift the lock, and the refusal names the role', async (t) => {
  const { where, now, proposal } = await setUp(t);
  const ref = { proposal, row: 'TIME-NOI-SG' };
  await assert.rejects(time.directDeadline(where, ref, '2026-11-13', { ...AS_STAFF, now: now() }), refused('role', /Only a lawyer can enter a date the court has directed\. Test Staff B is recorded as staff\./));
  await assert.rejects(time.liftLock(where, { read: time.LOCK_ITEMS, ruleTableMatches: true }, { ...AS_STAFF, now: now() }), refused('role', /Only a lawyer can lift the live-use lock\. Test Staff B is recorded as staff\./));
});

test('a deadline that is not in the matter is refused', async (t) => {
  const { where, now, proposal } = await setUp(t);
  await assert.rejects(time.confirmDeadline(where, { proposal: 'nothing.json', row: 'TIME-NOI-SG' }, { ...AS_LAWYER, now: now() }), refused('no-deadline'));
  await assert.rejects(time.confirmDeadline(where, { proposal, row: 'TIME-SOC' }, { ...AS_LAWYER, now: now() }), refused('no-deadline'));
});

test('T4.20: after T4.11 a lawyer enters a court-directed date of Tue 22 Dec 2026, and a staff user cannot', async (t) => {
  const { where, matter, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  assert.equal((await rowOf('ST-TIME-SDH')).display, 'Wed 23 Dec 2026');
  await assert.rejects(time.directDeadline(where, ref, '2026-12-22', { ...AS_STAFF, now: now() }), refused('role'));

  const file = await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  assert.equal(body(matter, file).type, 'deadline.direct');
  const r = await rowOf('ST-TIME-SDH');
  assert.equal(r.date, '2026-12-22');
  assert.equal(r.display, 'Tue 22 Dec 2026');
  assert.equal(r.status, 'Directed by the court');
  assert.equal(r.directed.name, 'Test Lawyer A');
  assert.equal(r.directed.role, 'lawyer');
  assert.equal(r.directed.pc, 'PC-A');
  assert.deepEqual(r.default, { date: '2026-12-23', display: 'Wed 23 Dec 2026' });
  assert.equal(r.ruleId, 'ST-TIME-SDH');
});

test('directed dates: a later directed date replaces the earlier one, and both are kept', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  await time.directDeadline(where, ref, '2026-12-21', { ...AS_LAWYER, now: now() });
  const r = await rowOf('ST-TIME-SDH');
  assert.equal(r.display, 'Mon 21 Dec 2026');
  assert.equal(r.status, 'Directed by the court');
  assert.deepEqual(r.directions.map((d) => d.date), ['2026-12-22', '2026-12-21']);
  assert.deepEqual(r.default, { date: '2026-12-23', display: 'Wed 23 Dec 2026' });
});

test('directed dates: a directed date needs no confirmation, and a confirmed date that the court then directs shows the direction', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() });
  assert.equal((await rowOf('ST-TIME-SDH')).status, 'Confirmed');
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  assert.equal((await rowOf('ST-TIME-SDH')).status, 'Directed by the court');
  await assert.rejects(time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() }), refused('directed'));
});

test('directed dates: a confirmation before the direction is not shown on the directed row', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() });
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  assert.equal((await rowOf('ST-TIME-SDH')).confirmedBy, null);
});

// Build issue 167, R1, question 8: O 3 r 4(3) allows one consent extension of a period
// set "by these Rules, or by any order". The app cannot tell an order from a
// direction, so it keeps the court's date, the safer reading, and flags the row.
const held = (days, to, courtDate = 'Tue 22 Dec 2026') => ({
  ruleId: 'TIME-EXT',
  reason: `a consent extension of ${days} days to ${to} is recorded and not applied. The court set ${courtDate}, and O 3 r 4(3) names a period set "by these Rules, or by any order". Court Bundler cannot tell an order from a direction, so it takes the safer reading and keeps the court's date. Whether the extension applies is for a lawyer.`,
});

test("directed dates: a consent extension of 14 days on Tue 22 Dec 2026, a date the court directed, is recorded and not applied, and the row keeps the court's date, flagged confirm", async (t) => {
  const { where, matter, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  const file = await time.recordExtension(where, ref, 14, { ...AS_STAFF, now: now() });
  assert.equal(body(matter, file).from, '2026-12-22');
  assert.equal(body(matter, file).date, '2027-01-05');
  const r = await rowOf('ST-TIME-SDH');
  assert.equal(r.date, '2026-12-22');
  assert.equal(r.display, 'Tue 22 Dec 2026');
  assert.equal(r.status, 'Directed by the court');
  assert.equal(r.directed.name, 'Test Lawyer A');
  assert.equal(r.extension.from, '2026-12-22');
  assert.equal(r.extension.days, 14);
  assert.equal(r.extension.date, '2027-01-05');
  assert.equal(r.extension.applied, false);
  assert.deepEqual(r.directions.map((d) => d.date), ['2026-12-22']);
  assert.deepEqual(r.refusedExtensions, []);
  assert.deepEqual(r.confirm, [held(14, 'Tue 5 Jan 2027')]);
  // The words the flag quotes are O 3 r 4(3)'s own, as the rule table holds them.
  assert.ok(time.RULES['TIME-EXT'].quote[0].includes('by these Rules, or by any order'));

  // The court's date needs no confirmation, so the flag stays on the row.
  await assert.rejects(time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() }), refused('directed'));
  assert.deepEqual((await rowOf('ST-TIME-SDH')).confirm, [held(14, 'Tue 5 Jan 2027')]);
});

test('directed dates: a second consent extension on a directed row is refused with "extended once", though the first was not applied', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  await time.recordExtension(where, ref, 14, { ...AS_STAFF, now: now() });
  await assert.rejects(time.recordExtension(where, ref, 7, { ...AS_STAFF, now: now() }), refused('extension-once', /extended once by consent in writing/));
  const r = await rowOf('ST-TIME-SDH');
  assert.equal(r.display, 'Tue 22 Dec 2026');
  assert.equal(r.extension.days, 14);
});

test('directed dates: an extension written on another PC after the direction, from the directed date, is recorded and not applied, flagged', async (t) => {
  const { where, matter, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  await store.recordMatterEvent(
    matter,
    { type: 'deadline.extend', role: 'staff', name: 'Test Staff B', proposal, row: 'ST-TIME-SDH', days: 7, from: '2026-12-22', date: '2026-12-29' },
    { ...AS_STAFF, now: now() },
  );
  const r = await rowOf('ST-TIME-SDH');
  assert.equal(r.status, 'Directed by the court');
  assert.equal(r.display, 'Tue 22 Dec 2026');
  assert.equal(r.extension.pc, 'PC-B');
  assert.equal(r.extension.applied, false);
  assert.deepEqual(r.confirm, [held(7, 'Tue 29 Dec 2026')]);
  assert.deepEqual(r.refusedExtensions, []);
});

test("directed dates: a later direction replaces the court's date, and the flag of the extension that was not applied goes with the old date", async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  await time.recordExtension(where, ref, 14, { ...AS_STAFF, now: now() });
  await time.directDeadline(where, ref, '2026-12-21', { ...AS_LAWYER, now: now() });
  const r = await rowOf('ST-TIME-SDH');
  assert.equal(r.status, 'Directed by the court');
  assert.equal(r.display, 'Mon 21 Dec 2026');
  assert.deepEqual(r.confirm, []);
  assert.equal(r.extension.applied, false);
  // The one consent extension is used, so another on the new date is refused.
  await assert.rejects(time.recordExtension(where, ref, 7, { ...AS_STAFF, now: now() }), refused('extension-once'));
});

// An extension counted on a PC that had not yet seen the direction counts from
// the proposed date, so it would replace the court's date with another.
test('directed dates: an extension written on another PC from a date the row no longer shows is reported, not applied', async (t) => {
  const { where, matter, now, proposal, rowOf } = await setUp(t, SDH);
  const ref = { proposal, row: 'ST-TIME-SDH' };
  await time.directDeadline(where, ref, '2026-12-22', { ...AS_LAWYER, now: now() });
  await store.recordMatterEvent(
    matter,
    { type: 'deadline.extend', role: 'staff', name: 'Test Staff B', proposal, row: 'ST-TIME-SDH', days: 7, from: '2026-12-23', date: '2026-12-30' },
    { ...AS_STAFF, now: now() },
  );
  const r = await rowOf('ST-TIME-SDH');
  assert.equal(r.status, 'Directed by the court');
  assert.equal(r.display, 'Tue 22 Dec 2026');
  assert.equal(r.extension, null);
  assert.equal(r.refusedExtensions.length, 1);
  assert.equal(r.refusedExtensions[0].pc, 'PC-B');
  assert.equal(r.refusedExtensions[0].reason, 'A consent extension of 7 days by Test Staff B on PC-B is counted from Wed 23 Dec 2026, and the row shows Tue 22 Dec 2026, so it is not applied.');
  assert.deepEqual(r.confirm, []);
});

test('directed dates: a direction after an extension replaces the extended date', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t);
  const ref = { proposal, row: 'TIME-NOI-SG' };
  await time.recordExtension(where, ref, 14, { ...AS_STAFF, now: now() });
  await time.directDeadline(where, ref, '2026-11-20', { ...AS_LAWYER, now: now() });
  const r = await rowOf('TIME-NOI-SG');
  assert.equal(r.status, 'Directed by the court');
  assert.equal(r.display, 'Fri 20 Nov 2026');
  assert.deepEqual(r.default, { date: '2026-11-16', display: 'Mon 16 Nov 2026' });
});

test('directed dates: a date past the calendar is entered as the court gave it, and a date that is not a date is refused', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, SDH);
  await time.directDeadline(where, { proposal, row: 'ST-TIME-SDH' }, '2028-01-03', { ...AS_LAWYER, now: now() });
  assert.equal((await rowOf('ST-TIME-SDH')).display, 'Mon 3 Jan 2028');
  await assert.rejects(time.directDeadline(where, { proposal, row: 'ST-TIME-SDH' }, '22 Dec 2026', { ...AS_LAWYER, now: now() }), refused('input', /date/));
});

test('T4.14: a second consent extension on a document is refused with "extended once", and one of 15 days with "maximum period of 14 days"', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t);
  const notice = { proposal, row: 'TIME-NOI-SG' };
  const defence = { proposal, row: 'TIME-DEF-SG' };
  await time.recordExtension(where, notice, 14, { ...AS_STAFF, now: now() });

  await assert.rejects(time.recordExtension(where, notice, 7, { ...AS_STAFF, now: now() }), (error) => {
    refused('extension-once')(error);
    assert.equal(error.ruleId, 'TIME-EXT');
    assert.match(error.message, /extended once by consent in writing/);
    assert.match(error.message, /TIME-EXT, O 3 r 4\(3\): "The period within which a person is required/);
    return true;
  });
  await assert.rejects(time.recordExtension(where, defence, 15, { ...AS_STAFF, now: now() }), (error) => {
    refused('extension-max')(error);
    assert.match(error.message, /maximum period of 14 days/);
    return true;
  });
  assert.equal((await rowOf('TIME-DEF-SG')).extension, null);
});

test('extensions: one on another document is allowed, and 14 days is allowed while 15 is refused', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t);
  await time.recordExtension(where, { proposal, row: 'TIME-NOI-SG' }, 14, { ...AS_STAFF, now: now() });
  await time.recordExtension(where, { proposal, row: 'TIME-DEF-SG' }, 3, { ...AS_LAWYER, now: now() });

  const notice = await rowOf('TIME-NOI-SG');
  assert.equal(notice.display, 'Mon 30 Nov 2026');
  assert.equal(notice.status, 'Proposed');
  assert.deepEqual(notice.default, { date: '2026-11-16', display: 'Mon 16 Nov 2026' });
  assert.equal(notice.extension.days, 14);
  assert.equal(notice.extension.name, 'Test Staff B');
  assert.equal(notice.extension.role, 'staff');
  assert.equal(notice.extension.applied, true);
  // An extension counts calendar days, so the short-period rule, time rule 3, is not among its rules.
  assert.deepEqual(notice.extension.timeRules.map((r) => r.n), [6, 2]);
  // O 3 r 4(3) does not say how an extension is counted, so the extended date is flagged.
  assert.deepEqual(notice.confirm, [EXTENSION_SAFER]);

  // 3 calendar days from Mon 23 Nov 2026. The extended date rests on the default
  // date, so the defence row's own flag stays, after the extension's.
  const defence = await rowOf('TIME-DEF-SG');
  assert.equal(defence.display, 'Thu 26 Nov 2026');
  assert.deepEqual(defence.confirm.map((c) => c.ruleId), ['TIME-EXT', 'TIME-DEF-SG']);
  assert.deepEqual(defence.confirm[0], EXTENSION_SAFER);
  assert.match(defence.confirm[1].reason, /^which service decides in or out of Singapore for the defence is open/);

  for (const days of [0, 15, 1.5]) {
    const { where: w, now: n, proposal: p } = await setUp(t);
    await assert.rejects(time.recordExtension(w, { proposal: p, row: 'TIME-NOI-SG' }, days, { ...AS_STAFF, now: n() }), refused(days === 15 ? 'extension-max' : 'extension-days'));
  }
});

// Build issue 167, R1, question 2: the days of a consent extension are calendar days,
// whatever its length, the reading that gives the earlier date.
const plusDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

test('extensions: a 3-day extension of a date due Fri 13 Nov 2026 runs to Mon 16 Nov 2026, in calendar days, flagged confirm as the safer reading', () => {
  const ext = time.extension('2026-11-13', 3);
  assert.equal(ext.date, '2026-11-16');
  assert.equal(time.displayDate(ext.date), 'Mon 16 Nov 2026');
  assert.equal(ext.nextWorkingDay, null);
  assert.deepEqual(ext.confirm, [EXTENSION_SAFER]);
  assert.deepEqual(ext.timeRules.map((r) => [r.n, r.label]), [[6, 'The safer reading'], [2, 'Assumed']]);
  assert.equal(ext.timeRules[0].effect, 'A consent extension of 3 days from Fri 13 Nov 2026, counted in calendar days, the safer reading, and recorded once for this document.');
  assert.equal(ext.timeRules[1].effect, 'Fri 13 Nov 2026, the due date, is not counted.');
  // A period of 3 days entered by hand still leaves the weekend out.
  assert.equal(time.propose({ trigger: 'period', from: '2026-11-13', days: 3 }).rows[0].display, 'Wed 18 Nov 2026');
  // Every length from 1 to 14 days is that many calendar days on.
  for (let days = 1; days <= 14; days++) assert.equal(time.extension('2026-11-13', days).date, plusDays('2026-11-13', days), String(days));
});

test("extensions: the safer reading's flag names O 3 r 4(3) and O 3 r 3(6), the rules the table cites for TIME-EXT and TIME-SHORT", () => {
  assert.match(EXTENSION_SAFER.reason, /O 3 r 4\(3\) does not say/);
  assert.match(EXTENSION_SAFER.reason, /as O 3 r 3\(6\) does for a period/);
  assert.equal(time.RULES['TIME-EXT'].ruleCited, 'O 3 r 4(3)');
  assert.equal(time.RULES['TIME-SHORT'].ruleCited, 'O 3 r 3(6)');
});

// The flag on a consent extension that ends on a non-court day (build issue 167, R8).
// `day` is the extended date, `why` what makes it a non-court day and `next` the
// next working day, each as the result shows it.
const consentNonCourt = (day, why, next) => ({
  ruleId: 'TIME-NONCOURT',
  reason: `${day} is a non-court day (${why}). The date is not moved. The next working day is ${next}. Whether O 3 r 3(7) reaches a time set by consent has two readings: it names "the time prescribed by these Rules, or by any judgment, order or direction", and consent set this date. So the row keeps the earlier date, ${day}, the safer reading, and whether an act on ${next} is in time is for a lawyer.`,
});

// Review F3's case: a 1-day extension counted in calendar days can end on a non-court day.
test('extensions: 1 day from Thu 24 Dec 2026 keeps Fri 25 Dec 2026, Christmas Day, with Mon 28 Dec 2026 beside it and the note that O 3 r 3(7) has two readings for a time set by consent', () => {
  const ext = time.extension('2026-12-24', 1);
  assert.equal(ext.date, '2026-12-25');
  assert.equal(ext.nextWorkingDay, '2026-12-28');
  assert.deepEqual(ext.confirm, [EXTENSION_SAFER, consentNonCourt('Fri 25 Dec 2026', 'Christmas Day', 'Mon 28 Dec 2026')]);
  assert.deepEqual(ext.timeRules.map((r) => r.n), [6, 2, 4]);
  // The words the flag quotes are O 3 r 3(7)'s own, as the rule table holds them.
  const quoted = ext.confirm[1].reason.match(/"[^"]+"/g).map((q) => q.slice(1, -1));
  assert.deepEqual(quoted, ['the time prescribed by these Rules, or by any judgment, order or direction']);
  assert.ok(time.RULES['TIME-NONCOURT'].quote[0].includes(quoted[0]));
  assert.equal(time.RULES['TIME-NONCOURT'].ruleCited, 'O 3 r 3(7)');
});

test('extensions: the row of a 1-day extension from Thu 24 Dec 2026 keeps Fri 25 Dec 2026, shows Mon 28 Dec 2026 beside it and carries the two-readings note', async (t) => {
  // 14 days from Thu 10 Dec 2026 is Thu 24 Dec 2026.
  const { where, now, proposal, rowOf } = await setUp(t, { trigger: 'period', from: '2026-12-10', days: 14 });
  assert.equal((await rowOf('TIME-SHORT')).display, 'Thu 24 Dec 2026');
  await time.recordExtension(where, { proposal, row: 'TIME-SHORT' }, 1, { ...AS_STAFF, now: now() });
  const r = await rowOf('TIME-SHORT');
  assert.equal(r.display, 'Fri 25 Dec 2026');
  assert.equal(r.status, 'Proposed');
  assert.equal(r.nextWorkingDayDisplay, 'Mon 28 Dec 2026');
  assert.equal(r.extension.applied, true);
  assert.deepEqual(r.confirm, [EXTENSION_SAFER, consentNonCourt('Fri 25 Dec 2026', 'Christmas Day', 'Mon 28 Dec 2026')]);
});

// The note is the consent extension's own: a period that ends on the same day carries the plain flag.
test('a period entered by hand that ends on Fri 25 Dec 2026 carries no note on a time set by consent', () => {
  const row = time.propose({ trigger: 'period', from: '2026-12-11', days: 14 }).rows[0];
  assert.equal(row.display, 'Fri 25 Dec 2026');
  assert.deepEqual(row.confirm, [{ ruleId: 'TIME-NONCOURT', reason: 'Fri 25 Dec 2026 is a non-court day (Christmas Day). The date is not moved. The next working day is Mon 28 Dec 2026.' }]);
});

// Holidays Act 1998 s 4(2) makes Mon 9 Nov 2026 a public holiday.
test('extensions: one that ends on a public holiday or at a weekend is not moved, and shows the next working day, flagged confirm with the two-readings note', () => {
  const holiday = time.extension('2026-11-06', 3);
  assert.equal(holiday.date, '2026-11-09');
  assert.equal(holiday.nextWorkingDay, '2026-11-10');
  assert.deepEqual(holiday.confirm, [EXTENSION_SAFER, consentNonCourt('Mon 9 Nov 2026', 'Deepavali, day after', 'Tue 10 Nov 2026')]);
  assert.deepEqual(holiday.timeRules.map((r) => r.n), [6, 2, 4]);
  assert.match(holiday.workingDay.quote, /Any day other than a/);

  // The eve of a weekend: one day from Fri 13 Nov 2026 is the Saturday, and one day from the Thursday is the Friday.
  const saturday = time.extension('2026-11-13', 1);
  assert.equal(saturday.date, '2026-11-14');
  assert.equal(saturday.nextWorkingDay, '2026-11-16');
  assert.deepEqual(saturday.confirm, [EXTENSION_SAFER, consentNonCourt('Sat 14 Nov 2026', 'Saturday', 'Mon 16 Nov 2026')]);
  const friday = time.extension('2026-11-12', 1);
  assert.equal(friday.date, '2026-11-13');
  assert.equal(friday.nextWorkingDay, null);
  assert.deepEqual(friday.confirm, [EXTENSION_SAFER]);
});

// Time rule 6's words on the screen say what the flag says (build issue 167, R8).
test('time rule 6 says that an extended date on a non-court day is not moved, since O 3 r 3(7) has two readings for a time set by consent', () => {
  assert.match(time.TIME_RULES[5].text, /whether O 3 r 3\(7\) reaches a time set by consent has two readings, so the row keeps the earlier date/);
});

test('extensions: a short one whose calendar days end past the calendar is refused, naming the day', () => {
  assert.throws(() => time.extension('2027-12-30', 3), { code: 'outside-calendar', message: 'The non-court day calendar does not cover 2 Jan 2028' });
  assert.equal(time.extension('2027-12-28', 3).date, '2027-12-31');
});

// Review M3, as ruled: the approval record keeps what the first lawyer saw.
test('a row already confirmed for its date is refused a second confirmation, and keeps its approval record', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t, { ...SOC_IN, served: { date: '2026-12-11', time: '10:00' } });
  const ref = { proposal, row: 'TIME-NOI-SG' };
  await time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() });
  await assert.rejects(time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() }), refused('already-confirmed', /already confirmed by Test Lawyer A/));
  const r = await rowOf('TIME-NOI-SG');
  assert.equal(r.confirmedBy.at, '2026-10-19T02:00:12.000Z');
  assert.equal(r.confirmedBy.confirm.length, 1);
});

test('a later confirmation of the same date, written on another PC, keeps the first approval record and its reasons', async (t) => {
  const { where, matter, now, proposal, rowOf } = await setUp(t, { ...SOC_IN, served: { date: '2026-12-11', time: '10:00' } });
  const ref = { proposal, row: 'TIME-NOI-SG' };
  await time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() });
  await store.recordMatterEvent(
    matter,
    { type: 'deadline.confirm', role: 'lawyer', name: 'Test Lawyer C', proposal, row: 'TIME-NOI-SG', date: '2026-12-25', confirm: [] },
    { pc: 'PC-C', user: 'test-lawyer-c', now: now() },
  );
  const r = await rowOf('TIME-NOI-SG');
  assert.equal(r.status, 'Confirmed');
  assert.equal(r.confirmedBy.name, 'Test Lawyer A');
  assert.equal(r.confirmedBy.pc, 'PC-A');
  assert.equal(r.confirmedBy.confirm.length, 1);
  assert.match(r.confirmedBy.confirm[0].reason, /Fri 25 Dec 2026 is a non-court day/);
});

test('extensions: a confirmed date that is then extended needs confirming again', async (t) => {
  const { where, now, proposal, rowOf } = await setUp(t);
  const ref = { proposal, row: 'TIME-NOI-SG' };
  await time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() });
  await time.recordExtension(where, ref, 14, { ...AS_STAFF, now: now() });
  assert.equal((await rowOf('TIME-NOI-SG')).status, 'Proposed');
  await time.confirmDeadline(where, ref, { ...AS_LAWYER, now: now() });
  const r = await rowOf('TIME-NOI-SG');
  assert.equal(r.status, 'Confirmed');
  assert.equal(r.confirmedBy.at, '2026-10-19T02:00:14.000Z');
});

test('extensions: a confirmation of the old date, written on another PC after the extension, does not confirm the new date', async (t) => {
  const { where, matter, now, proposal, rowOf } = await setUp(t);
  await time.recordExtension(where, { proposal, row: 'TIME-NOI-SG' }, 14, { ...AS_STAFF, now: now() });
  await store.recordMatterEvent(
    matter,
    { type: 'deadline.confirm', role: 'lawyer', name: 'Test Lawyer A', proposal, row: 'TIME-NOI-SG', date: '2026-11-16', confirm: [] },
    { ...AS_LAWYER, now: now() },
  );
  const r = await rowOf('TIME-NOI-SG');
  assert.equal(r.display, 'Mon 30 Nov 2026');
  assert.equal(r.status, 'Proposed');
  assert.equal(r.confirmedBy, null);
  assert.match(r.issues[0], /confirmation of Mon 16 Nov 2026 by Test Lawyer A on PC-A no longer matches/);
});

test('an event that names a deadline the matter does not hold is reported, not applied', async (t) => {
  const { matter, now } = await setUp(t);
  await store.recordMatterEvent(
    matter,
    { type: 'deadline.direct', role: 'lawyer', name: 'Test Lawyer A', proposal: 'missing.json', row: 'TIME-NOI-SG', date: '2026-11-13' },
    { ...AS_LAWYER, now: now() },
  );
  const view = await time.readDeadlines(matter);
  assert.equal(view.issues.length, 1);
  assert.match(view.issues[0], /names the deadline TIME-NOI-SG of missing\.json, which the matter does not hold/);
  assert.deepEqual(view.proposals[0].rows.map((r) => r.status), ['Proposed', 'Proposed']);
});

test('the live-use lock: the proposer starts in demo mode with the banner', async (t) => {
  const { matter } = await setUp(t);
  const { lock } = await time.readDeadlines(matter);
  assert.equal(lock.lifted, false);
  assert.equal(lock.banner, "Time rules from the Rules of Court 2021 and the judiciary's digest. Not for live matters until a lawyer at your firm has confirmed them.");
  assert.equal(time.BANNER, lock.banner);
  assert.doesNotMatch(lock.banner, /demo/i);
});

// Build issue 167, R11: the flag on service at exactly 5 pm quotes O 28 r 12(11), so a
// lawyer records having read it before the lock is lifted.
test('the lock is not lifted by a record that leaves out O 28 r 12(11), through liftLock or written by hand', async (t) => {
  const { where, matter, now } = await setUp(t);
  const without = time.LOCK_ITEMS.filter((item) => item !== 'O 28 r 12(11)');
  assert.equal(without.length, time.LOCK_ITEMS.length - 1);
  assert.ok(without.includes('O 7 r 8'));
  await assert.rejects(
    time.liftLock(where, { read: without, ruleTableMatches: true }, { ...AS_LAWYER, now: now() }),
    refused('lock-record', /The record does not say these were read: O 28 r 12\(11\)\.$/),
  );
  await store.recordMatterEvent(
    matter,
    { type: 'lock.lift', role: 'lawyer', name: 'Test Lawyer A', read: without, ruleTableMatches: true, ruleTable: time.RULE_TABLE_VERSION, calendarDigest: (await time.readDeadlines(matter)).calendar.digest },
    { ...AS_LAWYER, now: now() },
  );
  const { lock } = await time.readDeadlines(matter);
  assert.equal(lock.lifted, false);
  assert.equal(lock.note, 'A lift of the lock in this matter does not record every reading, so the lock stays on.');
});

test('T4.16: the lock is refused to staff, and to a lawyer without the confirmation record, and lifted by a lawyer with it', async (t) => {
  const { where, matter, now } = await setUp(t);
  const record = { read: time.LOCK_ITEMS, ruleTableMatches: true };
  await assert.rejects(time.liftLock(where, record, { ...AS_STAFF, now: now() }), refused('role'));
  await assert.rejects(time.liftLock(where, undefined, { ...AS_LAWYER, now: now() }), refused('lock-record'));
  await assert.rejects(time.liftLock(where, { read: time.LOCK_ITEMS.slice(1), ruleTableMatches: true }, { ...AS_LAWYER, now: now() }), refused('lock-record', /O 3 r 3 in full/));
  await assert.rejects(time.liftLock(where, { read: time.LOCK_ITEMS, ruleTableMatches: false }, { ...AS_LAWYER, now: now() }), refused('lock-record', /rule table matches/));
  assert.equal((await time.readDeadlines(matter)).lock.lifted, false);

  const file = await time.liftLock(where, record, { ...AS_LAWYER, now: now() });
  const event = body(matter, file);
  assert.equal(event.type, 'lock.lift');
  assert.equal(event.ruleTable, time.RULE_TABLE_VERSION);
  assert.deepEqual(event.read, time.LOCK_ITEMS);

  const { lock } = await time.readDeadlines(matter);
  assert.equal(lock.lifted, true);
  assert.equal(lock.banner, null);
  assert.deepEqual(lock.record, {
    role: 'lawyer',
    name: 'Test Lawyer A',
    pc: 'PC-A',
    user: 'test-lawyer-a',
    at: '2026-10-19T02:00:16.000Z',
    ruleTable: time.RULE_TABLE_VERSION,
    read: time.LOCK_ITEMS,
    calendarDigest: time.calendarDigest([]),
  });
});

// Review L1: the read side holds a lift to what the write side asks for.
test('the live-use lock: a lift written by hand that does not record every reading leaves the lock on', async (t) => {
  const { matter, now } = await setUp(t);
  await store.recordMatterEvent(
    matter,
    { type: 'lock.lift', role: 'lawyer', name: 'Test Lawyer A', read: ['x'], ruleTableMatches: true, ruleTable: time.RULE_TABLE_VERSION, calendarDigest: time.calendarDigest([]) },
    { ...AS_LAWYER, now: now() },
  );
  await store.recordMatterEvent(
    matter,
    { type: 'lock.lift', role: 'lawyer', name: 'Test Lawyer A', read: time.LOCK_ITEMS.slice(0, -1), ruleTableMatches: true, ruleTable: time.RULE_TABLE_VERSION, calendarDigest: time.calendarDigest([]) },
    { ...AS_LAWYER, now: now() },
  );
  const { lock } = await time.readDeadlines(matter);
  assert.equal(lock.lifted, false);
  assert.equal(lock.banner, time.BANNER);
});

test('the live-use lock: a lift recorded for another rule table version leaves the lock on', async (t) => {
  const { matter, now } = await setUp(t);
  await store.recordMatterEvent(
    matter,
    { type: 'lock.lift', role: 'lawyer', name: 'Test Lawyer A', read: time.LOCK_ITEMS, ruleTableMatches: true, ruleTable: '0'.repeat(64), calendarDigest: time.calendarDigest([]) },
    { ...AS_LAWYER, now: now() },
  );
  const { lock } = await time.readDeadlines(matter);
  assert.equal(lock.lifted, false);
  assert.equal(lock.banner, time.BANNER);
  assert.match(lock.note, /lifted for an earlier rule table/);
});
