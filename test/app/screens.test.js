'use strict';

// The screens of the demo's moments (build issue 22), in plain Node: each screen's call
// through the preload API's main side (app/main/api.js) to its real engine, with
// the matter demo-reset makes, and what the screen's view (app/renderer/views.js,
// and check-report.js for the Check report screen of build issue 202) shows of the result.
// Every rule ID, paragraph and quote the engine gives is in the view, as the
// engine gave it, and the view adds none. The page writes the view as text
// (app.js), and the Electron run (screens-electron.test.js) checks the page
// shows the same.
//
// The inputs a screen offers in its list are the matter's field.set events named
// input.<kind>.<name>, which demo-reset records in the demo's own root. The list
// only fills the screen's form, and a saved path that leaves the matter is
// refused when the screen reads it (ruled on build issue 22, the reading of cb-22d).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const views = require('../../app/renderer/views');
const check = require('../../app/renderer/check-report');
const { createApi } = require('../../app/main/api');
const bundleEngine = require('../../engine/bundle');
const { demoReset } = require('../../tools/lib/demo-reset');
const { testRenderer } = require('../bundle/renderer');
const { reportRenderer } = require('../report/renderer');

// CI's stand-ins for printToPDF: the check report's for a report, the bundle's
// for a cover or an index.
function renderer() {
  const index = testRenderer();
  const report = reportRenderer();
  return { render: (job) => (job.kind === 'report' ? report.render(job) : index.render(job)) };
}
const profile = require('../../engine/profiles/state-civil-efs');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-screens-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A demo matter made by demo-reset with the fixtures named, and the API opened
// on it as the page opens it, with the real engines and the test renderer.
async function demo(t, names) {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Demo Root', 'Demo Matter');
  await demoReset({ folder: matter, names });
  const api = createApi({
    renderer: renderer(),
    cacheDir: path.join(dir, 'cache'),
    logsDir: path.join(dir, 'logs'),
    dialog: { chooseFolder: async () => matter, chooseFiles: async () => [] },
    panel: async () => ({}),
    licences: async () => ({}),
  });
  const opened = await api.call('chooseMatter');
  assert.equal(opened.ok, true, JSON.stringify(opened));
  const state = await api.call('openMatter');
  assert.equal(state.ok, true, JSON.stringify(state));
  return { api, matter, fields: state.value.state.fields };
}

// The rows a check line gives in a screen's table of check lines.
const lineRow = (l) => [l.status, l.ruleId || '', l.paragraph || '', l.detail || '', l.quote || '', l.note || ''];

test('the list of saved inputs holds the fields of its kind by name, and is empty when the matter holds none', () => {
  const fields = {
    'input.bundle.state-disputed': { value: { bundle: 'disputed' } },
    'input.bundle.state-agreed': { value: { bundle: 'agreed' } },
    'input.check.broken-state': { value: { check: 'bundle' } },
    'input.bundles': { value: 1 },
    'case.number': { value: 'x' },
  };
  assert.deepEqual(views.savedInputs(fields, 'bundle'), [
    { field: 'input.bundle.state-agreed', name: 'state-agreed', value: { bundle: 'agreed' } },
    { field: 'input.bundle.state-disputed', name: 'state-disputed', value: { bundle: 'disputed' } },
  ]);
  assert.deepEqual(views.savedInputs(fields, 'exhibits'), []);
  assert.deepEqual(views.savedInputs({}, 'bundle'), []);
  assert.deepEqual(views.savedInputs(undefined, 'bundle'), []);
});

test('a saved path is taken as a file in the matter folder, and one that leaves the matter is refused when the screen reads it', () => {
  const matter = 'C:\\Demo Root\\Demo Matter';
  assert.equal(views.inMatter(matter, 'state-agreed/doc-01.pdf'), 'C:\\Demo Root\\Demo Matter\\state-agreed\\doc-01.pdf');
  assert.equal(views.inMatter(`${matter}\\`, 'a\\b.pdf'), 'C:\\Demo Root\\Demo Matter\\a\\b.pdf');
  for (const file of ['../x.pdf', 'a/../../x.pdf', 'a/./b.pdf', 'C:\\x.pdf', 'C:x.pdf', '\\\\127.0.0.1\\share\\x.pdf', '/x.pdf', '\\x.pdf', 'a//b.pdf', '', 7, null]) {
    assert.throws(() => views.inMatter(matter, file), (e) => e.message.includes('not a path in the matter folder') && e.message.includes(JSON.stringify(file)), String(file));
  }
  // So a saved bundle with one such path fills no form.
  const saved = { bundle: 'agreed', documents: [{ file: 'state-agreed/doc-01.pdf', description: 'd' }, { file: '../elsewhere.pdf', description: 'e' }] };
  assert.throws(() => views.bundleForm(saved, matter), /"\.\.\/elsewhere\.pdf", which is not a path in the matter folder/);
});

