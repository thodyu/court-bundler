'use strict';

// The rule table of the deadline proposer (spec F4 and section 3). Every quote is
// word for word from section 3, with the source's own punctuation. TIME-NONCOURT,
// TIME-LATEFEE, TIME-EXT, TIME-NOI-SG and TIME-NOI-OUT quote the Rules of Court
// 2021 as copied from Singapore Statutes Online (build issue 115, R6), and so do
// TIME-BEFORE and TIME-5PM, from the copy the round 9 questions quote
// (build issue 167, R1). The rest come from the judiciary's digest, and the proposer stays
// in demo mode until a lawyer lifts the live-use lock.
//
// Build issue 167, R1: where a rule's words allow two readings, the app takes the one
// that never makes a user late or under-estimate a cost. Time rules 5, 6 and 7
// carry the label "The safer reading", and so does the part of rule 1 on service
// at exactly 5 pm, in its text.

const crypto = require('node:crypto');
const { DIGEST, STATE_COURTS_PD, ROC_2021, ROC_2021_BY_NOV, WEEKENDS } = require('./sources');
const { seedCalendar } = require('./calendar');
const { deepFreeze } = require('./freeze');

const digest = (para) => ({ ...DIGEST, para });

const DEF = [
  'The defendant must then file and serve a defence to the originating claim within 21 days after the statement of claim is served on the defendant where it is served in Singapore',
  '5 weeks where the defendant is served out of Singapore',
];

// Section 3.2's rows and ST-TIME-SDH from section 3.1. A quote of two parts is
// two strings, which the spec joins with "and".
const RULES = {
  'TIME-SOC': {
    ruleCited: 'O 6 r 5(5)',
    source: digest('11'),
    quote: ['the statement of claim must still be served within 14 days after the originating claim has been served'],
  },
  'TIME-NOI-SG': {
    ruleCited: 'O 6 r 6(1)',
    source: { ...ROC_2021 },
    quote: ['A defendant who is served an originating claim in Singapore must file and serve a notice of intention to contest or not contest within 14 days after the statement of claim is served on the defendant.'],
  },
  'TIME-NOI-OUT': {
    ruleCited: 'O 6 r 6(2)',
    source: { ...ROC_2021 },
    quote: ['A defendant who is served out of Singapore must file and serve such a notice within 21 days after the statement of claim is served on the defendant.'],
  },
  'TIME-DEF-SG': { ruleCited: 'O 6 r 7(1)', source: digest('13'), quote: DEF },
  'TIME-DEF-OUT': { ruleCited: 'O 6 r 7(2)', source: digest('13'), quote: DEF },
  'TIME-OA-AFF': {
    ruleCited: 'O 6 r 12(1) and (2)',
    source: digest('17'),
    quote: [
      'the defendant must file and serve the defendant’s affidavit within 21 days after the originating application and supporting affidavit is served if service is in Singapore',
      'within 5 weeks if service is effected out of Singapore',
    ],
  },
  // O 28 r 12(11) applies O 7 r 8 to service through the electronic filing
  // service, so the rule quotes it too (build issue 167, R6).
  'TIME-5PM': {
    ruleCited: 'O 7 r 8(1) and (2), O 28 r 12(11)',
    source: { ...ROC_2021_BY_NOV },
    quote: [
      'Subject to any written law and these Rules (including Order 28 regulating the electronic filing service), when service is effected before 5 p.m. on any particular day, service is deemed to have been effected on that day.',
      'When service is effected after 5 p.m. on any particular day, service is deemed to have been effected on the following day.',
      'Order 7, Rule 8 applies to service effected under this Rule.',
    ],
    quoteNote: 'the first two parts are O 7 r 8(1) and (2), and the last is O 28 r 12(11), where this Rule is Order 28, Rule 12, on the service of documents through the electronic filing service',
  },
  // How a period before a date ends, which the special date hearing's count back
  // and the notice to the Registrar turn on (build issue 167, R1, question 1).
  'TIME-BEFORE': {
    ruleCited: 'O 3 r 3(4)',
    source: { ...ROC_2021_BY_NOV },
    quote: ['Where an act is required to be done within or not less than a specified period before a specified date, the period ends immediately before that date.'],
  },
  'TIME-SHORT': {
    ruleCited: 'O 3 r 3(6)',
    source: digest('29'),
    quote: [
      'Non-court days are excluded in the calculation of time only where the period in question is 6 days or less. If the period in question is “7 days”, this means 7 calendar days including non-court days.',
    ],
  },
  'TIME-EXT': {
    ruleCited: 'O 3 r 4(3)',
    source: { ...ROC_2021 },
    quote: [
      'The period within which a person is required by these Rules, or by any order, to serve, file or amend any pleading or other document may be extended once by consent in writing for a maximum period of 14 days without an order of the Court being made for that purpose.',
    ],
  },
  'TIME-LATEFEE': {
    ruleCited: 'O 3 r 2(4)(e)',
    source: { ...ROC_2021 },
    quote: [
      'Where there is non‑compliance with these Rules, any other written law, the Court’s orders or directions or any practice directions, the Court may exercise all or any of the following powers:',
      'impose a late filing fee of $50 for each day that a document remains unfiled after the expiry of the period within which the document is required to be filed, excluding non‑court days',
    ],
    quoteNote: 'paragraphs (a) to (d) between the two parts, and the semicolon that ends paragraph (e), are left out',
  },
  'TIME-WORKING-DAY': { ruleCited: 'Not stated', source: digest('Glossary'), quote: ['Working day Any day other than a “non-court day”'] },
  'TIME-NONCOURT': {
    ruleCited: 'O 3 r 3(7)',
    source: { ...ROC_2021 },
    quote: [
      'Where the time prescribed by these Rules, or by any judgment, order or direction, for doing any act expires on a non‑court day, the act is in time if done on the next day, not being a non‑court day.',
    ],
    note: 'Flag only: a proposed date is never moved.',
  },
  'ST-TIME-SDH': {
    ruleCited: 'PD 74(1)',
    source: { ...STATE_COURTS_PD, para: '74(1)' },
    quote: ['any bundles to be relied on at a contested special date hearing shall be filed and served no later than 1 working day in advance of the hearing'],
    quoteNote: 'partial quote',
  },
};
for (const [id, rule] of Object.entries(RULES)) Object.assign(rule, { id, quoteNote: rule.quoteNote ?? null, note: rule.note ?? null });

