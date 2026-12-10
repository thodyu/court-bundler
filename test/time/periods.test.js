'use strict';

// The periods shipped in the cut and the 5 pm rule (spec F4, time rules 1 to 4):
// T4.1 to T4.6, T4.18 and T4.19, with the edges of the 5 pm rule, and the notice
// of intention keyed on where the originating claim was served (build issue 115, R4).

const test = require('node:test');
const assert = require('node:assert/strict');
const time = require('../../engine/time');

const row = (result, ruleId) => {
  const found = result.rows.filter((r) => r.ruleId === ruleId);
  assert.equal(found.length, 1, `one ${ruleId} row`);
  return found[0];
};
const ns = (rules) => rules.map((r) => r.n);
// A statement of claim served `where`, after an originating claim served `claimWhere`.
const soc = (date, at, where = 'in', claimWhere = where) => time.propose({ trigger: 'statement-of-claim', served: { date, time: at }, where, claimWhere });

// The flag each defence row carries, since O 6 r 7 does not say served with what.
const DEF_SG_FLAG = {
  ruleId: 'TIME-DEF-SG',
  reason: 'which service decides in or out of Singapore for the defence is open: O 6 r 7(1) says only "A defendant who is served in Singapore". This row follows where the statement of claim was served.',
};
const DEF_OUT_FLAG = {
  ruleId: 'TIME-DEF-OUT',
  reason: 'which service decides in or out of Singapore for the defence is open: O 6 r 7(2) says only "A defendant who is served out of Singapore". This row follows where the statement of claim was served.',
};

test('T4.1: a statement of claim served in Singapore on Mon 2 Nov 2026 at 10:00, after an originating claim served in Singapore', () => {
  const result = soc('2026-11-02', '10:00');
  assert.equal(result.service.deemed, '2026-11-02');
  assert.deepEqual(result.service.confirm, []);
  assert.deepEqual(result.rows.map((r) => r.ruleId), ['TIME-NOI-SG', 'TIME-DEF-SG']);

  const notice = row(result, 'TIME-NOI-SG');
  assert.equal(notice.date, '2026-11-16');
  assert.equal(notice.display, 'Mon 16 Nov 2026');
  assert.equal(notice.status, 'Proposed');
  assert.deepEqual(notice.confirm, []);
  assert.equal(notice.nextWorkingDay, null);

  const defence = row(result, 'TIME-DEF-SG');
  assert.equal(defence.date, '2026-11-23');
  assert.equal(defence.display, 'Mon 23 Nov 2026');
  assert.equal(defence.status, 'Proposed');
  assert.deepEqual(defence.confirm, [DEF_SG_FLAG]);
});

test('T4.1: each row shows its period, rule ID, rule cited, quote, source and the date the source was copied', () => {
  const notice = row(soc('2026-11-02', '10:00'), 'TIME-NOI-SG');
  assert.equal(notice.period, '14 days');
  assert.equal(notice.ruleCited, 'O 6 r 6(1)');
  assert.deepEqual(notice.quote, ['A defendant who is served an originating claim in Singapore must file and serve a notice of intention to contest or not contest within 14 days after the statement of claim is served on the defendant.']);
  assert.equal(notice.quoteNote, null);
  assert.equal(notice.source.name, 'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026');
  assert.equal(notice.source.lastUpdated, null);
  // Time rules 2 (counting) and 3 (short periods) set the count. Rule 1 is on the service.
  assert.deepEqual(ns(notice.timeRules), [1, 2, 3]);
  for (const rule of notice.timeRules) assert.match(rule.effect, /\S/);

  const out = row(soc('2026-11-02', '10:00', 'out'), 'TIME-NOI-OUT');
  assert.equal(out.ruleCited, 'O 6 r 6(2)');
  assert.deepEqual(out.quote, ['A defendant who is served out of Singapore must file and serve such a notice within 21 days after the statement of claim is served on the defendant.']);
  assert.equal(out.source.name, notice.source.name);
});

