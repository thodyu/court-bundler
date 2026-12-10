'use strict';

// The rule table the proposer ships (spec F4 and section 3): every rule's words
// are quoted in section 3, each with its source and the source's "last updated"
// date, and each of time rules 1 to 8 keeps the label the spec gives it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const time = require('../../engine/time');

const root = path.join(__dirname, '..', '..');
const spec = fs.readFileSync(path.join(root, 'docs', 'spec.md'), 'utf8');
const section3 = spec.slice(spec.indexOf('## 3. The rules table'), spec.indexOf('## 4. The architecture'));

test('every quote the proposer ships is word for word in section 3 of the spec', () => {
  const quotes = [];
  for (const rule of Object.values(time.RULES)) {
    assert.ok(Array.isArray(rule.quote) && rule.quote.length > 0, rule.id);
    quotes.push(...rule.quote.map((q) => [rule.id, q]));
  }
  for (const r of time.seedCalendar().rows) {
    const quoted = r.note && r.note.match(/"(.+)"/);
    if (quoted) quotes.push([r.date, quoted[1]]);
  }
  for (const [id, quote] of quotes) assert.ok(section3.includes(`"${quote}"`) || section3.includes(quote), `${id}: ${quote}`);
});

test('the rule table holds the periods of F4\'s "Periods shipped in the cut" table and no other', () => {
  assert.deepEqual(
    time.PERIODS.map((p) => [p.trigger, p.where ?? null, p.ruleId, p.period, p.ruleCited]),
    [
      ['originating-claim', null, 'TIME-SOC', '14 days', 'O 6 r 5(5), digest para 11'],
      ['statement-of-claim', 'in', 'TIME-NOI-SG', '14 days', 'O 6 r 6(1)'],
      ['statement-of-claim', 'out', 'TIME-NOI-OUT', '21 days', 'O 6 r 6(2)'],
      ['statement-of-claim', 'in', 'TIME-DEF-SG', '21 days', 'O 6 r 7(1), digest para 13'],
      ['statement-of-claim', 'out', 'TIME-DEF-OUT', '5 weeks', 'O 6 r 7(2), digest para 13'],
      ['originating-application', 'in', 'TIME-OA-AFF', '21 days', 'O 6 r 12(1), digest para 17'],
      ['originating-application', 'out', 'TIME-OA-AFF', '5 weeks', 'O 6 r 12(2), digest para 17'],
      ['special-date-hearing', null, 'ST-TIME-SDH', '1 working day before', 'State Courts PD 74(1)'],
      ['period', null, 'TIME-SHORT', 'N days', 'O 3 r 3(6), digest para 29'],
    ],
  );
  // The statement of claim's rows say which service each follows (build issue 115, R4).
  assert.deepEqual(
    time.PERIODS.filter((p) => p.trigger === 'statement-of-claim').map((p) => [p.ruleId, p.whereOf]),
    [
      ['TIME-NOI-SG', 'originating-claim'],
      ['TIME-NOI-OUT', 'originating-claim'],
      ['TIME-DEF-SG', 'statement-of-claim'],
      ['TIME-DEF-OUT', 'statement-of-claim'],
    ],
  );
  // A page with a "last updated" date shows it. The Rules' copy has none, and its
  // name holds the date it was copied.
  for (const p of time.PERIODS) {
    const rule = time.RULES[p.ruleId];
    assert.ok(rule, p.ruleId);
    if (rule.source.lastUpdated === null) assert.match(rule.source.name, / on \d{1,2} \w+ \d{4}$/, p.ruleId);
    else assert.match(rule.source.lastUpdated, /^\d{1,2} \w+ \d{4}$/, p.ruleId);
    assert.match(rule.source.address, /\S/, p.ruleId);
  }
});