test("the bundle form takes a saved bundle's inputs, and its request sends what the form holds with empty parts left out", () => {
  const matter = 'C:\\Demo Root\\Demo Matter';
  const saved = {
    bundle: 'agreed',
    scope: 'Agreed as to authenticity only (synthetic)',
    details: { court: 'C', caseNumber: 'N', title: 'T', filingParty: 'Claimant', firm: 'F' },
    bundleDate: '2026-09-01',
    documents: [{ file: 'state-agreed/doc-01.pdf', description: 'Letter one', date: '2026-03-02', originalCopy: 'Copy' }],
  };
  const form = views.bundleForm(saved, matter);
  assert.deepEqual(form, {
    bundle: 'agreed',
    cover: true,
    scope: saved.scope,
    bundleDate: '2026-09-01',
    details: saved.details,
    documents: [{ file: `${matter}\\state-agreed\\doc-01.pdf`, description: 'Letter one', date: '2026-03-02', originalCopy: 'Copy', party: '', authenticityDisputedBy: '' }],
  });
  assert.deepEqual(views.bundleRequest({ ...form, cover: false }, [{ id: 1, section: null }]), {
    bundle: 'agreed',
    settings: { cover: false },
    scope: saved.scope,
    bundleDate: '2026-09-01',
    details: saved.details,
    documents: [{ id: 1, file: `${matter}\\state-agreed\\doc-01.pdf`, description: 'Letter one', date: '2026-03-02', originalCopy: 'Copy' }],
    order: [1],
  });
  // A form a person filled by hand, with no saved input: only what they gave.
  const byHand = { ...views.bundleForm(null, matter), bundle: 'disputed', documents: [{ file: 'C:\\Chosen\\a.pdf', description: 'A', date: '', originalCopy: 'Original', party: 'Defendant', authenticityDisputedBy: '' }] };
  assert.deepEqual(views.bundleRequest(byHand, [{ id: 1, section: "Defendant's Documents" }]), { bundle: 'disputed', settings: { cover: true }, details: {}, documents: [{ id: 1, file: 'C:\\Chosen\\a.pdf', description: 'A', originalCopy: 'Original', party: 'Defendant' }], order: [1] });
});

// The order the bundle screen shows for a form: proposeOrder's, through the API,
// and the engine's own index order for the same documents, as the call gives it.
async function proposed(api, form) {
  const r = await api.call('proposeOrder', views.orderRequest(form));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.value.order;
}
const engineOrder = (form) => bundleEngine.indexOrder(views.orderRequest(form)).map((d) => ({ id: Number(d.id), section: d.section }));
const ids = (order) => order.map((r) => r.id);
const C = "Claimant's Documents";
const D = "Defendant's Documents";
const UNDISPUTED = 'Documents of which authenticity is not in dispute';
const DISPUTED = 'Documents of which authenticity is in dispute';

// The bundle screen's order (ruled on build issue 30, R1, R3, R5 and S1), through the
// renderer's own functions and the real bundle engine. In every case the built
// index lists the documents as the Order list shows them.
async function builtAsShown(api, form, order) {
  const r = await api.call('buildBundle', views.bundleRequest(form, order));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const shown = ids(order).map((id) => form.documents[id - 1].description);
  const { entries } = r.value.record;
  assert.deepEqual(entries.map((e) => e.description), shown);
  assert.deepEqual(views.bundleView(r.value).tables[0].rows.map((row) => row[1]), shown);
  // Each document starts where the one before it ends, in that order.
  for (let i = 1; i < entries.length; i += 1) assert.equal(entries[i].startPage, entries[i - 1].startPage + entries[i - 1].pageCount);
  return r.value;
}

test("state-disputed: the Order list is the engine's index order under its two headings, a move inside a section is made and the index follows it, and a move past a heading is refused with its reason", async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed']);
  const form = views.bundleForm(views.savedInputs(fields, 'bundle')[0].value, matter);
  const order = await proposed(api, form);
  assert.deepEqual(order, engineOrder(form));
  assert.deepEqual(order, [1, 2, 3, 4].map((id) => ({ id, section: C })).concat([5, 6, 7, 8].map((id) => ({ id, section: D }))));
  assert.deepEqual(views.orderView(form, order).map((s) => [s.heading, s.rows.map((r) => r.id)]), [[C, [1, 2, 3, 4]], [D, [5, 6, 7, 8]]]);
  const moved = views.moveOrder(order, 3, 1);
  assert.deepEqual([ids(moved.order), moved.status], [[1, 2, 4, 3, 5, 6, 7, 8], 'Document 3 is now 4 of 8.']);
  await builtAsShown(api, form, moved.order);
  // Past the heading between the two sections, either way: refused, and the
  // order stays as it was.
  const down = views.moveOrder(moved.order, 3, 1);
  assert.deepEqual(down, { order: moved.order, status: "Document 3 is the last of Claimant's Documents, so it cannot move down." });
  const up = views.moveOrder(moved.order, 5, -1);
  assert.deepEqual(up, { order: moved.order, status: "Document 5 is the first of Defendant's Documents, so it cannot move up." });
  await builtAsShown(api, form, up.order);
});