test('R4: an originating claim served in Singapore and a statement of claim served out of Singapore at 10:00 on Mon 2 Nov 2026 gives the notice Mon 16 Nov 2026', () => {
  const result = soc('2026-11-02', '10:00', 'out', 'in');
  assert.deepEqual(result.trigger, { kind: 'statement-of-claim', label: 'Statement of claim served', where: 'out', claimWhere: 'in' });
  assert.deepEqual(result.rows.map((r) => r.ruleId), ['TIME-NOI-SG', 'TIME-DEF-OUT']);
  const notice = row(result, 'TIME-NOI-SG');
  assert.equal(notice.display, 'Mon 16 Nov 2026');
  assert.equal(notice.period, '14 days');
  assert.deepEqual(notice.confirm, []);
  // The defence keeps following where the statement of claim was served, flagged.
  const defence = row(result, 'TIME-DEF-OUT');
  assert.equal(defence.display, 'Mon 7 Dec 2026');
  assert.deepEqual(defence.confirm, [DEF_OUT_FLAG]);
});

test('R4: an originating claim served out of Singapore and a statement of claim served in Singapore gives the notice in 21 days and the defence in 21 days', () => {
  const result = soc('2026-11-02', '10:00', 'in', 'out');
  assert.deepEqual(result.rows.map((r) => r.ruleId), ['TIME-NOI-OUT', 'TIME-DEF-SG']);
  assert.equal(row(result, 'TIME-NOI-OUT').display, 'Mon 23 Nov 2026');
  assert.deepEqual(row(result, 'TIME-NOI-OUT').confirm, []);
  assert.equal(row(result, 'TIME-DEF-SG').display, 'Mon 23 Nov 2026');
  assert.deepEqual(row(result, 'TIME-DEF-SG').confirm, [DEF_SG_FLAG]);
});

test('R4: with no claimWhere, the notice follows where the statement of claim was served, flagged confirm with O 6 r 6(1)', () => {
  for (const [where, ruleId, display, defence] of [
    ['in', 'TIME-NOI-SG', 'Mon 16 Nov 2026', DEF_SG_FLAG],
    ['out', 'TIME-NOI-OUT', 'Mon 23 Nov 2026', DEF_OUT_FLAG],
  ]) {
    const result = time.propose({ trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '10:00' }, where });
    assert.equal(result.trigger.claimWhere, null, where);
    const notice = row(result, ruleId);
    assert.equal(notice.display, display, where);
    assert.deepEqual(
      notice.confirm,
      [
        {
          ruleId,
          reason: 'where the originating claim was served was not given, so this row follows where the statement of claim was served. O 6 r 6(1) keys the notice on where the originating claim was served: "A defendant who is served an originating claim in Singapore".',
        },
      ],
      where,
    );
    assert.deepEqual(result.rows.find((r) => r.document === 'Defence').confirm, [defence], where);
  }
});

test('R4: a claimWhere that is not "in" or "out" is refused, naming the value given, and so is a null or an empty one', () => {
  const served = { date: '2026-11-02', time: '10:00' };
  for (const [bad, given] of [['abroad', '"abroad"'], ['IN', '"IN"'], ['', '""'], [null, 'null'], [1, '1'], [['in'], '["in"]']]) {
    assert.throws(
      () => time.propose({ trigger: 'statement-of-claim', served, where: 'in', claimWhere: bad }),
      { code: 'input', message: `Say whether the originating claim was served in or out of Singapore: claimWhere is "in" or "out", or left out, not ${given}.` },
      given,
    );
  }
});

test('T4.2: served at 17:30, the 5 pm rule deems service on Tue 3 Nov 2026', () => {
  const result = soc('2026-11-02', '17:30');
  assert.equal(result.service.deemed, '2026-11-03');
  assert.equal(result.service.display, 'Tue 3 Nov 2026');
  assert.deepEqual(ns(result.service.timeRules), [1]);
  assert.equal(result.service.timeRules[0].ruleId, 'TIME-5PM');
  assert.match(result.service.timeRules[0].quote, /deemed to have been effected on the following day/);
  assert.match(result.service.timeRules[0].effect, /Tue 3 Nov 2026/);
  assert.deepEqual(result.service.confirm, []);
  assert.equal(row(result, 'TIME-NOI-SG').display, 'Tue 17 Nov 2026');
  assert.equal(row(result, 'TIME-DEF-SG').display, 'Tue 24 Nov 2026');
});

// The flag on service at exactly 5 pm (build issue 167, R1, question 4, and R6).
const EXACTLY_5PM = {
  ruleId: 'TIME-5PM',
  reason:
    'service at exactly 5 pm. O 7 r 8(1) deems service "before 5 p.m." to be on that day and O 7 r 8(2) deems service "after 5 p.m." to be on the following day, and neither names 5 pm itself. O 28 r 12(11) says "Order 7, Rule 8 applies to service effected under this Rule", so the same holds for service through the electronic filing service. Court Bundler takes the safer reading, that service is on that day, which gives the earlier due date.',
};