// Build issue 115, R6: each rule the ticket touches cites the 2021 rule and quotes
// its words from the copy of Singapore Statutes Online, with that source.
test('TIME-NONCOURT, TIME-LATEFEE, TIME-EXT, TIME-NOI-SG and TIME-NOI-OUT cite the 2021 rule and quote its words, from the Rules of Court 2021 as copied on 25 October 2026', () => {
  const ROC = { name: 'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026', address: 'sso.agc.gov.sg/SL-Supp/S914-2021', lastUpdated: null };
  const cited = (id) => [time.RULES[id].ruleCited, time.RULES[id].quote, time.RULES[id].source];
  assert.deepEqual(cited('TIME-NONCOURT'), [
    'O 3 r 3(7)',
    ['Where the time prescribed by these Rules, or by any judgment, order or direction, for doing any act expires on a non‑court day, the act is in time if done on the next day, not being a non‑court day.'],
    ROC,
  ]);
  assert.deepEqual(cited('TIME-EXT'), [
    'O 3 r 4(3)',
    ['The period within which a person is required by these Rules, or by any order, to serve, file or amend any pleading or other document may be extended once by consent in writing for a maximum period of 14 days without an order of the Court being made for that purpose.'],
    ROC,
  ]);
  assert.deepEqual(cited('TIME-LATEFEE'), [
    'O 3 r 2(4)(e)',
    [
      'Where there is non‑compliance with these Rules, any other written law, the Court’s orders or directions or any practice directions, the Court may exercise all or any of the following powers:',
      'impose a late filing fee of $50 for each day that a document remains unfiled after the expiry of the period within which the document is required to be filed, excluding non‑court days',
    ],
    ROC,
  ]);
  assert.equal(time.RULES['TIME-LATEFEE'].quoteNote, 'paragraphs (a) to (d) between the two parts, and the semicolon that ends paragraph (e), are left out');
  assert.deepEqual(cited('TIME-NOI-SG'), [
    'O 6 r 6(1)',
    ['A defendant who is served an originating claim in Singapore must file and serve a notice of intention to contest or not contest within 14 days after the statement of claim is served on the defendant.'],
    ROC,
  ]);
  assert.deepEqual(cited('TIME-NOI-OUT'), [
    'O 6 r 6(2)',
    ['A defendant who is served out of Singapore must file and serve such a notice within 21 days after the statement of claim is served on the defendant.'],
    ROC,
  ]);
  for (const id of ['TIME-NONCOURT', 'TIME-EXT', 'TIME-LATEFEE', 'TIME-NOI-SG', 'TIME-NOI-OUT']) {
    assert.doesNotMatch(`${time.RULES[id].note} ${time.RULES[id].quoteNote}`, /not read|not found|2014/i, id);
  }
  assert.equal(time.RULES['TIME-NONCOURT'].note, 'Flag only: a proposed date is never moved.');
  assert.equal(time.RULES['TIME-NOI-SG'].quoteNote, null);
});

// Build issue 167, R1: questions 1 and 4 turn on the Rules' own words, so TIME-BEFORE
// and TIME-5PM quote them from the copy the round 9 questions quote. That copy
// does not give its day, so the source's name says only the day it was made by.
// TIME-5PM also quotes O 28 r 12(11), from the same copy (R6).
test('TIME-BEFORE and TIME-5PM cite the 2021 rules and quote their words, from the Rules of Court 2021 as copied by 3 November 2026', () => {
  const ROC = { name: 'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) by 3 November 2026', address: 'sso.agc.gov.sg/SL-Supp/S914-2021', lastUpdated: null };
  const cited = (id) => [time.RULES[id].ruleCited, time.RULES[id].quote, time.RULES[id].source];
  assert.deepEqual(cited('TIME-BEFORE'), [
    'O 3 r 3(4)',
    ['Where an act is required to be done within or not less than a specified period before a specified date, the period ends immediately before that date.'],
    ROC,
  ]);
  assert.deepEqual(cited('TIME-5PM'), [
    'O 7 r 8(1) and (2), O 28 r 12(11)',
    [
      'Subject to any written law and these Rules (including Order 28 regulating the electronic filing service), when service is effected before 5 p.m. on any particular day, service is deemed to have been effected on that day.',
      'When service is effected after 5 p.m. on any particular day, service is deemed to have been effected on the following day.',
      'Order 7, Rule 8 applies to service effected under this Rule.',
    ],
    ROC,
  ]);
  for (const id of ['TIME-BEFORE', 'TIME-5PM']) assert.doesNotMatch(`${time.RULES[id].note} ${time.RULES[id].quoteNote}`, /not read|not found|digest/i, id);
});

