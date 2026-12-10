'use strict';

// The Deadlines screen (build issue 204) as the page's script runs it, on the stand-in page
// of page-stand-in.js. The screen is app/renderer/deadlines.js's, which app.js
// opens. In the cases with the demo matter, each preload call is answered by
// the app's own main side (app/main/api.js) on the matter demo-reset makes, so
// the screen draws what the real time engine gives, as demo moment 4 runs.
//
// It holds what the views alone cannot show (deadlines.test.js has those): the
// notice on every state of the screen, the order of the screen's calls, where
// the focus goes, the keys of the list, and that no path of the screen lifts
// the live-use lock. What Chromium alone can tell, which is what Tab reaches,
// whether the focus shows and the contrast, stays with the Windows run
// (screens-electron.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot } = require('./page-stand-in');
const time = require('../../engine/time');
const { createApi, CALL_NAMES } = require('../../app/main/api');
const { demoReset } = require('../../tools/lib/demo-reset');

const RENDERER = path.join(__dirname, '..', '..', 'app', 'renderer');
const STAFF = 'Acting as Synthetic Staff One (staff).';
const LAWYER = 'Acting as Synthetic Lawyer One (lawyer).';
const T42 = 'input.deadlines.T4.2 statement of claim served in Singapore at 17:30';
const T45 = 'input.deadlines.T4.5 statement of claim served in Singapore on Fri 11 Dec 2026';

const FACTS = {
  where: { matter: null, output: null, cache: '/c', logs: '/l', electron: '/e' },
  files: [],
  blocked: { count: 0, requests: [] },
  mainBlocked: { count: 0, calls: [] },
  versions: { app: '0.1.0', electron: '44.5.1' },
  electronCheck: { file: '/e/electron.exe', pinned: 'b'.repeat(64), actual: 'b'.repeat(64), result: "matches the pinned hash of Electron's electron.exe" },
};
const refused = (message) => ({ ok: false, error: { name: 'Refusal', code: 'synthetic', message, ruleId: null } });

// The page on a demo matter made by demo-reset, with each call answered by the
// app's main side. over: answers that take the place of the main side's, each
// given the main side's own answer to pass on (as a function) and the call's
// arguments.
async function demo(t, over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-deadlines-page-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const matter = path.join(dir, 'Demo Root', 'Demo Matter');
  await demoReset({ folder: matter, names: ['damaged'] });
  const api = createApi({
    renderer: { render: async () => Buffer.from('') },
    cacheDir: path.join(dir, 'cache'),
    logsDir: path.join(dir, 'logs'),
    // over.folder, when it gives one, is the folder the next choice of matter opens.
    dialog: { chooseFolder: async () => (over.folder && over.folder()) || matter, chooseFiles: async () => [] },
    panel: async () => ({}),
    licences: async () => ({}),
  });
  // An object the page's script made is of the script's own context, which the
  // main side does not take for an object, so each argument crosses as JSON, as
  // it crosses from the page to the main process.
  const crossed = (args) => args.map((arg) => (arg === undefined ? arg : JSON.parse(JSON.stringify(arg))));
  const answers = Object.fromEntries(
    CALL_NAMES.map((name) => [
      name,
      (page, ...args) => {
        const pass = () => api.call(name, ...crossed(args));
        return over[name] ? over[name](pass, ...args) : pass();
      },
    ]),
  );
  const page = boot({ ...answers, panelFacts: async () => ({ ok: true, value: FACTS }), profile: async () => refused('No profile in this test.'), licences: async () => refused('No licences in this test.') });
  await page.settle();
  page.wait = async () => {
    // The main side reads and writes files, so its answers take more turns than the stand-in's own.
    for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    await page.settle();
  };
  page.open = async () => {
    await page.press('choose-matter');
    await page.wait();
    await page.press('show-deadlines');
    await page.wait();
  };
  page.propose = async (saved) => {
    page.element('deadlines-saved').value = saved;
    await page.press('deadlines-fill');
    await page.press('deadlines-propose');
    await page.wait();
  };
  page.switch = async (id) => {
    page.element('acting-user').value = id;
    await page.press('switch-user');
    await page.wait();
  };
  return { page, api, matter };
}