test('T4.3: served at 17:00 exactly, service stays on Mon 2 Nov 2026, flagged confirm as the safer reading', () => {
  const result = soc('2026-11-02', '17:00');
  assert.equal(result.service.deemed, '2026-11-02');
  assert.deepEqual(result.service.confirm, [EXACTLY_5PM]);
  assert.equal(result.service.timeRules[0].effect, 'Served at 17:00 exactly: service stays on Mon 2 Nov 2026, the safer reading, flagged confirm.');
  // The rows rest on that day, so they carry its flag too.
  assert.equal(row(result, 'TIME-NOI-SG').display, 'Mon 16 Nov 2026');
  assert.deepEqual(row(result, 'TIME-NOI-SG').confirm, [EXACTLY_5PM]);
});

// Build issue 167, question 4 and R6: the flag and time rule 1 quote O 7 r 8(1) and (2), and
// O 28 r 12(11), which applies them to the electronic filing service, in the Rules' own words.
test('5 pm: the rules quoted are O 7 r 8(1) and (2) and O 28 r 12(11) of the Rules of Court 2021, and the flag on 17:00 exactly quotes the words of each', () => {
  const rule = soc('2026-11-02', '17:00').service.timeRules[0];
  assert.equal(rule.ruleId, 'TIME-5PM');
  assert.equal(time.RULES['TIME-5PM'].ruleCited, 'O 7 r 8(1) and (2), O 28 r 12(11)');
  assert.deepEqual(time.RULES['TIME-5PM'].quote, [
    'Subject to any written law and these Rules (including Order 28 regulating the electronic filing service), when service is effected before 5 p.m. on any particular day, service is deemed to have been effected on that day.',
    'When service is effected after 5 p.m. on any particular day, service is deemed to have been effected on the following day.',
    'Order 7, Rule 8 applies to service effected under this Rule.',
  ]);
  assert.equal(time.RULES['TIME-5PM'].quoteNote, 'the first two parts are O 7 r 8(1) and (2), and the last is O 28 r 12(11), where this Rule is Order 28, Rule 12, on the service of documents through the electronic filing service');
  assert.equal(rule.quote, time.RULES['TIME-5PM'].quote.join(' '));
  assert.equal(rule.quoteNote, time.RULES['TIME-5PM'].quoteNote);
  assert.deepEqual(rule.source, { name: 'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) by 3 November 2026', address: 'sso.agc.gov.sg/SL-Supp/S914-2021', lastUpdated: null });
  // The flag's text holds both rules, each by its number and in its words.
  assert.match(EXACTLY_5PM.reason, /O 7 r 8\(1\)/);
  assert.match(EXACTLY_5PM.reason, /O 7 r 8\(2\)/);
  assert.match(EXACTLY_5PM.reason, /O 28 r 12\(11\)/);
  const quoted = EXACTLY_5PM.reason.match(/"[^"]+"/g).map((q) => q.slice(1, -1));
  assert.deepEqual(quoted, ['before 5 p.m.', 'after 5 p.m.', 'Order 7, Rule 8 applies to service effected under this Rule']);
  const [first, second, third] = time.RULES['TIME-5PM'].quote;
  assert.ok(first.includes(`when service is effected ${quoted[0]} on any particular day`));
  assert.ok(second.includes(`When service is effected ${quoted[1]} on any particular day`));
  assert.equal(third, `${quoted[2]}.`);
});

