'use strict';

// Every quote keeps its source (build issue 25, rulings R1 to R3). A walker goes through
// everything an engine entry point returns, and through each refusal's details,
// and fails on the first quote that is not null and has no source beside it. A
// source is a non-empty `source` (text or an object) or a non-empty `paragraph`,
// since a check line cites its rule by paragraph. A `ruleId` is not a source: a
// screen shows what sits beside a quote, not what a lookup could find. Whether a
// quote matches its paragraph is a reviewer's judgement and not checked here.
//
// To walk a new entry point that returns quotes, add it to ENTRY_POINTS and to the
// list the last test holds.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const time = require('../../engine/time');
const store = require('../../engine/store');
const compute = require('../../engine/time/compute');
// The exhibit builders' class takes any details, which the walker's own fixtures need.
const { Refusal } = require('../../engine/exhibits/refusal');
const bundleHelpers = require('../bundle/helpers');
const reportHelpers = require('../report/helpers');
const exhibitHelpers = require('../exhibits/helpers');
const { firm, clock, AS_LAWYER, AS_STAFF } = require('./helpers');

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// R1: whether the object holding a quote has a source beside it.
function sourced({ source, paragraph }) {
  return isText(source) || (isObject(source) && Object.keys(source).length > 0) || isText(paragraph);
}

const step = (where, key) => (/^[A-Za-z_$][\w$]*$/.test(key) ? `${where}.${key}` : `${where}[${JSON.stringify(key)}]`);

// Walks every object and array in `value`, an error's own parts included, and
// returns { quotes, bare }: how many quotes it found and the path of the first
// one with no source, or null. A quote kept as an array of parts is one quote and
// is not walked into.
function walkQuotes(value, where = '$', found = { quotes: 0, bare: null }, seen = new WeakSet()) {
  if (found.bare !== null || value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || seen.has(value)) return found;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, i) => walkQuotes(item, `${where}[${i}]`, found, seen));
    return found;
  }
  if (value.quote !== null && value.quote !== undefined) {
    found.quotes += 1;
    if (!sourced(value)) found.bare = step(where, 'quote');
  }
  for (const [key, item] of Object.entries(value)) if (key !== 'quote') walkQuotes(item, step(where, key), found, seen);
  return found;
}

// The walk as a test makes it: fails naming the entry point and the quote's path.
function assertSourced(name, value) {
  const found = walkQuotes(value);
  if (found.bare !== null) assert.fail(`${name}: the quote at ${found.bare} has no source beside it`);
  return found.quotes;
}

const failsAt = (name, value, where, run = () => assertSourced(name, value)) => assert.throws(run, { message: new RegExp(`^${name}: the quote at ${where.replace(/[$[\]]/g, '\\$&')} has no source beside it$`) });

// walkEntry fails on a bare quote in the results or in the refusals, with the path.
const failsIn = (part, entry, where) => failsAt(`fixture, ${part}`, entry[part], where, () => walkEntry('fixture', entry));

test('walker: a fixture object with a bare quote fails, with the quote\'s path', () => {
  failsAt('fixture', { rows: [{ ruleId: 'TIME-SOC', quote: 'the words' }] }, '$.rows[0].quote');
  failsAt('fixture', { quote: 'the words' }, '$.quote');
});

test('walker: a quote with a source beside it passes, and so does one with a paragraph', () => {
  assert.equal(assertSourced('fixture', { quote: 'the words', source: { name: 'Digest', para: '30' } }), 1);
  assert.equal(assertSourced('fixture', { quote: 'the words', source: 'PD 74(1)' }), 1);
  assert.equal(assertSourced('fixture', { quote: 'the words', paragraph: 'PD 74(1)' }), 1);
});

test('walker: a quote of null passes with no source, and counts as no quote', () => {
  assert.equal(assertSourced('fixture', { lines: [{ ruleId: null, quote: null, note: null }] }), 0);
});