test("state-agreed-auth: the Order list puts documents 3 and 5 under the disputed heading as the engine's index does (T1.4a), a move inside a section is made and the index follows it, and a move past the heading is refused with its reason", async (t) => {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Demo Root', 'Demo Matter');
  await demoReset({ folder: matter, names: ['state-agreed-auth'] });
  const api = createApi({ renderer: renderer(), cacheDir: path.join(dir, 'cache'), logsDir: path.join(dir, 'logs'), dialog: { chooseFolder: async () => matter, chooseFiles: async () => [] }, panel: async () => ({}), licences: async () => ({}) });
  assert.equal((await api.call('chooseMatter')).ok, true);
  // The form as a person fills it from the fixture's manifest.
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'state-agreed-auth', 'manifest.json'), 'utf8'));
  const form = views.bundleForm(
    {
      bundle: 'agreed',
      scope: m.scope,
      bundleDate: '2026-09-01',
      details: { caseNumber: m.matter.caseNumber, title: m.matter.title, filingParty: 'Claimant', firm: m.matter.firm },
      documents: m.documents.map((d) => ({ file: `state-agreed-auth/${d.file}`, description: d.description, date: d.date, originalCopy: d.originalCopy, ...(d.authenticityDisputedBy ? { authenticityDisputedBy: d.authenticityDisputedBy } : {}) })),
    },
    matter,
  );
  const order = await proposed(api, form);
  assert.deepEqual(order, engineOrder(form));
  assert.deepEqual(order, [1, 2, 4, 6].map((id) => ({ id, section: UNDISPUTED })).concat([3, 5].map((id) => ({ id, section: DISPUTED }))));
  await builtAsShown(api, form, order);
  const moved = views.moveOrder(order, 6, -1);
  assert.deepEqual([ids(moved.order), moved.status], [[1, 2, 6, 4, 3, 5], 'Document 6 is now 3 of 6.']);
  const built = await builtAsShown(api, form, moved.order);
  assert.deepEqual(built.record.entries.filter((e) => e.authenticityDisputedBy).map((e) => e.no), [5, 6]);
  assert.deepEqual(views.moveOrder(moved.order, 4, 1), { order: moved.order, status: 'Document 4 is the last of Documents of which authenticity is not in dispute, so it cannot move down.' });
  assert.deepEqual(views.moveOrder(moved.order, 3, -1), { order: moved.order, status: 'Document 3 is the first of Documents of which authenticity is in dispute, so it cannot move up.' });
});

test("with no move the request sends the engine's index order as its order, and the bundle is the one built today, byte for byte", async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed']);
  const form = views.bundleForm(views.savedInputs(fields, 'bundle')[0].value, matter);
  const request = views.bundleRequest(form, await proposed(api, form));
  assert.deepEqual(request.order, ids(engineOrder(form)));
  const shown = await api.call('buildBundle', request);
  // Today's request: the same form with no ids and no order, which the engine
  // takes as its proposal.
  const today = { ...request, documents: request.documents.map(({ id, ...d }) => d) };
  delete today.order;
  const before = await api.call('buildBundle', today);
  assert.equal(shown.ok && before.ok, true, JSON.stringify([shown.error, before.error]));
  assert.notEqual(shown.value.files.pdf, before.value.files.pdf);
  assert.deepEqual(fs.readFileSync(shown.value.files.pdf), fs.readFileSync(before.value.files.pdf));
  assert.deepEqual(shown.value.record.entries, before.value.record.entries);
});

test('two documents with the same date keep the order entered in the proposal, as the engine does, and the index follows it', async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed']);
  const full = views.bundleForm(views.savedInputs(fields, 'bundle')[0].value, matter);
  const dated = (dates) => ({ ...full, documents: full.documents.slice(0, dates.length).map((d, i) => ({ ...d, date: dates[i] })) });
  const form = dated(['2026-04-02', '2026-04-01', '2026-04-01']);
  const order = await proposed(api, form);
  assert.deepEqual(ids(order), [2, 3, 1]);
  assert.deepEqual(order, engineOrder(form));
  assert.deepEqual(ids(await proposed(api, dated(['2026-04-01', '2026-04-01', '2026-04-01']))), [1, 2, 3]);
  await builtAsShown(api, form, order);
});