// The eve of a weekend and a public holiday: service at 17:00 exactly stays on the day, whatever the next day is.
test('5 pm: service at 17:00 exactly on Fri 13 Nov 2026 stays on the Friday, and on Mon 9 Nov 2026, a public holiday, stays on that day', () => {
  const friday = soc('2026-11-13', '17:00');
  assert.equal(friday.service.display, 'Fri 13 Nov 2026');
  assert.deepEqual(friday.service.confirm, [EXACTLY_5PM]);
  assert.equal(row(friday, 'TIME-NOI-SG').display, 'Fri 27 Nov 2026');
  // A minute later the service is deemed on the Saturday, and the notice is due a day later.
  assert.equal(row(soc('2026-11-13', '17:01'), 'TIME-NOI-SG').display, 'Sat 28 Nov 2026');
  const holiday = soc('2026-11-09', '17:00');
  assert.equal(holiday.service.display, 'Mon 9 Nov 2026');
  assert.deepEqual(holiday.service.confirm, [EXACTLY_5PM]);
  // Served at 17:00 exactly on Fri 11 Dec 2026, the notice ends on Christmas Day: not moved, with the next working day beside it.
  const christmas = row(soc('2026-12-11', '17:00'), 'TIME-NOI-SG');
  assert.equal(christmas.display, 'Fri 25 Dec 2026');
  assert.equal(christmas.nextWorkingDayDisplay, 'Mon 28 Dec 2026');
  assert.deepEqual(christmas.confirm.map((c) => c.ruleId), ['TIME-5PM', 'TIME-NONCOURT']);
});

test('5 pm: 16:59 stays that day, 17:00 stays with confirm, 17:01 moves to the next day', () => {
  const before = soc('2026-11-02', '16:59');
  assert.equal(before.service.deemed, '2026-11-02');
  assert.deepEqual(before.service.confirm, []);
  const exactly = soc('2026-11-02', '17:00');
  assert.equal(exactly.service.deemed, '2026-11-02');
  assert.equal(exactly.service.confirm.length, 1);
  const after = soc('2026-11-02', '17:01');
  assert.equal(after.service.deemed, '2026-11-03');
  assert.deepEqual(after.service.confirm, []);
  assert.equal(soc('2026-11-02', '23:59').service.deemed, '2026-11-03');
  assert.equal(soc('2026-11-02', '00:00').service.deemed, '2026-11-02');
});

test('5 pm: a deemed day that is a non-court day is flagged confirm', () => {
  // Sat 7 Nov 2026 at 17:30 is deemed Sun 8 Nov 2026, a Sunday and Deepavali.
  const result = soc('2026-11-07', '17:30');
  assert.equal(result.service.deemed, '2026-11-08');
  assert.equal(result.service.confirm.length, 1);
  assert.equal(result.service.confirm[0].ruleId, 'TIME-5PM');
  assert.equal(
    result.service.confirm[0].reason,
    'the deemed day is a non-court day (Sun 8 Nov 2026: Sunday, Deepavali), and O 7 r 8(2) says only "the following day". Court Bundler keeps that day, the safer reading, since a later deemed day would give a later due date.',
  );
  assert.ok(time.RULES['TIME-5PM'].quote[1].includes('the following day'));
});

test('T4.4: served out of Singapore, notice in 21 days and defence in 5 weeks', () => {
  const result = soc('2026-11-02', '10:00', 'out');
  assert.deepEqual(result.rows.map((r) => r.ruleId), ['TIME-NOI-OUT', 'TIME-DEF-OUT']);
  assert.equal(row(result, 'TIME-NOI-OUT').display, 'Mon 23 Nov 2026');
  assert.equal(row(result, 'TIME-NOI-OUT').period, '21 days');
  assert.equal(row(result, 'TIME-DEF-OUT').display, 'Mon 7 Dec 2026');
  assert.equal(row(result, 'TIME-DEF-OUT').period, '5 weeks');
  assert.equal(row(result, 'TIME-DEF-OUT').days, 35);
  assert.deepEqual(row(result, 'TIME-DEF-OUT').confirm, [DEF_OUT_FLAG]);
});

test('T4.5: dates that end on non-court days are flagged confirm, never moved, with the next working day beside them', () => {
  const result = soc('2026-12-11', '10:00');
  const notice = row(result, 'TIME-NOI-SG');
  assert.equal(notice.display, 'Fri 25 Dec 2026');
  assert.equal(notice.date, '2026-12-25');
  assert.equal(notice.nextWorkingDay, '2026-12-28');
  assert.equal(notice.nextWorkingDayDisplay, 'Mon 28 Dec 2026');
  assert.deepEqual(notice.confirm.map((c) => c.ruleId), ['TIME-NONCOURT']);
  assert.match(notice.confirm[0].reason, /Fri 25 Dec 2026 is a non-court day \(Christmas Day\)/);
  assert.deepEqual(ns(notice.timeRules), [1, 2, 3, 4]);
  assert.equal(notice.timeRules[3].ruleId, 'TIME-NONCOURT');
  assert.equal(notice.timeRules[3].quote, 'Where the time prescribed by these Rules, or by any judgment, order or direction, for doing any act expires on a non‑court day, the act is in time if done on the next day, not being a non‑court day.');

  const defence = row(result, 'TIME-DEF-SG');
  assert.equal(defence.display, 'Fri 1 Jan 2027');
  assert.equal(defence.nextWorkingDayDisplay, 'Mon 4 Jan 2027');
  assert.deepEqual(defence.confirm.map((c) => c.ruleId), ['TIME-NONCOURT', 'TIME-DEF-SG']);
  assert.equal(defence.status, 'Proposed');
});