test('walker: a ruleId beside a quote is not a source', () => {
  failsAt('fixture', { ruleId: 'TIME-EXT', quote: 'the words' }, '$.quote');
  failsAt('fixture', { ruleId: 'TIME-EXT', quote: 'the words', timeRule: 6 }, '$.quote');
});

test('walker: an empty source or paragraph is not a source', () => {
  for (const empty of [{ source: '' }, { source: '  ' }, { source: {} }, { source: [] }, { source: null }, { paragraph: '' }, { paragraph: null }, { source: '', paragraph: '' }]) {
    failsAt('fixture', { quote: 'the words', ...empty }, '$.quote');
  }
});

test('walker: a quote of the empty string is a quote, so it needs a source too', () => {
  failsAt('fixture', { quote: '' }, '$.quote');
  failsAt('fixture', { quote: [] }, '$.quote');
  assert.equal(assertSourced('fixture', { quote: '', paragraph: 'PD 74(1)' }), 1);
});

test('walker: a quote nested in an array inside a refusal\'s details is found', () => {
  const refusal = new Refusal('input', 'refused', { ruleId: 'TIME-EXT', clashes: [{ file: 'a.pdf' }, { file: 'b.pdf', lines: [{ ruleId: 'ST-PAGE', quote: 'the words' }] }] });
  failsAt('refusal', refusal, '$.clashes[1].lines[0].quote');
  refusal.clashes[1].lines[0].paragraph = 'PD 88';
  assert.equal(assertSourced('refusal', refusal), 1);
});

test('walker: a quote kept as an array of parts counts as one quote', () => {
  failsAt('fixture', { quote: ['the first part', 'the second part'] }, '$.quote');
  assert.equal(assertSourced('fixture', { quote: ['the first part', 'the second part'], source: { name: 'Digest' } }), 1);
});

test('walker: it reports the first bare quote in walk order, and survives a shared object and a cycle', () => {
  const shared = { quote: 'the words', source: 'Digest' };
  const loop = { first: shared, again: shared };
  loop.self = loop;
  assert.equal(assertSourced('fixture', loop), 1);
  failsAt('fixture', { a: { quote: 'one' }, b: { quote: 'two' } }, '$.a.quote');
  failsAt('fixture', { 'a b': [{ quote: 'one' }] }, '$["a b"][0].quote');
});

// A refusal an entry point throws, for the walk to look at.
async function refusalOf(call) {
  try {
    await call();
  } catch (error) {
    assert.ok(error instanceof Error && error.name === 'Refusal', error && error.stack);
    return error;
  }
  throw new assert.AssertionError({ message: 'the call was not refused' });
}

const SERVED = { date: '2026-11-02', time: '10:00' };
const AFTER_5 = { date: '2026-11-02', time: '17:30' };