test('with one document the proposal is that document, and the build sends an order of one', async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed']);
  const full = views.bundleForm(views.savedInputs(fields, 'bundle')[0].value, matter);
  const form = { ...full, documents: [full.documents[4]] };
  const order = await proposed(api, form);
  assert.deepEqual(order, [{ id: 1, section: D }]);
  assert.deepEqual(views.bundleRequest(form, order).order, [1]);
  await builtAsShown(api, form, order);
});

// The engine's message names the rule the order breaks, not the id. The brief
// asks for no rule of this ticket's own, so it is tested as the engine gives it.
test("a forged order from the renderer is refused: a malformed id or list by the main process, naming the part, and an id not in the documents, a repeat or a missing id by the engine, with the engine's message, and nothing is built", async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed']);
  const form = views.bundleForm(views.savedInputs(fields, 'bundle')[0].value, matter);
  const engine = 'The new order must name each of the 8 documents once, by its id.';
  for (const [order, code, message] of [
    [[1, 2, 3, 4, 5, 6, 7, 99], 'input', engine],
    [[1, 1, 3, 4, 5, 6, 7, 8], 'input', engine],
    [[1, 2, 3, 4, 5, 6, 7], 'input', engine],
    [[1, 2, 3, 4, 5, 6, 7, 8, 8], 'input', engine],
    [['3', 1, 2, 4, 5, 6, 7, 8], 'argument', 'The argument.order[0] must be a whole number from 1 to 100000, not "3".'],
    [[0, 1, 2, 3, 4, 5, 6, 7], 'argument', 'The argument.order[0] must be a whole number from 1 to 100000, not 0.'],
    ['1,2,3', 'argument', 'The argument.order must be a list of 0 to 5000 items, not "1,2,3".'],
  ]) {
    const r = await api.call('buildBundle', { ...views.bundleRequest(form, [{ id: 1 }]), order });
    assert.equal(r.ok, false, JSON.stringify(order));
    assert.deepEqual([r.error.code, r.error.message], [code, message], JSON.stringify(order));
  }
  assert.equal(fs.existsSync(path.join(matter, 'court-bundler-output')), false);
});

test("the bundle screen's call reaches the bundle engine with the saved inputs, and the screen shows the index as built and every check line with its rule ID, paragraph and quote", async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed']);
  const saved = views.savedInputs(fields, 'bundle');
  assert.deepEqual(saved.map((s) => s.name), ['state-disputed']);
  const form = views.bundleForm(saved[0].value, matter);
  const r = await api.call('buildBundle', views.bundleRequest(form, await proposed(api, form)));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const { value } = r;
  assert.match(value.build, /^b\d+$/);
  assert.equal(path.dirname(value.files.pdf), path.join(matter, 'court-bundler-output'));

  const view = views.bundleView(value);
  assert.equal(view.build, value.build);
  const facts = Object.fromEntries(view.facts);
  assert.equal(facts.File, path.basename(value.files.pdf));
  // The form its index follows, as the bundle engine names it.
  assert.equal(value.form, 'Form 22');
  assert.equal(facts.Form, 'Form 22');
  assert.equal(facts.Pages, String(value.pageCount));
  assert.equal(facts['Cover page'], 'On, page 1');
  const k = value.record.index.pageCount;
  assert.equal(facts.Index, `From page ${value.record.index.firstPage}, ${k} ${k === 1 ? 'page' : 'pages'}`);
  assert.equal(facts['Case number'], value.record.details.caseNumber);

  const [index, checks] = view.tables;
  assert.equal(index.caption, 'Index');
  assert.deepEqual(index.columns, ['No.', 'Description', 'Original/Copy', 'Page', 'Party', 'Authenticity disputed by']);
  assert.deepEqual(
    index.rows,
    value.record.entries.map((e) => [String(e.no), e.description, e.originalCopy, String(e.startPage), e.party || '', e.authenticityDisputedBy || '']),
  );
  assert.equal(index.rows.length, 8);
  assert.equal(checks.caption, 'Checks run on the file as built');
  assert.deepEqual(checks.columns, ['Status', 'Rule ID', 'Paragraph', 'Detail', 'Quote', 'Note']);
  assert.deepEqual(checks.rows, value.checks.map(lineRow));
  // Every rule ID the engine gave, each with the profile's paragraph and quote.
  assert.deepEqual(value.checks.map((l) => l.ruleId), ['ST-PAGE', 'ST-VOL-INDEX', 'ST-INDEX-FORM', 'ST-ORIG-COPY', 'ST-BM-COUNT', 'ST-BM-NAME']);
  for (const l of value.checks) assert.equal(l.quote, profile.rule(l.ruleId).quote, l.ruleId);
});