// What the notice shows: its title, the banner, the note when it is on show, and who acts.
const notice = (page) => ({
  title: page.element('demo-title').text,
  banner: page.element('demo-banner').text,
  note: page.element('demo-note').hidden ? null : page.element('demo-note').text,
  acting: page.element('demo-acting').text,
});
const DEMO = (acting) => ({ title: 'Demo mode for deadlines', banner: time.BANNER, note: null, acting });
// Which of the screen's states are on show, by the parts that are not hidden.
const states = (page) => ['working', 'failed', 'none', 'empty', 'proposal'].filter((part) => !page.element(`deadlines-${part}`).hidden);
// The list: each item's id, whether it is the current one, and whether Tab reaches it.
const items = (page) => page.under('deadlines-list').filter((node) => node.tag === 'button').map((b) => [b.id, b.getAttribute('aria-current'), b.tabIndex]);
// The stand-in holds each element of index.html by its id alone, so the detail
// is read as its parts, in the order index.html has them.
const DETAIL = ['working', 'failed', 'none', 'empty', 'proposal', 'notes'].map((part) => `deadlines-${part}`);
const detail = (page) => DETAIL.flatMap((id) => page.text(id));
const buttons = (page) => page.under('deadlines-proposal').filter((node) => node.tag === 'button').map((b) => [b.id, b.text]);

// Edge cases 1 and 10: the notice on the empty states.
test('with no matter open the screen says so, lists nothing, and its notice says the proposer is in demo mode and that a matter is to be opened', async () => {
  const page = boot({ panelFacts: async () => ({ ok: true, value: FACTS }) });
  await page.settle();
  await page.press('show-deadlines');
  await page.settle();
  assert.deepEqual(page.shown(), ['deadlines']);
  assert.deepEqual(notice(page), { title: 'Demo mode for deadlines', banner: 'The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.', note: null, acting: 'Open a matter folder to choose who the app acts as.' });
  assert.deepEqual(states(page), ['none']);
  assert.deepEqual(items(page), []);
  assert.equal(page.element('deadlines-foot').hidden, true);
  // With no matter open the screen reads nothing.
  assert.equal(page.count('readDeadlines'), 0);
});

test('a matter with no proposal shows the empty state, the calendar and the notice with the acting user and role', async (t) => {
  const { page } = await demo(t);
  await page.open();
  assert.deepEqual(states(page), ['empty']);
  assert.deepEqual(notice(page), DEMO(STAFF));
  assert.equal(page.element('deadlines-count').text, '0');
  assert.deepEqual(items(page), []);
  assert.deepEqual([page.element('deadlines-foot').hidden, page.element('deadlines-calendar').text], [false, 'Calendar 2026-11-01 to 2027-12-31, 0 rows added by the firm']);
  // The empty state's own words are index.html's (page.test.js). Under them the script writes the calendar's notice.
  assert.deepEqual(detail(page), ['The Rules of Court 2021 define a "non‑court day" as "a Saturday, Sunday or public holiday". This calendar holds Saturdays, Sundays and the public holidays, and a lawyer confirms the calendar before live use.']);
  assert.equal(page.element('deadlines').getAttribute('aria-busy'), 'false');
});

