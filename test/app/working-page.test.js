'use strict';

// The Bundle, Exhibit set, Data panel and Licences screens (build issue 203) as the page's
// script runs them, in Node against the stand-in page of page-stand-in.js. It
// holds what a person sees happen on each screen:
//
// - Edge cases 1 and 2: the saved inputs are a list, and the opened one shows
//   its form and, once built, the build's index or marks and its checks.
// - Edge case 3: the data panel shows every fact, and Refresh reads every file
//   in full.
// - Edge case 4: every package and font is listed with its licence.
// - Edge case 5: each screen's empty, working, done and failed states.
// - Edge case 6: moments 1, 3 and 5 run through the page's own element names,
//   against the real engines.
// - Edge case 9, as far as the stand-in can tell: the arrow keys, Home and End
//   move the focus in a list and open nothing.
//
// The stand-in does not draw or lay out, so the signal colour (7), the fonts of
// a name in Chinese, Malay and Tamil (8), what Tab reaches and whether the
// focus shows (9) stay with the Windows run (screens-electron.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot } = require('./page-stand-in');
const { createApi, CALL_NAMES } = require('../../app/main/api');
const { panelFacts } = require('../../app/main/panel');
const { demoReset } = require('../../tools/lib/demo-reset');
const { testRenderer } = require('../bundle/renderer');
const { reportRenderer } = require('../report/renderer');
// The demo matter's state-agreed needs Poppler, which CI does not install.
const { POPPLER_SKIP } = require('../fixtures/helpers');

const MATTER = '/firm/Matter 1';
const OTHER = '/firm/Matter 2';
const ok = (value) => ({ ok: true, value });
const refused = (message, ruleId = null) => ({ ok: false, error: { name: 'Refusal', code: 'x', message, ruleId } });

// An answer that waits until the test gives it, so a working state can be seen.
function deferred() {
  let give;
  const promise = new Promise((resolve) => {
    give = resolve;
  });
  return { promise, give };
}

const FIELDS = {
  'input.bundle.agreed-two': {
    value: {
      bundle: 'agreed',
      details: { court: 'IN THE STATE COURTS (synthetic)' },
      documents: [
        { file: 'a/doc-1.pdf', description: 'Letter (synthetic)', date: '2026-03-02' },
        { file: 'a/doc-2.pdf', description: 'Invoice (synthetic)', date: '2026-03-03' },
      ],
    },
  },
  'input.bundle.leaves': { value: { bundle: 'disputed', documents: [{ file: '../outside.pdf' }] } },
  'input.exhibits.aff-one': {
    value: { affidavit: 'aff-one', deponent: 'Test Alpha Kappa', oath: 'affirmed', body: { pageCount: 3 }, settings: { contents: true }, exhibits: [{ file: 'e/x1.pdf', nature: 'Synthetic exhibit 1', reference: 'para 3' }] },
  },
};

// What buildBundle gives (app/main/api.js), with one check line that fails.
const BUNDLE = {
  build: 'b1',
  form: 'Form 21',
  files: { pdf: `${MATTER}/court-bundler-output/Agreed Bundle v1.pdf` },
  pageCount: 9,
  record: {
    bundle: 'agreed',
    settings: { cover: true },
    index: { firstPage: 2, pageCount: 1 },
    details: { court: 'IN THE STATE COURTS (synthetic)' },
    bundleDate: '2026-09-01',
    scope: '',
    entries: [
      { no: 1, description: 'Letter (synthetic)', originalCopy: 'Copy', startPage: 3 },
      { no: 2, description: 'Invoice (synthetic)', originalCopy: 'Original', startPage: 5 },
    ],
  },
  checks: [
    { status: 'pass', ruleId: 'PD-PAGE-1', paragraph: 'para 1', detail: 'Every page is numbered.', quote: 'q1', note: '' },
    { status: 'fail', ruleId: 'PD-PAGE-2', paragraph: 'para 2', detail: 'Page 4 has no number.', quote: 'q2', note: '' },
    { status: 'confirm', ruleId: 'PD-PAGE-3', paragraph: 'para 3', detail: 'A lawyer confirms this.', quote: 'q3', note: '' },
  ],
};

// What buildExhibitSet gives.
const EXHIBITS = {
  build: 'b2',
  files: { pdf: `${MATTER}/court-bundler-output/Exhibits of Test Alpha Kappa v1.pdf`, marksTxt: `${MATTER}/court-bundler-output/Exhibits of Test Alpha Kappa v1 marks.txt` },
  pageCount: 7,
  record: { deponent: 'Test Alpha Kappa', initials: 'TAK', oath: 'affirmed', date: '', exhibits: [{ nature: 'Synthetic exhibit 1', reference: 'para 3' }] },
  contents: { firstPage: 4, pageCount: 1 },
  marks: [{ mark: 'TAK-1', dividerPage: 5, firstPage: 6, lastPage: 7 }],
  next: 'TAK-2',
  checks: [{ status: 'pass', ruleId: 'PD-EX-1', paragraph: 'para 9', detail: 'Each exhibit has a dividing sheet.', quote: 'q', note: '' }],
};

const HASH = ['a'.repeat(64), 'b'.repeat(64)];
const facts = (world) => ({
  where: { matter: world.matter, output: world.matter ? `${world.matter}/court-bundler-output` : null, cache: '/c', logs: '/l', electron: '/e' },
  files: world.matter ? world.files : [],
  blocked: { count: world.blocked.length, requests: world.blocked },
  mainBlocked: { count: 0, calls: [] },
  versions: { app: '0.1.0', electron: '44.5.1' },
  electronCheck: { file: '/e/electron.exe', pinned: 'd'.repeat(64), actual: 'd'.repeat(64), result: "matches the pinned hash of Electron's electron.exe" },
});

const SCREEN = {
  packages: [
    { name: 'pdf-lib', version: '1.17.1', licence: 'MIT', note: '', texts: [{ file: 'LICENSE.md', text: 'MIT text' }] },
    { name: 'pako', version: '1.0.11', licence: '(MIT AND Zlib)', note: 'The app takes the MIT option.', texts: [{ file: 'LICENSE', text: 'pako text' }] },
  ],
  failures: [],
  fonts: [{ name: 'Geist', licence: 'OFL-1.1', files: ['app/renderer/fonts/geist/Geist[wght].ttf'], texts: [{ file: 'OFL.txt', text: 'OFL text' }] }],
  fontFailures: [],
  electron: { licence: { file: 'LICENSE', text: 'Electron text' }, credits: { file: 'LICENSES.chromium.html', url: 'app://ui/licences/chromium.html', size: 10 } },
};

// The world a page of these tests runs in, and its calls answered as the main
// process answers them. A test changes the world to change an answer.
function world(over = {}) {
  return {
    matter: null,
    next: MATTER,
    fields: FIELDS,
    files: [
      { file: 'court-bundler-output/Agreed Bundle v1.pdf', size: 1234567, modified: '2026-10-23T01:02:03.000Z', sha256: HASH[0] },
      { file: '.court-bundler/events/e1.json', size: 1, modified: '2026-10-23T01:02:04.000Z', sha256: HASH[1] },
    ],
    blocked: [],
    panel: null,
    bundle: () => ok(BUNDLE),
    exhibits: () => ok(EXHIBITS),
    licences: () => ok(SCREEN),
    ...over,
  };
}

function answers(w) {
  return {
    chooseMatter: () => {
      if (w.next) w.matter = w.next;
      return ok({ matter: w.next });
    },
    openMatter: () => ok({ state: { fields: w.fields } }),
    openUsers: () => ok({ state: { users: {} }, acting: null }),
    // The Deadlines screen reads this when a matter is chosen (build issue 204), and wants a matter with no proposal.
    readDeadlines: () => ok({ lock: null, calendar: { from: '2026-11-01', to: '2027-12-31', added: 0, notice: 'A notice (synthetic).', issues: [] }, issues: [], proposals: [] }),
    profile: () => ok({ id: 'STATE-CIVIL-EFS', name: 'State Courts civil list', sources: [] }),
    panelFacts: () => (w.panel ? w.panel() : ok(facts(w))),
    proposeOrder: (page, request) => ok({ order: request.documents.map((d) => ({ id: d.id, section: null })) }),
    buildBundle: () => w.bundle(),
    buildExhibitSet: () => w.exhibits(),
    licences: () => w.licences(),
  };
}

// A page with a matter open, as after "Choose matter folder".
async function opened(w = world()) {
  const page = boot(answers(w));
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  return { page, w };
}

// What a node shows as text: its own, or its children's in order.
const shown = (node) => (typeof node === 'string' ? node : node.text || node.children.map(shown).join(''));
const buttons = (page, id) => page.under(id).filter((n) => n.tag === 'button');
// A list's items as the texts of their parts, in order.
const items = (page, id) => buttons(page, id).map((b) => b.children.map(shown));
// The item of a list a person sees as opened, and the one Tab reaches.
const current = (list) => list.filter((b) => b.getAttribute('aria-current') === 'true').map((b) => b.id);
const stops = (list) => list.filter((b) => b.tabIndex === 0).map((b) => b.id);
const picks = (page, kind) => [page.element(`${kind}-new`), ...buttons(page, `${kind}-saved`)];
// The items of the licences list, over its three groups. The stand-in holds no
// tree of index.html's own elements, so each group is read by its own id.
const licences = (page) => ['packages', 'fonts', 'runtime'].flatMap((id) => buttons(page, id));
// Which of a screen's states is on show.
const state = (page, screen, states) => states.filter((s) => !page.element(`${screen}-${s}`).hidden);
const BUILD = ['empty', 'working', 'failed', 'built'];
const READ = ['working', 'failed', 'done'];
const LICENCE = ['working', 'failed', 'empty', 'done'];
// A table the script made: its head's cells, and each row's cells, as text.
const head = (table) => table.tHead.children[0].children.map(shown);
const rows = (table) => table.children.find((n) => n.tag === 'tbody').children.map((tr) => tr.children.map(shown));
const tables = (page, id) => page.under(id).filter((n) => n.tag === 'table');
const captions = (page, id) => page.element(id).children.filter((n) => n.tag === 'h4').map(shown);
// A <dl> the script made under an element, as { term: value }.
function made(page, id) {
  const dl = page.under(id).find((n) => n.tag === 'dl');
  return Object.fromEntries(Array.from({ length: dl.children.length / 2 }, (_, i) => [dl.children[2 * i].text, dl.children[2 * i + 1].text]));
}

