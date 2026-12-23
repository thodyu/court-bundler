'use strict';

// The page's script (app/renderer/app.js) run in Node against the stand-in page
// of page-stand-in.js: a document that holds the ids of index.html and, of its
// words, the release marker's alone, and a preload API that answers each call
// and writes down what it was asked. It holds what only the script does after
// load, which the Windows screen run (screens-electron.test.js) is the other
// reader of:
//
// - Opening the Matter screen from the rail reads the facts again, so its count
//   of outputs is the folder's now (build issue 201's review, F1), and leaves the status
//   line as it is.
// - Only that open asks for the kept hashes of the files (ruling 18). The read at
//   start, after a choice of matter and on Refresh asks for none.
// - The status line at start says nothing of a screen that is not on show (F3),
//   and names the matter only while one is open (ruling 19).
// - A choice of matter that opens one ends the status line with "Opened the matter
//   <name>." once, so a screen reader says which matter is open (build issue 219). The read at
//   start, Refresh and a click of the rail's Matter item do not, and a refusal or a
//   closed dialog shows no such words.
// - The top bar says who the app acts as, and its list shows the one acting as
//   its choice (build issue 204, ruling 2).
//
// The stand-in does not draw, lay out or move focus as Chromium does, so what
// it cannot tell, such as contrast and what has the focus, stays with the
// Windows run.

const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, IDS } = require('./page-stand-in');

const MATTER = '/firm/Matter 1';
const ok = (value) => ({ ok: true, value });

// The calls a person's first minute makes, answered as the main process does.
// outputs: how many files the app has written to the matter's output folder.
function answers(world) {
  return {
    chooseMatter: () => ok({ matter: MATTER }),
    openMatter: () => ok({ state: { fields: {} } }),
    openUsers: () => ok({ state: { users: world.users || {} }, acting: world.acting || null }),
    readDeadlines: () => ok({ lock: world.lock || null, calendar: { from: '2026-11-01', to: '2027-12-31', added: 0, notice: 'A notice (synthetic).', issues: [] }, issues: [], proposals: [] }),
    switchUser: (page, { id }) => {
      world.acting = { id, name: world.users[id].name, role: world.users[id].role };
      return ok({ acting: world.acting });
    },
    profile: () => ok({ id: 'STATE-CIVIL-EFS', name: 'State Courts civil list', sources: [{ name: 'State Courts Practice Directions 2021', address: 'a.invalid', lastUpdated: '15 July 2026' }] }),
    panelFacts: () =>
      ok({
        where: { matter: world.matter ? MATTER : null, output: world.matter ? `${MATTER}/court-bundler-output` : null, cache: '/c', logs: '/l', electron: '/e' },
        files: Array.from({ length: world.outputs }, (_, i) => ({ file: `court-bundler-output/Bundle v${i + 1}.pdf`, size: 10, modified: '2026-10-23T01:02:03.000Z', sha256: 'a'.repeat(64) })),
        blocked: { count: 0, requests: [] },
        mainBlocked: { count: 0, calls: [] },
        versions: { app: '0.1.0', electron: '44.5.1' },
        electronCheck: { file: '/e/electron.exe', pinned: 'b'.repeat(64), actual: 'b'.repeat(64), result: "matches the pinned hash of Electron's electron.exe" },
      }),
    // A change of matter empties the bundle form, and the order is asked for again.
    proposeOrder: () => ok({ order: [] }),
  };
}

test('the stand-in page holds the ids of index.html, and a script that asks for another id fails', () => {
  const page = boot(answers({ matter: false, outputs: 0 }));
  assert.ok(IDS.size > 50 && IDS.has('show-matter') && IDS.has('status'));
  assert.throws(() => page.document.getElementById('no-such-id'), /index\.html does not hold/);
});

test('opening the Matter screen from the rail reads the facts again, shows the folder as it is now, and leaves the status line as it is', async () => {
  const world = { matter: false, outputs: 0 };
  const page = boot(answers(world));
  await page.settle();
  assert.equal(page.count('panelFacts'), 1, 'one read at start');
  world.matter = true;
  world.outputs = 1;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.facts('matter-where')['Outputs written'], '1 file');
  // A build writes a second output, and its status line says so.
  await page.press('show-bundle');
  world.outputs = 2;
  page.element('status').textContent = 'Built Bundle v2.pdf.';
  assert.deepEqual(page.shown(), ['bundle']);
  const before = page.count('panelFacts');
  await page.press('show-matter');
  await page.settle();
  assert.deepEqual(page.shown(), ['matter']);
  assert.equal(page.count('panelFacts'), before + 1, 'the rail read the facts again');
  assert.equal(page.facts('matter-where')['Outputs written'], '2 files');
  assert.equal(page.element('status').text, 'Built Bundle v2.pdf.');
});