// What each entry point is run on, each returning what the walk looks through: the
// results, and the refusals it throws, by code.
const ENTRY_POINTS = [
  {
    name: 'time.propose',
    run: async () => ({
      results: [
        time.propose({ trigger: 'originating-claim', served: SERVED }),
        time.propose({ trigger: 'statement-of-claim', served: SERVED, where: 'in' }),
        time.propose({ trigger: 'statement-of-claim', served: AFTER_5, where: 'out' }),
        time.propose({ trigger: 'statement-of-claim', served: SERVED, where: 'out', claimWhere: 'in' }),
        time.propose({ trigger: 'originating-application', served: SERVED, where: 'in' }),
        time.propose({ trigger: 'originating-application', served: SERVED, where: 'out' }),
        time.propose({ trigger: 'special-date-hearing', hearing: '2026-11-09' }),
        // A hearing and a period's end on a non-court day, which add the working day.
        time.propose({ trigger: 'special-date-hearing', hearing: '2026-11-08' }),
        time.propose({ trigger: 'period', from: '2026-11-02', days: 3 }),
        time.propose({ trigger: 'period', from: '2026-11-01', days: 14 }),
      ],
      refusals: {
        trigger: await refusalOf(() => time.propose({ trigger: 'nothing' })),
        where: await refusalOf(() => time.propose({ trigger: 'statement-of-claim', served: SERVED })),
        outside: await refusalOf(() => time.propose({ trigger: 'period', from: '2026-10-30', days: 3 })),
      },
      noRefusalQuotes: true,
    }),
  },
  {
    name: 'time.lateFee',
    run: async () => ({
      results: [
        time.lateFee({ due: { date: '2026-11-03', time: '17:00' }, filed: { date: '2026-11-10', time: '10:00' } }),
        time.lateFee({ due: { date: '2026-11-03', time: '17:00' }, filed: { date: '2026-11-03', time: '16:00' } }),
        // A due date on a non-court day, which adds time rule 4.
        time.lateFee({ due: { date: '2026-12-26', time: '16:00' }, filed: { date: '2026-12-29', time: '10:00' } }),
      ],
      refusals: { date: await refusalOf(() => time.lateFee({ due: { date: 'soon', time: '17:00' }, filed: { date: '2026-11-10', time: '10:00' } })) },
      noRefusalQuotes: true,
    }),
  },
  {
    name: 'time.extension',
    run: async () => ({
      results: [time.extension('2026-11-03', 7), time.extension('2026-11-03', 14)],
      refusals: { 'extension-days': await refusalOf(() => time.extension('2026-11-03', 0)), 'extension-max': await refusalOf(() => time.extension('2026-11-03', 15)) },
    }),
  },
  {
    name: 'time refusals of a consent extension (compute.js)',
    run: async () => ({
      results: [],
      refusals: {
        'extension-max': await refusalOf(() => compute.extension('2026-11-03', 15)),
        'extension-once': compute.secondExtension({ name: 'Test Staff B', pc: 'PC-B' }),
      },
    }),
  },
  {
    name: 'time.readDeadlines and the recording calls',
    run: async (t) => {
      const { root, matter } = await firm(t);
      const where = { root, matter };
      const now = clock();
      const soc = { trigger: 'statement-of-claim', served: SERVED, where: 'in' };
      const first = await time.recordProposal(where, soc, { ...AS_STAFF, now: now() });
      const second = await time.recordProposal(where, soc, { ...AS_STAFF, now: now() });
      const refusals = {};
      refusals['extension-max'] = await refusalOf(() => time.recordExtension(where, { proposal: first.proposal, row: 'TIME-NOI-SG' }, 15, { ...AS_STAFF, now: now() }));
      await time.recordExtension(where, { proposal: first.proposal, row: 'TIME-NOI-SG' }, 7, { ...AS_STAFF, now: now() });
      refusals['extension-once'] = await refusalOf(() => time.recordExtension(where, { proposal: first.proposal, row: 'TIME-NOI-SG' }, 7, { ...AS_STAFF, now: now() }));
      // A consent extension on a date the court directed, which the view flags.
      await time.directDeadline(where, { proposal: second.proposal, row: 'TIME-DEF-SG' }, '2026-12-01', { ...AS_LAWYER, now: now() });
      await time.recordExtension(where, { proposal: second.proposal, row: 'TIME-DEF-SG' }, 7, { ...AS_STAFF, now: now() });
      await time.confirmDeadline(where, { proposal: first.proposal, row: 'TIME-DEF-SG' }, { ...AS_LAWYER, now: now() });
      // The screen's view carries the refused extensions as well.
      await time.recordExtension(where, { proposal: first.proposal, row: 'TIME-DEF-SG' }, 7, { ...AS_STAFF, now: now() });
      // What the calls return and wrote: the proposals' results, the events as folded
      // (each extension's time rules), and the screen's view of them.
      return { results: [first.result, second.result, await store.readMatter(matter), await time.readDeadlines(matter)], refusals };
    },
  },
  {
    name: 'report.checkSubmission, a bundle check',
    run: async (t) => {
      const dir = bundleHelpers.fixture(t, 'broken-state');
      const matter = reportHelpers.newMatter(t);
      const files = ['agreed.pdf', 'disputed.pdf'].map((f) => path.join(dir, f));
      return {
        results: [await reportHelpers.check({ matter, files, check: 'bundle', filingDate: '2026-11-30' })],
        refusals: { unreadable: await refusalOf(() => reportHelpers.check({ matter, files: [path.join(dir, 'gone.pdf')], check: 'bundle' })) },
        noRefusalQuotes: true,
      };
    },
  },
  {
    name: 'report.checkSubmission, an affidavit check',
    run: async (t) => {
      const dir = exhibitHelpers.fixture(t, 'aff-state-11');
      const where = exhibitHelpers.newMatter(t);
      const set = await exhibitHelpers.build(where, exhibitHelpers.inputsOf(dir, exhibitHelpers.manifest('aff-state-11')));
      return { results: [await reportHelpers.check({ matter: where.matter, files: [set.files.pdf], check: 'affidavit', filingDate: '2026-11-30' })], refusals: {} };
    },
  },
  {
    name: 'bundle.buildBundle',
    run: async (t) => {
      // An agreed and a disputed bundle, both fixtures that CI can make: state-agreed
      // needs Poppler, which CI does not have.
      const runs = ['state-agreed-auth', 'state-disputed'].map((name) => ({ matter: bundleHelpers.newMatter(t), inputs: bundleHelpers.inputsOf(bundleHelpers.fixture(t, name), bundleHelpers.manifest(name)) }));
      const [{ matter, inputs }] = runs;
      const results = [];
      for (const run of runs) results.push(await bundleHelpers.build(run.matter, run.inputs));
      return {
        results,
        refusals: { matter: await refusalOf(() => bundleHelpers.build(path.join(matter, 'none'), inputs)) },
        noRefusalQuotes: true,
      };
    },
  },
  {
    name: 'exhibits.buildExhibitSet',
    run: async (t) => {
      const dir = exhibitHelpers.fixture(t, 'aff-state-11');
      const where = exhibitHelpers.newMatter(t);
      const numbered = exhibitHelpers.fixture(t, 'aff-body-numbered');
      const inputs = exhibitHelpers.inputsOf(dir, exhibitHelpers.manifest('aff-state-11'));
      const results = [await exhibitHelpers.build(where, inputs)];
      // Two PCs give one mark to exhibits of two other affidavits, as register.test.js
      // does, and the next build is refused with the clashes in its details.
      const { PC_A, PC_B, T0 } = exhibitHelpers;
      const events = store.eventsDir(where.matter);
      await store.writeEvent(events, { type: 'mark.assign', deponent: inputs.deponent, exhibit: 'aff-2/1', mark: 'TAK-12' }, { ...PC_A, now: T0 });
      await store.writeEvent(events, { type: 'mark.assign', deponent: inputs.deponent, exhibit: 'aff-3/1', mark: 'TAK-12' }, { ...PC_B, now: T0 + 5 });
      return {
        results,
        refusals: {
          'body-numbered': await refusalOf(() => exhibitHelpers.build(exhibitHelpers.newMatter(t), exhibitHelpers.inputsOf(numbered, exhibitHelpers.manifest('aff-body-numbered')))),
          'mark-clash': await refusalOf(() => exhibitHelpers.build(where, inputs, { affidavit: 'aff-2', name: 'Exhibits second' })),
        },
        noRefusalQuotes: true,
      };
    },
  },
];