// ---- The Bundle screen ----

test('edge 1: the Bundle screen lists the saved inputs of the matter under "New bundle", which is opened first, on an empty form with nothing built', async () => {
  const { page } = await opened();
  await page.press('show-bundle');
  assert.deepEqual(page.shown(), ['bundle']);
  assert.deepEqual(items(page, 'bundle-saved'), [['agreed-two', 'Agreed bundle, 2 documents'], ['leaves', 'Disputed bundle, 1 document']]);
  assert.equal(page.element('bundle-saved-count').text, '2');
  assert.equal(page.element('bundle-saved-note').hidden, true);
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-new']);
  assert.deepEqual(stops(picks(page, 'bundle')), ['bundle-new'], 'Tab enters the list at the opened item, once');
  assert.equal(page.element('bundle-name').text, 'New bundle');
  assert.equal(page.element('bundle-documents').children.length, 0);
  assert.deepEqual(state(page, 'bundle', BUILD), ['empty']);
  assert.equal(page.element('bundle-show').disabled, true);
});

test('edge 1: opening a saved input fills the form from it and names the detail after it, and "New bundle" empties the form again', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.deepEqual(stops(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.equal(page.element('bundle-name').text, 'agreed-two');
  assert.equal(page.element('bundle-kind').value, 'agreed');
  assert.equal(page.element('bundle-detail-court').value, 'IN THE STATE COURTS (synthetic)');
  assert.equal(page.element('bundle-documents').children.length, 2);
  // The order of the documents is asked for, for the form as it now is.
  assert.equal(page.given('proposeOrder').at(-1)[0].documents.length, 2);
  assert.equal(buttons(page, 'bundle-order').length, 4, 'Move up and Move down for each of the two documents');
  assert.deepEqual(state(page, 'bundle', BUILD), ['empty']);
  await page.press('bundle-new');
  await page.settle();
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-new']);
  assert.equal(page.element('bundle-name').text, 'New bundle');
  assert.equal(page.element('bundle-documents').children.length, 0);
  assert.equal(page.element('bundle-detail-court').value, '');
  assert.equal(page.element('status').text, 'The form is empty.');
});

test('edge 9: in the list of saved inputs the arrow keys, Home and End move the focus and open nothing, and Enter and Tab are left to the button', async () => {
  const { page } = await opened();
  const at = () => page.document.activeElement.id;
  assert.equal(page.key('bundle-picks', 'bundle-new', 'ArrowDown'), true);
  assert.equal(at(), 'bundle-saved-0');
  assert.equal(page.key('bundle-picks', 'bundle-saved-0', 'End'), true);
  assert.equal(at(), 'bundle-saved-1');
  assert.equal(page.key('bundle-picks', 'bundle-saved-1', 'ArrowDown'), false, 'the last item has no next');
  assert.equal(at(), 'bundle-saved-1');
  assert.equal(page.key('bundle-picks', 'bundle-saved-1', 'ArrowUp'), true);
  assert.equal(at(), 'bundle-saved-0');
  assert.equal(page.key('bundle-picks', 'bundle-saved-0', 'Home'), true);
  assert.equal(at(), 'bundle-new');
  assert.deepEqual(stops(picks(page, 'bundle')), ['bundle-new'], 'Tab comes back to the item the keys last reached');
  for (const key of ['Enter', ' ', 'Tab']) assert.equal(page.key('bundle-picks', 'bundle-saved-0', key), false, key);
  // The focus moved over every item, and none was opened.
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-new']);
  assert.equal(page.element('bundle-documents').children.length, 0);
  assert.equal(page.count('proposeOrder'), 1, 'only the one the open of the matter asked');
});

// Moment 1 as docs/building.md words it: choose the saved input in "Saved
// inputs", press "Fill the form".
test('edge 6: "Fill the form" opens the saved input the arrow keys last reached, says beforehand which that is, and puts back what the opened one holds', async () => {
  const { page } = await opened();
  await page.press('show-bundle');
  assert.equal(page.element('bundle-fill-what').text, 'Empties the form, for a new bundle.');
  page.key('bundle-picks', 'bundle-new', 'ArrowDown');
  assert.equal(page.element('bundle-fill-what').text, 'Fills the form from agreed-two.');
  assert.deepEqual(stops(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-new'], 'not opened yet');
  await page.press('bundle-fill');
  await page.settle();
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.equal(page.element('bundle-name').text, 'agreed-two');
  assert.equal(page.element('bundle-documents').children.length, 2);
  assert.equal(page.element('status').text, 'The form holds the saved inputs.');
  // A field changed by hand, then "Fill the form" again and the line's
  // "Discard the changes" (ruling 12): the saved input is put back.
  page.element('bundle-detail-court').value = 'changed by hand';
  await page.press('bundle-fill');
  await page.press('bundle-unsaved-go');
  assert.equal(page.element('bundle-detail-court').value, 'IN THE STATE COURTS (synthetic)');
  // The keys reach "New bundle", and "Fill the form" empties the form.
  page.key('bundle-picks', 'bundle-saved-0', 'Home');
  assert.equal(page.element('bundle-fill-what').text, 'Empties the form, for a new bundle.');
  await page.press('bundle-fill');
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-new']);
  assert.equal(page.element('bundle-documents').children.length, 0);
  assert.equal(page.element('status').text, 'The form is empty.');
  // The Exhibit set screen's button does the same.
  await page.press('show-exhibits');
  assert.equal(page.element('exhibits-fill-what').text, 'Empties the form, for a new exhibit set.');
  page.key('exhibits-picks', 'exhibits-new', 'End');
  assert.equal(page.element('exhibits-fill-what').text, 'Fills the form from aff-one.');
  await page.press('exhibits-fill');
  assert.deepEqual(current(picks(page, 'exhibits')), ['exhibits-saved-0']);
  assert.equal(page.element('exhibits-deponent').value, 'Test Alpha Kappa');
});

// Ruling 12 (5), from build issue 203 ruling 10: a form with changes typed in it
// that no build has used is not replaced without a word. Opening an item, "New
// bundle" or "Fill the form" first shows a line in the form that says what is
// lost, with a button that keeps the form and one that goes on. No modal.
const unsaved = (page, kind) => ({ shown: !page.element(`${kind}-unsaved`).hidden, says: page.element(`${kind}-unsaved-what`).text, focus: page.document.activeElement && page.document.activeElement.id });
const AGREED = 'The form holds changes that no bundle was built from. Filling the form from agreed-two replaces what it holds, and the changes are lost.';
const FRESH = 'The form holds changes that no bundle was built from. A new bundle empties the form, and the changes are lost.';

test('ruling 12: with changes typed in the Bundle form and not yet built, "New bundle" first shows a line in the form that says what is lost, and "Keep the form" keeps every change', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  assert.equal(unsaved(page, 'bundle').shown, false, 'the line shows only when there is something to lose');
  page.element('bundle-detail-court').value = 'typed by hand';
  const asked = page.count('proposeOrder');
  page.element('bundle-new').focus();
  await page.press('bundle-new');
  assert.deepEqual(unsaved(page, 'bundle'), { shown: true, says: FRESH, focus: 'bundle-unsaved-keep' });
  // Nothing has happened to the form yet.
  assert.equal(page.element('bundle-detail-court').value, 'typed by hand');
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.equal(page.element('bundle-name').text, 'agreed-two');
  assert.equal(page.element('bundle-documents').children.length, 2);
  assert.equal(page.count('proposeOrder'), asked);
  await page.press('bundle-unsaved-keep');
  assert.deepEqual(unsaved(page, 'bundle'), { shown: false, says: FRESH, focus: 'bundle-new' });
  assert.equal(page.element('bundle-detail-court').value, 'typed by hand');
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
});

test('ruling 12: "Discard the changes" goes on with the action the line was shown for, from an item, from "New bundle" and from "Fill the form", and says on the line which it is', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  // A changed row is a change, as a changed field is.
  page.under('bundle-documents').find((n) => n.dataset.key === 'description').value = 'Letter, typed again';
  await page.press('bundle-fill');
  assert.deepEqual(unsaved(page, 'bundle'), { shown: true, says: AGREED, focus: 'bundle-unsaved-keep' });
  await page.press('bundle-unsaved-go');
  await page.settle();
  assert.equal(unsaved(page, 'bundle').shown, false);
  assert.equal(page.under('bundle-documents').find((n) => n.dataset.key === 'description').value, 'Letter (synthetic)');
  assert.equal(page.element('status').text, 'The form holds the saved inputs.');
  page.element('bundle-detail-court').value = 'typed by hand';
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').says, FRESH);
  // The line follows the last action pressed: an item pressed while it shows.
  await page.press('bundle-saved-0');
  assert.equal(unsaved(page, 'bundle').says, AGREED);
  await page.press('bundle-new');
  await page.press('bundle-unsaved-go');
  await page.settle();
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-new']);
  assert.equal(page.element('bundle-detail-court').value, '');
  assert.equal(page.element('status').text, 'The form is empty.');
  assert.equal(page.document.activeElement.id, 'bundle-new', 'the focus goes back to what was pressed');
});

test('ruling 12: the action goes on at once when the form holds no change, when a change was put back by hand, and once the form has been built', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, false);
  assert.equal(page.element('bundle-name').text, 'New bundle');
  await page.press('bundle-saved-0');
  page.element('bundle-detail-court').value = 'typed by hand';
  page.element('bundle-detail-court').value = 'IN THE STATE COURTS (synthetic)';
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, false, 'a change typed and then undone loses nothing');
  await page.press('bundle-saved-0');
  page.element('bundle-detail-court').value = 'typed by hand';
  await page.press('bundle-build');
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, false, 'what was built from the form is kept in the build');
  assert.equal(page.element('bundle-name').text, 'New bundle');
});