// Ruling 18: only the rail's open may be given the kept hashes. The read at
// start, the read after a choice of matter and the data panel's Refresh give
// the main process no argument, so each hashes every file in full again.
test("only the Matter screen's open from the rail asks for the kept hashes, and the read at start, a choice of matter and Refresh do not", async () => {
  const world = { matter: false, outputs: 0 };
  const page = boot(answers(world));
  await page.settle();
  world.matter = true;
  world.outputs = 1;
  await page.press('choose-matter');
  await page.settle();
  await page.press('show-panel');
  await page.press('refresh');
  await page.settle();
  assert.deepEqual(page.given('panelFacts'), [[], [], []], 'start, a choice of matter, Refresh');
  await page.press('show-matter');
  await page.settle();
  // The page's objects come from its own context, so they are compared as JSON.
  assert.equal(JSON.stringify(page.given('panelFacts').at(-1)), '[{"reuseHashes":true}]', 'the rail');
  assert.equal(page.given('panelFacts').length, 4);
});

test('a refusal of the facts when the Matter screen opens reaches the status line, and the screen is still shown', async () => {
  const world = { matter: true, outputs: 1 };
  const give = answers(world);
  let refuse = false;
  const page = boot({ ...give, panelFacts: (p) => (refuse ? { ok: false, error: { name: 'Refusal', code: 'x', message: 'The facts could not be read.', ruleId: null } } : give.panelFacts(p)) });
  await page.settle();
  await page.press('show-bundle');
  refuse = true;
  await page.press('show-matter');
  await page.settle();
  assert.deepEqual(page.shown(), ['matter']);
  assert.equal(page.element('status').text, 'The facts could not be read.');
});

// The status line is the first thing a screen reader may read, so what it says at
// start is true of the screen on show, and on a Refresh of the data panel too.
test('the status line at start, while the Matter screen is on show, names no other screen, and ends empty', async () => {
  const page = boot(answers({ matter: false, outputs: 0 }));
  await page.settle();
  assert.ok(page.said.length >= 2, 'it says something while it reads, then clears');
  for (const said of page.said) {
    assert.deepEqual(said.shown, ['matter'], 'the Matter screen is on show throughout');
    assert.doesNotMatch(said.text, /data panel|bundle|check|exhibit|deadline|licence/i, said.text);
  }
  assert.equal(page.said[0].text, 'Reading this PC.');
  assert.equal(page.said.at(-1).text, '');
});

// With no matter open the app reads only this PC, so the words at start name no
// matter (ruling 19). With a matter open it reads both, and they say so.
test('the status line names the matter only while a matter is open', async () => {
  const world = { matter: false, outputs: 0 };
  const page = boot(answers(world));
  await page.settle();
  assert.deepEqual(page.said.map((s) => s.text), ['Reading this PC.', '']);
  world.matter = true;
  world.outputs = 1;
  page.said.length = 0;
  await page.press('choose-matter');
  await page.settle();
  assert.deepEqual(page.said.map((s) => s.text).filter((text) => text.startsWith('Reading')), ['Reading this PC and the matter.']);
  assert.equal(page.said.at(-1).text, 'Opened the matter Matter 1.', 'a choice of matter ends with the words of the open (build issue 219)');
  await page.press('show-panel');
  page.said.length = 0;
  await page.press('refresh');
  await page.settle();
  assert.deepEqual(page.said.map((s) => s.text), ['Reading this PC and the matter.', '']);
});

// Announcing the opened matter (build issue 219, rulings 2 and 3). The status line is a live
// region, so the words after a choice of matter are what a screen reader says when
// the screen changes. They come once per open, after the read that shows the
// matter succeeds, and on no other path.
const OPENED = (name) => `Opened the matter ${name}.`;
const REFUSED = { ok: false, error: { name: 'Refusal', code: 'x', message: 'The facts could not be read.', ruleId: null } };
// What the status line said, in order, of the words that begin with "Opened".
const openedSaid = (page) => page.said.map((s) => s.text).filter((text) => text.startsWith('Opened'));