// Each entry point's results and its refusals are walked, and the walk must meet a
// quote in the results, or, for an entry point that only refuses, in the refusals,
// so it cannot pass by walking nothing.
// An entry point that claims refusals must have the walk meet a quote in them, or
// say so with noRefusalQuotes: true. Then a quote that appears in one of them, with
// a source or not, fails here, and so does a refusal that no longer holds one.
function walkEntry(name, { results, refusals, noRefusalQuotes = false }) {
  const returned = assertSourced(`${name}, results`, results);
  const refused = assertSourced(`${name}, refusals`, refusals);
  assert.ok((results.length > 0 ? returned : refused) > 0, `${name} gave no quote to walk, so this walk proves nothing`);
  if (Object.keys(refusals).length === 0) return;
  if (noRefusalQuotes) assert.equal(refused, 0, `${name} says its refusals hold no quote, and they hold ${refused}`);
  else assert.ok(refused > 0, `${name} claims refusals but the walk met no quote in them: say noRefusalQuotes: true, or give the quote`);
}

test('walker: an entry point whose results hold a bare quote fails, and so does one whose refusal does', () => {
  const sourcedQuote = { quote: 'the words', source: 'Digest' };
  failsIn('results', { results: [{ rows: [{ quote: 'the words' }] }], refusals: {} }, '$[0].rows[0].quote');
  failsIn('refusals', { results: [sourcedQuote], refusals: { directed: new Refusal('directed', 'refused', { quote: 'the words' }) } }, '$.directed.quote');
  assert.throws(() => walkEntry('fixture', { results: [{ quote: null }], refusals: {} }), /gave no quote to walk/);
});