test('ruling 12: a change typed while a build runs is not in what it built, so the line shows for it once the build is done', async () => {
  const later = deferred();
  const { page } = await opened(world({ bundle: () => later.promise }));
  await page.press('bundle-saved-0');
  await page.settle();
  const building = page.press('bundle-build');
  await page.settle();
  assert.deepEqual(state(page, 'bundle', BUILD), ['working']);
  page.element('bundle-detail-court').value = 'typed while it builds';
  later.give(ok(BUNDLE));
  await building;
  assert.deepEqual(state(page, 'bundle', BUILD), ['built']);
  await page.press('bundle-new');
  assert.deepEqual(unsaved(page, 'bundle'), { shown: true, says: FRESH, focus: 'bundle-unsaved-keep' });
});

// Review-220, R2: the Order list is in the form, and the build follows it, so an
// order that Move up or Move down changed counts as a change typed in the form.
const orderIds = (page) => buttons(page, 'bundle-order').filter((b) => b.id.startsWith('order-up-')).map((b) => b.id.slice('order-up-'.length));

test('review-220, R2: an order changed by Move down and nothing else shows the line before "New bundle" or "Fill the form", and moved back it shows none', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  assert.deepEqual(orderIds(page), ['1', '2']);
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, false, 'the order as proposed is not a change');
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('order-down-1');
  assert.deepEqual(orderIds(page), ['2', '1']);
  await page.press('bundle-new');
  assert.deepEqual(unsaved(page, 'bundle'), { shown: true, says: FRESH, focus: 'bundle-unsaved-keep' });
  await page.press('bundle-unsaved-keep');
  assert.deepEqual(orderIds(page), ['2', '1'], 'kept');
  await page.press('bundle-fill');
  assert.equal(unsaved(page, 'bundle').shown, true);
  // Discarded, the form is filled again with the order the engine proposes, and
  // that order, which comes after the fill, is no change.
  await page.press('bundle-unsaved-go');
  await page.settle();
  assert.deepEqual(orderIds(page), ['1', '2']);
  await page.press('bundle-fill');
  assert.equal(unsaved(page, 'bundle').shown, false, 'the proposed order is not a change');
  await page.settle();
  // Moved and moved back, the form is as it was filled, so nothing is lost.
  await page.press('order-down-1');
  await page.press('order-up-1');
  assert.deepEqual(orderIds(page), ['1', '2']);
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, false);
  assert.equal(page.element('bundle-name').text, 'New bundle');
});

test('review-220, R2: an order built from is not a change, and one moved while the build runs still is', async () => {
  const later = deferred();
  const { page } = await opened(world({ bundle: () => later.promise }));
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('order-down-1');
  const building = page.press('bundle-build');
  await page.settle();
  await page.press('order-down-2');
  assert.deepEqual(orderIds(page), ['1', '2']);
  later.give(ok(BUNDLE));
  await building;
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, true, 'the move after the build began was not built from');
  await page.press('bundle-unsaved-keep');
  await page.press('order-down-1');
  assert.deepEqual(orderIds(page), ['2', '1']);
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, false, 'the order as it stood when the build began is what was built from');
});

test('ruling 12: a build started while the line shows uses the changes, so the line goes, and "Remove" on a row takes it off at once as before', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  page.element('bundle-detail-court').value = 'typed by hand';
  await page.press('bundle-new');
  assert.equal(unsaved(page, 'bundle').shown, true);
  await page.press('bundle-build');
  assert.equal(unsaved(page, 'bundle').shown, false);
  assert.deepEqual(state(page, 'bundle', BUILD), ['built']);
  const remove = buttons(page, 'bundle-documents').find((b) => b.getAttribute('aria-label') === 'Remove row 1');
  await page.press(remove.id || (remove.id = 'remove-row-1'));
  assert.equal(page.element('bundle-documents').children.length, 1);
  assert.equal(unsaved(page, 'bundle').shown, false);
});

test('ruling 12: the Exhibit set form shows the same line, in its own words, before an item fills it, and keeps or replaces what was typed', async () => {
  const { page } = await opened();
  await page.press('show-exhibits');
  await page.press('exhibits-saved-0');
  page.element('exhibits-deponent').value = 'Test Alpha Kappa, typed';
  await page.press('exhibits-new');
  assert.deepEqual(unsaved(page, 'exhibits'), { shown: true, says: 'The form holds changes that no exhibit set was built from. A new exhibit set empties the form, and the changes are lost.', focus: 'exhibits-unsaved-keep' });
  await page.press('exhibits-unsaved-keep');
  assert.equal(page.element('exhibits-deponent').value, 'Test Alpha Kappa, typed');
  await page.press('exhibits-fill');
  assert.equal(unsaved(page, 'exhibits').says, 'The form holds changes that no exhibit set was built from. Filling the form from aff-one replaces what it holds, and the changes are lost.');
  await page.press('exhibits-unsaved-go');
  assert.equal(page.element('exhibits-deponent').value, 'Test Alpha Kappa');
  assert.equal(unsaved(page, 'exhibits').shown, false);
});

// Ruling 12 (6), from build issue 203 ruling 10: the Bundle form shows the column
// of its own bundle kind only, so the Description field has the room.
const columns = (page) => page.element('bundle-documents-head').children[0].children.filter((th) => !th.hidden).map(shown);
const cells = (page, key) => page.element('bundle-documents').children.map((tr) => tr.children.find((td) => td.children.some((c) => c.dataset && c.dataset.key === key)));
const changeKind = (page, value) => {
  page.element('bundle-kind').value = value;
  return Promise.all((page.element('bundle-kind').listeners.change || []).map((l) => l({ target: page.element('bundle-kind') })));
};

test("ruling 12: the Bundle form shows Party on a disputed bundle and \"Authenticity disputed by\" on an agreed one, a value in the hidden column comes back when the kind changes back, and the build is sent the columns of its kind only", async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  assert.deepEqual(columns(page), ['No.', 'File', 'Description', 'Date', 'Original/Copy', 'Authenticity disputed by', '']);
  assert.deepEqual(cells(page, 'party').map((td) => td.hidden), [true, true]);
  assert.deepEqual(cells(page, 'authenticityDisputedBy').map((td) => td.hidden), [false, false]);
  cells(page, 'authenticityDisputedBy')[1].children[0].value = 'Defendant';
  await changeKind(page, 'disputed');
  assert.deepEqual(columns(page), ['No.', 'File', 'Description', 'Date', 'Original/Copy', 'Party', '']);
  assert.deepEqual(cells(page, 'party').map((td) => td.hidden), [false, false]);
  assert.deepEqual(cells(page, 'authenticityDisputedBy').map((td) => td.hidden), [true, true]);
  cells(page, 'party')[1].children[0].value = 'Claimant';
  await changeKind(page, 'agreed');
  assert.deepEqual(columns(page), ['No.', 'File', 'Description', 'Date', 'Original/Copy', 'Authenticity disputed by', '']);
  assert.equal(cells(page, 'authenticityDisputedBy')[1].children[0].value, 'Defendant');
  // A row removed draws the rows again, each in the columns of the kind.
  const remove = buttons(page, 'bundle-documents').find((b) => b.getAttribute('aria-label') === 'Remove row 1');
  await page.press(remove.id || (remove.id = 'remove-row-1'));
  assert.deepEqual(columns(page), ['No.', 'File', 'Description', 'Date', 'Original/Copy', 'Authenticity disputed by', '']);
  assert.deepEqual(cells(page, 'party').map((td) => td.hidden), [true]);
  await changeKind(page, 'disputed');
  assert.equal(cells(page, 'party')[0].children[0].value, 'Claimant');
  // The build is sent the fields of the bundle's kind only (review-220, R1), so
  // the hidden "Authenticity disputed by" of this disputed bundle is not sent.
  await page.press('bundle-build');
  const request = JSON.parse(JSON.stringify(page.given('buildBundle').at(-1)[0]));
  assert.deepEqual(request.documents.map((d) => ({ party: d.party, hasMark: 'authenticityDisputedBy' in d })), [{ party: 'Claimant', hasMark: false }]);
  assert.equal(request.bundle, 'disputed');
});

// Review-220, R1: the engine refuses a disputed bundle's document that has an
// "Authenticity disputed by" and an agreed bundle's that has a Party, so a value
// the form hides is sent in neither the build nor the order's request. It stays
// in its field and comes back when the kind changes back.
const PARTY = (d) => 'party' in d;
const MARK = (d) => 'authenticityDisputedBy' in d;
// The last call's argument, as plain data of this realm (the page's arrays are its own).
const lastArgument = (page, call) => JSON.parse(JSON.stringify(page.given(call).at(-1)[0]));
const proposed = (page) => lastArgument(page, 'proposeOrder');