test('a choice of matter whose read succeeds ends the status line with the words that name the matter as the Matter screen shows it and says them once', async () => {
  const world = { matter: false, outputs: 0 };
  const page = boot(answers(world));
  await page.settle();
  world.matter = true;
  page.said.length = 0;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('matter-folder-name').text, 'Matter 1');
  assert.equal(page.element('status').text, OPENED(page.element('matter-folder-name').text));
  assert.equal(page.said.at(-1).text, 'Opened the matter Matter 1.');
  assert.deepEqual(openedSaid(page), ['Opened the matter Matter 1.'], 'once');
  assert.deepEqual(page.said.at(-1).shown, ['matter']);
});

test("the words name the folder and not the folder's whole path for a Windows path with a closing slash too", async () => {
  const world = { matter: true, outputs: 0 };
  const page = boot({ ...answers(world), chooseMatter: () => ok({ matter: 'C:\\Firms\\Tan & Co\\Case 12\\' }) });
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('matter-folder-name').text, 'Case 12');
  assert.equal(page.element('status').text, OPENED('Case 12'));
});

test('the status line ends empty after the read at start and after Refresh and the words are never said on either', async () => {
  const world = { matter: false, outputs: 0 };
  const page = boot(answers(world));
  await page.settle();
  assert.equal(page.element('status').text, '');
  assert.deepEqual(openedSaid(page), []);
  // Refresh with no matter open, then with one open (the words said by the choice are cleared first).
  await page.press('show-panel');
  await page.press('refresh');
  await page.settle();
  assert.equal(page.element('status').text, '');
  world.matter = true;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, OPENED('Matter 1'));
  page.said.length = 0;
  await page.press('show-panel');
  await page.press('refresh');
  await page.settle();
  assert.equal(page.element('status').text, '');
  assert.deepEqual(page.said.map((s) => s.text), ['Reading this PC and the matter.', ''], 'Refresh says its own words and ends empty');
});

test("a click of the rail's Matter item leaves the status line as it was with the words of the open or without them", async () => {
  const world = { matter: false, outputs: 0 };
  const page = boot(answers(world));
  await page.settle();
  world.matter = true;
  await page.press('choose-matter');
  await page.settle();
  page.said.length = 0;
  await page.press('show-bundle');
  await page.press('show-matter');
  await page.settle();
  assert.equal(page.element('status').text, OPENED('Matter 1'), 'the words stay as they were');
  assert.deepEqual(page.said, [], 'and the rail says nothing of its own');
  // Another line in the status line stays too.
  page.element('status').textContent = 'Built Bundle v2.pdf.';
  page.said.length = 0;
  await page.press('show-panel');
  await page.press('show-matter');
  await page.settle();
  assert.equal(page.element('status').text, 'Built Bundle v2.pdf.');
  assert.deepEqual(openedSaid(page), []);
});

test('a refused choice of matter shows its refusal and no announcement of an opened matter', async () => {
  const refusal = { ok: false, error: { name: 'Refusal', code: 'x', message: 'The folder could not be chosen.', ruleId: null } };
  const page = boot({ ...answers({ matter: true, outputs: 0 }), chooseMatter: () => refusal });
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, 'The folder could not be chosen.');
  assert.deepEqual(openedSaid(page), []);
});

test('a refused read of this PC and the matter after a choice shows its refusal and no announcement of an opened matter', async () => {
  const give = answers({ matter: true, outputs: 0 });
  let refuse = false;
  const page = boot({ ...give, panelFacts: (p) => (refuse ? REFUSED : give.panelFacts(p)) });
  await page.settle();
  refuse = true;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, 'The facts could not be read.');
  assert.deepEqual(openedSaid(page), []);
});

// The matter's fields, the firm's users and the matter's deadlines with its lock are read after the choice too. A matter
// whose own read was refused is not one the app has opened, so the words that say it is open are not said over the
// refusal, and the refusal is what the status line ends on once the reads end, where a screen reader says it (ruling 8
// and ruling 11, F1 of build issue 219). The Refresh that closes a choice used to write an empty line over it.
const no = (message) => ({ ok: false, error: { name: 'Refusal', code: 'x', message, ruleId: null } });
// A page whose one call, `call`, is refused with `message` once `read.refuse` is true.
const refusedAt = (call, message, read) => {
  const give = answers({ matter: true, outputs: 0 });
  return boot({ ...give, [call]: (p) => (read.refuse ? no(message) : give[call](p)) });
};