// Edge cases 1, 4, 5, 6, 7 and 9: demo moment 4, as docs/building.md step 4 gives it.
test('demo moment 4 on the page: the 17:30 service moves the date, staff reads "Only a lawyer can confirm" with no button, the lawyer gets Confirm, the Christmas Day notice is flagged confirm with Mon 28 Dec 2026 beside it, and the notice names the acting user and role throughout', async (t) => {
  const { page } = await demo(t);
  await page.open();
  assert.deepEqual(page.element('deadlines-saved').options.map((o) => o.value), [T42, T45]);

  // "Choose the saved input for service at 17:30, fill the form and press Propose the dates. The date moves."
  await page.propose(T42);
  assert.deepEqual(['trigger', 'served-date', 'served-time', 'where', 'claim-where'].map((id) => page.element(`deadlines-${id}`).value), ['statement-of-claim', '2026-11-02', '17:30', 'in', 'in']);
  assert.equal(page.element('status').text, 'Proposed 2 dates.');
  assert.deepEqual(states(page), ['proposal']);
  assert.deepEqual(notice(page), DEMO(STAFF));
  assert.deepEqual(items(page), [['deadlines-item-1', 'true', 0]]);
  assert.deepEqual(page.text('deadlines-item-1'), [
    'Proposal 1', 'Entered 2026-11-02 17:30', 'Statement of claim served',
    'Notice of intention to contest or not contest', 'Tue 17 Nov 2026', 'TIME-NOI-SG', 'Proposed',
    'Defence', 'Tue 24 Nov 2026', 'TIME-DEF-SG', 'Proposed', 'confirm',
  ]);
  let shown = detail(page);
  assert.deepEqual(shown.slice(0, 7), [
    'Proposal 1: Statement of claim served, in Singapore, originating claim served in Singapore',
    'Entered', '2026-11-02 17:30',
    'Deemed served', 'Tue 3 Nov 2026',
    'After 5 pm', 'Served at 17:30, after 5 pm: deemed served on Tue 3 Nov 2026, the following day.',
  ]);
  // Each date with its rule ID, period and the rule's words, as the list of facts and the quote show them.
  const noi = shown.indexOf('Notice of intention to contest or not contest');
  assert.deepEqual(shown.slice(noi, noi + 14), [
    'Notice of intention to contest or not contest',
    'Tue 17 Nov 2026', 'Proposed',
    'Period', '14 days',
    'Rule ID', 'TIME-NOI-SG',
    'Rule cited', 'O 6 r 6(1)',
    'Action', 'Only a lawyer can confirm',
    "The rule's words",
    'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026',
    'A defendant who is served an originating claim in Singapore must file and serve a notice of intention to contest or not contest within 14 days after the statement of claim is served on the defendant.',
  ]);
  assert.ok(shown.includes('Time rules') && shown.includes('TIME-5PM, Sourced.') && shown.includes('Words and source'));
  // "The app acts as Synthetic Staff One until you switch, so the Action cell reads Only a lawyer can confirm."
  assert.equal(shown.filter((line) => line === 'Only a lawyer can confirm').length, 2);
  assert.deepEqual(buttons(page), []);
  assert.equal(page.count('confirmDeadline'), 0);

  // "Under Act as, choose Synthetic Lawyer One, press Switch user, and the Confirm button appears."
  const reads = page.count('readDeadlines');
  await page.switch('demo-lawyer');
  assert.deepEqual(notice(page), DEMO(LAWYER));
  assert.deepEqual(buttons(page), [['confirm-1-TIME-NOI-SG', 'Confirm'], ['confirm-1-TIME-DEF-SG', 'Confirm']]);
  assert.ok(!detail(page).includes('Only a lawyer can confirm'));
  // The switch draws the screen again from what it holds, with no read of the deadlines.
  assert.equal(page.count('readDeadlines'), reads);

  // The lawyer confirms the notice: the status says so, the date's heading takes the focus, and its button is gone.
  // The button holds the focus when it is pressed, and the proposal is drawn again in one step: the button is not
  // taken out of the page by itself, which in Chromium would scroll the work area back.
  page.element('confirm-1-TIME-NOI-SG').focus();
  await page.press('confirm-1-TIME-NOI-SG');
  await page.wait();
  assert.equal(page.focusTakenOut, 0);
  assert.equal(page.element('status').text, 'Notice of intention to contest or not contest: Tue 17 Nov 2026 is confirmed.');
  assert.equal(page.document.activeElement.id, 'deadlines-date-1-TIME-NOI-SG');
  assert.deepEqual(buttons(page), [['confirm-1-TIME-DEF-SG', 'Confirm']]);
  assert.match(detail(page).join('\n'), /Confirmed by\nSynthetic Lawyer One \(lawyer\) on /);
  assert.deepEqual(notice(page), DEMO(LAWYER));
  // Each date's mark is the shell's, read from its status in the lower case the
  // stylesheet names (build issue 220): the confirmed date and the one still proposed.
  const marks = page.under('deadlines-list').filter((node) => node.className === 'st').map((node) => [node.text, node.dataset.status]);
  assert.deepEqual(marks, [['Confirmed', 'confirmed'], ['Proposed', 'proposed']]);

  // "Then propose the second saved service, whose notice period ends on Christmas Day."
  await page.propose(T45);
  assert.deepEqual(items(page), [['deadlines-item-1', null, -1], ['deadlines-item-2', 'true', 0]]);
  assert.deepEqual(page.text('deadlines-item-2').slice(3, 9), ['Notice of intention to contest or not contest', 'Fri 25 Dec 2026', 'TIME-NOI-SG', 'Proposed', 'confirm', 'Next working day Mon 28 Dec 2026']);
  shown = detail(page);
  assert.equal(shown[0], 'Proposal 2: Statement of claim served, in Singapore, originating claim served in Singapore');
  // "That date is flagged confirm with the next working day beside it, and is not moved."
  const christmas = shown.indexOf('Notice of intention to contest or not contest');
  assert.deepEqual(shown.slice(christmas + 1, christmas + 5), ['Fri 25 Dec 2026', 'Proposed', 'confirm', 'Next working day Mon 28 Dec 2026']);
  assert.ok(shown.includes('confirm: TIME-NONCOURT: Fri 25 Dec 2026 is a non-court day (Christmas Day). The date is not moved. The next working day is Mon 28 Dec 2026.'));
  assert.ok(!shown.includes('Mon 28 Dec 2026, moved') && !shown.slice(christmas, christmas + 2).includes('Mon 28 Dec 2026'));
  // "The demo-mode banner stays on and names the acting user and their role throughout."
  assert.deepEqual(notice(page), DEMO(LAWYER));
  assert.equal(page.element('demo').hidden, false);
});