test('review-220, R1: a disputed form with a Party on each row, changed to agreed, is ordered and built with no Party, and each Party comes back when the kind changes back', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  await changeKind(page, 'disputed');
  cells(page, 'party').forEach((td, i) => {
    td.children[0].value = ['Claimant', 'Defendant'][i];
  });
  await changeKind(page, 'agreed');
  await page.settle();
  assert.deepEqual(cells(page, 'party').map((td) => [td.hidden, td.children[0].value]), [[true, 'Claimant'], [true, 'Defendant']], 'hidden, and still in its field');
  cells(page, 'authenticityDisputedBy').forEach((td) => {
    td.children[0].value = 'Claimant';
  });
  assert.equal(proposed(page).bundle, 'agreed');
  assert.deepEqual(proposed(page).documents.map(PARTY), [false, false], 'the order is asked for with no Party');
  await page.press('bundle-build');
  const request = lastArgument(page, 'buildBundle');
  assert.equal(request.bundle, 'agreed');
  assert.deepEqual(request.documents.map(PARTY), [false, false], 'the build is sent no Party');
  assert.deepEqual(request.documents.map((d) => d.authenticityDisputedBy), ['Claimant', 'Claimant']);
  await changeKind(page, 'disputed');
  await page.settle();
  assert.deepEqual(cells(page, 'party').map((td) => [td.hidden, td.children[0].value]), [[false, 'Claimant'], [false, 'Defendant']]);
  assert.deepEqual(proposed(page).documents.map((d) => d.party), ['Claimant', 'Defendant']);
  assert.deepEqual(proposed(page).documents.map(MARK), [false, false]);
});

test('review-220, R1: an agreed form with an "Authenticity disputed by" on a row, changed to disputed, is ordered and built with none, and it comes back when the kind changes back', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  cells(page, 'authenticityDisputedBy')[0].children[0].value = 'Defendant';
  await changeKind(page, 'disputed');
  await page.settle();
  assert.deepEqual(cells(page, 'authenticityDisputedBy').map((td) => [td.hidden, td.children[0].value]), [[true, 'Defendant'], [true, '']], 'hidden, and still in its field');
  assert.equal(proposed(page).bundle, 'disputed');
  assert.deepEqual(proposed(page).documents.map(MARK), [false, false], 'the order is asked for with no mark');
  cells(page, 'party').forEach((td, i) => {
    td.children[0].value = ['Claimant', 'Defendant'][i];
  });
  await page.press('bundle-build');
  const request = lastArgument(page, 'buildBundle');
  assert.equal(request.bundle, 'disputed');
  assert.deepEqual(request.documents.map(MARK), [false, false], 'the build is sent no mark');
  assert.deepEqual(request.documents.map((d) => d.party), ['Claimant', 'Defendant']);
  await changeKind(page, 'agreed');
  await page.settle();
  assert.deepEqual(cells(page, 'authenticityDisputedBy').map((td) => [td.hidden, td.children[0].value]), [[false, 'Defendant'], [false, '']]);
  assert.deepEqual(proposed(page).documents.map(PARTY), [false, false]);
});

test('edge 5: a build of the bundle goes from empty to working, where a second press starts no second build, to built with its index and its checks', async () => {
  const build = deferred();
  const { page } = await opened(world({ bundle: () => build.promise }));
  await page.press('bundle-saved-0');
  await page.settle();
  const pressed = page.press('bundle-build');
  await page.settle();
  assert.deepEqual(state(page, 'bundle', BUILD), ['working']);
  assert.equal(page.element('bundle-working-what').text, 'Court Bundler is reading 2 documents and writing the bundle. Its index and its checks show here when it is done.');
  assert.equal(page.element('status').text, 'Building the bundle.');
  assert.equal(page.element('bundle-show').disabled, true);
  // The detail is scrolled to the buttons that build, where the state shows.
  assert.equal(page.element('bundle-detail').scrollTop, 'the top of #bundle-run');
  // The second press is not waited for, so a second build would be counted and not waited for.
  const again = page.press('bundle-build');
  await page.settle();
  assert.equal(page.count('buildBundle'), 1, 'one build');
  await again;
  assert.equal(page.element('status').text, 'A bundle is being built. Its index and its checks show when it is done.');
  // Another item is not opened while the build runs, so the form stays the one that is being built.
  await page.press('bundle-new');
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.equal(page.element('bundle-documents').children.length, 2);
  assert.deepEqual(state(page, 'bundle', BUILD), ['working']);
  build.give(ok(BUNDLE));
  await pressed;
  assert.deepEqual(state(page, 'bundle', BUILD), ['built']);
  // One of the three checks fails, which the status line says too.
  assert.equal(page.element('status').text, 'Built Agreed Bundle v1.pdf. 1 check fails.');
  assert.equal(page.element('bundle-show').disabled, false);
  assert.deepEqual(made(page, 'bundle-built'), {
    Checks: '1 fail, 1 pass, 1 confirm',
    File: 'Agreed Bundle v1.pdf',
    Form: 'Form 21',
    Pages: '9',
    'Cover page': 'On, page 1',
    Index: 'From page 2, 1 page',
    Court: 'IN THE STATE COURTS (synthetic)',
    'Bundle date': '2026-09-01',
  });
  assert.deepEqual(captions(page, 'bundle-built'), ['Index', 'Checks run on the file as built']);
  const [index, checks] = tables(page, 'bundle-built');
  assert.deepEqual(head(index), ['No.', 'Description', 'Original/Copy', 'Page', 'Party', 'Authenticity disputed by']);
  assert.deepEqual(rows(index), [
    ['1', 'Letter (synthetic)', 'Copy', '3', '', ''],
    ['2', 'Invoice (synthetic)', 'Original', '5', '', ''],
  ]);
  assert.deepEqual(rows(checks), [
    ['pass', 'PD-PAGE-1', 'para 1', 'Every page is numbered.', 'q1', ''],
    ['fail', 'PD-PAGE-2', 'para 2', 'Page 4 has no number.', 'q2', ''],
    ['confirm', 'PD-PAGE-3', 'para 3', 'A lawyer confirms this.', 'q3', ''],
  ]);
});

// Edge case 7, as far as the page's script goes: the stylesheet colours a row
// by its status, so only a check line that fails may carry the status fail.
test('edge 7: in what a build gave, a row of the checks carries its own status, and no row of the index carries one', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('bundle-build');
  const [index, checks] = tables(page, 'bundle-built');
  const body = (table) => table.children.find((n) => n.tag === 'tbody').children;
  assert.deepEqual(body(checks).map((tr) => tr.dataset.status), ['pass', 'fail', 'confirm']);
  assert.deepEqual(body(index).map((tr) => tr.dataset.status), [undefined, undefined]);
  // The status is in an element of its own, which is what takes the colour.
  assert.deepEqual(body(checks).map((tr) => [tr.children[0].children[0].className, tr.children[0].children[0].text]), [['st', 'pass'], ['st', 'fail'], ['st', 'confirm']]);
  // It takes its status from its row and has none of its own, so a row marked a
  // fail by script is drawn as one, which the Windows run does (build issue 203,
  // case 7; fix round 3 of build issue 220).
  assert.deepEqual(body(checks).map((tr) => tr.children[0].children[0].dataset.status), [undefined, undefined, undefined]);
  // The tally of the checks is the first fact of the result, and it is marked
  // a fail while a line fails, so that a fail is not left below the index.
  const tally = (dl) => [dl.children[0].text, dl.children[1].text, dl.children[1].dataset.status, dl.children.slice(2).filter((n) => n.dataset.status).length];
  assert.deepEqual(tally(page.under('bundle-built').find((n) => n.tag === 'dl')), ['Checks', '1 fail, 1 pass, 1 confirm', 'fail', 0]);
});

test('edge 7: the tally of a build with no failing check carries no status, and a checksum check that does not match is marked a fail', async () => {
  const passes = { ...EXHIBITS, checks: EXHIBITS.checks.filter((c) => c.status !== 'fail') };
  const w = world({ exhibits: () => ok(passes) });
  w.panel = () => ok({ ...facts(w), electronCheck: { file: '/e/electron.exe', pinned: 'd'.repeat(64), actual: 'e'.repeat(64), result: "does not match the pinned hash of Electron's electron.exe" } });
  const { page } = await opened(w);
  await page.press('exhibits-saved-0');
  await page.settle();
  await page.press('exhibits-build');
  const dl = page.under('exhibits-built').find((n) => n.tag === 'dl');
  assert.deepEqual([dl.children[0].text, dl.children.filter((n) => n.dataset.status).length], ['Checks', 0]);
  assert.doesNotMatch(page.element('status').text, /fail/);
  await page.press('show-panel');
  const marked = page.element('electron').children.filter((n) => n.dataset.status);
  assert.deepEqual(marked.map((n) => [n.tag, n.text, n.dataset.status]), [['dd', "does not match the pinned hash of Electron's electron.exe", 'fail']]);
  // A check that matches, read next, is not marked.
  w.panel = null;
  await page.press('refresh');
  assert.deepEqual(page.element('electron').children.filter((n) => n.dataset.status), []);
});

test('edge 5: once a bundle is built, opening an item takes what was built off the screen, since it was built from the form before', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['built']);
  await page.press('bundle-new');
  assert.deepEqual(state(page, 'bundle', BUILD), ['empty']);
  assert.equal(page.element('bundle-show').disabled, true);
});