test('a bundle refused by its engine gives the screen its message and rule ID, and no build', async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed']);
  const form = views.bundleForm(views.savedInputs(fields, 'bundle')[0].value, matter);
  // The demo's marker file is in the matter, and is not a PDF.
  const r = await api.call('buildBundle', views.bundleRequest({ ...form, documents: [{ ...form.documents[0], file: path.join(matter, 'court-bundler-demo-matter.txt') }] }, [{ id: 1 }]));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'unreadable');
  assert.match(r.error.message, /court-bundler-demo-matter\.txt is not a PDF, JPG or PNG file/);
  assert.equal(views.refusalText(r.error), `${r.error.message}${r.error.ruleId ? ` (${r.error.ruleId})` : ''}`);
  assert.equal(fs.existsSync(path.join(matter, 'court-bundler-output')), false);
});

test('the check form takes a saved submission, and its request sends the files, the kind of check and a filing date only when one is given', () => {
  const matter = 'C:\\Demo Root\\Demo Matter';
  const form = views.checkForm({ check: 'bundle', files: ['broken-state/agreed.pdf', 'broken-state/disputed.pdf'] }, matter);
  assert.deepEqual(form, { check: 'bundle', filingDate: '', files: [`${matter}\\broken-state\\agreed.pdf`, `${matter}\\broken-state\\disputed.pdf`] });
  assert.deepEqual(views.checkRequest(form), { check: 'bundle', files: form.files });
  assert.deepEqual(views.checkRequest({ ...form, filingDate: '2026-11-30' }), { check: 'bundle', files: form.files, filingDate: '2026-11-30' });
  assert.deepEqual(views.checkForm(null, matter), { check: 'bundle', filingDate: '', files: [] });
  assert.throws(() => views.checkForm({ check: 'bundle', files: ['broken-state/agreed.pdf', 'C:\\Elsewhere\\x.pdf'] }, matter), /not a path in the matter folder/);
});

test("the check screen's call reaches the check report's engine with broken-state, and the screen shows its five failures, each citing its paragraph and quote, and every other line as the engine gave it", async (t) => {
  const { api, matter, fields } = await demo(t, ['broken-state']);
  const saved = views.savedInputs(fields, 'check');
  assert.deepEqual(saved.map((s) => s.name), ['broken-state']);
  const r = await api.call('runCheck', views.checkRequest(views.checkForm(saved[0].value, matter)));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const { value } = r;
  assert.match(value.build, /^b\d+$/);
  assert.equal(path.dirname(value.outputs.pdf), path.join(matter, 'court-bundler-output', 'reports'));

  const view = check.reportView(value);
  assert.equal(view.build, value.build);
  assert.equal(view.name, path.basename(value.outputs.pdf));
  // The counts lead, in the order of spec 12.2, zero included (build issue 202, case 1).
  assert.deepEqual(view.counts.map((c) => [c.status, c.count]), [['fail', 5], ['warn', 0], ['needs a lawyer', 7], ['needs a person', 0], ['not triggered', 4], ['pass', 11]]);
  assert.equal(view.verdict, '5 lines fail. 7 lines need a lawyer.');
  const facts = Object.fromEntries(view.about.facts);
  // The paths of the report's files, as build issue 22 asks of this screen.
  assert.equal(facts.Report, value.outputs.pdf);
  assert.equal(facts['Report as HTML'], value.outputs.html);
  assert.equal(facts.Profile, 'STATE-CIVIL-EFS');
  assert.equal(facts.Check, 'bundle');
  assert.equal(facts['Intended filing date'], 'None given');
  assert.match(facts['Rules read from'], /State Courts Practice Directions 2021, last updated 15 July 2026\b/);

  const { files } = view.about;
  assert.equal(files.caption, 'Files checked');
  assert.deepEqual(files.columns, ['File', 'Path', 'Pages', 'Size (bytes)', 'SHA-256', 'Build record']);
  assert.deepEqual(files.rows.map((row) => row[1]), [path.join(matter, 'broken-state', 'agreed.pdf'), path.join(matter, 'broken-state', 'disputed.pdf')]);
  assert.deepEqual(files.rows, value.files.map((f) => [f.name, f.path, String(f.pageCount), String(f.bytes), f.sha256, String(f.record)]));

  // T3.1's five failures lead the list, each with its file, its rule ID, its
  // paragraph and the rule's words (build issue 202, cases 2 and 9).
  assert.deepEqual(view.groups.map((g) => [g.status, g.count]), [['fail', '5 lines'], ['needs a lawyer', '7 lines, 4 questions'], ['not triggered', '4 lines'], ['pass', '11 lines']]);
  const fails = view.groups[0].items;
  assert.deepEqual(fails.map((i) => [i.title, i.ruleId, i.where]), [
    ['Page 37: missing.', 'ST-PAGE', 'agreed.pdf, PD 88'],
    ['Page 50: wrong place, found at the top left.', 'ST-PAGE', 'agreed.pdf, PD 88'],
    ['19 bookmarks, 20 index references.', 'ST-BM-COUNT', 'agreed.pdf, PD 73(7)(a), with 72(6)(b)'],
    ['Index entry 7: bookmark title has a trailing space.', 'ST-BM-NAME', 'agreed.pdf, PD 73(7)(b), with 72(6)(c)'],
    ['No index found at the index pages.', 'ST-VOL-INDEX', 'disputed.pdf, PD 72(6)(a)'],
  ]);
  for (const item of fails) {
    const shown = Object.fromEntries(item.detail.facts.map(([key, , said]) => [key, said]));
    assert.equal(shown.rule, item.ruleId);
    assert.equal(shown.paragraph, profile.rule(item.ruleId).paragraph);
    assert.equal(item.detail.quote, profile.rule(item.ruleId).quote);
    assert.ok(shown.check, 'the detail names the check');
  }
  // The lines only a lawyer can judge are four questions, three of them asked
  // of both files (build issue 202, case 3).
  assert.deepEqual(view.groups[1].items.map((i) => [i.title, i.where]), [
    ['Index of all volumes at the start of Volume I', 'agreed.pdf and disputed.pdf, PD 72(6)(a)'],
    ['The content of the scope and of the sections of authenticity', 'agreed.pdf, PD 73(7)(c)'],
    ['Relevance of documents', 'agreed.pdf and disputed.pdf, PD 73(6)'],
    ['Order of documents', 'agreed.pdf and disputed.pdf, PD 72(6)(a) to (d)'],
  ]);
  // Every line the engine gave is in the list once, with what the engine gave
  // of it, and the list adds none.
  assert.deepEqual(view.items.flatMap((i) => i.lines).sort((a, b) => value.lines.indexOf(a) - value.lines.indexOf(b)), value.lines);
  for (const item of view.items) {
    for (const l of item.lines) {
      const shown = Object.fromEntries(item.detail.facts.map(([key, , said]) => [key, said]));
      assert.equal(item.status, l.status);
      assert.equal(item.ruleId, l.ruleId);
      assert.equal(shown.paragraph, l.paragraph);
      assert.equal(item.detail.quote, l.quote || '');
      assert.equal(item.detail.note, l.note || '');
      assert.ok(shown.file.split('\n').includes(l.file || 'The submission'));
      assert.ok([item.title, item.detail.found].includes(l.detail), 'what was found is shown');
      assert.ok([item.title, shown.check].includes(l.check), 'the check is named');
    }
  }
});