// Edge case 8, ruling 5.
test("no path of the screen lifts the live-use lock: after a lawyer's Confirm through the page the lock is on, the screen made only its three calls, and the renderer names no call that lifts it", async (t) => {
  const { page, api, matter } = await demo(t);
  await page.open();
  await page.switch('demo-lawyer');
  await page.propose(T42);
  page.calls.length = 0;
  await page.press('confirm-1-TIME-NOI-SG');
  await page.wait();
  await page.press('confirm-1-TIME-DEF-SG');
  await page.wait();
  await page.press('deadlines-read');
  await page.wait();
  assert.deepEqual([...new Set(page.calls)].sort(), ['confirmDeadline', 'readDeadlines']);
  const read = await api.call('readDeadlines');
  assert.deepEqual(read.value.proposals[0].rows.map((r) => r.status), ['Confirmed', 'Confirmed']);
  assert.deepEqual(read.value.lock, { lifted: false, banner: time.BANNER, note: null, record: null });
  assert.equal(notice(page).banner, time.BANNER);
  // The matter holds both confirmations and no event of another kind than the demo's and the page's.
  const events = fs.readdirSync(path.join(matter, '.court-bundler', 'events')).map((f) => JSON.parse(fs.readFileSync(path.join(matter, '.court-bundler', 'events', f), 'utf8')).type);
  assert.equal(events.filter((type) => type === 'deadline.confirm').length, 2);
  assert.deepEqual(events.filter((type) => /lock|lift/i.test(type)), []);
  // Every call a renderer script names is one of the preload API's, and none lifts the lock.
  const named = fs.readdirSync(RENDERER).filter((f) => f.endsWith('.js')).flatMap((f) => [...fs.readFileSync(path.join(RENDERER, f), 'utf8').matchAll(/\bcb\.([A-Za-z]+)|\bcall: '([A-Za-z]+)'/g)].map((m) => m[1] || m[2]));
  assert.ok(named.includes('confirmDeadline') && named.includes('readDeadlines') && named.includes('recordProposal'));
  assert.deepEqual(named.filter((name) => !CALL_NAMES.includes(name)), []);
  assert.deepEqual([...named, ...CALL_NAMES].filter((name) => /lift|lock/i.test(name)), []);
  // The one call a script makes by a name it holds as data is a date's action, read above as `call: '...'`.
  assert.deepEqual(fs.readdirSync(RENDERER).filter((f) => f.endsWith('.js')).flatMap((f) => [...fs.readFileSync(path.join(RENDERER, f), 'utf8').matchAll(/\bcb\[([^\]]+)\]/g)].map((m) => m[1])), ['action.call']);
});