test('edge 5: a bundle that is refused shows why, with the rule it cites, in the failed state and in the status line, and a build that follows can succeed', async () => {
  const w = world({ bundle: () => refused('doc-1.pdf is not a PDF, JPG or PNG file', 'PD-FILE-1') });
  const { page } = await opened(w);
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['failed']);
  assert.equal(page.element('bundle-failed-why').text, 'doc-1.pdf is not a PDF, JPG or PNG file (PD-FILE-1)');
  assert.equal(page.element('status').text, 'doc-1.pdf is not a PDF, JPG or PNG file (PD-FILE-1)');
  assert.equal(page.element('bundle-show').disabled, true);
  assert.equal(page.element('bundle-detail').scrollTop, 'the top of #bundle-run');
  w.bundle = () => ok(BUNDLE);
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['built']);
});

test('edge 5: a build whose call throws ends in the failed state with what it threw, and the next press builds again', async () => {
  const w = world({
    bundle: () => {
      throw new Error('the main process went away (synthetic)');
    },
  });
  const { page } = await opened(w);
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['failed']);
  assert.equal(page.element('bundle-failed-why').text, 'the main process went away (synthetic)');
  w.bundle = () => ok(BUNDLE);
  await page.press('bundle-build');
  assert.equal(page.count('buildBundle'), 2);
  assert.deepEqual(state(page, 'bundle', BUILD), ['built']);
});

test('a saved input whose file leaves the matter is not opened: the status says why, and the form and the opened item stay', async () => {
  const { page } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  await page.press('bundle-saved-1');
  assert.match(page.element('status').text, /outside\.pdf/);
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.equal(page.element('bundle-name').text, 'agreed-two');
  assert.equal(page.element('bundle-documents').children.length, 2);
});

test('a change of matter empties the form and opens "New bundle", and the same matter chosen again, or a choice cancelled, keeps the form and the opened item', async () => {
  const { page, w } = await opened();
  await page.press('bundle-saved-0');
  await page.settle();
  // The same folder chosen again.
  await page.press('choose-matter');
  await page.settle();
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.equal(page.element('bundle-documents').children.length, 2);
  // The dialog cancelled.
  w.next = null;
  await page.press('choose-matter');
  await page.settle();
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-saved-0']);
  assert.equal(page.element('bundle-documents').children.length, 2);
  // Another matter, which holds no saved input.
  w.next = OTHER;
  w.fields = {};
  await page.press('choose-matter');
  await page.settle();
  assert.deepEqual(current(picks(page, 'bundle')), ['bundle-new']);
  assert.equal(page.element('bundle-name').text, 'New bundle');
  assert.equal(page.element('bundle-documents').children.length, 0);
  assert.deepEqual(items(page, 'bundle-saved'), []);
  assert.equal(page.element('bundle-saved-count').text, '0');
  assert.equal(page.element('bundle-saved-note').hidden, false);
  assert.equal(page.element('bundle-saved-note').text, 'This matter holds no saved inputs. Fill the form by hand.');
});

// Ruling 12, L1. A change of matter empties the form while a build runs. What the
// build gives when it ends is for a matter that is no longer open, so none of it
// is shown: not its result, not its refusal, and "Show the PDF" stays off. The
// screen goes to the new matter's empty state, and the status line says nothing
// of the build. The matter chosen again after another is a change as well, since
// the form was emptied twice.
const LATE = {
  bundle: { built: () => ok(BUNDLE), refused: () => refused('The bundle of the old matter was refused.') },
  exhibits: { built: () => ok(EXHIBITS), refused: () => refused('The exhibit set of the old matter was refused.') },
};
for (const kind of ['bundle', 'exhibits']) {
  for (const [how, back] of [['built', false], ['refused', false], ['built', true]]) {
    test(`L1: a ${kind === 'bundle' ? 'bundle' : 'exhibit set'} build that ${how === 'built' ? 'is built' : 'is refused'} after the matter changed${back ? ' and changed back' : ''} shows nothing on the matter now open, and its PDF cannot be shown`, async () => {
      const build = deferred();
      const { page, w } = await opened(world({ [kind]: () => build.promise }));
      await page.press(`${kind}-saved-0`);
      await page.settle();
      const pressed = page.press(`${kind}-build`);
      await page.settle();
      assert.deepEqual(state(page, kind, BUILD), ['working']);
      // Another matter is chosen while the build runs, and the form is its own, empty.
      w.next = OTHER;
      w.fields = {};
      await page.press('choose-matter');
      await page.settle();
      if (back) {
        w.next = MATTER;
        w.fields = FIELDS;
        await page.press('choose-matter');
        await page.settle();
      }
      assert.deepEqual(current(picks(page, kind)), [`${kind}-new`]);
      assert.equal(page.element(`${kind}-name`).text, kind === 'bundle' ? 'New bundle' : 'New exhibit set');
      const said = page.element('status').text;
      // The build ends.
      build.give(LATE[kind][how]());
      await pressed;
      assert.deepEqual(state(page, kind, BUILD), ['empty'], 'the new matter shows its empty state');
      assert.equal(page.element(`${kind}-show`).disabled, true, 'there is no PDF to show');
      assert.equal(page.element(`${kind}-built`).children.length, 0, 'no result is written');
      assert.equal(page.element(`${kind}-failed-why`).text, '', 'no refusal is written');
      assert.equal(page.element('status').text, said, 'the status line says nothing of the build');
      // The build is not one of those of this run, which "Use the bundles built in this run" takes.
      await page.press('check-built');
      assert.equal(page.element('check-files').rows.length, 0);
      // The screen is free again: a press of "Build" starts a build.
      assert.equal(page.count(kind === 'bundle' ? 'buildBundle' : 'buildExhibitSet'), 1);
      w[kind] = () => ok(kind === 'bundle' ? BUNDLE : EXHIBITS);
      await page.press(`${kind}-build`);
      assert.equal(page.count(kind === 'bundle' ? 'buildBundle' : 'buildExhibitSet'), 2, 'a second build is not refused as running');
    });
  }
}

test('edge 5: with no matter open each list of saved inputs says so, and a build is refused in the failed state', async () => {
  const w = world({ bundle: () => refused('No matter folder is open. Choose one with "Choose matter folder" on the Matter screen first.') });
  const page = boot(answers(w));
  await page.settle();
  for (const kind of ['bundle', 'exhibits']) {
    assert.deepEqual(items(page, `${kind}-saved`), [], kind);
    assert.equal(page.element(`${kind}-saved-count`).text, '', kind);
    assert.equal(page.element(`${kind}-saved-note`).text, 'No matter is open. Choose a matter folder on the Matter screen, and its saved inputs are listed here.', kind);
    assert.deepEqual(state(page, kind, BUILD), ['empty'], kind);
  }
  // The start of the app asks for no order, since no form holds a document.
  assert.equal(page.count('proposeOrder'), 0);
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['failed']);
  assert.equal(page.element('bundle-failed-why').text, 'No matter folder is open. Choose one with "Choose matter folder" on the Matter screen first.');
});

// ---- The Exhibit set screen ----

test("edge 2: the Exhibit set screen lists the saved inputs, and opening one fills the form with the deponent and a row for each exhibit", async () => {
  const { page } = await opened();
  await page.press('show-exhibits');
  assert.deepEqual(page.shown(), ['exhibits']);
  assert.deepEqual(items(page, 'exhibits-saved'), [['aff-one', 'Test Alpha Kappa, 1 exhibit']]);
  assert.deepEqual(current(picks(page, 'exhibits')), ['exhibits-new']);
  assert.equal(page.element('exhibits-name').text, 'New exhibit set');
  await page.press('exhibits-saved-0');
  assert.deepEqual(current(picks(page, 'exhibits')), ['exhibits-saved-0']);
  assert.equal(page.element('exhibits-name').text, 'aff-one');
  assert.equal(page.element('exhibits-deponent').value, 'Test Alpha Kappa');
  assert.equal(page.element('exhibits-list').children.length, 1);
  assert.equal(page.element('status').text, 'The form holds the saved inputs.');
  assert.equal(page.key('exhibits-picks', 'exhibits-saved-0', 'ArrowUp'), true);
  assert.equal(page.document.activeElement.id, 'exhibits-new');
});

test("edge 2 and 5: a build of the exhibit set goes from working to built with the contents table, the marks and the deponent's next mark, and its checks", async () => {
  const build = deferred();
  const { page } = await opened(world({ exhibits: () => build.promise }));
  await page.press('exhibits-saved-0');
  const pressed = page.press('exhibits-build');
  await page.settle();
  assert.deepEqual(state(page, 'exhibits', BUILD), ['working']);
  assert.equal(page.element('exhibits-working-what').text, 'Court Bundler is reading 1 exhibit and writing the set. Its marks and its checks show here when it is done.');
  const again = page.press('exhibits-build');
  await page.settle();
  assert.equal(page.count('buildExhibitSet'), 1, 'one build');
  await again;
  assert.equal(page.element('status').text, 'An exhibit set is being built. Its marks and its checks show when it is done.');
  build.give(ok(EXHIBITS));
  await pressed;
  assert.deepEqual(state(page, 'exhibits', BUILD), ['built']);
  assert.equal(page.element('exhibits-show').disabled, false);
  assert.equal(page.element('exhibits-detail').scrollTop, 'the top of #exhibits-run');
  assert.deepEqual(made(page, 'exhibits-built'), {
    Checks: '1 pass',
    File: 'Exhibits of Test Alpha Kappa v1.pdf',
    'Mark-to-page table': 'Exhibits of Test Alpha Kappa v1 marks.txt',
    Pages: '7',
    Deponent: 'Test Alpha Kappa',
    Initials: 'TAK',
    'Sworn or affirmed': 'affirmed',
    Date: 'None entered',
    'Contents table': 'From page 4, 1 page',
    'Next mark for Test Alpha Kappa': 'TAK-2',
  });
  assert.deepEqual(captions(page, 'exhibits-built'), ['Exhibits', 'Checks run on the set as built']);
  const [marks, checks] = tables(page, 'exhibits-built');
  assert.deepEqual(rows(marks), [['TAK-1', '5', '6 to 7', 'Synthetic exhibit 1', 'para 3']]);
  assert.deepEqual(rows(checks), [['pass', 'PD-EX-1', 'para 9', 'Each exhibit has a dividing sheet.', 'q', '']]);
  assert.equal(page.element('status').text, 'Built Exhibits of Test Alpha Kappa v1.pdf. The next mark for Test Alpha Kappa is TAK-2.');
});