// A limit line's notice, with its confirm flag and its option, is in
// check-report.test.js, from a line written there in the engine's shape.

test("the exhibit form takes a saved affidavit's inputs, and its request sends a body PDF or a page count, the settings and the exhibits", () => {
  const matter = path.join('C:', 'Demo Root', 'Demo Matter');
  const saved = { affidavit: 'aff-state-11', deponent: 'Test Alpha Kappa', oath: 'affirmed', date: '2026-11-02', body: { file: 'aff-state-11/body.pdf' }, exhibits: [{ file: 'aff-state-11/exhibit-01.pdf', nature: 'Synthetic exhibit 1', reference: 'para 3' }] };
  const form = views.exhibitForm(saved, matter);
  assert.deepEqual(form, {
    affidavit: 'aff-state-11',
    deponent: 'Test Alpha Kappa',
    initials: '',
    oath: 'affirmed',
    date: '2026-11-02',
    bodyFile: views.inMatter(matter, 'aff-state-11/body.pdf'),
    bodyPages: '',
    contents: false,
    sgd: false,
    exhibits: [{ file: views.inMatter(matter, 'aff-state-11/exhibit-01.pdf'), nature: 'Synthetic exhibit 1', reference: 'para 3' }],
  });
  assert.deepEqual(views.exhibitRequest(form), {
    affidavit: 'aff-state-11',
    deponent: 'Test Alpha Kappa',
    oath: 'affirmed',
    date: '2026-11-02',
    body: { file: form.bodyFile },
    exhibits: form.exhibits,
    settings: { contents: false, sgd: false },
  });
  // A body page count in place of a body PDF, an initials override, no date.
  assert.deepEqual(views.exhibitRequest({ ...form, bodyFile: '', bodyPages: '14', initials: 'TK', date: '', contents: true }), {
    affidavit: 'aff-state-11',
    deponent: 'Test Alpha Kappa',
    initials: 'TK',
    oath: 'affirmed',
    body: { pageCount: 14 },
    exhibits: form.exhibits,
    settings: { contents: true, sgd: false },
  });
  assert.deepEqual(views.exhibitForm(null, matter).exhibits, []);
  assert.equal(views.exhibitForm(null, matter).oath, 'sworn');
  assert.throws(() => views.exhibitForm({ ...saved, body: { file: '../body.pdf' } }, matter), /not a path in the matter folder/);
  assert.throws(() => views.exhibitForm({ ...saved, exhibits: [{ file: 'a/../../x.pdf' }] }, matter), /not a path in the matter folder/);
});