test('T4.6: served Fri 11 Dec 2026 at 17:30, deemed Sat 12 Dec 2026, flagged, and both dates flagged', () => {
  const result = soc('2026-12-11', '17:30');
  assert.equal(result.service.display, 'Sat 12 Dec 2026');
  assert.deepEqual(result.service.confirm.map((c) => c.ruleId), ['TIME-5PM']);
  assert.match(result.service.confirm[0].reason, /non-court day/);

  const notice = row(result, 'TIME-NOI-SG');
  assert.equal(notice.display, 'Sat 26 Dec 2026');
  assert.equal(notice.nextWorkingDayDisplay, 'Mon 28 Dec 2026');
  assert.deepEqual(notice.confirm.map((c) => c.ruleId), ['TIME-5PM', 'TIME-NONCOURT']);

  const defence = row(result, 'TIME-DEF-SG');
  assert.equal(defence.display, 'Sat 2 Jan 2027');
  assert.equal(defence.nextWorkingDayDisplay, 'Mon 4 Jan 2027');
  assert.deepEqual(defence.confirm.map((c) => c.ruleId), ['TIME-5PM', 'TIME-NONCOURT', 'TIME-DEF-SG']);
});

test('T4.18: an originating claim, generally endorsed, served Mon 2 Nov 2026 at 10:00', () => {
  const result = time.propose({ trigger: 'originating-claim', served: { date: '2026-11-02', time: '10:00' } });
  assert.deepEqual(result.rows.map((r) => r.ruleId), ['TIME-SOC']);
  assert.equal(row(result, 'TIME-SOC').display, 'Mon 16 Nov 2026');
  assert.equal(row(result, 'TIME-SOC').ruleCited, 'O 6 r 5(5), digest para 11');
});

test('T4.19: an originating application and supporting affidavit, (a) in Singapore, (b) out of Singapore', () => {
  const served = { date: '2026-11-02', time: '10:00' };
  const inside = time.propose({ trigger: 'originating-application', served, where: 'in' });
  assert.equal(row(inside, 'TIME-OA-AFF').display, 'Mon 23 Nov 2026');
  assert.equal(row(inside, 'TIME-OA-AFF').ruleCited, 'O 6 r 12(1), digest para 17');
  const outside = time.propose({ trigger: 'originating-application', served, where: 'out' });
  assert.equal(row(outside, 'TIME-OA-AFF').display, 'Mon 7 Dec 2026');
  assert.equal(row(outside, 'TIME-OA-AFF').ruleCited, 'O 6 r 12(2), digest para 17');
});

test('a trigger, a time or a place of service the proposer does not know is refused', () => {
  const served = { date: '2026-11-02', time: '10:00' };
  assert.throws(() => time.propose({ trigger: 'writ', served }), /trigger/);
  assert.throws(() => time.propose({ trigger: 'statement-of-claim', served }), /in or out of Singapore/);
  assert.throws(() => time.propose({ trigger: 'statement-of-claim', served, where: 'abroad' }), /in or out of Singapore/);
  for (const bad of ['5pm', '17:60', '24:00', '9:30', '17:00:00']) {
    assert.throws(() => time.propose({ trigger: 'statement-of-claim', served: { date: '2026-11-02', time: bad }, where: 'in' }), /24-hour/, bad);
  }
  for (const bad of ['2026-02-30', '2 Nov 2026', '2026-11-2']) {
    assert.throws(() => time.propose({ trigger: 'statement-of-claim', served: { date: bad, time: '10:00' }, where: 'in' }), /date/, bad);
  }
});

test('every result holds the rule table\'s version it was computed with', () => {
  assert.equal(soc('2026-11-02', '10:00').ruleTable, time.RULE_TABLE_VERSION);
  assert.match(time.RULE_TABLE_VERSION, /^[0-9a-f]{64}$/);
});