// Edge cases 1 and 10: the working and the failed states.
test('while a proposal is being made the screen says so, a second press makes no second proposal, and the notice still names the acting user and role', async (t) => {
  let answer;
  const { page } = await demo(t, { recordProposal: (pass) => new Promise((resolve) => (answer = () => pass().then(resolve))) });
  await page.open();
  page.element('deadlines-saved').value = T42;
  await page.press('deadlines-fill');
  const pressed = page.press('deadlines-propose');
  await page.settle();
  assert.deepEqual(states(page), ['working', 'empty']);
  assert.equal(page.element('deadlines-working').text, 'Proposing the dates.');
  assert.equal(page.element('status').text, 'Proposing the dates.');
  assert.equal(page.element('deadlines').getAttribute('aria-busy'), 'true');
  assert.deepEqual(notice(page), DEMO(STAFF));
  // The second press is not waited for: were it a second proposal, it would not end before the answer.
  const again = page.press('deadlines-propose');
  await page.settle();
  assert.equal(page.count('recordProposal'), 1);
  answer();
  await pressed;
  await again;
  await page.wait();
  assert.deepEqual(states(page), ['proposal']);
  assert.equal(page.element('deadlines').getAttribute('aria-busy'), 'false');
  assert.equal(page.element('status').text, 'Proposed 2 dates.');
  assert.deepEqual(notice(page), DEMO(STAFF));
});

test('a proposal the engine refuses shows the failed state with the refusal, above what the matter already holds, the notice still names the acting user and role, and the next proposal clears it', async (t) => {
  const { page } = await demo(t);
  await page.open();
  await page.propose(T42);
  // A period that runs past the calendar's last day.
  page.element('deadlines-trigger').value = 'period';
  page.element('deadlines-from').value = '2027-12-29';
  page.element('deadlines-days').value = '3';
  await page.press('deadlines-propose');
  await page.wait();
  assert.deepEqual(states(page), ['failed', 'proposal']);
  assert.deepEqual([page.element('deadlines-failed-title').text, page.element('deadlines-failed-text').text], ['No dates were proposed', 'The non-court day calendar does not cover 1 Jan 2028']);
  assert.equal(page.element('status').text, 'The non-court day calendar does not cover 1 Jan 2028');
  assert.deepEqual(notice(page), DEMO(STAFF));
  assert.deepEqual(items(page), [['deadlines-item-1', 'true', 0]]);
  assert.equal(JSON.stringify(page.given('recordProposal').at(-1)), '[{"input":{"trigger":"period","from":"2027-12-29","days":3}}]');
  await page.propose(T45);
  assert.deepEqual(states(page), ['proposal']);
  assert.equal(page.element('deadlines-failed-title').text, '');
});