test('edge 5: an exhibit set that is refused shows why in the failed state and in the status line', async () => {
  const { page } = await opened(world({ exhibits: () => refused('The affidavit names no deponent.', 'PD-EX-9') }));
  await page.press('exhibits-saved-0');
  await page.press('exhibits-build');
  assert.deepEqual(state(page, 'exhibits', BUILD), ['failed']);
  assert.equal(page.element('exhibits-failed-why').text, 'The affidavit names no deponent. (PD-EX-9)');
  assert.equal(page.element('status').text, 'The affidavit names no deponent. (PD-EX-9)');
  assert.equal(page.element('exhibits-show').disabled, true);
});

// Edge case 8 on the page, for the two screens with a form: a saved input and
// a file named in Malay, Tamil and Chinese show by that name, whole, in the
// list, at the head of the detail and in the form's rows. The fonts that draw
// them are read in Electron (screens-electron.test.js).
const SCRIPTS = ['Surat perjanjian (synthetic)', 'ஒப்பந்தம் (synthetic)', '合同副本 (synthetic)'];
test('edge 8: a saved input and a file named in Malay, Tamil or Chinese show by that name in the list, at the head of the detail and in the rows of the Bundle and Exhibit set forms', async () => {
  const fields = {};
  for (const name of SCRIPTS) {
    fields[`input.bundle.${name}`] = { value: { bundle: 'agreed', documents: SCRIPTS.map((n) => ({ file: `docs/${n}.pdf`, description: n })) } };
    fields[`input.exhibits.${name}`] = { value: { affidavit: name, deponent: 'Test Alpha Kappa', exhibits: SCRIPTS.map((n) => ({ file: `exhibits/${n}.pdf`, nature: n })) } };
  }
  const { page } = await opened(world({ fields }));
  for (const [kind, rows, show] of [['bundle', 'bundle-documents', 'show-bundle'], ['exhibits', 'exhibits-list', 'show-exhibits']]) {
    await page.press(show);
    const listed = items(page, `${kind}-saved`).map((i) => i[0]);
    assert.deepEqual([...listed].sort(), [...SCRIPTS].sort(), kind);
    for (const [at, name] of listed.entries()) {
      await page.press(`${kind}-saved-${at}`);
      await page.settle();
      assert.equal(page.element(`${kind}-name`).text, name, kind);
      const shownRows = page.element(rows).children.map(shown);
      assert.equal(shownRows.length, 3, kind);
      SCRIPTS.forEach((n, i) => assert.ok(shownRows[i].includes(`${n}.pdf`), `${kind}: row ${i + 1} shows ${n}.pdf, and it shows ${JSON.stringify(shownRows[i])}`));
    }
  }
});

// ---- The data panel ----

test('edge 5: the data panel shows that it is reading until the first facts come, and with no matter open it says there is no file to list', async () => {
  const page = boot(answers(world()));
  assert.deepEqual(state(page, 'panel', READ), ['working']);
  assert.equal(page.element('panel-working-what').text, 'Reading this PC.');
  await page.settle();
  assert.deepEqual(state(page, 'panel', READ), ['done']);
  assert.deepEqual(items(page, 'files'), []);
  assert.equal(page.element('files-count').text, '0');
  assert.equal(page.element('files-note').hidden, false);
  assert.equal(page.element('files-note').text, 'No matter is open, so there is no file to list. Choose a matter folder on the Matter screen.');
  assert.equal(page.element('panel-file').hidden, true);
  assert.equal(page.facts('where')['Matter folder'], 'No matter open');
});

test('edge 5 (ruling 8): with a matter open that the app has written no file for, the data panel\'s list says so, and this PC\'s facts stay on show', async () => {
  const { page } = await opened(world({ files: [] }));
  await page.press('show-panel');
  assert.deepEqual(state(page, 'panel', READ), ['done']);
  assert.deepEqual(items(page, 'files'), []);
  assert.equal(page.element('files-count').text, '0');
  assert.equal(page.element('files-note').hidden, false);
  assert.equal(page.element('files-note').text, 'The app has written no file for this matter yet.');
  assert.equal(page.element('panel-file').hidden, true);
  // Ruling 3 keeps every fact: where the data lives, the checksum check and the blocked counts.
  assert.equal(page.facts('where')['Matter folder'], MATTER);
  assert.equal(page.facts('electron')['Checksum check'], "matches the pinned hash of Electron's electron.exe");
  assert.equal(page.element('blocked-count').text, "0 requests blocked by the session's filter.");
});

test('edge 3: the data panel shows where the data lives, each file written with its hash, the checksum check and the count of blocked requests, and the opened file in the detail', async () => {
  const { page } = await opened(world({ blocked: [{ url: 'https://example.invalid/a.js', time: '2026-10-23T01:02:04.000Z' }] }));
  await page.press('show-panel');
  assert.deepEqual(page.shown(), ['panel']);
  assert.deepEqual(state(page, 'panel', READ), ['done']);
  assert.deepEqual(items(page, 'files'), [
    ['court-bundler-output/Agreed Bundle v1.pdf', '1,234,567 bytes', '2026-10-23T01:02:03.000Z', HASH[0]],
    ['.court-bundler/events/e1.json', '1 byte', '2026-10-23T01:02:04.000Z', HASH[1]],
  ]);
  assert.equal(page.element('files-count').text, '2');
  assert.equal(page.element('files-note').hidden, true);
  assert.deepEqual(page.facts('where'), { 'Matter folder': MATTER, 'Output folder': `${MATTER}/court-bundler-output`, 'Local cache': '/c', 'Diagnostic log': '/l', "Electron's own data": '/e' });
  assert.deepEqual(page.facts('electron'), { 'App version': '0.1.0', 'Electron version': '44.5.1', 'electron.exe': '/e/electron.exe', 'Checksum check': "matches the pinned hash of Electron's electron.exe", 'Pinned SHA-256': 'd'.repeat(64), 'SHA-256 now': 'd'.repeat(64) });
  assert.equal(page.element('blocked-count').text, "1 request blocked by the session's filter.");
  assert.deepEqual(page.element('blocked').children.map(shown), ['2026-10-23T01:02:04.000Z https://example.invalid/a.js']);
  assert.equal(page.element('blocked').hidden, false);
  assert.equal(page.element('main-blocked-count').text, '0 calls stopped in the main process.');
  assert.equal(page.element('main-blocked').hidden, true);
  // No file is opened by the read, so the detail starts with the facts of this
  // PC, which the panel is read for. Tab reaches the first file.
  assert.deepEqual(current(buttons(page, 'files')), []);
  assert.deepEqual(stops(buttons(page, 'files')), ['file-0']);
  assert.equal(page.element('panel-file').hidden, true);
  // A press opens a file: its name and its full path head the detail.
  await page.press('file-0');
  assert.deepEqual(current(buttons(page, 'files')), ['file-0']);
  assert.equal(page.element('panel-file').hidden, false);
  assert.equal(page.element('panel-file-name').text, 'Agreed Bundle v1.pdf');
  assert.deepEqual(page.facts('panel-file-facts'), { File: `${MATTER}/court-bundler-output/Agreed Bundle v1.pdf`, Written: '2026-10-23T01:02:03.000Z', Size: '1,234,567 bytes', 'SHA-256': HASH[0] });
});

test("edge 3a (build issue 237): the page's data panel names the running exe by its file name in the packaged app and in a clone and keeps electron.exe and None with no file", async () => {
  const label = async (file) => {
    const w = world();
    w.panel = () => ok({ ...facts(w), electronCheck: { ...facts(w).electronCheck, file } });
    const { page } = await opened(w);
    await page.press('show-panel');
    assert.deepEqual(state(page, 'panel', READ), ['done']);
    return Object.entries(page.facts('electron')).find(([term]) => /\.exe$/i.test(term));
  };
  assert.deepEqual(await label('C:\\CourtBundler\\Court Bundler.exe'), ['Court Bundler.exe', 'C:\\CourtBundler\\Court Bundler.exe']);
  assert.deepEqual(await label('C:\\dev\\court-bundler\\node_modules\\electron\\dist\\electron.exe'), ['electron.exe', 'C:\\dev\\court-bundler\\node_modules\\electron\\dist\\electron.exe']);
  assert.deepEqual(await label('C:/CourtBundler/Court Bundler.exe'), ['Court Bundler.exe', 'C:/CourtBundler/Court Bundler.exe']);
  assert.deepEqual(await label('C:\\x\\court bundler.exe'), ['court bundler.exe', 'C:\\x\\court bundler.exe']);
  for (const file of [null, '']) assert.deepEqual(await label(file), ['electron.exe', 'None'], String(file));
});