// F4's "Periods shipped in the cut" (open ruling 4), in its order. The statement
// of claim's rows each say whose service decides `where` (build issue 115, R4): the
// notice follows the originating claim's, as O 6 r 6(1) says, and the defence the
// statement of claim's.
const PERIODS = [
  { trigger: 'originating-claim', ruleId: 'TIME-SOC', document: 'Statement of claim', period: '14 days', days: 14, ruleCited: 'O 6 r 5(5), digest para 11' },
  { trigger: 'statement-of-claim', where: 'in', whereOf: 'originating-claim', ruleId: 'TIME-NOI-SG', document: 'Notice of intention to contest or not contest', period: '14 days', days: 14, ruleCited: 'O 6 r 6(1)' },
  { trigger: 'statement-of-claim', where: 'out', whereOf: 'originating-claim', ruleId: 'TIME-NOI-OUT', document: 'Notice of intention to contest or not contest', period: '21 days', days: 21, ruleCited: 'O 6 r 6(2)' },
  { trigger: 'statement-of-claim', where: 'in', whereOf: 'statement-of-claim', ruleId: 'TIME-DEF-SG', document: 'Defence', period: '21 days', days: 21, ruleCited: 'O 6 r 7(1), digest para 13' },
  { trigger: 'statement-of-claim', where: 'out', whereOf: 'statement-of-claim', ruleId: 'TIME-DEF-OUT', document: 'Defence', period: '5 weeks', days: 35, ruleCited: 'O 6 r 7(2), digest para 13' },
  { trigger: 'originating-application', where: 'in', ruleId: 'TIME-OA-AFF', document: 'Defendant’s affidavit', period: '21 days', days: 21, ruleCited: 'O 6 r 12(1), digest para 17' },
  { trigger: 'originating-application', where: 'out', ruleId: 'TIME-OA-AFF', document: 'Defendant’s affidavit', period: '5 weeks', days: 35, ruleCited: 'O 6 r 12(2), digest para 17' },
  { trigger: 'special-date-hearing', ruleId: 'ST-TIME-SDH', document: 'Bundles', period: '1 working day before', ruleCited: 'State Courts PD 74(1)' },
  { trigger: 'period', ruleId: 'TIME-SHORT', document: 'A period of N days entered by hand', period: 'N days', ruleCited: 'O 3 r 3(6), digest para 29' },
];

// The trigger column of F4's table, for the screen.
const TRIGGERS = {
  'originating-claim': 'Originating claim served, generally endorsed',
  'statement-of-claim': 'Statement of claim served',
  'originating-application': 'Originating application and supporting affidavit served',
  'special-date-hearing': 'State Courts contested special date hearing',
  period: 'A period of N days entered by hand',
};