test("the exhibit screen's call reaches the exhibit engine: aff-state-11 gives TAK-1 to TAK-11, its contents table and the next mark TAK-12, and a second affidavit by the same deponent starts at TAK-12", async (t) => {
  const { api, matter, fields } = await demo(t, ['aff-state-11', 'aff-state-10']);
  const saved = views.savedInputs(fields, 'exhibits');
  assert.deepEqual(saved.map((s) => s.name), ['aff-state-10', 'aff-state-11']);
  const builds = {};
  for (const name of ['aff-state-11', 'aff-state-10']) {
    const r = await api.call('buildExhibitSet', views.exhibitRequest(views.exhibitForm(saved.find((s) => s.name === name).value, matter)));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    builds[name] = r.value;
  }
  const first = builds['aff-state-11'];
  const view = views.exhibitView(first);
  assert.equal(view.build, first.build);
  assert.match(first.build, /^b[0-9]+$/);
  const facts = Object.fromEntries(view.facts);
  assert.equal(facts.File, path.basename(first.files.pdf));
  assert.equal(facts['Mark-to-page table'], path.basename(first.files.marksTxt));
  assert.equal(facts.Pages, '48');
  assert.equal(facts.Deponent, 'Test Alpha Kappa');
  assert.equal(facts['Contents table'], 'From page 15, 1 page');
  assert.equal(facts['Next mark for Test Alpha Kappa'], 'TAK-12');
  assert.equal(first.next, 'TAK-12');
  const [marks, checks] = view.tables;
  assert.deepEqual(marks.columns, ['Mark', 'Dividing sheet', 'Exhibit pages', 'Nature of exhibit', 'Reference in affidavit']);
  assert.deepEqual(marks.rows, first.marks.map((m, i) => [m.mark, String(m.dividerPage), `${m.firstPage} to ${m.lastPage}`, first.record.exhibits[i].nature, first.record.exhibits[i].reference]));
  assert.deepEqual(marks.rows.map((row) => row[0]), Array.from({ length: 11 }, (_, i) => `TAK-${i + 1}`));
  assert.deepEqual(marks.rows.map((row) => row[1]), Array.from({ length: 11 }, (_, i) => String(16 + 3 * i)));
  assert.deepEqual(checks.rows, first.checks.map(lineRow));
  for (const l of first.checks) assert.equal(l.quote, profile.rule(l.ruleId).quote, l.ruleId);

  const second = views.exhibitView(builds['aff-state-10']);
  assert.equal(second.tables[0].rows[0][0], 'TAK-12');
  assert.equal(second.tables[0].rows.length, 10);
  assert.equal(Object.fromEntries(second.facts)['Contents table'], 'None');
  assert.equal(Object.fromEntries(second.facts)['Next mark for Test Alpha Kappa'], 'TAK-22');
});

test("the deadline form takes a saved trigger, and its request sends what that trigger takes", () => {
  const form = views.proposalForm({ trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'in', claimWhere: 'in' });
  assert.deepEqual(form, { trigger: 'statement-of-claim', servedDate: '2026-11-02', servedTime: '17:30', where: 'in', claimWhere: 'in', hearing: '', from: '', days: '' });
  assert.deepEqual(views.proposalRequest(form), { input: { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'in', claimWhere: 'in' } });
  // Build issue 115, R5: where the originating claim was served is sent with the statement of claim only.
  assert.deepEqual(views.proposalRequest({ ...form, where: 'out', claimWhere: 'in' }), { input: { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'out', claimWhere: 'in' } });
  // Build issue 115, R13: a saved input with no claimWhere leaves the choice unchosen, and
  // an unchosen choice sends no claimWhere, so the engine flags the notice.
  assert.equal(views.proposalForm({ trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'out' }).claimWhere, '');
  assert.deepEqual(views.proposalRequest({ ...form, where: 'out', claimWhere: '' }), { input: { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'out' } });
  assert.deepEqual(
    views.TRIGGERS.map(([v]) => [v, views.asksClaimWhere(v)]),
    [
      ['originating-claim', false],
      ['statement-of-claim', true],
      ['originating-application', false],
      ['special-date-hearing', false],
      ['period', false],
    ],
  );
  assert.deepEqual(views.proposalRequest({ ...form, trigger: 'originating-claim' }), { input: { trigger: 'originating-claim', served: { date: '2026-11-02', time: '17:30' } } });
  assert.deepEqual(views.proposalRequest({ ...form, trigger: 'originating-application', where: 'out' }), { input: { trigger: 'originating-application', served: { date: '2026-11-02', time: '17:30' }, where: 'out' } });
  assert.deepEqual(views.proposalRequest({ ...form, trigger: 'special-date-hearing', hearing: '2026-12-28' }), { input: { trigger: 'special-date-hearing', hearing: '2026-12-28' } });
  assert.deepEqual(views.proposalRequest({ ...form, trigger: 'period', from: '2026-12-10', days: '3' }), { input: { trigger: 'period', from: '2026-12-10', days: 3 } });
  assert.deepEqual(views.proposalForm(null), { trigger: 'statement-of-claim', servedDate: '', servedTime: '', where: 'in', claimWhere: '', hearing: '', from: '', days: '' });
  assert.deepEqual(views.TRIGGERS.map(([v]) => v), ['originating-claim', 'statement-of-claim', 'originating-application', 'special-date-hearing', 'period']);
});