test('a proposal with a field left empty makes no call: the failed state and the status line say what to enter in plain words, the field takes the focus and is marked, the notice still names the acting user and role, and filling the form clears the mark', async (t) => {
  const { page } = await demo(t);
  await page.open();
  // The form as the page starts it: a statement of claim with no date of service.
  await page.press('deadlines-propose');
  await page.wait();
  assert.equal(page.count('recordProposal'), 0);
  assert.deepEqual(states(page), ['failed', 'empty']);
  assert.deepEqual([page.element('deadlines-failed-title').text, page.element('deadlines-failed-text').text], ['No dates were proposed', 'Enter the date of service.']);
  assert.equal(page.element('status').text, 'Enter the date of service.');
  assert.equal(page.document.activeElement.id, 'deadlines-served-date');
  assert.equal(page.element('deadlines-served-date').getAttribute('aria-invalid'), 'true');
  assert.equal(page.element('deadlines').getAttribute('aria-busy'), 'false');
  assert.deepEqual(notice(page), DEMO(STAFF));
  // With the date given the next empty field is named, and the first is no longer marked.
  page.element('deadlines-served-date').value = '2026-11-02';
  await page.press('deadlines-propose');
  assert.equal(page.count('recordProposal'), 0);
  assert.equal(page.element('deadlines-failed-text').text, 'Enter the time of service.');
  assert.deepEqual(['deadlines-served-date', 'deadlines-served-time'].map((id) => page.element(id).getAttribute('aria-invalid')), [null, 'true']);
  assert.equal(page.document.activeElement.id, 'deadlines-served-time');
  // A saved input fills the form, which clears the mark, and its proposal clears the failed state.
  page.element('deadlines-saved').value = T42;
  await page.press('deadlines-fill');
  assert.equal(page.element('deadlines-served-time').getAttribute('aria-invalid'), null);
  await page.press('deadlines-propose');
  await page.wait();
  assert.equal(page.count('recordProposal'), 1);
  assert.deepEqual(states(page), ['proposal']);
});

test('a second matter chosen while the first shows a proposal shows nothing of the first while its own deadlines are read, and then its own empty state', async (t) => {
  let folder = null;
  let held = null;
  const { page, matter } = await demo(t, {
    folder: () => folder,
    readDeadlines: (pass) => (held ? new Promise((resolve) => held.push(() => pass().then(resolve))) : pass()),
  });
  await page.open();
  await page.propose(T42);
  assert.deepEqual(states(page), ['proposal']);
  assert.equal(items(page).length, 1);
  // A second matter of the same firm, which holds no proposal. Its reading is held.
  folder = path.join(path.dirname(matter), 'Matter 2');
  fs.mkdirSync(folder);
  held = [];
  const chosen = page.press('choose-matter');
  await page.wait();
  assert.equal(held.length, 1);
  assert.deepEqual(states(page), ['working']);
  assert.deepEqual([items(page), buttons(page), page.element('deadlines-count').text], [[], [], '']);
  held.shift()();
  held = null;
  await chosen;
  await page.wait();
  assert.deepEqual(states(page), ['empty']);
  assert.deepEqual(items(page), []);
});

test('with no matter open a proposal goes to the main process, which says that no matter folder is open, and the screen shows its words', async () => {
  const page = boot({ panelFacts: async () => ({ ok: true, value: FACTS }), recordProposal: async () => refused('No matter folder is open. Choose one with "Choose matter folder" on the Matter screen first.') });
  await page.settle();
  await page.press('show-deadlines');
  await page.press('deadlines-propose');
  await page.settle();
  assert.equal(page.count('recordProposal'), 1);
  assert.deepEqual(states(page), ['failed', 'none']);
  assert.deepEqual([page.element('deadlines-failed-title').text, page.element('deadlines-failed-text').text], ['No dates were proposed', 'No matter folder is open. Choose one with "Choose matter folder" on the Matter screen first.']);
});

test('deadlines that cannot be read show the failed state and no proposal of a reading before, and the notice still names the acting user and role', async (t) => {
  let refuse = false;
  const { page } = await demo(t, { readDeadlines: (pass) => (refuse ? refused('The matter folder could not be read.') : pass()) });
  await page.open();
  await page.propose(T42);
  refuse = true;
  await page.press('deadlines-read');
  await page.wait();
  assert.deepEqual(states(page), ['failed']);
  assert.deepEqual([page.element('deadlines-failed-title').text, page.element('deadlines-failed-text').text], ['The deadlines were not read', 'The matter folder could not be read.']);
  assert.equal(page.element('status').text, 'The matter folder could not be read.');
  assert.deepEqual(items(page), []);
  // The lock as last read stays, so the notice keeps its banner and the acting user.
  assert.deepEqual(notice(page), DEMO(STAFF));
  refuse = false;
  await page.press('deadlines-read');
  await page.wait();
  assert.deepEqual(states(page), ['proposal']);
  assert.equal(page.element('status').text, 'The deadlines are read again.');
});