// F4's time rules 1 to 8, each with the label the spec gives it.
const TIME_RULES = [
  {
    n: 1,
    title: 'After 5 pm',
    ruleId: 'TIME-5PM',
    label: 'Sourced',
    text: 'Service after 17:00 is treated as service on the following day. Service at exactly 17:00 stays on that day, flagged confirm: O 7 r 8, which O 28 r 12(11) applies to service through the electronic filing service, names service "before 5 p.m." and "after 5 p.m." and not 5 pm itself, and that day is the safer reading, since it gives the earlier due date. When the deemed day is a non-court day, the deemed date stays that day, flagged confirm, since O 7 r 8(2) says only "the following day".',
  },
  {
    n: 2,
    title: 'Counting "within N days after"',
    ruleId: null,
    label: 'Assumed',
    text: 'The trigger day is not counted, so the due date is the trigger date plus N days, and 5 weeks is 35 days. Assumed until a lawyer confirms it against Order 3.',
  },
  {
    n: 3,
    title: 'Short periods',
    ruleId: 'TIME-SHORT',
    label: 'Sourced',
    text: 'For a period of 6 days or less, non-court days are left out of the count. A period of 7 days or more counts calendar days.',
  },
  {
    n: 4,
    title: 'A period that ends on a non-court day',
    ruleId: 'TIME-NONCOURT',
    label: 'Flag only',
    text: 'The app shows the computed date, flags it confirm, and shows the next working day beside it, the day O 3 r 3(7) says the act is in time on. It never moves the date by itself.',
  },
  {
    n: 5,
    title: '"No later than 1 working day in advance"',
    ruleId: 'ST-TIME-SDH',
    label: 'The safer reading',
    text: 'Count back one working day from the hearing day, which is not counted, then one working day more. Whether a filing on the working day before the hearing is in time is not settled, since O 3 r 3(4) says such a period "ends immediately before that date", so the app proposes the working day before it, flagged confirm. The safer reading (build issue 167, R1).',
  },
  {
    n: 6,
    title: 'Consent extension',
    ruleId: 'TIME-EXT',
    label: 'The safer reading',
    text: 'The app records one consent extension of up to 14 days per document and refuses a second or a longer one, showing the quote. The extension is counted in calendar days from the due date, whatever its length, flagged confirm: O 3 r 4(3) does not say how it is counted, and leaving non-court days out of a short one can give a later date. An extended date that is a non-court day is not moved, and the next working day is shown beside it, flagged confirm: whether O 3 r 3(7) reaches a time set by consent has two readings, so the row keeps the earlier date. An extension of a date the court set is recorded and not applied, flagged confirm: O 3 r 4(3) names a period set "by these Rules, or by any order", the app cannot tell an order from a direction, and the row keeps the court\'s date. The safer reading (build issue 167, R1).',
  },
  {
    n: 7,
    title: 'Late filing fee',
    ruleId: 'TIME-LATEFEE',
    label: 'The safer reading',
    text: 'S$50 for every court day on any part of which a document is still unfiled after the period to file it expires: the day the period expires on, every court day between, and the filing day whatever the time of filing. Non-court days are left out. So a filing after the due time on the due day is S$50, and a filing on the next court day is S$100 at any time of that day. When the due date is a non-court day, the count starts on the next working day, since O 3 r 3(7) makes the act in time on that day, and the due time applies on it. O 3 r 2(4)(e) does not say which part days count, so the app takes the fullest reading of the rule, the safer reading (build issue 167, R1 and R2). A fee above S$0 is flagged confirm, and the flag names the worked example in Supreme Court PD 100 beside the count: the example gives S$250, and this count gives S$300 for it.',
  },
  {
    n: 8,
    title: 'Outside the calendar',
    ruleId: null,
    label: 'Design choice',
    text: 'The calendar covers 1 November 2026 to 31 December 2027. A computation that needs a day outside it is refused.',
  },
];

// What a lawyer records having read at source before the lock is lifted (F4).
// O 28 r 12(11) is beside O 7 r 8, since TIME-5PM quotes both (build issue 167, R11).
const LOCK_ITEMS = [
  'O 3 r 3 in full (counting, short periods, a period that ends on a non-court day)',
  'O 3 r 2(4)(e)',
  'O 3 r 4(3)',
  'O 6 rr 5, 6, 7 and 12',
  'O 7 r 8',
  'O 28 r 12(11)',
  'the definition of "non-court day"',
  'the calendar',
];

// The banner of the live-use lock. It names both sources of the time rules and,
// with the safer readings in, no longer calls the proposer a demo (build issue 167,
// R1, question 7).
const BANNER = "Time rules from the Rules of Court 2021 and the judiciary's digest. Not for live matters until a lawyer at your firm has confirmed them.";

// A copy of everything a lawyer confirms when lifting the lock: the rules, the
// periods, the time rules, the lock items, and the seed calendar as built, with
// its range, each row with its source, and the weekend rows' source.
const ruleTable = () =>
  structuredClone({ rules: RULES, periods: PERIODS, timeRules: TIME_RULES, lockItems: LOCK_ITEMS, calendar: seedCalendar(), weekends: WEEKENDS });

// JSON with every object's keys sorted, so the digest does not depend on the
// order the table is written in.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

// The rule table's version is the SHA-256 of its content, so any change to a
// period, a quote, a source, a time rule, a lock item, a seed row or the
// calendar's range gives a new version, and a
// lock lifted for the old table no longer holds.
const tableVersion = (table) => crypto.createHash('sha256').update(canonical(table)).digest('hex');

const RULE_TABLE_VERSION = tableVersion(ruleTable());

deepFreeze(RULES);
deepFreeze(PERIODS);
deepFreeze(TIME_RULES);
deepFreeze(LOCK_ITEMS);

module.exports = { RULES, PERIODS, TRIGGERS, TIME_RULES, LOCK_ITEMS, BANNER, RULE_TABLE_VERSION, ruleTable, tableVersion };
