'use strict';

// What the Deadlines screen shows (build issue 204, spec F4 and 12.2), in plain Node: the
// views of app/renderer/deadlines.js, made from what readDeadlines gave. The
// first cases use a value written here, and the later ones the real time engine
// through the preload API's main side (app/main/api.js), on the matter
// demo-reset makes, as demo moment 4 runs. The page writes each view as text
// (deadlines.js's screen), which deadlines-page.test.js reads on a stand-in
// page and the Electron run (screens-electron.test.js) on the real one.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const views = require('../../app/renderer/views');
const deadlines = require('../../app/renderer/deadlines');
const time = require('../../engine/time');
const { createApi, CALL_NAMES } = require('../../app/main/api');
const { demoReset } = require('../../tools/lib/demo-reset');

const STAFF = { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' };
const LAWYER = { id: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' };
const LOCK = { lifted: false, banner: time.BANNER, note: null, record: null };
const MATTER = 'C:\\Demo Root\\Demo Matter';

// What readDeadlines gives for one proposal of two rows, both Proposed.
function value() {
  const row = (ruleId, document, display) => ({
    document,
    period: '14 days',
    ruleId,
    ruleCited: 'O 6 r 7',
    display,
    status: 'Proposed',
    confirm: [],
    nextWorkingDayDisplay: null,
    quote: ['A quote (synthetic).', 'Its second part (synthetic).'],
    quoteNote: null,
    source: { name: 'Digest (synthetic)', para: '1', lastUpdated: '1 January 2026' },
    confirmedBy: null,
    directed: null,
    extension: null,
    default: null,
    timeRules: [{ n: 2, title: 'Counting "within N days after"', ruleId: null, label: 'Assumed', effect: 'The trigger day is not counted.', quote: null, source: null, quoteNote: null, note: null }],
    issues: [],
    refusedExtensions: [],
  });
  const rule1 = { n: 1, title: 'After 5 pm', ruleId: 'TIME-5PM', label: 'Sourced', effect: 'Served at 17:30, after 5 pm: deemed served on Tue 3 Nov 2026, the following day.', quote: 'A rule (synthetic).', source: { name: 'Rules (synthetic)', lastUpdated: null }, quoteNote: 'A quote note.', note: 'A note.' };
  return {
    lock: LOCK,
    calendar: { from: '2026-11-01', to: '2027-12-31', added: 0, notice: 'A notice (synthetic).', issues: [] },
    issues: [],
    proposals: [
      {
        id: 'p1',
        trigger: { kind: 'statement-of-claim', label: 'Statement of claim served', where: 'in', claimWhere: 'in' },
        input: { served: { date: '2026-11-02', time: '17:30' } },
        service: { display: 'Tue 3 Nov 2026', confirm: [], timeRules: [rule1] },
        rows: [row('TIME-NOI-SG', 'Notice of intention', 'Tue 17 Nov 2026'), row('TIME-DEF-SG', 'Defence', 'Tue 24 Nov 2026')],
      },
    ],
  };
}

// Edge cases 1 and 2: the notice is the Deadlines screen's own, and says the
// acting user and role whatever else the screen shows.
test('the demo-mode notice names the deadlines in its title, gives the lock\'s banner and names the acting user and role', () => {
  assert.deepEqual(deadlines.noticeView({ matter: MATTER, lock: LOCK, acting: STAFF }), {
    title: 'Demo mode for deadlines',
    banner: time.BANNER,
    note: null,
    acting: 'Acting as Synthetic Staff One (staff).',
  });
  assert.equal(deadlines.noticeView({ matter: MATTER, lock: LOCK, acting: LAWYER }).acting, 'Acting as Synthetic Lawyer One (lawyer).');
  // The top bar says who acts in the same words (views.bannerView).
  for (const acting of [STAFF, LAWYER, null]) assert.equal(deadlines.noticeView({ matter: MATTER, lock: LOCK, acting }).acting, views.bannerView({ matter: MATTER, lock: LOCK, acting }).acting);
  assert.equal(deadlines.noticeView({ matter: MATTER, lock: LOCK, acting: null }).acting, 'Acting as the Windows user: choose a user to propose or confirm a date.');
});

test('the notice is never empty: before the lock is read it says the plain notice\'s own sentence on the proposer, with a lock\'s note it shows the note, and with the lock lifted it says so', () => {
  const plain = 'The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.';
  assert.deepEqual(deadlines.noticeView({ matter: null, lock: null, acting: null }), { title: 'Demo mode for deadlines', banner: plain, note: null, acting: 'Open a matter folder to choose who the app acts as.' });
  // A lock is a matter's: with no matter open, one held from before is not shown.
  assert.deepEqual(deadlines.noticeView({ matter: null, lock: { ...LOCK, note: 'A note of the matter before.' }, acting: STAFF }), { title: 'Demo mode for deadlines', banner: plain, note: null, acting: 'Open a matter folder to choose who the app acts as.' });
  // A matter whose lock is not read yet, or could not be read.
  assert.equal(deadlines.noticeView({ matter: MATTER, lock: null, acting: STAFF }).banner, plain);
  // The sentence is the plain notice's last, word for word (build issue 193).
  assert.ok(require('../../tools/lib/smoke').PLAIN_NOTICE.endsWith(` ${plain}`));
  const note = 'The lock was lifted for an earlier rule table, so it is on again until a lawyer confirms this one.';
  assert.deepEqual(deadlines.noticeView({ matter: MATTER, lock: { ...LOCK, note }, acting: STAFF }), { title: 'Demo mode for deadlines', banner: time.BANNER, note, acting: 'Acting as Synthetic Staff One (staff).' });
  assert.deepEqual(deadlines.noticeView({ matter: MATTER, lock: { lifted: true, banner: null, note: null }, acting: null }), {
    title: 'Demo mode for deadlines',
    banner: 'Off: the live-use lock is lifted.',
    note: null,
    acting: 'The live-use lock is lifted, so the app acts as the Windows user.',
  });
});

// Edge case 9: the list.
test('each proposal the matter holds is one item of the list, with what was entered and each of its dates, and the item of the proposal on show is the current one', () => {
  const v = value();
  v.proposals.push({ ...value().proposals[0], id: 'p2', input: { hearing: '2026-12-28' }, trigger: { kind: 'special-date-hearing', label: 'State Courts contested special date hearing' }, service: null, rows: [value().proposals[0].rows[0]] });
  const shown = deadlines.screenView(v, { acting: STAFF, selected: 'p1' });
  assert.equal(shown.state, 'list');
  assert.equal(shown.count, '2');
  assert.deepEqual(shown.items, [
    {
      id: 'p1',
      at: 'deadlines-item-1',
      name: 'Proposal 1',
      title: 'Statement of claim served',
      entered: 'Entered 2026-11-02 17:30',
      dates: [
        { document: 'Notice of intention', date: 'Tue 17 Nov 2026', ruleId: 'TIME-NOI-SG', status: 'Proposed', flag: '', next: '' },
        { document: 'Defence', date: 'Tue 24 Nov 2026', ruleId: 'TIME-DEF-SG', status: 'Proposed', flag: '', next: '' },
      ],
      current: true,
    },
    {
      id: 'p2',
      at: 'deadlines-item-2',
      name: 'Proposal 2',
      title: 'State Courts contested special date hearing',
      entered: 'Entered Hearing 2026-12-28',
      dates: [{ document: 'Notice of intention', date: 'Tue 17 Nov 2026', ruleId: 'TIME-NOI-SG', status: 'Proposed', flag: '', next: '' }],
      current: false,
    },
  ]);
  assert.equal(shown.detail.id, 'p1');
  // With none chosen, or one the matter no longer holds, the newest is on show.
  for (const selected of [null, undefined, 'gone']) {
    const latest = deadlines.screenView(v, { acting: STAFF, selected });
    assert.deepEqual(latest.items.map((i) => i.current), [false, true]);
    assert.equal(latest.detail.id, 'p2');
  }
  // A period entered by hand says its start and its days.
  v.proposals[1].input = { from: '2026-12-10', days: 3 };
  assert.equal(deadlines.screenView(v, { acting: STAFF }).items[1].entered, 'Entered From 2026-12-10, 3 days');
});

// Edge case 9: the detail.
test("the detail of the proposal on show holds its caption, its service, and for each date its rule ID, period, the rule's words with their source, and each time rule with its own", () => {
  const { detail } = deadlines.screenView(value(), { acting: LAWYER });
  assert.equal(detail.caption, 'Proposal 1: Statement of claim served, in Singapore, originating claim served in Singapore');
  assert.deepEqual(detail.service, [
    ['Entered', '2026-11-02 17:30'],
    ['Deemed served', 'Tue 3 Nov 2026'],
    ['After 5 pm', 'Served at 17:30, after 5 pm: deemed served on Tue 3 Nov 2026, the following day.'],
  ]);
  assert.equal(detail.dates.length, 2);
  const [notice] = detail.dates;
  assert.deepEqual(
    { ...notice, action: null },
    {
      id: 'deadlines-date-1-TIME-NOI-SG',
      document: 'Notice of intention',
      date: 'Tue 17 Nov 2026',
      status: 'Proposed',
      flag: '',
      next: '',
      facts: [
        ['Period', '14 days'],
        ['Rule ID', 'TIME-NOI-SG'],
        ['Rule cited', 'O 6 r 7'],
      ],
      action: null,
      actionNote: null,
      words: { source: 'Digest (synthetic), para 1, last updated 1 January 2026', quote: 'A quote (synthetic).\nIts second part (synthetic).', note: '' },
      rules: [{ n: '2', title: 'Counting "within N days after"', ruleId: '', label: 'Assumed', effect: 'The trigger day is not counted.', quote: '', source: '', note: '' }],
      extensionRules: null,
      notes: [],
    },
  );
  assert.deepEqual(detail.dates.map((d) => d.id), ['deadlines-date-1-TIME-NOI-SG', 'deadlines-date-1-TIME-DEF-SG']);
});

test('a time rule with a quote shows it with its source and its notes, and a flag on the service shows as the check report prints it', () => {
  const v = value();
  const [p] = v.proposals;
  p.rows[0].timeRules = [p.service.timeRules[0]];
  p.service.confirm = [{ ruleId: 'TIME-5PM', reason: 'Service at 17:00 stays on that day.' }];
  const { detail } = deadlines.screenView(v, { acting: LAWYER });
  assert.deepEqual(detail.service.at(-1), ['Flag', 'confirm: TIME-5PM: Service at 17:00 stays on that day.']);
  assert.deepEqual(detail.dates[0].rules, [
    { n: '1', title: 'After 5 pm', ruleId: 'TIME-5PM', label: 'Sourced', effect: 'Served at 17:30, after 5 pm: deemed served on Tue 3 Nov 2026, the following day.', quote: 'A rule (synthetic).', source: 'Rules (synthetic)', note: 'A note. A quote note.' },
  ]);
});

// Edge case 5, in the view's own terms. The engine's own case is below.
test('a date on a non-court day is shown as it is, flagged confirm, with the next working day beside it, in the list and in the detail', () => {
  const v = value();
  const reason = 'Fri 25 Dec 2026 is a non-court day (Christmas Day). The date is not moved. The next working day is Mon 28 Dec 2026.';
  Object.assign(v.proposals[0].rows[0], { display: 'Fri 25 Dec 2026', confirm: [{ ruleId: 'TIME-NONCOURT', reason }, { ruleId: 'TIME-OTHER', reason: 'A second reason.' }], nextWorkingDayDisplay: 'Mon 28 Dec 2026' });
  const shown = deadlines.screenView(v, { acting: STAFF });
  assert.deepEqual(shown.items[0].dates[0], { document: 'Notice of intention', date: 'Fri 25 Dec 2026', ruleId: 'TIME-NOI-SG', status: 'Proposed', flag: 'confirm', next: 'Next working day Mon 28 Dec 2026' });
  const [notice, defence] = shown.detail.dates;
  assert.deepEqual([notice.date, notice.flag, notice.next], ['Fri 25 Dec 2026', 'confirm', 'Next working day Mon 28 Dec 2026']);
  assert.deepEqual(notice.facts.slice(3), [
    ['Flag', `confirm: TIME-NONCOURT: ${reason}\nconfirm: TIME-OTHER: A second reason.`],
    ['Next working day', 'Mon 28 Dec 2026'],
  ]);
  // A date with no flag has no flag word, no next working day and no row for either.
  assert.deepEqual([defence.flag, defence.next, defence.facts.map(([term]) => term)], ['', '', ['Period', 'Rule ID', 'Rule cited']]);
});

// Edge cases 6 and 7.
test('while a staff user acts, a proposed date\'s Action says "Only a lawyer can confirm" and has no action, so no call is made', () => {
  const { detail } = deadlines.screenView(value(), { acting: STAFF });
  assert.deepEqual(detail.dates.map((d) => [d.actionNote, d.action]), [['Only a lawyer can confirm', null], ['Only a lawyer can confirm', null]]);
});

test('while a lawyer acts, or the Windows user, a proposed date\'s Action is a Confirm button that names the date it confirms', () => {
  for (const acting of [LAWYER, null]) {
    const { detail } = deadlines.screenView(value(), { acting });
    assert.deepEqual(detail.dates.map((d) => d.actionNote), [null, null]);
    assert.deepEqual(detail.dates.map((d) => d.action), [
      { id: 'confirm-1-TIME-NOI-SG', label: 'Confirm', call: 'confirmDeadline', arg: { proposal: 'p1', row: 'TIME-NOI-SG' }, done: 'Notice of intention: Tue 17 Nov 2026 is confirmed.', focus: 'deadlines-date-1-TIME-NOI-SG' },
      { id: 'confirm-1-TIME-DEF-SG', label: 'Confirm', call: 'confirmDeadline', arg: { proposal: 'p1', row: 'TIME-DEF-SG' }, done: 'Defence: Tue 24 Nov 2026 is confirmed.', focus: 'deadlines-date-1-TIME-DEF-SG' },
    ]);
  }
});

// The engine refuses a confirmation of a date that is confirmed or that the
// court directed (engine/time/deadlines.js), so the screen offers neither.
test('a date that is confirmed, or that the court directed, has no Action, whoever acts, and shows its approval record or the direction', () => {
  for (const acting of [STAFF, LAWYER, null]) {
    const v = value();
    const [confirmed, directed] = v.proposals[0].rows;
    Object.assign(confirmed, { status: 'Confirmed', confirmedBy: { name: 'Synthetic Lawyer One', role: 'lawyer', pc: 'PC-A', at: '2026-11-03T01:02:03.000Z', confirm: [{ ruleId: 'TIME-X', reason: 'A reason.' }] } });
    Object.assign(directed, { status: 'Directed by the court', directed: { name: 'Synthetic Lawyer One' }, default: { display: 'Tue 24 Nov 2026' }, display: 'Mon 23 Nov 2026' });
    const { detail } = deadlines.screenView(v, { acting });
    assert.deepEqual(detail.dates.map((d) => [d.status, d.action, d.actionNote]), [['Confirmed', null, null], ['Directed by the court', null, null]]);
    assert.deepEqual(detail.dates[0].facts.at(-1), ['Confirmed by', 'Synthetic Lawyer One (lawyer) on PC-A at 2026-11-03T01:02:03.000Z. Confirmed with: TIME-X: A reason.']);
    assert.deepEqual(detail.dates[1].facts.at(-1), ['Directed by the court', 'Entered by Synthetic Lawyer One. The default date: Tue 24 Nov 2026']);
  }
});

// Build issue 115, R13: a statement of claim's caption also says where the
// originating claim was served, or that it was not given.
test("a statement of claim's caption says where the originating claim was served, or that it was not given, and another trigger's does not", () => {
  const captionOf = (trigger) => {
    const v = value();
    v.proposals[0].trigger = trigger;
    return deadlines.screenView(v, { acting: LAWYER }).detail.caption;
  };
  const soc = { kind: 'statement-of-claim', label: 'Statement of claim served', where: 'out' };
  assert.equal(captionOf({ ...soc, claimWhere: 'in' }), 'Proposal 1: Statement of claim served, out of Singapore, originating claim served in Singapore');
  assert.equal(captionOf({ ...soc, claimWhere: 'out' }), 'Proposal 1: Statement of claim served, out of Singapore, originating claim served out of Singapore');
  assert.equal(captionOf({ ...soc, claimWhere: null }), 'Proposal 1: Statement of claim served, out of Singapore, where the originating claim was served is not given');
  assert.equal(captionOf(soc), 'Proposal 1: Statement of claim served, out of Singapore, where the originating claim was served is not given');
  assert.equal(captionOf({ kind: 'originating-application', label: 'Originating application and supporting affidavit served', where: 'out' }), 'Proposal 1: Originating application and supporting affidavit served, out of Singapore');
});

// Edge case 10: the empty states.
test('with no matter open, with a matter that holds no proposal, and before the deadlines are read, the screen says which, shows no item and no detail, and the calendar only once it is read', () => {
  assert.deepEqual(deadlines.screenView(null, { matter: null }), { state: 'none', count: '', items: [], detail: null, calendar: null, notes: [] });
  assert.deepEqual(deadlines.screenView(null, { matter: MATTER }), { state: 'unread', count: '', items: [], detail: null, calendar: null, notes: [] });
  const v = { ...value(), proposals: [] };
  assert.deepEqual(deadlines.screenView(v, { matter: MATTER, acting: STAFF }), {
    state: 'empty',
    count: '0',
    items: [],
    detail: null,
    calendar: ['Calendar', '2026-11-01 to 2027-12-31, 0 rows added by the firm'],
    notes: ['A notice (synthetic).'],
  });
});

test("the calendar's line counts the rows the firm added, one row or many, and the notes hold the calendar's notice, its issues and the matter's", () => {
  const v = value();
  v.calendar = { ...v.calendar, added: 1, issues: ['A calendar issue.'] };
  v.issues = ['An event names a deadline the matter does not hold.'];
  const shown = deadlines.screenView(v, { matter: MATTER, acting: STAFF });
  assert.deepEqual(shown.calendar, ['Calendar', '2026-11-01 to 2027-12-31, 1 row added by the firm']);
  assert.deepEqual(shown.notes, ['A notice (synthetic).', 'A calendar issue.', 'An event names a deadline the matter does not hold.']);
});

// Edge case 10: the failed states.
test('a proposal that cannot be made, and deadlines that cannot be read, each give the failed state its title and the refusal as the main process gave it', () => {
  const error = { name: 'Refusal', code: 'calendar', message: 'The non-court day calendar does not cover 1 Jan 2028.', ruleId: 'TIME-SHORT' };
  assert.deepEqual(deadlines.failedView('propose', error), { title: 'No dates were proposed', text: 'The non-court day calendar does not cover 1 Jan 2028. (TIME-SHORT)' });
  assert.deepEqual(deadlines.failedView('read', { ...error, ruleId: null }), { title: 'The deadlines were not read', text: 'The non-court day calendar does not cover 1 Jan 2028.' });
  assert.deepEqual(deadlines.failedView('confirm', { ...error, ruleId: null }), { title: 'The date was not confirmed', text: 'The non-court day calendar does not cover 1 Jan 2028.' });
  assert.throws(() => deadlines.failedView('other', error), /no failed state/);
  // A name every object inherits is no kind of the failed state.
  for (const kind of ['constructor', 'toString']) assert.throws(() => deadlines.failedView(kind, error), /no failed state/, kind);
});

// A field left empty is named in plain words before a call is made (the critique of build issue 204).
test("the first empty field a trigger's proposal cannot be made without is named with what to enter, in the form's order, and a full form and a choice left unsaid name none", () => {
  const filled = { servedDate: '2026-11-02', servedTime: '10:00', where: 'in', claimWhere: 'in', hearing: '2026-12-28', from: '2026-12-10', days: '3' };
  for (const [trigger] of views.TRIGGERS) assert.equal(deadlines.missingField({ ...filled, trigger }), null, trigger);
  // The form as the page starts it holds no date.
  assert.deepEqual(deadlines.missingField(views.proposalForm(null)), { field: 'servedDate', text: 'Enter the date of service.' });
  const empty = (trigger, ...keys) => deadlines.missingField({ ...filled, trigger, ...Object.fromEntries(keys.map((k) => [k, ''])) });
  assert.deepEqual(empty('originating-claim', 'servedDate', 'servedTime'), { field: 'servedDate', text: 'Enter the date of service.' });
  assert.deepEqual(empty('originating-claim', 'servedTime'), { field: 'servedTime', text: 'Enter the time of service.' });
  assert.deepEqual(empty('special-date-hearing', 'hearing'), { field: 'hearing', text: 'Enter the hearing day.' });
  assert.deepEqual(empty('period', 'from', 'days'), { field: 'from', text: 'Enter the day the period runs from.' });
  assert.deepEqual(empty('period', 'days'), { field: 'days', text: 'Enter the number of days.' });
  // Spaces alone are empty.
  assert.deepEqual(deadlines.missingField({ ...filled, trigger: 'period', days: '  ' }), { field: 'days', text: 'Enter the number of days.' });
  // A field the trigger does not take is not asked for, and where the originating claim was served may be left unsaid.
  assert.equal(empty('period', 'servedDate', 'servedTime', 'hearing'), null);
  assert.equal(empty('statement-of-claim', 'claimWhere'), null);
  // A trigger the form does not know has no field to name: the main process refuses it.
  assert.equal(deadlines.missingField({ ...filled, trigger: 'other', servedDate: '' }), null);
});

// The form shows the fields its trigger takes, and no other.
test('the form shows only the fields its trigger takes: the service and where for a served document, the hearing day, or the period', () => {
  assert.deepEqual(
    views.TRIGGERS.map(([trigger]) => [trigger, deadlines.formFields(trigger)]),
    [
      ['originating-claim', ['servedDate', 'servedTime']],
      ['statement-of-claim', ['servedDate', 'servedTime', 'where', 'claimWhere']],
      ['originating-application', ['servedDate', 'servedTime', 'where']],
      ['special-date-hearing', ['hearing']],
      ['period', ['from', 'days']],
    ],
  );
  // Each field a trigger shows is one its request sends, and each it sends is shown.
  const filled = { servedDate: '2026-11-02', servedTime: '10:00', where: 'in', claimWhere: 'in', hearing: '2026-12-28', from: '2026-12-10', days: '3' };
  const sent = { served: ['servedDate', 'servedTime'], where: ['where'], claimWhere: ['claimWhere'], hearing: ['hearing'], from: ['from'], days: ['days'] };
  for (const [trigger] of views.TRIGGERS) {
    const { input } = views.proposalRequest({ ...filled, trigger });
    assert.deepEqual(Object.keys(input).filter((k) => k !== 'trigger').flatMap((k) => sent[k]), deadlines.formFields(trigger), trigger);
  }
  // A trigger the form does not know shows no field.
  assert.deepEqual(deadlines.formFields('other'), []);
  // Nor does a name every object inherits.
  for (const trigger of ['constructor', 'toString']) assert.deepEqual(deadlines.formFields(trigger), [], trigger);
  assert.deepEqual(Object.keys(deadlines.FIELD_IDS), ['servedDate', 'servedTime', 'where', 'claimWhere', 'hearing', 'from', 'days']);
});

// ---- with the real time engine, on the demo matter ----

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-deadlines-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A demo matter made by demo-reset, and the API opened on it as the page opens it.
async function demo(t) {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Demo Root', 'Demo Matter');
  await demoReset({ folder: matter, names: ['damaged'] });
  const api = createApi({
    renderer: { render: async () => Buffer.from('') },
    cacheDir: path.join(dir, 'cache'),
    logsDir: path.join(dir, 'logs'),
    dialog: { chooseFolder: async () => matter, chooseFiles: async () => [] },
    panel: async () => ({}),
    licences: async () => ({}),
  });
  assert.equal((await api.call('chooseMatter')).ok, true);
  const state = await api.call('openMatter');
  assert.equal(state.ok, true, JSON.stringify(state));
  return { api, matter, dir, saved: views.savedInputs(state.value.state.fields, 'deadlines') };
}

async function read(api) {
  const r = await api.call('readDeadlines');
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.value;
}

const propose = async (api, saved) => {
  const r = await api.call('recordProposal', views.proposalRequest(views.proposalForm(saved.value)));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.value;
};

// Edge cases 4, 6 and 7, and 5: demo moment 4 through the real engine.
test('demo moment 4 on the screen\'s views: the service at 17:30 moves the date, staff sees "Only a lawyer can confirm", the lawyer sees Confirm and confirms, and the notice ending on Christmas Day is flagged confirm with Mon 28 Dec 2026 beside it and is not moved', async (t) => {
  const { api, saved } = await demo(t);
  assert.deepEqual(saved.map((s) => s.name), ['T4.2 statement of claim served in Singapore at 17:30', 'T4.5 statement of claim served in Singapore on Fri 11 Dec 2026']);
  assert.equal((await api.call('switchUser', { id: 'demo-staff' })).ok, true);
  const first = await propose(api, saved[0]);

  // Edge case 4. Served Mon 2 Nov 2026 at 17:30, so deemed served the next day, and both dates a day later than T4.1's.
  let shown = deadlines.screenView(await read(api), { acting: STAFF, selected: first.proposal });
  assert.equal(shown.detail.caption, 'Proposal 1: Statement of claim served, in Singapore, originating claim served in Singapore');
  assert.deepEqual(shown.detail.service, [
    ['Entered', '2026-11-02 17:30'],
    ['Deemed served', 'Tue 3 Nov 2026'],
    ['After 5 pm', 'Served at 17:30, after 5 pm: deemed served on Tue 3 Nov 2026, the following day.'],
  ]);
  assert.deepEqual(shown.detail.dates.map((d) => [d.document, d.date, d.status]), [
    ['Notice of intention to contest or not contest', 'Tue 17 Nov 2026', 'Proposed'],
    ['Defence', 'Tue 24 Nov 2026', 'Proposed'],
  ]);
  assert.deepEqual(shown.items[0].dates.map((d) => [d.ruleId, d.date]), [['TIME-NOI-SG', 'Tue 17 Nov 2026'], ['TIME-DEF-SG', 'Tue 24 Nov 2026']]);
  // Every date shows its rule ID, its period, the rule's words and their source, and each time rule its ID or label.
  const engine = (await read(api)).proposals[0];
  shown.detail.dates.forEach((d, i) => {
    const facts = Object.fromEntries(d.facts);
    assert.deepEqual([facts['Rule ID'], facts.Period, facts['Rule cited']], [engine.rows[i].ruleId, engine.rows[i].period, engine.rows[i].ruleCited]);
    assert.equal(d.words.quote, engine.rows[i].quote.join('\n'));
    assert.deepEqual(d.rules.map((r) => [r.n, r.ruleId, r.label, r.effect]), engine.rows[i].timeRules.map((x) => [String(x.n), x.ruleId || '', x.label, x.effect]));
  });
  assert.deepEqual(shown.detail.dates.map((d) => d.words.source), [
    'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026',
    'Digest 1 of the Rules of Court 2021, Judiciary, para 13, last updated 25 June 2026',
  ]);
  assert.match(shown.detail.dates[0].rules[0].effect, /^Served at 17:30, after 5 pm: deemed served on Tue 3 Nov 2026/);

  // Edge case 6. Staff: the note, no action, and the main process refuses the call all the same.
  assert.deepEqual(shown.detail.dates.map((d) => [d.actionNote, d.action]), [['Only a lawyer can confirm', null], ['Only a lawyer can confirm', null]]);
  const ref = { proposal: first.proposal, row: 'TIME-NOI-SG' };
  const refused = await api.call('confirmDeadline', ref);
  assert.deepEqual([refused.ok, refused.error.code], [false, 'role']);
  assert.deepEqual(deadlines.failedView('confirm', refused.error), { title: 'The date was not confirmed', text: 'Only a lawyer can confirm a date. Synthetic Staff One is recorded as staff. Ask a lawyer to do it.' });

  // Edge case 7. After the switch the Confirm button shows, and its call confirms the date.
  assert.equal((await api.call('switchUser', { id: 'demo-lawyer' })).ok, true);
  shown = deadlines.screenView(await read(api), { acting: LAWYER, selected: first.proposal });
  const { action } = shown.detail.dates[0];
  assert.deepEqual([action.id, action.label, action.call, action.arg], ['confirm-1-TIME-NOI-SG', 'Confirm', 'confirmDeadline', ref]);
  assert.equal((await api.call(action.call, action.arg)).ok, true);
  shown = deadlines.screenView(await read(api), { acting: LAWYER, selected: first.proposal });
  assert.deepEqual(shown.detail.dates.map((d) => [d.status, Boolean(d.action)]), [['Confirmed', false], ['Proposed', true]]);
  assert.match(Object.fromEntries(shown.detail.dates[0].facts)['Confirmed by'], /^Synthetic Lawyer One \(lawyer\) on .+ at 20\d\d-/);

  // Edge case 5. T4.5: the notice's 14 days from Fri 11 Dec 2026 end on Christmas Day.
  const second = await propose(api, saved[1]);
  shown = deadlines.screenView(await read(api), { acting: LAWYER, selected: second.proposal });
  assert.deepEqual(shown.items.map((i) => [i.name, i.current]), [['Proposal 1', false], ['Proposal 2', true]]);
  const [notice, defence] = shown.detail.dates;
  assert.deepEqual([notice.date, notice.status, notice.flag, notice.next], ['Fri 25 Dec 2026', 'Proposed', 'confirm', 'Next working day Mon 28 Dec 2026']);
  assert.equal(Object.fromEntries(notice.facts).Flag, 'confirm: TIME-NONCOURT: Fri 25 Dec 2026 is a non-court day (Christmas Day). The date is not moved. The next working day is Mon 28 Dec 2026.');
  assert.equal(Object.fromEntries(notice.facts)['Next working day'], 'Mon 28 Dec 2026');
  assert.deepEqual(shown.items[1].dates[0], { document: 'Notice of intention to contest or not contest', date: 'Fri 25 Dec 2026', ruleId: 'TIME-NOI-SG', status: 'Proposed', flag: 'confirm', next: 'Next working day Mon 28 Dec 2026' });
  assert.deepEqual([defence.date, defence.flag, defence.next], ['Fri 1 Jan 2027', 'confirm', 'Next working day Mon 4 Jan 2027']);
  assert.equal(notice.action.id, 'confirm-2-TIME-NOI-SG');
});

// Edge case 8, ruling 5.
test("a lawyer's Confirm leaves the live-use lock on: the lock reads the same before and after, the matter holds no lift, and the preload API has no call that lifts it", async (t) => {
  const { api, matter, saved } = await demo(t);
  assert.equal((await api.call('switchUser', { id: 'demo-lawyer' })).ok, true);
  const proposed = await propose(api, saved[0]);
  const before = (await read(api)).lock;
  assert.deepEqual(before, { lifted: false, banner: time.BANNER, note: null, record: null });
  for (const row of ['TIME-NOI-SG', 'TIME-DEF-SG']) assert.equal((await api.call('confirmDeadline', { proposal: proposed.proposal, row })).ok, true);
  const after = await read(api);
  assert.deepEqual(after.proposals[0].rows.map((r) => r.status), ['Confirmed', 'Confirmed']);
  assert.deepEqual(after.lock, before);
  assert.equal(deadlines.noticeView({ matter, lock: after.lock, acting: LAWYER }).banner, time.BANNER);
  // No event the matter holds is a lift, and both confirmations are there.
  const events = fs.readdirSync(path.join(matter, '.court-bundler', 'events')).map((f) => JSON.parse(fs.readFileSync(path.join(matter, '.court-bundler', 'events', f), 'utf8')).type);
  assert.equal(events.filter((type) => type === 'deadline.confirm').length, 2);
  assert.deepEqual(events.filter((type) => /lock|lift/i.test(type)), []);
  // The page reaches the engines only through these calls, and none lifts the lock.
  assert.deepEqual(CALL_NAMES.filter((name) => /lock|lift/i.test(name)), []);
  const lift = await api.call('liftLock', { read: time.LOCK_ITEMS, ruleTableMatches: true });
  assert.deepEqual([lift.ok, lift.error.code], [false, 'call']);
  assert.equal((await read(api)).lock.lifted, false);
});

// The sanity of the case above: a lift the engine takes does show as one, so
// the lock read above could have told.
test('a lift recorded through the time engine itself is seen by the same reading, and the notice then says the lock is lifted', async (t) => {
  const { api, matter, dir } = await demo(t);
  await time.liftLock({ matter, root: path.dirname(matter) }, { read: [...time.LOCK_ITEMS], ruleTableMatches: true }, { user: 'demo-lawyer' });
  const { lock } = await read(api);
  assert.equal(lock.lifted, true, dir);
  assert.equal(deadlines.noticeView({ matter, lock, acting: null }).banner, 'Off: the live-use lock is lifted.');
});

test("a consent extension and a confirmation show as the engine records them: the moved date, who entered it, the default date, the extension's time rules, and the flags the lawyer confirmed", async (t) => {
  const { api, saved } = await demo(t);
  assert.equal((await api.call('switchUser', { id: 'demo-lawyer' })).ok, true);
  const proposed = await propose(api, saved[1]);
  let engine = (await read(api)).proposals[0];
  const [notice, defence] = engine.rows;
  assert.equal((await api.call('confirmDeadline', { proposal: proposed.proposal, row: notice.ruleId })).ok, true);
  const extended = await api.call('recordExtension', { proposal: proposed.proposal, row: defence.ruleId, days: 7 });
  assert.equal(extended.ok, true, JSON.stringify(extended.error));

  const v = await read(api);
  [engine] = v.proposals;
  const [n, d] = engine.rows;
  const [shownNotice, shownDefence] = deadlines.screenView(v, { acting: LAWYER }).detail.dates;
  // The confirmed date's flags leave it, and its approval record holds the ones the lawyer confirmed.
  assert.deepEqual([shownNotice.status, shownNotice.flag, Object.fromEntries(shownNotice.facts).Flag], ['Confirmed', '', undefined]);
  assert.ok(n.confirmedBy.confirm.length);
  assert.ok(Object.fromEntries(shownNotice.facts)['Confirmed by'].endsWith(` Confirmed with: ${n.confirmedBy.confirm.map((c) => `${c.ruleId}: ${c.reason}`).join('\n')}`));
  // The extended date: the moved date, who entered the extension and the default.
  assert.equal(shownDefence.date, d.display);
  assert.notEqual(d.display, defence.display);
  assert.equal(Object.fromEntries(shownDefence.facts)['Extended by consent'], `7 days by consent, entered by Synthetic Lawyer One (lawyer) on ${d.extension.pc} at ${d.extension.at}. The default date: ${defence.display}`);
  assert.deepEqual(shownDefence.extensionRules.map((r) => [r.n, r.ruleId, r.effect]), d.extension.timeRules.map((x) => [String(x.n), x.ruleId || '', x.effect || '']));
  assert.ok(d.extension.timeRules.some((x) => x.n === 6));
  assert.equal(shownNotice.extensionRules, null);
});

test("with the originating claim's choice left unchosen, the form sends no claimWhere, the caption says it was not given, and the notice shows the flag for it", async (t) => {
  const { api, saved } = await demo(t);
  const form = { ...views.proposalForm(saved[0].value), claimWhere: '' };
  assert.equal((await api.call('recordProposal', views.proposalRequest(form))).ok, true);
  const { detail } = deadlines.screenView(await read(api), { acting: STAFF });
  assert.equal(detail.caption, 'Proposal 1: Statement of claim served, in Singapore, where the originating claim was served is not given');
  const [notice] = detail.dates;
  assert.equal(Object.fromEntries(notice.facts)['Rule ID'], 'TIME-NOI-SG');
  assert.equal(
    Object.fromEntries(notice.facts).Flag,
    'confirm: TIME-NOI-SG: where the originating claim was served was not given, so this row follows where the statement of claim was served. O 6 r 6(1) keys the notice on where the originating claim was served: "A defendant who is served an originating claim in Singapore".',
  );
});

test("the calendar's line counts the firm's rows as the time engine gives them: one row, then two", async (t) => {
  const { api, matter } = await demo(t);
  assert.equal((await api.call('switchUser', { id: 'demo-lawyer' })).ok, true);
  const calendar = async () => deadlines.screenView(await read(api), { matter, acting: LAWYER }).calendar;
  const add = async (date, n) => {
    const r = await api.call('addCalendarRow', { date, holiday: `Synthetic court closure ${n}`, source: `Test notice ${n} (synthetic)` });
    assert.equal(r.ok, true, JSON.stringify(r.error));
  };
  assert.deepEqual(await calendar(), ['Calendar', '2026-11-01 to 2027-12-31, 0 rows added by the firm']);
  await add('2026-11-10', 1);
  assert.deepEqual(await calendar(), ['Calendar', '2026-11-01 to 2027-12-31, 1 row added by the firm']);
  await add('2026-11-11', 2);
  assert.deepEqual(await calendar(), ['Calendar', '2026-11-01 to 2027-12-31, 2 rows added by the firm']);
});

// Edge case 10, with the real engine: a proposal that cannot be made.
test('a period that runs past the calendar is refused by the engine, the failed state says so in its words, and the matter holds no proposal for it', async (t) => {
  const { api } = await demo(t);
  const r = await api.call('recordProposal', views.proposalRequest({ ...views.proposalForm(null), trigger: 'period', from: '2027-12-29', days: '3' }));
  assert.equal(r.ok, false);
  const failed = deadlines.failedView('propose', r.error);
  assert.equal(failed.title, 'No dates were proposed');
  assert.match(failed.text, /^The non-court day calendar does not cover 1 Jan 2028/);
  assert.deepEqual(deadlines.screenView(await read(api), { acting: STAFF }).state, 'empty');
});