test('a Confirm the main process refuses shows the failed state with its reason, and the date stays proposed', async (t) => {
  const { page } = await demo(t, { confirmDeadline: () => refused('Only a lawyer can confirm a date.') });
  await page.open();
  await page.switch('demo-lawyer');
  await page.propose(T42);
  await page.press('confirm-1-TIME-NOI-SG');
  await page.wait();
  assert.deepEqual(states(page), ['failed', 'proposal']);
  assert.deepEqual([page.element('deadlines-failed-title').text, page.element('deadlines-failed-text').text], ['The date was not confirmed', 'Only a lawyer can confirm a date.']);
  assert.equal(page.element('status').text, 'Only a lawyer can confirm a date.');
  assert.deepEqual(buttons(page), [['confirm-1-TIME-NOI-SG', 'Confirm'], ['confirm-1-TIME-DEF-SG', 'Confirm']]);
  assert.deepEqual(notice(page), DEMO(LAWYER));
});

// Edge case 2: the notice is the Deadlines screen's.
test('the notice is drawn inside the Deadlines screen, so it is on show only while that screen is, and the top bar says only who acts', async (t) => {
  const { page } = await demo(t);
  await page.open();
  const html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  const section = /<section id="deadlines"[^]*?\n  <\/section>/.exec(html)[0];
  for (const id of ['demo', 'demo-title', 'demo-banner', 'demo-note', 'demo-acting']) {
    assert.ok(section.includes(`id="${id}"`), `${id} is not in the Deadlines screen`);
    assert.equal(html.split(`id="${id}"`).length, 2, `${id} is in the page more than once`);
  }
  assert.doesNotMatch(/<header>[^]*<\/header>/.exec(html)[0], /demo/i);
  // The banner's words are in the notice and nowhere in the top bar.
  assert.equal(page.element('demo-banner').text, time.BANNER);
  assert.equal(page.element('acting').text, STAFF);
  for (const screen of ['matter', 'bundle', 'check', 'exhibits', 'panel']) {
    await page.press(`show-${screen}`);
    assert.equal(page.element('deadlines').hidden, true, screen);
  }
});

// Edge case 9: the list, and the choice of a proposal.
// Edge case 12: the keys of the list.
test('the list is one stop for Tab, at the proposal on show: the arrow keys, Home and End move the focus within it and are the list\'s own at its ends too, and a press shows the proposal that holds the focus and keeps the focus on it', async (t) => {
  const { page } = await demo(t);
  await page.open();
  await page.propose(T42);
  await page.propose(T45);
  assert.deepEqual(items(page), [['deadlines-item-1', null, -1], ['deadlines-item-2', 'true', 0]]);
  const key = (on, k) => [page.key('deadlines-list', on, k), page.document.activeElement.id];
  assert.deepEqual(key('deadlines-item-2', 'ArrowUp'), [true, 'deadlines-item-1']);
  // At an end a key of the list moves nothing and is still the list's, so the
  // work area does not scroll under it.
  assert.deepEqual(key('deadlines-item-1', 'ArrowUp'), [true, 'deadlines-item-1']);
  assert.deepEqual(key('deadlines-item-1', 'Home'), [true, 'deadlines-item-1']);
  assert.deepEqual(key('deadlines-item-1', 'ArrowDown'), [true, 'deadlines-item-2']);
  assert.deepEqual(key('deadlines-item-2', 'ArrowDown'), [true, 'deadlines-item-2']);
  assert.deepEqual(key('deadlines-item-2', 'End'), [true, 'deadlines-item-2']);
  assert.deepEqual(key('deadlines-item-2', 'Home'), [true, 'deadlines-item-1']);
  assert.deepEqual(key('deadlines-item-1', 'End'), [true, 'deadlines-item-2']);
  // A key pressed on the list while none of its items has the focus is not taken.
  assert.deepEqual(key('deadlines-read', 'ArrowDown'), [false, 'deadlines-read']);
  // Enter and Tab are the button's own and the page's.
  assert.deepEqual(key('deadlines-item-2', 'Enter'), [false, 'deadlines-item-2']);
  assert.deepEqual(key('deadlines-item-2', 'Tab'), [false, 'deadlines-item-2']);
  // Moving the focus shows no other proposal and makes no call.
  page.key('deadlines-list', 'deadlines-item-2', 'ArrowUp');
  assert.equal(detail(page)[0], 'Proposal 2: Statement of claim served, in Singapore, originating claim served in Singapore');
  const calls = page.calls.length;
  await page.press('deadlines-item-1');
  assert.equal(page.calls.length, calls);
  assert.deepEqual(items(page), [['deadlines-item-1', 'true', 0], ['deadlines-item-2', null, -1]]);
  assert.equal(page.document.activeElement.id, 'deadlines-item-1');
  assert.equal(page.document.activeElement, page.element('deadlines-item-1'));
  const shown = detail(page);
  assert.equal(shown[0], 'Proposal 1: Statement of claim served, in Singapore, originating claim served in Singapore');
  assert.ok(shown.includes('Tue 17 Nov 2026') && !shown.includes('Fri 25 Dec 2026'));
  // The proposal chosen stays the one on show when the deadlines are read again.
  await page.press('deadlines-read');
  await page.wait();
  assert.deepEqual(items(page), [['deadlines-item-1', 'true', 0], ['deadlines-item-2', null, -1]]);
});