test('edge 9: in the list of files the arrow keys move the focus and open nothing, and a press opens the file in the detail', async () => {
  const { page } = await opened();
  assert.equal(page.key('files', 'file-0', 'ArrowDown'), true);
  assert.equal(page.document.activeElement.id, 'file-1');
  assert.deepEqual(current(buttons(page, 'files')), []);
  assert.equal(page.element('panel-file').hidden, true);
  // A press shows the file at the top of the detail, wherever it was scrolled to.
  page.element('panel-detail').scrollTop = 900;
  await page.press('file-1');
  assert.equal(page.element('panel-detail').scrollTop, 0);
  assert.deepEqual(current(buttons(page, 'files')), ['file-1']);
  assert.deepEqual(stops(buttons(page, 'files')), ['file-1']);
  assert.equal(page.element('panel-file-name').text, 'e1.json');
  assert.equal(page.facts('panel-file-facts')['SHA-256'], HASH[1]);
  assert.equal(page.key('files', 'file-1', 'Home'), true);
  assert.equal(page.document.activeElement.id, 'file-0');
});

test('edge 3: Refresh asks for the facts with no kept hash, so every file is read in full, and keeps what was read on show, marked busy, until the new facts come', async () => {
  const { page, w } = await opened();
  await page.press('show-panel');
  await page.press('file-1');
  const read = deferred();
  w.panel = () => read.promise;
  const before = page.count('panelFacts');
  const pressed = page.press('refresh');
  await page.settle();
  assert.deepEqual(page.given('panelFacts').slice(before), [[]], 'one read, given no argument');
  assert.deepEqual(state(page, 'panel', READ), ['done']);
  assert.equal(page.element('panel-done').getAttribute('aria-busy'), 'true');
  assert.equal(page.element('status').text, 'Reading this PC and the matter.');
  // A third file was written since the last read.
  w.files = [...w.files, { file: 'court-bundler-output/Disputed Bundle v1.pdf', size: 99, modified: '2026-10-23T02:00:00.000Z', sha256: 'c'.repeat(64) }];
  read.give(ok(facts(w)));
  await pressed;
  assert.equal(page.element('panel-done').getAttribute('aria-busy'), null);
  assert.equal(page.element('files-count').text, '3');
  assert.deepEqual(items(page, 'files').map((i) => i[0]), ['court-bundler-output/Agreed Bundle v1.pdf', '.court-bundler/events/e1.json', 'court-bundler-output/Disputed Bundle v1.pdf']);
  assert.equal(page.element('status').text, '');
  // The file that was open is open still, in the new list.
  assert.deepEqual([current(buttons(page, 'files')), page.element('panel-file-name').text], [['file-1'], 'e1.json']);
  // A read that no longer holds it opens no file.
  w.files = w.files.filter((x) => x.file !== '.court-bundler/events/e1.json');
  w.panel = () => ok(facts(w));
  await page.press('refresh');
  assert.deepEqual([current(buttons(page, 'files')), stops(buttons(page, 'files')), page.element('panel-file').hidden], [[], ['file-0'], true]);
});

test('edge 5: a read of the data panel that is refused shows why and how to read again, and the next Refresh shows that it is reading, then the facts', async () => {
  const { page, w } = await opened();
  await page.press('show-panel');
  w.panel = () => refused('The matter folder could not be read (synthetic).');
  await page.press('refresh');
  assert.deepEqual(state(page, 'panel', READ), ['failed']);
  assert.equal(page.element('panel-failed-why').text, 'The matter folder could not be read (synthetic).');
  assert.equal(page.element('status').text, 'The matter folder could not be read (synthetic).');
  const read = deferred();
  w.panel = () => read.promise;
  const pressed = page.press('refresh');
  await page.settle();
  assert.deepEqual(state(page, 'panel', READ), ['working']);
  assert.equal(page.element('panel-working-what').text, 'Reading this PC and the matter. Every file the app wrote is read in full for its SHA-256.');
  read.give(ok(facts(w)));
  await pressed;
  assert.deepEqual(state(page, 'panel', READ), ['done']);
  assert.equal(page.element('files-count').text, '2');
});

// ---- The licences ----

test('edge 4 and 5: the Licences screen shows that it is reading, then every package and font with its licence, then Electron and Chromium, with the first item opened', async () => {
  const read = deferred();
  const page = boot(answers(world({ licences: () => read.promise })));
  await page.settle();
  const pressed = page.press('show-licences');
  await page.settle();
  assert.deepEqual(page.shown(), ['licences']);
  assert.deepEqual(state(page, 'licences', LICENCE), ['working']);
  assert.equal(page.element('status').text, 'Reading the licences.');
  // A second press while they are read starts no second read.
  const again = page.press('show-licences');
  await page.settle();
  assert.equal(page.count('licences'), 1, 'one read');
  read.give(ok(SCREEN));
  await again;
  await pressed;
  assert.deepEqual(state(page, 'licences', LICENCE), ['done']);
  assert.equal(page.element('status').text, '');
  assert.deepEqual(items(page, 'packages'), [['pdf-lib 1.17.1', 'MIT'], ['pako 1.0.11', '(MIT AND Zlib)']]);
  assert.equal(page.element('packages-count').text, '2');
  assert.deepEqual(items(page, 'fonts'), [['Geist', 'OFL-1.1']]);
  assert.equal(page.element('fonts-count').text, '1');
  assert.equal(page.element('runtime-count').text, '2');
  assert.deepEqual(items(page, 'runtime'), [['Electron', 'LICENSE'], ['Chromium', 'Credits']]);
  for (const id of ['packages-failures', 'fonts-failures', 'runtime-failures']) assert.equal(page.element(id).hidden, true, id);
  const all = licences(page);
  assert.deepEqual(all.map((b) => b.id), ['licence-0', 'licence-1', 'licence-2', 'licence-3', 'licence-4']);
  assert.deepEqual(current(all), ['licence-0']);
  assert.deepEqual(stops(all), ['licence-0']);
  assert.equal(page.element('licences-name').text, 'pdf-lib 1.17.1');
  assert.equal(page.element('licences-licence').text, 'MIT');
  assert.deepEqual(page.element('licences-texts').children.map((n) => [n.tag, n.text]), [['h4', 'LICENSE.md'], ['pre', 'MIT text']]);
  assert.equal(page.element('licences-credits').hidden, true);
});

test("edge 4: opening Geist shows its files and the text of its OFL, and opening Chromium offers its credits, which open only when asked for", async () => {
  const page = boot(answers(world()));
  await page.settle();
  await page.press('show-licences');
  await page.press('licence-2');
  assert.deepEqual(current(licences(page)), ['licence-2']);
  assert.equal(page.element('licences-name').text, 'Geist');
  assert.equal(page.element('licences-licence').text, 'OFL-1.1');
  assert.deepEqual(page.element('licences-texts').children.map((n) => [n.tag, n.text]), [['p', 'Files: app/renderer/fonts/geist/Geist[wght].ttf'], ['h4', 'OFL.txt'], ['pre', 'OFL text']]);
  // A package offered under a choice says which option the app takes.
  await page.press('licence-1');
  assert.deepEqual(page.element('licences-texts').children.map((n) => [n.tag, n.text]), [['p', 'The app takes the MIT option.'], ['h4', 'LICENSE'], ['pre', 'pako text']]);
  await page.press('licence-4');
  assert.equal(page.element('licences-name').text, 'Chromium');
  assert.equal(page.element('licences-credits').hidden, false);
  assert.equal(page.element('show-credits').disabled, false);
  assert.equal(page.element('credits').hidden, true, 'the long page is not opened until asked for');
  await page.press('show-credits');
  assert.equal(page.element('credits').hidden, false);
  assert.equal(page.element('credits').src, 'app://ui/licences/chromium.html');
  // Another item closes the credits page.
  await page.press('licence-3');
  assert.equal(page.element('licences-name').text, 'Electron');
  assert.equal(page.element('credits').hidden, true);
  assert.equal(page.element('licences-credits').hidden, true);
  assert.deepEqual(page.element('licences-texts').children.map((n) => [n.tag, n.text]), [['h4', 'LICENSE'], ['pre', 'Electron text']]);
  // The arrow keys move the focus over the groups as one list.
  assert.equal(page.key('licences-list', 'licence-1', 'ArrowDown'), true);
  assert.equal(page.document.activeElement.id, 'licence-2');
  assert.equal(page.key('licences-list', 'licence-2', 'End'), true);
  assert.equal(page.document.activeElement.id, 'licence-4');
  assert.deepEqual(current(licences(page)), ['licence-3']);
});

test('the licences are read once in a run, and a read that was refused is tried again when the screen is opened again', async () => {
  const w = world({ licences: () => refused('The package list could not be read (synthetic).') });
  const page = boot(answers(w));
  await page.settle();
  await page.press('show-licences');
  assert.deepEqual(state(page, 'licences', LICENCE), ['failed']);
  assert.equal(page.element('licences-failed-why').text, 'The package list could not be read (synthetic).');
  assert.equal(page.element('status').text, 'The package list could not be read (synthetic).');
  w.licences = () => ok(SCREEN);
  await page.press('show-bundle');
  await page.press('show-licences');
  assert.deepEqual(state(page, 'licences', LICENCE), ['done']);
  assert.equal(page.count('licences'), 2);
  // The refusal no longer stands in the status line, under a list that was read.
  assert.equal(page.element('status').text, '');
  await page.press('show-bundle');
  await page.press('show-licences');
  assert.equal(page.count('licences'), 2, 'not read a third time');
  assert.deepEqual(state(page, 'licences', LICENCE), ['done']);
});