test("a refused read of the matter's fields after a choice stays on the status line once the reads end and announces no opened matter", async () => {
  const read = { refuse: false };
  const page = refusedAt('openMatter', 'The matter could not be read.', read);
  await page.settle();
  read.refuse = true;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, 'The matter could not be read.');
  assert.equal(page.said.at(-1).text, 'The matter could not be read.', 'the last thing said');
  assert.deepEqual(openedSaid(page), []);
});

test("a refused read of the matter's users after a choice stays on the status line once the reads end and announces no opened matter", async () => {
  const read = { refuse: false };
  const page = refusedAt('openUsers', 'The users could not be read.', read);
  await page.settle();
  read.refuse = true;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, 'The users could not be read.');
  assert.equal(page.said.at(-1).text, 'The users could not be read.', 'the last thing said');
  assert.deepEqual(openedSaid(page), []);
});

test("a refused read of the matter's deadlines and lock after a choice stays on the status line once the reads end and announces no opened matter", async () => {
  const read = { refuse: false };
  const page = refusedAt('readDeadlines', 'The deadlines could not be read.', read);
  await page.settle();
  read.refuse = true;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, 'The deadlines could not be read.');
  assert.equal(page.said.at(-1).text, 'The deadlines could not be read.', 'the last thing said');
  assert.deepEqual(openedSaid(page), []);
});

// The last refusal is the one that stays, and a Refresh after it says its own words and ends empty as before.
test('with the fields and the deadlines both refused the status line ends on the later refusal and a Refresh after it ends empty', async () => {
  const give = answers({ matter: true, outputs: 0 });
  const page = boot({ ...give, openMatter: () => no('The matter could not be read.'), readDeadlines: () => no('The deadlines could not be read.') });
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, 'The deadlines could not be read.');
  await page.press('show-panel');
  await page.press('refresh');
  await page.settle();
  assert.equal(page.element('status').text, '');
});

// The words come after the lock's banner is drawn. The Deadlines screen reads the deadlines and the lock and draws the
// top bar's notice, and a read that is slow is waited for in readDemo. The harnesses that wait for the words
// (smoke.js, screens-main.js) rely on that order, and so does a person who hears the banner before them.
test("the words are said after the lock's banner is drawn even when the read of the deadlines and lock is slow", async () => {
  const give = answers({ matter: true, outputs: 0, lock: { lifted: false, banner: 'A banner (synthetic).', note: null, record: null } });
  const slow = async (p) => {
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve));
    return give.readDeadlines(p);
  };
  const page = boot({ ...give, readDeadlines: slow });
  await page.settle();
  // What the notice read at each saying of the words.
  const bannerAt = [];
  const status = page.element('status');
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(status), 'textContent').set;
  Object.defineProperty(status, 'textContent', {
    get: () => status.text,
    set(value) {
      if (String(value).startsWith('Opened')) bannerAt.push(page.element('demo-banner').text);
      set.call(status, value);
    },
  });
  await page.press('choose-matter');
  await page.settle();
  assert.deepEqual(bannerAt, ['A banner (synthetic).'], 'said once, with the banner drawn');
  assert.equal(page.element('status').text, 'Opened the matter Matter 1.');
});

test('a choice of matter that closes the dialog with no folder opens nothing and announces nothing', async () => {
  const page = boot({ ...answers({ matter: false, outputs: 0 }), chooseMatter: () => ok({ matter: null }) });
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, '');
  assert.deepEqual(openedSaid(page), []);
});

// A matter is open already, and the dialog is closed with no folder: the reads run again for the matter that is open, and
// nothing new has opened, so the words are not said a second time.
test('a choice of matter that closes the dialog while a matter is open announces nothing and ends the status line empty', async () => {
  const world = { matter: true, outputs: 0 };
  let closed = false;
  const give = answers(world);
  const page = boot({ ...give, chooseMatter: (p) => (closed ? ok({ matter: null }) : give.chooseMatter(p)) });
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, OPENED('Matter 1'));
  closed = true;
  page.said.length = 0;
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('status').text, '');
  assert.deepEqual(openedSaid(page), []);
});