test('the sources are the digest and the State Courts Practice Directions, with their "last updated" dates', () => {
  assert.deepEqual(time.RULES['TIME-DEF-SG'].source, {
    name: 'Digest 1 of the Rules of Court 2021, Judiciary',
    address: 'www.judiciary.gov.sg/civil/new-rules-of-court-2021/digest-1',
    lastUpdated: '25 June 2026',
    para: '13',
  });
  assert.deepEqual(time.RULES['ST-TIME-SDH'].source, {
    name: 'State Courts Practice Directions 2021',
    address: 'epd2021-statecourts.judiciary.gov.sg',
    lastUpdated: '15 July 2026',
    para: '74(1)',
  });
});

// The labels are the spec's own words: "Sourced", "Assumed", "Design choice" and
// "The safer reading" from its "How to read it", and "Flag only" from the
// TIME-NONCOURT row of section 3.2. F4 gives rule 8 no label: the calendar's range
// is the spec's choice, so it is a design choice. Rules 5, 6 and 7 are the safer
// reading of build issue 167 (R1, questions 1, 2, 3 and 8).
test('time rules 1 to 8 each carry a label in the spec\'s words', () => {
  assert.deepEqual(
    time.TIME_RULES.map((r) => [r.n, r.ruleId, r.label]),
    [
      [1, 'TIME-5PM', 'Sourced'],
      [2, null, 'Assumed'],
      [3, 'TIME-SHORT', 'Sourced'],
      [4, 'TIME-NONCOURT', 'Flag only'],
      [5, 'ST-TIME-SDH', 'The safer reading'],
      [6, 'TIME-EXT', 'The safer reading'],
      [7, 'TIME-LATEFEE', 'The safer reading'],
      [8, null, 'Design choice'],
    ],
  );
  for (const r of time.TIME_RULES) assert.match(r.title, /\S/);
  const labels = spec.slice(spec.indexOf('- **Labels.**'), spec.indexOf('- **Library and tool calls.**'));
  for (const label of new Set(time.TIME_RULES.map((r) => r.label))) {
    if (label !== 'Flag only') assert.ok(labels.includes(`"${label}"`), `the spec's "How to read it" defines ${label}`);
  }
});

// Each time rule's words on the screen are F4's own, so the spec and the rule table cannot drift apart.
test('each time rule\'s text is the text of its numbered item under F4 in the spec, without the rule ID in brackets', () => {
  const f4 = spec.slice(spec.indexOf('**Time rules the app applies, each shown on screen with its source.**'), spec.indexOf('**Periods shipped in the cut**'));
  for (const r of time.TIME_RULES) {
    const item = f4.split('\n').find((line) => line.startsWith(`${r.n}. **`));
    assert.ok(item, `time rule ${r.n} is an item of F4`);
    const words = item
      .slice(item.indexOf('** ', 4) + 3)
      .replace(/`confirm`/g, 'confirm')
      .replace(/ \((?:(?:TIME|ST)-[A-Z0-9-]+|critique gap \d+)\)/g, '');
    if (r.n === 8) assert.ok(words.startsWith(r.text.replace(/\.$/, '')), `time rule 8: ${words}`);
    else assert.equal(words, r.text, `time rule ${r.n}`);
  }
});

test('the lock lists every reading F4 asks for before the lock is lifted', () => {
  assert.deepEqual(time.LOCK_ITEMS, [
    'O 3 r 3 in full (counting, short periods, a period that ends on a non-court day)',
    'O 3 r 2(4)(e)',
    'O 3 r 4(3)',
    'O 6 rr 5, 6, 7 and 12',
    'O 7 r 8',
    'O 28 r 12(11)',
    'the definition of "non-court day"',
    'the calendar',
  ]);
  // F4's lock paragraph names each reading, in the list's order.
  const lock = spec.split('\n').find((line) => line.startsWith('**Live-use lock.**'));
  assert.ok(lock, 'F4 has a paragraph on the live-use lock');
  let from = lock.indexOf('they have read, at source,');
  assert.notEqual(from, -1);
  for (const item of time.LOCK_ITEMS) {
    const at = lock.indexOf(item, from);
    assert.notEqual(at, -1, `the spec's lock paragraph names ${item}, after the reading before it`);
    from = at + item.length;
  }
});