// Build issue 115, R13: the page's two choices of service, as index.html writes them.
test('the deadline form labels the older choice "Statement of claim served", and the new choice starts with neither option chosen', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'renderer', 'index.html'), 'utf8');
  const field = (id) => {
    const m = html.match(new RegExp(`<label for="${id}"([^>]*)>([^<]*)</label>\\s*<select id="${id}">(.*?)</select>`, 's'));
    assert.ok(m, id);
    return { attributes: m[1].trim(), label: m[2], options: [...m[3].matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].map((o) => [o[1].trim(), o[2]]) };
  };
  // The older choice's label has the id deadlines.js sets its words through (R14).
  assert.deepEqual(field('deadlines-where'), {
    attributes: 'id="deadlines-where-label"',
    label: 'Statement of claim served',
    options: [
      ['value="in"', 'In Singapore'],
      ['value="out"', 'Out of Singapore'],
    ],
  });
  // The empty first option is the one shown, so neither "In Singapore" nor "Out of Singapore" starts chosen.
  assert.deepEqual(field('deadlines-claim-where'), {
    attributes: '',
    label: 'Where was the originating claim served?',
    options: [
      ['value="" selected', ''],
      ['value="in"', 'In Singapore'],
      ['value="out"', 'Out of Singapore'],
    ],
  });
});

// Build issue 115, R14: the older choice names the trigger it belongs to. The page
// starts on the statement of claim, so index.html holds that label.
test('the older choice is labelled "Statement of claim served" for the statement of claim and "Originating application served" for the originating application', () => {
  assert.equal(views.whereLabel('statement-of-claim'), 'Statement of claim served');
  assert.equal(views.whereLabel('originating-application'), 'Originating application served');
  assert.equal(views.whereLabel(views.proposalForm(null).trigger), 'Statement of claim served');
});

// The deadlines as the matter holds them now, and the row of a document.
async function deadlines(api) {
  const r = await api.call('readDeadlines');
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.value;
}

// The Deadlines screen's own cases, on what the time engine gives through
// these calls, are in deadlines.test.js and deadlines-page.test.js (build issue 204).

test("in a demo matter the app acts as the demo's staff user from the start (ruled on build issue 22, G2): the banner names them, and moments 1 and 3 with no switch record no event as the Windows user", async (t) => {
  const { api, matter, fields } = await demo(t, ['state-disputed', 'aff-state-11']);
  const users = await api.call('openUsers');
  assert.deepEqual(users.value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });
  const lock = (await deadlines(api)).lock;
  assert.equal(views.bannerView({ matter, lock, acting: users.value.acting }).acting, 'Acting as Synthetic Staff One (staff).');

  const before = new Set(fs.readdirSync(path.join(matter, '.court-bundler', 'events')));
  const bundle = views.savedInputs(fields, 'bundle')[0].value;
  const form = views.bundleForm(bundle, matter);
  assert.equal((await api.call('buildBundle', views.bundleRequest(form, await proposed(api, form)))).ok, true);
  const exhibits = views.savedInputs(fields, 'exhibits')[0].value;
  const built = await api.call('buildExhibitSet', views.exhibitRequest(views.exhibitForm(exhibits, matter)));
  assert.equal(built.ok, true, JSON.stringify(built.error));

  // Each event the two moments wrote, read from its file, records the staff user.
  const dir = path.join(matter, '.court-bundler', 'events');
  const written = fs.readdirSync(dir).filter((f) => !before.has(f));
  assert.equal(written.length, 11, written.join(', '));
  const windows = os.userInfo().username;
  assert.notEqual(windows, 'demo-staff');
  for (const f of written) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.equal(JSON.parse(text).user, 'demo-staff', f);
    assert.ok(!text.includes(JSON.stringify(windows)), `${f} names the Windows account`);
  }
});