// The list scrolls on its own, under the form (build issue 220, ruling 3 of the polish):
// a proposal on show has its item brought into the list's view, by as little as
// it takes, so the item stays beside the detail that shows it.
test('the proposal on show has its item scrolled into the list\'s view, nearest, when a proposal is made and when another is chosen, and with no proposal nothing is scrolled', async (t) => {
  const { page } = await demo(t);
  await page.open();
  assert.deepEqual(page.scrolledIntoView, [], 'no proposal, so no item');
  await page.propose(T42);
  await page.propose(T45);
  assert.deepEqual(page.scrolledIntoView.at(-1), { id: 'deadlines-item-2', options: { block: 'nearest' } });
  await page.press('deadlines-item-1');
  assert.deepEqual(page.scrolledIntoView.at(-1), { id: 'deadlines-item-1', options: { block: 'nearest' } });
  // Each one scrolled was the proposal on show when it was drawn.
  for (const s of page.scrolledIntoView) assert.match(s.id, /^deadlines-item-[12]$/);
});

test('the form shows the fields its trigger takes when the trigger changes, and labels the choice of where for the trigger', async (t) => {
  const { page } = await demo(t);
  await page.open();
  const FIELDS = ['served-date', 'served-time', 'where', 'claim-where', 'hearing', 'from', 'days'];
  const fields = (trigger) => {
    page.element('deadlines-trigger').value = trigger;
    for (const l of page.element('deadlines-trigger').listeners.change) l({ target: page.element('deadlines-trigger') });
    return FIELDS.filter((id) => !page.element(`deadlines-${id}-field`).hidden);
  };
  // At start the form is the statement of claim's.
  assert.deepEqual(FIELDS.filter((id) => !page.element(`deadlines-${id}-field`).hidden), ['served-date', 'served-time', 'where', 'claim-where']);
  assert.deepEqual(fields('special-date-hearing'), ['hearing']);
  assert.deepEqual(fields('period'), ['from', 'days']);
  assert.deepEqual(fields('originating-claim'), ['served-date', 'served-time']);
  assert.deepEqual(fields('originating-application'), ['served-date', 'served-time', 'where']);
  assert.equal(page.element('deadlines-where-label').text, 'Originating application served');
  assert.deepEqual(fields('statement-of-claim'), ['served-date', 'served-time', 'where', 'claim-where']);
  assert.equal(page.element('deadlines-where-label').text, 'Statement of claim served');
});
