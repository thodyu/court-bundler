'use strict';

// What the app's page shows (app/renderer/views.js), in plain Node: each view is
// made from what a preload call gave, and the page writes it as text. The
// Electron run (electron.test.js) checks the page shows the same.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const views = require('../../app/renderer/views');
const { heldTo, PINS } = require('../../app/main/exe-pin');
const time = require('../../engine/time');

const STAFF = { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' };
const LAWYER = { id: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' };
const LOCK = { lifted: false, banner: time.BANNER, note: null, record: null };

test('the demo-mode banner gives the lock\'s banner and names the acting user and role (ruled on build issue 22, D2)', () => {
  assert.deepEqual(views.bannerView({ matter: 'C:\\Demo Root\\Demo Matter', lock: LOCK, acting: STAFF }), {
    banner: time.BANNER,
    acting: 'Acting as Synthetic Staff One (staff).',
  });
  assert.equal(views.bannerView({ matter: 'C:\\Demo Root\\Demo Matter', lock: LOCK, acting: LAWYER }).acting, 'Acting as Synthetic Lawyer One (lawyer).');
  // With no user acting (a root without the demo's users), or no matter open, it
  // says so, and never names a user. It never reads "Acting as no one" (ruled on
  // build issue 22, G2).
  assert.equal(views.bannerView({ matter: 'C:\\Demo Root\\Demo Matter', lock: LOCK, acting: null }).acting, 'Acting as the Windows user: choose a user to propose or confirm a date.');
  assert.deepEqual(views.bannerView({ matter: null, lock: null, acting: null }), { banner: null, acting: 'Open a matter folder to choose who the app acts as.' });
  // A lifted lock has no banner and no switch.
  assert.deepEqual(views.bannerView({ matter: 'C:\\m', lock: { lifted: true, banner: null }, acting: null }), { banner: null, acting: 'The live-use lock is lifted, so the app acts as the Windows user.' });
});

test('the user list for the switch names each user with their role, and marks the one acting', () => {
  const users = { 'demo-staff': { account: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' }, 'demo-lawyer': { account: 'Demo-Lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' } };
  assert.deepEqual(views.userOptions(users, LAWYER), [
    { value: 'demo-lawyer', text: 'Synthetic Lawyer One (lawyer)', selected: true },
    { value: 'demo-staff', text: 'Synthetic Staff One (staff)', selected: false },
  ]);
  // A matter with no user: the list still says who acts.
  assert.deepEqual(views.userOptions({}, null), [{ value: '', text: 'The Windows user', selected: true, disabled: true }]);
});

// Build issue 204, ruling 2: the top bar is on every screen, so it says only who acts.
test('the top bar names the acting user and role, or the Windows user, and says nothing with no matter open', () => {
  const matter = 'C:\\Demo Root\\Demo Matter';
  assert.equal(views.actingText({ matter, lock: LOCK, acting: STAFF }), 'Acting as Synthetic Staff One (staff).');
  assert.equal(views.actingText({ matter, lock: LOCK, acting: LAWYER }), 'Acting as Synthetic Lawyer One (lawyer).');
  assert.equal(views.actingText({ matter, lock: null, acting: STAFF }), 'Acting as Synthetic Staff One (staff).');
  assert.equal(views.actingText({ matter, lock: LOCK, acting: null }), 'Acting as the Windows user.');
  // With the lock lifted the app acts as the Windows user, whoever was chosen before.
  assert.equal(views.actingText({ matter, lock: { lifted: true, banner: null }, acting: STAFF }), 'Acting as the Windows user.');
  assert.equal(views.actingText({ matter: null, lock: null, acting: null }), '');
  // It names no deadline, which the notice of the Deadlines screen does.
  for (const acting of [STAFF, LAWYER, null]) assert.doesNotMatch(views.actingText({ matter, lock: LOCK, acting }), /date|deadline|propose|confirm/i);
});

// Build issue 204, ruling 2: with no user acting, the list used to show its first user as
// the chosen one while the line beside it said the Windows user was acting.
test('with no user acting, the user list shows the Windows user as the one acting, which cannot be chosen, and no user of the firm as chosen', () => {
  const users = { 'demo-staff': { account: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' }, 'demo-lawyer': { account: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' } };
  assert.deepEqual(views.userOptions(users, null), [
    { value: '', text: 'The Windows user', selected: true, disabled: true },
    { value: 'demo-lawyer', text: 'Synthetic Lawyer One (lawyer)', selected: false },
    { value: 'demo-staff', text: 'Synthetic Staff One (staff)', selected: false },
  ]);
  // An acting user the list does not hold is not acting as any user it shows.
  assert.deepEqual(views.userOptions(users, { id: 'gone', name: 'Gone', role: 'staff' }).map((o) => [o.value, o.selected]), [['', true], ['demo-lawyer', false], ['demo-staff', false]]);
  // Exactly one option is the chosen one, whoever acts.
  for (const acting of [null, STAFF, LAWYER]) assert.equal(views.userOptions(users, acting).filter((o) => o.selected).length, 1);
  assert.deepEqual(views.userOptions(users, STAFF).map((o) => o.value), ['demo-lawyer', 'demo-staff']);
});

test("the check screen's files built in this run are the bundles only, the last build of each kind, in the order first built", () => {
  const built = [
    { kind: 'bundle', bundle: 'agreed', pdf: 'C:\m\out\Agreed Bundle v1.pdf' },
    { kind: 'bundle', bundle: 'disputed', pdf: 'C:\m\out\Disputed Bundle v1.pdf' },
    { kind: 'exhibits', pdf: 'C:\m\out\aff v1.pdf' },
    { kind: 'bundle', bundle: 'agreed', pdf: 'C:\m\out\Agreed Bundle v2.pdf' },
  ];
  assert.deepEqual(views.builtBundles(built), ['C:\m\out\Agreed Bundle v2.pdf', 'C:\m\out\Disputed Bundle v1.pdf']);
  assert.deepEqual(views.builtBundles([{ kind: 'exhibits', pdf: 'C:\m\out\aff v1.pdf' }]), []);
  assert.deepEqual(views.builtBundles([]), []);
});

test("a saved input's file joins the matter with the separator the matter's path uses: a backslash on Windows, a slash in a POSIX path", () => {
  assert.equal(views.inMatter('C:\\Demo Root\\Demo Matter', 'state-agreed/doc-01.pdf'), 'C:\\Demo Root\\Demo Matter\\state-agreed\\doc-01.pdf');
  assert.equal(views.inMatter('C:\\Demo Root\\Demo Matter\\', 'a\\b.pdf'), 'C:\\Demo Root\\Demo Matter\\a\\b.pdf');
  assert.equal(views.inMatter('C:/Demo Root/Demo Matter', 'a\\b.pdf'), 'C:/Demo Root/Demo Matter/a/b.pdf');
  assert.equal(views.inMatter('/tmp/cb/Demo Root/Demo Matter', 'state-disputed\\doc-01.pdf'), '/tmp/cb/Demo Root/Demo Matter/state-disputed/doc-01.pdf');
  assert.equal(views.inMatter('/tmp/cb/Demo Matter/', 'a/b.pdf'), '/tmp/cb/Demo Matter/a/b.pdf');
});

// The data panel's facts as panelFacts gives them (app/main/panel.js).
const FACTS = {
  where: { matter: 'C:\Demo Root\Demo Matter', output: 'C:\Demo Root\Demo Matter\court-bundler-output', cache: 'C:\L\CourtBundler\cache', logs: 'C:\L\CourtBundler\logs', electron: 'C:\L\CourtBundler\electron' },
  files: [{ file: 'court-bundler-output/Agreed Bundle v1.pdf', size: 1234, modified: '2026-10-23T01:02:03.000Z', sha256: 'a'.repeat(64) }],
  blocked: { count: 1, requests: [{ url: 'https://example.invalid/', time: '2026-10-23T01:02:04.000Z' }] },
  mainBlocked: { count: 2, calls: [{ name: 'fetch', target: 'https://example.invalid/' }, { name: 'net.connect', target: 'example.invalid:443' }] },
  versions: { app: '0.1.0', electron: '44.5.1' },
  electronCheck: { file: 'C:\\E\\electron.exe', pinned: 'b'.repeat(64), actual: 'b'.repeat(64), result: "matches the pinned hash of Electron's electron.exe" },
};

test("the data panel's view: where the data lives, the Electron check, the blocked requests and calls apart, and the count of files", () => {
  assert.deepEqual(views.panelView(FACTS), {
    where: [
      ['Matter folder', 'C:\Demo Root\Demo Matter'],
      ['Output folder', 'C:\Demo Root\Demo Matter\court-bundler-output'],
      ['Local cache', 'C:\L\CourtBundler\cache'],
      ['Diagnostic log', 'C:\L\CourtBundler\logs'],
      ["Electron's own data", 'C:\L\CourtBundler\electron'],
    ],
    electron: [
      ['App version', '0.1.0'],
      ['Electron version', '44.5.1'],
      ['electron.exe', 'C:\\E\\electron.exe'],
      ['Checksum check', "matches the pinned hash of Electron's electron.exe"],
      ['Pinned SHA-256', 'b'.repeat(64)],
      ['SHA-256 now', 'b'.repeat(64)],
    ],
    blockedCount: "1 request blocked by the session's filter.",
    blocked: ['2026-10-23T01:02:04.000Z https://example.invalid/'],
    mainBlockedCount: '2 calls stopped in the main process.',
    mainBlocked: ['fetch https://example.invalid/', 'net.connect example.invalid:443'],
    filesCount: '1',
  });
  // With no matter open, and nothing blocked: each count says none, and the
  // folders of the matter say no matter is open. A check that failed gives its
  // reason.
  const none = views.panelView({ ...FACTS, where: { ...FACTS.where, matter: null, output: null }, files: [], blocked: { count: 0, requests: [] }, mainBlocked: { count: 0, calls: [] }, electronCheck: { ...FACTS.electronCheck, actual: null, result: "does not match the pinned hash of Electron's electron.exe", reason: 'C:\\E\\electron.exe could not be read' } });
  assert.deepEqual(none.where.slice(0, 2), [['Matter folder', 'No matter open'], ['Output folder', 'No matter open']]);
  assert.equal(none.blockedCount, "0 requests blocked by the session's filter.");
  assert.equal(none.mainBlockedCount, '0 calls stopped in the main process.');
  assert.equal(none.filesCount, '0');
  // A check that does not match is marked a fail, and one that matches is not.
  assert.deepEqual(none.electron[3], ['Checksum check', "does not match the pinned hash of Electron's electron.exe: C:\\E\\electron.exe could not be read", 'fail']);
  assert.deepEqual(views.panelView(FACTS).electron[3], ['Checksum check', "matches the pinned hash of Electron's electron.exe"]);
  assert.deepEqual(none.electron[5], ['SHA-256 now', 'None']);
});

// The row for the running exe: its label is the exe's own file name, taken after the last slash or backslash of
// check.file and shown in the case the file system gives it, and its value is the whole path (build issue 237,
// rulings 1 and 5). The row is the third of the Electron list.
const exeRow = (file) => views.panelView({ ...FACTS, electronCheck: { ...FACTS.electronCheck, file } }).electron[2];

test('the data panel labels the row of the running exe with the exe\'s own file name taken after the last slash or backslash', () => {
  assert.deepEqual(exeRow('C:\\CourtBundler\\Court Bundler.exe'), ['Court Bundler.exe', 'C:\\CourtBundler\\Court Bundler.exe']);
  assert.deepEqual(exeRow('C:\\dev\\court-bundler\\node_modules\\electron\\dist\\electron.exe'), ['electron.exe', 'C:\\dev\\court-bundler\\node_modules\\electron\\dist\\electron.exe']);
  assert.deepEqual(exeRow('C:/CourtBundler/Court Bundler.exe'), ['Court Bundler.exe', 'C:/CourtBundler/Court Bundler.exe']);
  assert.deepEqual(exeRow('C:\\CourtBundler/app\\Court Bundler.exe'), ['Court Bundler.exe', 'C:\\CourtBundler/app\\Court Bundler.exe']);
  assert.deepEqual(exeRow('Court Bundler.exe'), ['Court Bundler.exe', 'Court Bundler.exe']);
});

test("the data panel shows the running exe's name in the case it was given", () => {
  assert.deepEqual(exeRow('C:\\x\\court bundler.exe'), ['court bundler.exe', 'C:\\x\\court bundler.exe']);
  assert.deepEqual(exeRow('C:\\x\\ELECTRON.EXE'), ['ELECTRON.EXE', 'C:\\x\\ELECTRON.EXE']);
});

// A check that names no file, in each form it may take (ruling 5): the label stays electron.exe and the value is None.
test('the data panel keeps the label electron.exe and the value None when the check file is null', () => {
  assert.deepEqual(exeRow(null), ['electron.exe', 'None']);
});

test('the data panel keeps the label electron.exe and the value None when the check file is undefined', () => {
  assert.deepEqual(exeRow(undefined), ['electron.exe', 'None']);
});

test('the data panel keeps the label electron.exe and the value None when the check has no file at all', () => {
  const noFile = { ...FACTS.electronCheck };
  delete noFile.file;
  assert.deepEqual(views.panelView({ ...FACTS, electronCheck: noFile }).electron[2], ['electron.exe', 'None']);
});

test('the data panel keeps the label electron.exe and the value None when the check file is empty', () => {
  assert.deepEqual(exeRow(''), ['electron.exe', 'None']);
});

test('the data panel keeps the label electron.exe when the path ends in a separator and the value is the path', () => {
  assert.deepEqual(exeRow('C:\\CourtBundler\\'), ['electron.exe', 'C:\\CourtBundler\\']);
});

test("the data panel's label for the running exe is the name app/main/exe-pin.js reads from the same path", () => {
  // The page cannot load exe-pin.js, so views.js holds its own reading of a name. The paths here are the forms a
  // running exe's path takes, and the label must be the name that picks the pinned hash the exe is held to. A path
  // that ends in a separator and a drive with no slash after it are left out, since the two readings differ there
  // and process.execPath gives neither (see the comment of exeLabel in views.js).
  for (const file of ['C:\\CourtBundler\\Court Bundler.exe', 'C:\\x\\electron.exe', 'D:/Apps/Court Bundler.exe', 'C:\\x\\COURT BUNDLER.EXE', 'C:\\Court Bundler.exe\\electron.exe', 'C:\\x\\Court Bundler.exe.bak', '/opt/electron/electron']) {
    const label = exeRow(file)[0];
    assert.equal(label, path.win32.basename(file), file);
    assert.equal(heldTo(label), heldTo(file), file);
  }
  assert.equal(heldTo(exeRow('C:\\x\\Court Bundler.exe')[0]), PINS.built);
  assert.equal(heldTo(exeRow('C:\\x\\electron.exe')[0]), PINS.electron);
});

test("the check screen's status after \"Use the bundles built in this run\" counts the files, or says to build one first", () => {
  assert.equal(views.builtText(['C:\m\a.pdf', 'C:\m\b.pdf']), 'The form holds the last build of each bundle in this run, 2 files.');
  assert.equal(views.builtText(['C:\m\a.pdf']), 'The form holds the last build of each bundle in this run, 1 file.');
  assert.equal(views.builtText([]), 'No bundle has been built in this run. Build one on the Bundle screen first.');
});

test("the deadline screen's status after a proposal counts the dates, one date or many", () => {
  assert.equal(views.proposedText(2), 'Proposed 2 dates.');
  assert.equal(views.proposedText(1), 'Proposed 1 date.');
});

test('a saved path that leaves the matter is refused with what to do instead', () => {
  assert.throws(() => views.inMatter('C:\Demo Matter', '../x.pdf'), { message: 'The saved input names "../x.pdf", which is not a path in the matter folder, so it is not used. Add the file with Add files instead.' });
});

// What the Deadlines screen shows of what readDeadlines gave is made by
// deadlines.js, and its cases are in deadlines.test.js (build issue 204).

// The bundle screen's Order list (ruled on build issue 30, R2, R3 and S1). The page names
// each document by its place in the form, from 1. The order is the one
// proposeOrder gives: each id with its section's heading as the engine names
// it, or none.
const at = (id, section = null) => ({ id, section });
const C = "Claimant's Documents";
const D = "Defendant's Documents";
const FORM = {
  bundle: 'agreed',
  cover: true,
  scope: '',
  bundleDate: '',
  details: {},
  documents: [
    { file: 'C:\\m\\a.pdf', description: 'Letter one', date: '2026-03-02', originalCopy: 'Copy', party: '', authenticityDisputedBy: '' },
    { file: 'C:\\m\\b.pdf', description: 'Email two', date: '', originalCopy: 'Copy', party: '', authenticityDisputedBy: '' },
    { file: 'C:\\m\\c.pdf', description: 'Invoice three', date: '2026-01-05', originalCopy: 'Original', party: '', authenticityDisputedBy: '' },
  ],
};

test("proposeOrder's argument from the bundle form is the bundle and each document's id, date, party and authenticity mark, an empty one left out, and nothing else", () => {
  const form = { ...FORM, bundle: 'disputed', documents: FORM.documents.map((d, i) => ({ ...d, party: ['Claimant', '', 'Defendant'][i] })) };
  assert.deepEqual(views.orderRequest(form), {
    bundle: 'disputed',
    documents: [
      { id: 1, date: '2026-03-02', party: 'Claimant' },
      { id: 2 },
      { id: 3, date: '2026-01-05', party: 'Defendant' },
    ],
  });
  const marked = { ...FORM, documents: [{ ...FORM.documents[0], authenticityDisputedBy: 'Defendant' }] };
  assert.deepEqual(views.orderRequest(marked), { bundle: 'agreed', documents: [{ id: 1, date: '2026-03-02', authenticityDisputedBy: 'Defendant' }] });
  assert.deepEqual(views.orderRequest({ ...FORM, documents: [] }), { bundle: 'agreed', documents: [] });
});

test('the Order list shows each document by its number and description in the order given, and the first row cannot move up nor the last down, each with its reason', () => {
  assert.deepEqual(views.orderView(FORM, [at(3), at(1), at(2)]), [
    {
      heading: null,
      rows: [
        { id: 3, text: 'Document 3: Invoice three', up: 'Document 3 is first, so it cannot move up.', down: null },
        { id: 1, text: 'Document 1: Letter one', up: null, down: null },
        { id: 2, text: 'Document 2: Email two', up: null, down: 'Document 2 is last, so it cannot move down.' },
      ],
    },
  ]);
  // A document with no description yet is shown by its number.
  assert.equal(views.orderView({ documents: [{ ...FORM.documents[0], description: '' }] }, [at(1)])[0].rows[0].text, 'Document 1');
  assert.deepEqual(views.orderView(FORM, []), []);
});

test("the Order list shows the rows under each section's heading as the engine names it, and a move past a heading is not offered, with its reason", () => {
  assert.deepEqual(views.orderView(FORM, [at(1, C), at(3, C), at(2, D)]), [
    {
      heading: C,
      rows: [
        { id: 1, text: 'Document 1: Letter one', up: 'Document 1 is first, so it cannot move up.', down: null },
        { id: 3, text: 'Document 3: Invoice three', up: null, down: "Document 3 is the last of Claimant's Documents, so it cannot move down." },
      ],
    },
    { heading: D, rows: [{ id: 2, text: 'Document 2: Email two', up: "Document 2 is the first of Defendant's Documents, so it cannot move up.", down: 'Document 2 is last, so it cannot move down.' }] },
  ]);
});

test('with one document the Order list offers no move, either way, and the build sends an order of one', () => {
  const one = { ...FORM, documents: [FORM.documents[0]] };
  assert.deepEqual(views.orderView(one, [at(1)]), [{ heading: null, rows: [{ id: 1, text: 'Document 1: Letter one', up: 'Document 1 is first, so it cannot move up.', down: 'Document 1 is last, so it cannot move down.' }] }]);
  assert.deepEqual(views.moveOrder([at(1)], 1, -1), { order: [at(1)], status: 'Document 1 is first, so it cannot move up.' });
  assert.deepEqual(views.moveOrder([at(1)], 1, 1), { order: [at(1)], status: 'Document 1 is last, so it cannot move down.' });
  assert.deepEqual(views.bundleRequest(one, [at(1)]).order, [1]);
});

test('a move up or down swaps the document with its neighbour under the same heading, and the status names what moved and where to', () => {
  const order = [at(3), at(1), at(2)];
  assert.deepEqual(views.moveOrder(order, 1, 1), { order: [at(3), at(2), at(1)], status: 'Document 1 is now 3 of 3.' });
  assert.deepEqual(views.moveOrder(order, 1, -1), { order: [at(1), at(3), at(2)], status: 'Document 1 is now 1 of 3.' });
  assert.deepEqual(views.moveOrder(order, 2, -1), { order: [at(3), at(2), at(1)], status: 'Document 2 is now 2 of 3.' });
  // The first row's move up and the last row's move down are refused with their
  // reason, and the order stays as it was.
  assert.deepEqual(views.moveOrder(order, 3, -1), { order, status: 'Document 3 is first, so it cannot move up.' });
  assert.deepEqual(views.moveOrder(order, 2, 1), { order, status: 'Document 2 is last, so it cannot move down.' });
  // Under headings: a move inside a section is made, and one past its heading is
  // refused with its reason.
  const sections = [at(1, C), at(3, C), at(2, D), at(4, D)];
  assert.deepEqual(views.moveOrder(sections, 3, -1), { order: [at(3, C), at(1, C), at(2, D), at(4, D)], status: 'Document 3 is now 1 of 4.' });
  assert.deepEqual(views.moveOrder(sections, 2, 1), { order: [at(1, C), at(3, C), at(4, D), at(2, D)], status: 'Document 2 is now 4 of 4.' });
  assert.deepEqual(views.moveOrder(sections, 3, 1), { order: sections, status: "Document 3 is the last of Claimant's Documents, so it cannot move down." });
  assert.deepEqual(views.moveOrder(sections, 2, -1), { order: sections, status: "Document 2 is the first of Defendant's Documents, so it cannot move up." });
});

test("the bundle's request names each document by its place, always sends the ids of the order shown, and the status says when the order was proposed again", () => {
  const request = views.bundleRequest(FORM, [at(3), at(1), at(2)]);
  assert.deepEqual(request.order, [3, 1, 2]);
  assert.deepEqual(request.documents.map((d) => d.id), [1, 2, 3]);
  assert.deepEqual(request.documents[1], { id: 2, file: 'C:\\m\\b.pdf', description: 'Email two', originalCopy: 'Copy' });
  assert.deepEqual(Object.keys(request), ['bundle', 'settings', 'details', 'documents', 'order']);
  assert.equal(views.reproposedText, 'The order was proposed again.');
});

// The bundle screen's proposals and build in sequence (review-30, F1), with
// proposeOrder and buildBundle stood in for by calls whose answers the test
// gives when it chooses.
function deferredCalls() {
  const asked = [];
  const built = [];
  const call = (into) => (a) => new Promise((resolve) => into.push({ a, resolve }));
  return { asked, built, order: views.bundleOrder({ propose: call(asked), build: call(built) }) };
}
const proposal = (...order) => ({ ok: true, value: { order } });
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a proposal's answer that comes after a newer proposal's is not taken, so the order shown is the newer one", async () => {
  const { asked, order } = deferredCalls();
  const first = order.ask(FORM);
  const second = order.ask({ ...FORM, bundle: 'disputed' });
  assert.deepEqual(asked.map((c) => c.a), [views.orderRequest(FORM), views.orderRequest({ ...FORM, bundle: 'disputed' })]);
  asked[1].resolve(proposal(at(2, C), at(1, D)));
  assert.deepEqual(await second, proposal(at(2, C), at(1, D)));
  asked[0].resolve(proposal(at(1), at(2)));
  assert.equal(await first, null);
  assert.deepEqual(order.order, [at(2, C), at(1, D)]);
});

test('a refused proposal leaves no order, and gives the refusal', async () => {
  const { asked, order } = deferredCalls();
  const first = order.ask(FORM);
  asked[0].resolve(proposal(at(1), at(2), at(3)));
  await first;
  assert.deepEqual(order.order, [at(1), at(2), at(3)]);
  const refused = { ok: false, error: { name: 'Refusal', message: 'The argument.bundle must be agreed or disputed.' } };
  const second = order.ask(FORM);
  asked[1].resolve(refused);
  assert.deepEqual(await second, refused);
  assert.deepEqual(order.order, []);
});

test('a build waits for the last proposal, one asked while it waits included, then sends the form as it is then, in the order that proposal gave', async () => {
  const { asked, built, order } = deferredCalls();
  let form = FORM;
  order.ask(form);
  const build = order.build(() => form);
  await settle();
  assert.equal(built.length, 0);
  form = { ...FORM, documents: FORM.documents.map((d, i) => (i === 1 ? { ...d, date: '2026-02-01' } : d)) };
  order.ask(form);
  asked[0].resolve(proposal(at(1), at(2), at(3)));
  await settle();
  assert.equal(built.length, 0);
  asked[1].resolve(proposal(at(3), at(2), at(1)));
  await settle();
  assert.deepEqual(built.map((c) => c.a), [views.bundleRequest(form, [at(3), at(2), at(1)])]);
  built[0].resolve({ ok: true, value: 'built' });
  assert.deepEqual(await build, { ok: true, value: 'built' });
});

test('a build with no proposal pending sends the order as moved', async () => {
  const { asked, built, order } = deferredCalls();
  order.ask(FORM);
  asked[0].resolve(proposal(at(1), at(2), at(3)));
  await settle();
  order.order = views.moveOrder(order.order, 2, 1).order;
  order.build(() => FORM);
  await settle();
  assert.deepEqual(built.map((c) => c.a.order), [[1, 3, 2]]);
});

// The rail (build issue 201, ruling 7): one list that Tab enters once. The arrow keys move
// the focus within it, and stop at its ends.
test('in a list of seven, the arrow keys move the focus one item, Home and End to its ends, and a key that moves nothing gives none', () => {
  assert.equal(views.listKey(7, 0, 'ArrowDown'), 1);
  assert.equal(views.listKey(7, 5, 'ArrowDown'), 6);
  assert.equal(views.listKey(7, 6, 'ArrowUp'), 5);
  assert.equal(views.listKey(7, 1, 'ArrowUp'), 0);
  assert.equal(views.listKey(7, 3, 'Home'), 0);
  assert.equal(views.listKey(7, 3, 'End'), 6);
  // At an end the focus stays, so the key gives no move.
  assert.equal(views.listKey(7, 6, 'ArrowDown'), null);
  assert.equal(views.listKey(7, 0, 'ArrowUp'), null);
  assert.equal(views.listKey(7, 0, 'Home'), null);
  assert.equal(views.listKey(7, 6, 'End'), null);
  // Enter opens through the item's own button, and Tab leaves the list: neither is a move.
  for (const key of ['Enter', 'Tab', ' ', 'ArrowLeft', 'ArrowRight', 'a', '', undefined]) assert.equal(views.listKey(7, 3, key), null, String(key));
  // A focus that is not on an item, and an empty list, move nothing.
  for (const at of [-1, 7, 1.5, NaN, undefined, '1']) assert.equal(views.listKey(7, at, 'ArrowDown'), null, String(at));
  // The keys such a list moves the focus on, whatever one moves now, and no other key.
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) assert.equal(views.isListKey(key), true, key);
  for (const key of ['Enter', 'Tab', ' ', 'ArrowLeft', 'ArrowRight', 'a', '', undefined]) assert.equal(views.isListKey(key), false, String(key));
  assert.equal(views.listKey(0, 0, 'End'), null);
  assert.equal(views.listKey(1, 0, 'ArrowDown'), null);
});

// The Matter screen (build issue 201): what the main process gave, as rows of text.
const PROFILE = { id: 'STATE-CIVIL-EFS', name: 'State Courts civil list, Electronic Filing Service', sources: [{ name: 'State Courts Practice Directions 2021', address: 'a.example.invalid', lastUpdated: '15 July 2026' }, { name: 'Digest 1 of the Rules of Court 2021, Judiciary', address: 'b.example.invalid', lastUpdated: '25 June 2026' }] };
const MATTER = 'C:\\Demo Root\\Demo Matter';
const MATTER_FACTS = {
  ...FACTS,
  where: { ...FACTS.where, matter: MATTER, output: `${MATTER}\\court-bundler-output` },
  files: [
    { file: '.court-bundler/events/1.json', size: 1, modified: 'm', sha256: 'a' },
    { file: 'court-bundler-output/Agreed Bundle v1.pdf', size: 1, modified: 'm', sha256: 'a' },
    { file: 'court-bundler-output/reports/Check report v1.pdf', size: 1, modified: 'm', sha256: 'a' },
  ],
  blocked: { count: 0, requests: [] },
  mainBlocked: { count: 0, calls: [] },
};

test('with no matter chosen the Matter screen says so, lists no input and no folder, and still shows the rules and this PC', () => {
  const v = views.matterView({ matter: null, fields: {}, facts: { ...MATTER_FACTS, where: { ...FACTS.where, matter: null, output: null }, files: [] }, profile: PROFILE });
  assert.deepEqual(v, {
    open: false,
    title: '',
    folder: '',
    inputs: [],
    inputsCount: '',
    where: [],
    rules: [
      ['Profile', 'State Courts civil list, Electronic Filing Service (STATE-CIVIL-EFS)'],
      ['Rules read from', 'State Courts Practice Directions 2021, last updated 15 July 2026\nDigest 1 of the Rules of Court 2021, Judiciary, last updated 25 June 2026'],
    ],
    pc: [
      ['Requests blocked', "0 requests blocked by the session's filter"],
      ['Calls stopped', '0 calls stopped in the main process'],
      ['Electron', "44.5.1, matches the pinned hash of Electron's electron.exe"],
    ],
  });
});

test('a matter with no saved inputs names its folder and its outputs, counts none written and lists no input', () => {
  const v = views.matterView({ matter: MATTER, fields: { 'case.number': { value: 'x' } }, facts: { ...MATTER_FACTS, files: [MATTER_FACTS.files[0]] }, profile: PROFILE });
  assert.deepEqual([v.open, v.title, v.folder], [true, 'Demo Matter', MATTER]);
  assert.deepEqual(v.inputs, []);
  assert.equal(v.inputsCount, '0');
  assert.deepEqual(v.where, [
    ['Matter folder', MATTER],
    ['Output folder', `${MATTER}\\court-bundler-output`],
    ['Outputs written', 'None yet'],
  ]);
});

test('a matter with several saved inputs lists each by name with the screen it fills, in the order of the rail and then by name, and counts the files in its output folder', () => {
  const fields = {
    'input.deadlines.T4.2 served at 17:30': { value: {} },
    'input.exhibits.aff-state-11': { value: {} },
    'input.check.broken-state': { value: {} },
    'input.bundle.state-disputed': { value: {} },
    'input.bundle.state-agreed': { value: {} },
    // Not a saved input of a screen: no screen offers it, so the Matter screen does not list it.
    'input.other.x': { value: {} },
    'input.bundles': { value: 1 },
    title: { value: 'x' },
  };
  const v = views.matterView({ matter: MATTER, fields, facts: MATTER_FACTS, profile: PROFILE });
  assert.deepEqual(v.inputs, [
    { name: 'state-agreed', kind: 'Bundle' },
    { name: 'state-disputed', kind: 'Bundle' },
    { name: 'broken-state', kind: 'Check report' },
    { name: 'aff-state-11', kind: 'Exhibit set' },
    { name: 'T4.2 served at 17:30', kind: 'Deadlines' },
  ]);
  assert.equal(v.inputsCount, '5');
  assert.deepEqual(v.where[2], ['Outputs written', '2 files']);
  assert.deepEqual(views.matterView({ matter: MATTER, fields, facts: { ...MATTER_FACTS, files: MATTER_FACTS.files.slice(0, 2) }, profile: PROFILE }).where[2], ['Outputs written', '1 file']);
  // A matter folder named with a slash, as on Linux, and one with a trailing separator.
  assert.equal(views.matterView({ matter: '/tmp/Demo Root/Demo Matter', fields, facts: null, profile: null }).title, 'Demo Matter');
  assert.equal(views.matterView({ matter: 'C:\\Demo Root\\Demo Matter\\', fields, facts: null, profile: null }).title, 'Demo Matter');
});

test("the Matter screen shows a failed checksum check with its reason, a blocked request and a stopped call in the data panel's words, and a source with no date by its name", () => {
  const facts = { ...MATTER_FACTS, blocked: { count: 1, requests: [] }, mainBlocked: { count: 2, calls: [] }, electronCheck: { ...FACTS.electronCheck, result: "does not match the pinned hash of Electron's electron.exe", reason: 'C:\\E\\electron.exe could not be read' } };
  const profile = { ...PROFILE, sources: [{ name: 'Rules of Court 2021, copied on 25 October 2026', address: 'c.example.invalid', lastUpdated: null }] };
  const v = views.matterView({ matter: MATTER, fields: {}, facts, profile });
  assert.deepEqual(v.pc, [
    ['Requests blocked', "1 request blocked by the session's filter"],
    ['Calls stopped', '2 calls stopped in the main process'],
    ['Electron', "44.5.1, does not match the pinned hash of Electron's electron.exe: C:\\E\\electron.exe could not be read"],
  ]);
  assert.deepEqual(v.rules[1], ['Rules read from', 'Rules of Court 2021, copied on 25 October 2026']);
  // The data panel says the same two counts, as sentences.
  assert.equal(views.panelView(facts).blockedCount, `${v.pc[0][1]}.`);
  assert.equal(views.panelView(facts).mainBlockedCount, `${v.pc[1][1]}.`);
});

// Build issue 204, ruling 1: the row as the real profile gives it. Each "last updated" date
// is a day, a month's full name and a year, as "15 July 2026" is, and the
// digest's name writes "Judiciary" with a capital.
test('"Rules read from", made from the profile the app ships, shows every "last updated" date in the form of "15 July 2026", and "Judiciary" with a capital', () => {
  const facts = require('../../engine/profiles/state-civil-efs').facts();
  const [term, value] = views.matterView({ matter: null, fields: {}, facts: null, profile: facts }).rules[1];
  assert.equal(term, 'Rules read from');
  assert.equal(value, 'State Courts Practice Directions 2021, last updated 15 July 2026\nDigest 1 of the Rules of Court 2021, Judiciary, last updated 25 June 2026');
  const lines = value.split('\n');
  assert.equal(lines.length, facts.sources.length);
  const DATE = /, last updated (\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})$/;
  for (const line of lines) assert.match(line, DATE, line);
  assert.doesNotMatch(value, /\bjudiciary\b/);
  // An abbreviated month is not the form.
  assert.doesNotMatch('State Courts Practice Directions 2021, last updated 15 Jul 2026', DATE);
});

test("before the facts or the profile are read, or when they are another matter's, the Matter screen shows no row for them, and only the folder it was given", () => {
  const none = views.matterView({ matter: MATTER, fields: undefined, facts: null, profile: null });
  assert.deepEqual([none.where, none.rules, none.pc, none.inputs, none.inputsCount], [[['Matter folder', MATTER]], [], [], [], '0']);
  // Facts read for the matter open before: its output folder and files are not this matter's.
  const stale = views.matterView({ matter: 'C:\\Demo Root\\Other Matter', fields: {}, facts: MATTER_FACTS, profile: PROFILE });
  assert.deepEqual(stale.where, [['Matter folder', 'C:\\Demo Root\\Other Matter']]);
  assert.equal(stale.pc.length, 3);
  // Fields left from a matter open before are no input of a screen with no matter open.
  const closed = views.matterView({ matter: null, fields: { 'input.bundle.Trial bundle': { value: {} } }, facts: null, profile: null });
  assert.deepEqual([closed.inputs, closed.inputsCount], [[], '']);
});