// Build issue 204, ruling 2, edge case 3. The list of users used to show its first user as
// its choice while the Windows user was acting.
const USERS = { 'demo-staff': { account: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' }, 'demo-lawyer': { account: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' } };
const LOCK = { lifted: false, banner: 'A banner (synthetic).', note: null, record: null };
// The list of users as the page shows it: each option's text, and which one is chosen.
const userList = (page) => page.element('acting-user').options.map((o) => [o.text, o.selected, o.disabled]);

test('with no matter open the top bar names no acting user, its list shows the Windows user, and the list and "Switch user" are off', async () => {
  const page = boot(answers({ matter: false, outputs: 0 }));
  await page.settle();
  assert.deepEqual([page.element('acting').text, page.element('acting').hidden], ['', true]);
  assert.deepEqual(userList(page), [['The Windows user', true, true]]);
  assert.deepEqual([page.element('acting-user').disabled, page.element('switch-user').disabled], [true, true]);
});

test('while the Windows user acts on a matter with users, the list shows the Windows user as its choice and no user of the firm, and "Switch user" is off until a user is chosen', async () => {
  const world = { matter: true, outputs: 0, users: USERS, acting: null, lock: LOCK };
  const page = boot(answers(world));
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  assert.equal(page.element('acting').text, 'Acting as the Windows user.');
  assert.deepEqual(userList(page), [
    ['The Windows user', true, true],
    ['Synthetic Lawyer One (lawyer)', false, false],
    ['Synthetic Staff One (staff)', false, false],
  ]);
  assert.equal(page.element('acting-user').value, '');
  assert.deepEqual([page.element('acting-user').disabled, page.element('switch-user').disabled], [false, true]);
  // A press of "Switch user" while it is off would ask to switch to no user.
  assert.equal(page.count('switchUser'), 0);
  // A user is chosen in the list: the switch comes on, and its press switches to that user.
  page.element('acting-user').value = 'demo-lawyer';
  for (const l of page.element('acting-user').listeners.change) l({ target: page.element('acting-user') });
  assert.equal(page.element('switch-user').disabled, false);
  await page.press('switch-user');
  await page.settle();
  assert.equal(JSON.stringify(page.given('switchUser')), '[[{"id":"demo-lawyer"}]]');
  assert.equal(page.element('acting').text, 'Acting as Synthetic Lawyer One (lawyer).');
  assert.deepEqual(userList(page), [
    ['Synthetic Lawyer One (lawyer)', true, false],
    ['Synthetic Staff One (staff)', false, false],
  ]);
  assert.equal(page.element('acting-user').value, 'demo-lawyer');
  assert.equal(page.element('status').text, 'Synthetic Lawyer One is now the acting user.');
});

test('while a user of the firm acts, the top bar names them with their role, on every screen, and the list shows them as its choice', async () => {
  const world = { matter: true, outputs: 0, users: USERS, acting: { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' }, lock: LOCK };
  const page = boot(answers(world));
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  for (const screen of ['matter', 'bundle', 'deadlines', 'panel']) {
    await page.press(`show-${screen}`);
    await page.settle();
    assert.deepEqual([page.element('acting').text, page.element('acting').hidden], ['Acting as Synthetic Staff One (staff).', false], screen);
    assert.deepEqual(userList(page).filter(([, selected]) => selected), [['Synthetic Staff One (staff)', true, false]], screen);
    assert.equal(page.element('switch-user').disabled, false, screen);
  }
});

test('with the lock lifted, or with no user in the matter, the top bar says the Windows user acts, and the list and "Switch user" are off', async () => {
  for (const world of [
    { matter: true, outputs: 0, users: USERS, acting: null, lock: { lifted: true, banner: null, note: null } },
    { matter: true, outputs: 0, users: {}, acting: null, lock: LOCK },
  ]) {
    const page = boot(answers(world));
    await page.settle();
    await page.press('choose-matter');
    await page.settle();
    assert.equal(page.element('acting').text, 'Acting as the Windows user.');
    assert.deepEqual(userList(page)[0], ['The Windows user', true, true]);
    assert.deepEqual([page.element('acting-user').disabled, page.element('switch-user').disabled], [true, true]);
  }
});