test('walker: an entry point that claims refusals meets a quote in them, or says they hold none', () => {
  const sourcedQuote = { quote: 'the words', source: 'Digest' };
  const refused = (details) => ({ directed: new Refusal('directed', 'refused', details) });
  walkEntry('fixture', { results: [sourcedQuote], refusals: refused({ quote: 'the words', source: 'Digest' }) });
  walkEntry('fixture', { results: [sourcedQuote], refusals: refused({ ruleId: 'ST-EXH-RUN' }), noRefusalQuotes: true });
  walkEntry('fixture', { results: [sourcedQuote], refusals: {} });
  assert.throws(() => walkEntry('fixture', { results: [sourcedQuote], refusals: refused({ ruleId: 'ST-EXH-RUN' }) }), /claims refusals but the walk met no quote in them/);
  assert.throws(() => walkEntry('fixture', { results: [sourcedQuote], refusals: refused({ quote: 'the words', source: 'Digest' }), noRefusalQuotes: true }), /says its refusals hold no quote, and they hold 1/);
});

for (const entry of ENTRY_POINTS) {
  test(`${entry.name}: the quotes in what it returns and in its refusals' details each have a source`, async (t) => {
    walkEntry(entry.name, await entry.run(t));
  });
}

test('R2: each refusal of a consent extension carries the source of TIME-EXT itself, beside its quote', async () => {
  const rule = time.RULES['TIME-EXT'];
  const refusals = {
    'extension-max': await refusalOf(() => compute.extension('2026-11-03', 15)),
    'extension-once': compute.secondExtension({ name: 'Test Staff B', pc: 'PC-B' }),
  };
  for (const [code, refusal] of Object.entries(refusals)) {
    assert.equal(refusal.code, code);
    assert.equal(refusal.ruleId, 'TIME-EXT', code);
    assert.equal(refusal.timeRule, 6, code);
    assert.equal(refusal.quote, rule.quote.join(' '), code);
    assert.deepEqual(refusal.source, rule.source, code);
    assert.notEqual(refusal.source, rule.source, `${code}: a copy, so a screen cannot change the rule table's`);
  }
});

test('the entry points walked are the ones of R3, by name', () => {
  assert.deepEqual(
    ENTRY_POINTS.map((e) => e.name),
    [
      'time.propose',
      'time.lateFee',
      'time.extension',
      'time refusals of a consent extension (compute.js)',
      'time.readDeadlines and the recording calls',
      'report.checkSubmission, a bundle check',
      'report.checkSubmission, an affidavit check',
      'bundle.buildBundle',
      'exhibits.buildExhibitSet',
    ],
  );
});