test('edge 5: a licences call that lists no package and no font shows the empty state, and one that throws shows the failed state', async () => {
  const w = world({ licences: () => ok({ packages: [], failures: [], fonts: [], fontFailures: [], electron: { licence: null, credits: null } }) });
  const page = boot(answers(w));
  await page.settle();
  await page.press('show-licences');
  assert.deepEqual(state(page, 'licences', LICENCE), ['empty']);
  // Nothing was listed, so the next opening reads again, and shows what it finds.
  w.licences = () => ok(SCREEN);
  await page.press('show-bundle');
  await page.press('show-licences');
  assert.equal(page.count('licences'), 2);
  assert.deepEqual(state(page, 'licences', LICENCE), ['done']);
  const thrown = boot(
    answers(
      world({
        licences: () => {
          throw new Error('the licences could not be read (synthetic)');
        },
      }),
    ),
  );
  await thrown.settle();
  await thrown.press('show-licences');
  assert.deepEqual(state(thrown, 'licences', LICENCE), ['failed']);
  assert.equal(thrown.element('licences-failed-why').text, 'the licences could not be read (synthetic)');
});

test('a package or a font the licence rules refuse is said under its group, and the list is still shown', async () => {
  const w = world({ licences: () => ok({ ...SCREEN, packages: [], failures: [{ name: 'gpl-pkg', version: '1.0.0', reason: 'GPL-3.0-only is GPL or AGPL only' }], fontFailures: [{ name: 'app/renderer/fonts/bare', reason: 'holds no OFL.txt' }] }) });
  const page = boot(answers(w));
  await page.settle();
  await page.press('show-licences');
  assert.deepEqual(state(page, 'licences', LICENCE), ['done']);
  assert.equal(page.element('packages-failures').hidden, false);
  assert.deepEqual(page.element('packages-failures').children.map(shown), ['gpl-pkg 1.0.0: GPL-3.0-only is GPL or AGPL only']);
  assert.deepEqual(page.element('fonts-failures').children.map(shown), ['app/renderer/fonts/bare: holds no OFL.txt']);
  assert.equal(page.element('packages-count').text, '0');
  // The first item there is, the font, is the opened one.
  assert.equal(page.element('licences-name').text, 'Geist');
});

// ---- Moments 1, 3 and 5, through the page, against the real engines ----

// The demo matter of demo-reset, and the page's calls answered by the app's own
// API with the real engines and CI's stand-in for printToPDF.
async function demo(t, names = ['state-agreed', 'aff-state-11']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-working-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const matter = path.join(dir, 'Demo Root', 'Demo Matter');
  await demoReset({ folder: matter, names });
  const index = testRenderer();
  const report = reportRenderer();
  const exe = path.join(dir, 'electron.exe');
  fs.writeFileSync(exe, 'not the pinned electron.exe (synthetic)');
  const api = createApi({
    renderer: { render: (job) => (job.kind === 'report' ? report.render(job) : index.render(job)) },
    cacheDir: path.join(dir, 'cache'),
    logsDir: path.join(dir, 'logs'),
    dialog: { chooseFolder: async () => matter, chooseFiles: async () => [] },
    panel: ({ matter: open, reuseHashes }) =>
      panelFacts({ matter: open, cacheDir: path.join(dir, 'cache'), userData: path.join(dir, 'electron'), logsDir: path.join(dir, 'logs'), blockLog: [], netLog: [], exePath: exe, pinPath: path.join(__dirname, '..', '..', 'tools', 'electron-pin.json'), appVersion: '0.1.0', electronVersion: '44.5.1', reuseHashes }),
    licences: async () => SCREEN,
  });
  const page = boot(Object.fromEntries(CALL_NAMES.map((name) => [name, (p, arg) => api.call(name, arg)])));
  await page.settle();
  return { page, matter };
}

// A saved input chosen in the list by its name with the arrow keys, as a
// person does it: from "New", down until the focus is on the item of that name.
function choose(page, kind, name) {
  page.element(`${kind}-new`).focus();
  for (let i = 0; i < 20 && page.document.activeElement.dataset.name !== name; i += 1) page.key(`${kind}-picks`, page.document.activeElement.id, 'ArrowDown');
  assert.equal(page.document.activeElement.dataset.name, name, `the list holds no ${name}`);
}
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('edge 6: moments 1, 3 and 5 run through the page: a bundle from state-agreed, an exhibit set from aff-state-11, and the data panel read again with what they wrote', { skip: POPPLER_SKIP }, async (t) => {
  const { page, matter } = await demo(t);
  await page.press('choose-matter');
  await page.settle();

  // Moment 1: open "Bundle", choose state-agreed in "Saved inputs", press
  // "Fill the form", then "Build the bundle".
  await page.press('show-bundle');
  choose(page, 'bundle', 'state-agreed');
  await page.press('bundle-fill');
  assert.equal(page.element('bundle-name').text, 'state-agreed');
  assert.equal(page.element('bundle-documents').children.length, 25);
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['built'], page.element('status').text);
  assert.equal(page.element('status').text, 'Built Agreed Bundle v1.pdf.');
  const [index, bundleChecks] = tables(page, 'bundle-built');
  assert.deepEqual(rows(index).map((r) => r[0]), Array.from({ length: 25 }, (_, i) => String(i + 1)));
  assert.ok(rows(bundleChecks).length > 0 && rows(bundleChecks).every((r) => r[0] && r[1]), 'each check line has a status and a rule ID');
  assert.equal(page.element('bundle-show').disabled, false);

  // Moment 3: open "Exhibit set", choose aff-state-11, fill the form and press
  // "Build the exhibit set".
  await page.press('show-exhibits');
  choose(page, 'exhibits', 'aff-state-11');
  await page.press('exhibits-fill');
  assert.equal(page.element('exhibits-name').text, 'aff-state-11');
  assert.equal(page.element('exhibits-list').children.length, 11);
  await page.press('exhibits-build');
  assert.deepEqual(state(page, 'exhibits', BUILD), ['built'], page.element('status').text);
  const [marks] = tables(page, 'exhibits-built');
  assert.deepEqual(rows(marks).map((r) => r[0]), Array.from({ length: 11 }, (_, i) => `TAK-${i + 1}`));
  const set = made(page, 'exhibits-built');
  assert.equal(set['Next mark for Test Alpha Kappa'], 'TAK-12');
  assert.match(set['Contents table'], /^From page \d+, \d+ pages?$/);
  assert.equal(page.element('exhibits-show').disabled, false);

  // Moment 5: open "Data panel" and press "Refresh".
  await page.press('show-panel');
  await page.press('refresh');
  assert.deepEqual(state(page, 'panel', READ), ['done']);
  assert.equal(page.facts('where')['Matter folder'], matter);
  assert.equal(page.facts('where')['Output folder'], path.join(matter, 'court-bundler-output'));
  const files = Object.fromEntries(items(page, 'files').map(([file, , , hash]) => [file, hash]));
  for (const name of ['Agreed Bundle v1.pdf', 'Exhibits of Test Alpha Kappa v1.pdf']) {
    assert.equal(files[`court-bundler-output/${name}`], sha256(path.join(matter, 'court-bundler-output', name)), name);
  }
  assert.equal(page.element('files-count').text, String(Object.keys(files).length));
  assert.match(page.facts('electron')['Checksum check'], /^does not match/, 'the file here is not the pinned electron.exe');
  assert.equal(page.element('blocked-count').text, "0 requests blocked by the session's filter.");
  assert.equal(page.element('main-blocked-count').text, '0 calls stopped in the main process.');
  assert.equal(page.element('status').text, '');
});

// Review-220, R1, against the real engine: the kind of a saved bundle changed in
// the form, with the other kind's column left holding values, is built, and not
// refused for the value the form hides.
test('review-220, R1: state-disputed changed to an agreed bundle is built with the real engine, and state-agreed changed to a disputed bundle too, each with the hidden column still holding its values', { skip: POPPLER_SKIP }, async (t) => {
  const { page } = await demo(t, ['state-disputed', 'state-agreed']);
  await page.press('choose-matter');
  await page.settle();
  await page.press('show-bundle');
  choose(page, 'bundle', 'state-disputed');
  await page.press('bundle-fill');
  await page.settle();
  assert.equal(page.element('bundle-kind').value, 'disputed');
  const parties = cells(page, 'party').map((td) => td.children[0].value);
  assert.ok(parties.length > 1 && parties.every((p) => p), 'every row of state-disputed has a Party');
  await changeKind(page, 'agreed');
  await page.settle();
  page.element('bundle-scope').value = 'Scope of agreement (synthetic).';
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['built'], page.element('status').text);
  assert.deepEqual(cells(page, 'party').map((td) => [td.hidden, td.children[0].value]), parties.map((p) => [true, p]), 'the Party is still in its hidden field');
  await changeKind(page, 'disputed');
  assert.deepEqual(cells(page, 'party').map((td) => td.children[0].value), parties);

  choose(page, 'bundle', 'state-agreed');
  await page.press('bundle-fill');
  await page.press('bundle-unsaved-go');
  await page.settle();
  assert.equal(page.element('bundle-kind').value, 'agreed');
  const marks = cells(page, 'authenticityDisputedBy');
  marks[0].children[0].value = 'Defendant';
  await changeKind(page, 'disputed');
  await page.settle();
  cells(page, 'party').forEach((td) => {
    td.children[0].value = 'Claimant';
  });
  await page.press('bundle-build');
  assert.deepEqual(state(page, 'bundle', BUILD), ['built'], page.element('status').text);
  await changeKind(page, 'agreed');
  assert.deepEqual(cells(page, 'authenticityDisputedBy').map((td) => td.children[0].value).slice(0, 1), ['Defendant']);
});