// Build issue 167, R11: TIME-5PM quotes O 28 r 12(11), so the lawyer reads it at source too.
test('the lock lists a reading for each rule of the Rules of Court 2021 that TIME-5PM cites', () => {
  assert.equal(time.RULES['TIME-5PM'].ruleCited, 'O 7 r 8(1) and (2), O 28 r 12(11)');
  assert.ok(time.LOCK_ITEMS.includes('O 7 r 8'));
  assert.ok(time.LOCK_ITEMS.includes('O 28 r 12(11)'));
  assert.equal(time.LOCK_ITEMS.indexOf('O 28 r 12(11)'), time.LOCK_ITEMS.indexOf('O 7 r 8') + 1, 'beside O 7 r 8');
});

test('the banner names both sources of the time rules and no longer calls the proposer a demo', () => {
  assert.equal(time.BANNER, "Time rules from the Rules of Court 2021 and the judiciary's digest. Not for live matters until a lawyer at your firm has confirmed them.");
  // The banner sits in the notice under the Deadlines screen's title, which is kept compact, so it is no longer than the one it replaces.
  const before = "Demo: time rules from the judiciary's digest. Not for live matters until a lawyer at your firm has confirmed them against the Rules of Court.";
  assert.ok(time.BANNER.length <= before.length, `${time.BANNER.length} characters, and the banner it replaces has ${before.length}`);
  assert.ok(spec.includes(`with the banner: "${time.BANNER}"`), 'the spec quotes the banner');
});

test('the rule table\'s version changes with any word of the table', () => {
  const { tableVersion, ruleTable } = require('../../engine/time/rules');
  assert.equal(tableVersion(ruleTable()), time.RULE_TABLE_VERSION);
  // Review L2: each part a lawyer confirms when lifting the lock is in the digest.
  const changes = {
    quote: (t) => (t.rules['TIME-EXT'].quote[0] = t.rules['TIME-EXT'].quote[0].replace('14', '15')),
    period: (t) => (t.periods[1].days = 15),
    'time rule': (t) => (t.timeRules[0].label = 'Assumed'),
    'lock item': (t) => t.lockItems.pop(),
    'seed row': (t) => (t.calendar.rows[2].holiday = 'Boxing Day'),
    'MOM date': (t) => (t.calendar.rows[0].source.lastUpdated = '20 June 2026'),
    'weekend source': (t) => (t.weekends.label = 'Assumed'),
    'calendar end': (t) => (t.calendar.to = '2028-12-31'),
    'calendar start': (t) => (t.calendar.from = '2026-10-01'),
  };
  for (const [what, change] of Object.entries(changes)) {
    const table = ruleTable();
    change(table);
    assert.notEqual(tableVersion(table), time.RULE_TABLE_VERSION, what);
  }
  assert.equal(ruleTable().calendar.rows[0].source.lastUpdated, '19 June 2026');
});

// Open fact 11: a quote is sourced only under its own paragraph. Each rule's
// quote is in the section 3 row that names its rule ID, and a digest rule's
// paragraph is that row's paragraph.
test('every quote is in the section 3 row of its own rule ID, under its own paragraph', () => {
  const rows = section3.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Rule ID') && !line.startsWith('|---'));
  const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim());
  for (const rule of Object.values(time.RULES)) {
    const row = rows.find((line) => cells(line)[0].split(/,\s*/).includes(rule.id));
    assert.ok(row, `${rule.id} has a row in section 3`);
    for (const q of rule.quote) assert.ok(row.includes(q), `${rule.id}: ${q}`);
    if (rule.source.name === time.RULES['TIME-SOC'].source.name) assert.equal(cells(row)[1], rule.source.para, rule.id);
  }
  const ninth = time.seedCalendar().rows.find((r) => r.date === '2026-11-09');
  const calendarRow = rows.find((line) => cells(line)[0] === '9 Nov 2026');
  assert.ok(calendarRow.includes(ninth.note.match(/"(.+)"/)[1]));
});

// Spec T5.4: the app's own source holds no web address with its scheme, so the
// sources keep their addresses without one. "electron" is sought as a whole
// word, since O 7 r 8(1), which TIME-5PM quotes, names "the electronic filing
// service".
test('engine/time holds no http: or https: string, no network import and no word "electron"', () => {
  const dir = path.join(root, 'engine', 'time');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(text, /https?:|fetch\(|require\('(node:)?(http|https|net|tls|dgram|dns)'\)|\belectron\b/, file);
  }
});
