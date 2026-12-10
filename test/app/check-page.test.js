'use strict';

// The Check report screen as the page's script runs it (build issue 202): app/renderer/
// app.js and check-report.js on the stand-in page of page-stand-in.js, with the
// preload API's main side (app/main/api.js) and its real engines behind it, on
// the matter demo-reset makes. A person's steps are the presses and keys of the
// stand-in, and what the screen shows is read from the elements the script
// wrote. It holds:
//
// - The four states: no check run yet, a check running, a report, and a check
//   that did not run, of which only one is on show.
// - The demo's moment 2 by its element names: fill the form, run the check,
//   use the bundles built in this run, and show the PDF.
// - The list: one line a button, Tab into it once, the arrow keys, Home and
//   End within it, and the selected line's detail beside it.
//
// The stand-in does not draw, so the colours, the contrast, what Tab reaches
// and whether the focus shows stay with the Windows run
// (screens-electron.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const check = require('../../app/renderer/check-report');
const { boot } = require('./page-stand-in');
const { createApi, CALL_NAMES } = require('../../app/main/api');
const { demoReset } = require('../../tools/lib/demo-reset');
const { testRenderer } = require('../bundle/renderer');
const { reportRenderer } = require('../report/renderer');
const profile = require('../../engine/profiles/state-civil-efs');

const STATES = ['check-empty', 'check-working', 'check-failed', 'check-report'];

// The page on a demo matter made by demo-reset with the fixtures named, the
// matter chosen as a person chooses it. Every call goes to the real API but the
// two the API takes from the shell, which answer with nothing to show. world:
// chosen, the files the files dialog gives, and during, what runs while a
// check is running, when given.
async function demoPage(t, names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-check-page-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const matter = path.join(dir, 'Demo Root', 'Demo Matter');
  await demoReset({ folder: matter, names });
  const index = testRenderer();
  const report = reportRenderer();
  const world = { chosen: [], during: null, shown: [] };
  const api = createApi({
    renderer: { render: (job) => (job.kind === 'report' ? report.render(job) : index.render(job)) },
    cacheDir: path.join(dir, 'cache'),
    logsDir: path.join(dir, 'logs'),
    dialog: { chooseFolder: async () => matter, chooseFiles: async () => world.chosen },
    panel: async () => ({}),
    licences: async () => ({}),
    showPdf: async (build, name) => world.shown.push(name),
  });
  const refused = () => ({ ok: false, error: { name: 'Refusal', code: 'test', message: 'not read in this test', ruleId: null } });
  // An argument crosses to the main process as a copy, as it does in the app.
  const call = (name, arg) => api.call(name, arg === undefined ? arg : structuredClone(arg));
  const answers = Object.fromEntries(CALL_NAMES.map((name) => [name, (page, arg) => call(name, arg)]));
  Object.assign(answers, {
    panelFacts: refused,
    licences: refused,
    runCheck: async (page, arg) => {
      if (world.during) await world.during(page);
      return call('runCheck', arg);
    },
  });
  const page = boot(answers);
  await page.settle();
  await page.press('choose-matter');
  await page.settle();
  await page.press('show-check');
  return { page, world, matter };
}

// The states of the screen on show, by their ids.
const shown = (page) => STATES.filter((id) => !page.element(id).hidden);
const said = (page) => page.element('status').text;
// The list's lines, as the buttons the script made.
const lines = (page) => page.under('check-lines').filter((node) => node.tag === 'button');
// The detail's facts, as { key: value }.
const detail = (page) => Object.fromEntries(page.element('check-detail-facts').children.filter((node) => node.tag === 'dd').map((dd) => [dd.dataset.fact, dd.text]));
// The counts that lead, as [status, count] in the order shown.
const counts = (page) => page.element('check-counts').children.map((li) => [li.children[0].text, li.children[1].text]);

// Fills the form from the saved input named, as a person does.
async function fill(page, name) {
  page.element('check-saved').value = `input.check.${name}`;
  await page.press('check-fill');
}

// Edge case 5.
test('before any check is run the screen shows its empty state and no report, "Show the PDF" is off, and the form says no file is chosen', async (t) => {
  const { page } = await demoPage(t, ['broken-state']);
  assert.deepEqual(page.shown(), ['check']);
  assert.deepEqual(shown(page), ['check-empty']);
  assert.equal(page.element('check-show').disabled, true);
  assert.equal(page.element('check-no-files').hidden, false);
  assert.equal(page.count('runCheck'), 0);
  // The empty state's words are index.html's own.
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'renderer', 'index.html'), 'utf8');
  assert.match(html, /<h3 id="check-empty-title">No check has been run<\/h3>/);
  assert.match(html, /<p id="check-empty-how">Fill the form from a saved input, or add the PDFs of one submission, then press "Run the check"\. The report lists every line the check made\. A line that cites a rule shows its rule ID, its Practice Direction paragraph and the rule's words, and a line that cites none says so\.<\/p>/);
  assert.match(html, /<p id="check-empty-safe">A check changes nothing in the files it reads\.<\/p>/);
});

// Edge cases 6, 9 and 10, and the detail of case 2.
test("moment 2 on broken-state: the form fills, a check running shows the working state and takes no second run, and the report leads with the counts and lists the five failures, each citing its paragraph", async (t) => {
  const { page, world } = await demoPage(t, ['broken-state']);
  await fill(page, 'broken-state');
  assert.equal(said(page), 'The form holds the saved inputs.');
  assert.deepEqual(page.element('check-files').rows.map((row) => path.basename(row.dataset.file)), ['agreed.pdf', 'disputed.pdf']);
  assert.equal(page.element('check-no-files').hidden, true);
  // The empty state says a check changes nothing in the files it reads: each
  // file's bytes and its time of last change, before the check and after.
  const read = () => page.element('check-files').rows.map((row) => [row.dataset.file, fs.readFileSync(row.dataset.file).toString('base64'), fs.statSync(row.dataset.file).mtimeMs]);
  const before = read();
  assert.equal(before.length, 2);

  const during = {};
  world.during = async () => {
    // Were the second press to start a second run, that run does nothing more
    // here, so the count below shows it and the test ends.
    if (during.shown) return;
    Object.assign(during, { shown: shown(page), what: page.element('check-working-what').text, said: said(page), show: page.element('check-show').disabled, busy: page.element('check-run').getAttribute('aria-disabled') });
    // A second press while the check runs starts no second run, and says so.
    await page.press('check-run');
    Object.assign(during, { again: said(page), calls: page.count('runCheck'), still: shown(page) });
  };
  await page.press('check-run');
  assert.deepEqual(during, {
    shown: ['check-working'],
    what: 'Court Bundler is reading 2 files. The report shows here when the check is done.',
    said: 'Running the check.',
    show: true,
    busy: 'true',
    again: 'A check is running. Its report shows when it is done.',
    calls: 1,
    still: ['check-working'],
  });

  // Done: the report, and nothing of the other states.
  assert.deepEqual(shown(page), ['check-report']);
  assert.deepEqual(read(), before);
  assert.match(said(page), /^Wrote Check report .+ v1\.pdf\. 5 lines fail\. 7 lines need a lawyer\.$/);
  assert.equal(page.element('check-show').disabled, false);
  assert.equal(page.element('check-run').getAttribute('aria-disabled'), null);
  assert.deepEqual(counts(page), [['fail', '5'], ['warn', '0'], ['needs a lawyer', '7'], ['needs a person', '0'], ['not triggered', '4'], ['pass', '11']]);
  assert.equal(page.element('check-verdict').text, '5 lines fail. 7 lines need a lawyer.');
  assert.equal(`Wrote ${page.element('check-name').text}. 5 lines fail. 7 lines need a lawyer.`, said(page));
  // The report says what it is a check of, and that is the form as it stands.
  assert.equal(page.element('check-subject').text, 'Bundle check of agreed.pdf and disputed.pdf');
  assert.equal(page.element('check-stale').hidden, true);

  // The groups, each under its heading, the questions to a lawyer apart.
  const headings = page.under('check-lines').filter((node) => node.tag === 'h3');
  assert.deepEqual(headings.map((h) => h.children.map((c) => c.text)), [['fail', '5 lines'], ['needs a lawyer', '7 lines, 4 questions'], ['not triggered', '4 lines'], ['pass', '11 lines']]);
  const list = lines(page);
  assert.equal(list.length, 5 + 4 + 4 + 11);
  assert.deepEqual(list.map((b) => b.id), list.map((_, i) => `check-line-${i}`));
  assert.deepEqual(list.slice(5, 9).map((b) => b.dataset.status), Array(4).fill('needs a lawyer'));

  // The five failures: each line and its detail cite the paragraph.
  const fails = [
    ['Page 37: missing.', 'ST-PAGE', 'agreed.pdf'],
    ['Page 50: wrong place, found at the top left.', 'ST-PAGE', 'agreed.pdf'],
    ['19 bookmarks, 20 index references.', 'ST-BM-COUNT', 'agreed.pdf'],
    ['Index entry 7: bookmark title has a trailing space.', 'ST-BM-NAME', 'agreed.pdf'],
    ['No index found at the index pages.', 'ST-VOL-INDEX', 'disputed.pdf'],
  ];
  assert.deepEqual(list.filter((b) => b.dataset.status === 'fail').length, 5);
  for (const [i, [found, ruleId, file]] of fails.entries()) {
    const rule = profile.rule(ruleId);
    assert.deepEqual(list[i].children.map((c) => c.text), [found, ruleId, `${file}, ${rule.paragraph}`]);
    await page.press(`check-line-${i}`);
    assert.equal(page.element('check-detail-title').text, found);
    assert.equal(page.element('check-detail-status').text, 'fail');
    assert.equal(page.element('check-detail').dataset.status, 'fail');
    assert.equal(page.element('check-detail-place').text, `Line ${i + 1} of 5`);
    const facts = detail(page);
    assert.deepEqual([facts.file, facts.rule, facts.paragraph], [file, ruleId, rule.paragraph]);
    assert.ok(facts.check);
    assert.equal(page.element('check-detail-quote').text, rule.quote);
    assert.equal(page.element('check-detail-rule').hidden, false);
  }

  // The report's own facts and the files checked are under the lines.
  assert.match(page.facts('check-facts').Report, /Check report .+ v1\.pdf$/);
  assert.deepEqual(page.under('check-checked').filter((node) => node.tag === 'table').length, 1);

  // Show the PDF shows this report's PDF, by the ID the check gave.
  await page.press('check-show');
  assert.equal(world.shown.length, 1);
  assert.equal(said(page), `${world.shown[0]} is shown in the PDF window.`);
  assert.equal(`Wrote ${world.shown[0]}.`, `Wrote ${page.element('check-name').text}.`);
});

// Edge case 1 (the counts lead the report), on the Windows run's own steps
// (review of build issue 220, fix round 3). The list and the detail each scroll on
// their own, and a browser keeps a pane's offset across a report that takes the
// place of another, so a second report written while the first one's list was
// scrolled began scrolled, with its counts and its first line above the fold.
// The stand-in lays nothing out, so this holds what the script does: it takes the
// offset of both panes off once the new report is on show.
test('a report that takes the place of another starts at the top of its list and of its detail', async (t) => {
  const { page } = await demoPage(t, ['broken-state']);
  await fill(page, 'broken-state');
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-report']);
  // A person has read down the list, and the detail has scrolled with a line.
  for (const id of ['check-list', 'check-side']) {
    assert.equal(page.element(id).scrollTop, 0, `${id} before any scroll`);
    page.element(id).scrollTop = 900;
  }
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-report']);
  assert.equal(page.element('check-counts').children[0].dataset.count, '5');
  assert.deepEqual(['check-list', 'check-side'].map((id) => page.element(id).scrollTop), [0, 0]);
  // The list is the pane that holds the lines, and the detail's pane the detail and what the report is.
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'renderer', 'index.html'), 'utf8');
  assert.match(html, /<div id="check-list" class="list">\s*<div id="check-lines"/);
  assert.match(html, /<div id="check-side" class="detail">\s*<div id="check-detail"/);
});

// Edge case 11, as far as the script goes.
test('the lines are one list: Tab enters it at the selected line, the arrow keys, Home and End move the focus and select, and the detail follows', async (t) => {
  const { page } = await demoPage(t, ['broken-state']);
  await fill(page, 'broken-state');
  await page.press('check-run');
  const list = lines(page);
  const current = () => list.map((b, i) => (b.getAttribute('aria-current') === 'true' ? i : null)).filter((i) => i !== null);
  const tabbable = () => list.map((b, i) => (b.tabIndex === 0 ? i : null)).filter((i) => i !== null);
  // Each line is a button that names the detail it controls, so Enter and
  // Space are the button's own.
  for (const b of list) assert.deepEqual([b.tag, b.type, b.getAttribute('aria-controls')], ['button', 'button', 'check-detail']);
  // The first line is selected, and is the one line Tab reaches.
  assert.deepEqual([current(), tabbable()], [[0], [0]]);
  assert.equal(page.element('check-detail-title').text, 'Page 37: missing.');

  const keyed = (from, key) => page.key('check-lines', `check-line-${from}`, key);
  assert.equal(keyed(0, 'ArrowDown'), true);
  assert.equal(page.document.activeElement, list[1]);
  assert.deepEqual([current(), tabbable()], [[1], [1]]);
  assert.equal(page.element('check-detail-title').text, 'Page 50: wrong place, found at the top left.');
  assert.equal(page.element('check-detail-place').text, 'Line 2 of 5');

  assert.equal(keyed(1, 'End'), true);
  assert.equal(page.document.activeElement, list.at(-1));
  assert.deepEqual([current(), tabbable()], [[list.length - 1], [list.length - 1]]);
  assert.equal(page.element('check-detail-status').text, 'pass');
  assert.equal(page.element('check-detail').dataset.status, 'pass');
  // At the last line the down arrow moves nothing and is left to the page.
  assert.equal(keyed(list.length - 1, 'ArrowDown'), false);
  assert.deepEqual(current(), [list.length - 1]);

  assert.equal(keyed(list.length - 1, 'Home'), true);
  assert.equal(keyed(0, 'ArrowUp'), false);
  assert.deepEqual([current(), tabbable()], [[0], [0]]);
  // Tab, Enter and the letters are not taken by the list.
  for (const key of ['Tab', 'Enter', ' ', 'a']) assert.equal(keyed(0, key), false, key);

  // Down the whole list, every line is reached and its detail is its own.
  const view = [];
  for (let i = 0; i < list.length; i += 1) {
    if (i) keyed(i - 1, 'ArrowDown');
    assert.equal(page.document.activeElement, list[i]);
    view.push([page.element('check-detail-title').text, page.element('check-detail-status').text]);
    assert.equal(page.element('check-detail-title').text, list[i].children[0].text);
    assert.equal(page.element('check-detail-status').text, list[i].dataset.status);
  }
  assert.equal(view.length, 24);
  // A question to a lawyer asked of both files names both in its detail.
  await page.press('check-line-5');
  assert.equal(page.element('check-detail-title').text, 'Index of all volumes at the start of Volume I');
  assert.equal(detail(page).file, 'agreed.pdf\ndisputed.pdf');
  assert.match(page.element('check-detail-found').text, /^Court Bundler builds Volume II .+ Whether it is needed is for a lawyer\.$/);
  assert.equal(page.element('check-detail-found').hidden, false);
  // A line whose title is what was found does not say it again.
  await page.press('check-line-0');
  assert.deepEqual([page.element('check-detail-found').hidden, page.element('check-detail-found').text], [true, '']);
  // A line of the whole submission says so.
  await page.press(`check-line-${list.length - 1}`);
  assert.equal(detail(page).file, 'The submission');
});

// Edge cases 7 and 10.
test('after a build, "Use the bundles built in this run" fills the form with the bundle, and its check shows the done state with no failure, the lawyer-only lines still listed', async (t) => {
  const { page, world } = await demoPage(t, ['broken-state', 'state-disputed']);
  // With nothing built, the button says so and the form holds no file.
  await page.press('check-built');
  assert.equal(page.element('check-files').rows.length, 0);
  assert.equal(page.element('check-no-files').hidden, false);
  const nothing = said(page);
  assert.match(nothing, /built/i);

  await page.press('show-bundle');
  // The saved inputs are a list (build issue 203): state-disputed is pressed in it, which opens it, and "Fill the form" fills the form from it.
  await page.press(page.under('bundle-saved').find((n) => n.tag === 'button' && n.dataset.name === 'state-disputed').id);
  await page.press('bundle-fill');
  await page.settle();
  await page.press('bundle-build');
  assert.match(said(page), /^Built .+ v1\.pdf\.$/);
  const built = said(page).replace(/^Built (.+)\.$/, '$1');

  await page.press('show-check');
  await fill(page, 'broken-state');
  await page.press('check-run');
  assert.equal(page.element('check-counts').children[0].dataset.count, '5');
  // The bundle built in this run takes the place of the form's files.
  await page.press('check-built');
  assert.deepEqual(page.element('check-files').rows.map((row) => path.basename(row.dataset.file)), [built]);
  assert.notEqual(said(page), nothing);
  // The report on show is of the files the form held before, and says so until the check is run again.
  assert.deepEqual(shown(page), ['check-report']);
  assert.deepEqual([page.element('check-stale').hidden, page.element('check-stale').text], [false, check.staleText]);
  await page.press('check-run');

  assert.deepEqual(shown(page), ['check-report']);
  assert.equal(page.element('check-stale').hidden, true);
  assert.equal(page.element('check-subject').text, `Bundle check of ${built}`);
  assert.match(said(page), /^Wrote Check report .+\.pdf\. No line fails\. 3 lines need a lawyer\.$/);
  assert.deepEqual(counts(page), [['fail', '0'], ['warn', '0'], ['needs a lawyer', '3'], ['needs a person', '0'], ['not triggered', '1'], ['pass', '9']]);
  // The fail count is marked as none, which is what keeps the signal colour off it.
  assert.deepEqual([page.element('check-counts').children[0].dataset.status, page.element('check-counts').children[0].dataset.count], ['fail', '0']);
  assert.equal(page.element('check-verdict').text, 'No line fails. 3 lines need a lawyer.');
  const list = lines(page);
  assert.deepEqual([...new Set(list.map((b) => b.dataset.status))], ['needs a lawyer', 'not triggered', 'pass']);
  // Nothing of the run before is left: no fail line, and the first line is a question.
  assert.equal(list.length, 3 + 1 + 9);
  assert.equal(page.element('check-detail-status').text, 'needs a lawyer');
  assert.deepEqual(list.slice(0, 3).map((b) => b.children[0].text), ['Index of all volumes at the start of Volume I', 'Relevance of documents', 'Order of documents']);
  const marked = ['check-counts', 'check-lines', 'check-detail'].flatMap((id) => page.under(id));
  assert.ok(marked.length > 30);
  assert.deepEqual(marked.filter((node) => node.dataset.status === 'fail' && node.dataset.count !== '0'), []);
  await page.press('check-show');
  assert.equal(said(page), `${world.shown.at(-1)} is shown in the PDF window.`);
  assert.match(world.shown.at(-1), /^Check report /);
});

// Edge case 8.
test('a check that cannot run shows the failed state with the reason, in the status line too, and no report: with no file it makes no call, and a refused call shows the refusal', async (t) => {
  const { page, world, matter } = await demoPage(t, ['broken-state']);
  // No file in the form: nothing to check, so no call is made.
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-failed']);
  assert.equal(page.element('check-failed-why').text, check.noFilesText);
  assert.equal(said(page), check.noFilesText);
  assert.equal(page.count('runCheck'), 0);
  assert.equal(page.element('check-show').disabled, true);

  // A file that is not there: the API refuses, and the screen says why.
  world.chosen = [path.join(matter, 'broken-state', 'agreed.pdf')];
  await page.press('check-add');
  assert.equal(page.element('check-no-files').hidden, true);
  // The reason is no longer true of the form, so it goes, and the screen is as before a check.
  assert.deepEqual(shown(page), ['check-empty']);
  fs.rmSync(world.chosen[0]);
  await page.press('check-run');
  assert.equal(page.count('runCheck'), 1);
  assert.deepEqual(shown(page), ['check-failed']);
  assert.match(page.element('check-failed-why').text, /agreed\.pdf cannot be read/);
  assert.equal(said(page), page.element('check-failed-why').text);
  assert.equal(page.element('check-show').disabled, true);

  // A report shown before a failed run goes: the failed state takes its place.
  await fill(page, 'broken-state');
  fs.rmSync(path.join(matter, 'broken-state', 'disputed.pdf'));
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-failed']);
  assert.match(said(page), /cannot be read/);
  // Removing the last file brings back the form's line that none is chosen.
  const remove = () => page.under('check-files').filter((node) => node.tag === 'button');
  while (remove().length) await Promise.all(remove()[0].listeners.click.map((l) => l()));
  assert.equal(page.element('check-files').rows.length, 0);
  assert.equal(page.element('check-no-files').hidden, false);
});

// A report is of the form its check read. Once the form holds something else,
// the report says so, so that "No line fails" is never read of files that were
// not checked.
test('a report says when the form has changed since its check: a file removed, the kind of check or the date changed, and a change made while the check ran', async (t) => {
  const { page, world } = await demoPage(t, ['broken-state']);
  const stale = () => !page.element('check-stale').hidden;
  const changed = (id, value) => {
    page.element(id).value = value;
    for (const l of page.element(id).listeners.change || []) l({ target: page.element(id) });
  };
  await fill(page, 'broken-state');
  // Before a check there is nothing for the form to differ from.
  changed('check-date', '2026-11-30');
  assert.deepEqual(shown(page), ['check-empty']);
  await page.press('check-run');
  assert.deepEqual([shown(page), stale()], [['check-report'], false]);
  assert.equal(page.element('check-subject').text, 'Bundle check of agreed.pdf and disputed.pdf, intended filing date 2026-11-30');
  assert.equal(page.element('check-stale').text, check.staleText);

  // The date, and back: the form is again what was checked, so the words go.
  changed('check-date', '2026-12-01');
  assert.equal(stale(), true);
  changed('check-date', '2026-11-30');
  assert.equal(stale(), false);
  // The kind of check.
  changed('check-kind', 'affidavit');
  assert.equal(stale(), true);
  changed('check-kind', 'bundle');
  assert.equal(stale(), false);
  // A file removed. The report stays on show, with its PDF still to be shown.
  const remove = page.under('check-files').filter((node) => node.tag === 'button');
  await Promise.all(remove[0].listeners.click.map((l) => l()));
  assert.deepEqual([shown(page), stale(), page.element('check-show').disabled], [['check-report'], true, false]);

  // A change made while a check runs: the report that comes is of the form before it.
  world.during = async () => changed('check-date', '2026-12-02');
  await page.press('check-run');
  assert.deepEqual([shown(page), stale()], [['check-report'], true]);
  assert.equal(page.element('check-subject').text, 'Bundle check of disputed.pdf, intended filing date 2026-11-30');
  world.during = null;
  await page.press('check-run');
  assert.deepEqual([stale(), page.element('check-subject').text], [false, 'Bundle check of disputed.pdf, intended filing date 2026-12-02']);
});

test('a call that throws ends the working state as a failed one, and a later press runs a check again', async (t) => {
  const { page, world } = await demoPage(t, ['broken-state']);
  await fill(page, 'broken-state');
  world.during = async () => {
    throw new Error('the bridge is gone');
  };
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-failed']);
  assert.equal(page.element('check-failed-why').text, 'the bridge is gone');
  assert.equal(said(page), 'the bridge is gone');
  world.during = null;
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-report']);
  assert.equal(page.count('runCheck'), 2);
  assert.equal(page.element('check-show').disabled, false);
  // While a later check runs, the report before it is gone, and so is the way to show its PDF.
  let during = null;
  world.during = async () => {
    during = [shown(page), page.element('check-show').disabled];
  };
  await page.press('check-run');
  assert.deepEqual(during, [['check-working'], true]);
});

// Edge case 12.
test('a file named in Chinese, in Malay and in Tamil shows by its name in the form, in the list and in the detail', async (t) => {
  const { page, world, matter } = await demoPage(t, ['broken-state']);
  const names = ['合同副本 (synthetic).pdf', 'Surat perjanjian (synthetic).pdf', 'ஒப்பந்தம் (synthetic).pdf'];
  world.chosen = names.map((name) => path.join(matter, name));
  for (const file of world.chosen) fs.copyFileSync(path.join(matter, 'broken-state', 'disputed.pdf'), file);
  await page.press('check-add');
  assert.deepEqual(page.element('check-files').rows.map((row) => row.children[1].text), names);
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-report'], said(page));
  const list = lines(page);
  for (const name of names) {
    // A line of this file alone, by what the list says of it.
    const at = list.findIndex((b) => b.children[2].text.startsWith(`${name}, `));
    assert.ok(at >= 0, name);
    await page.press(`check-line-${at}`);
    assert.equal(detail(page).file, name);
  }
  // The files checked name each too.
  const cells = page.under('check-checked').filter((node) => node.tag === 'td').map((td) => td.text);
  for (const name of names) assert.ok(cells.includes(name), name);
});

// Edge case 2, for a line that cites no rule: a password-protected file is not
// read, and the engine's line for it has no rule ID, no quote and no note.
test('the detail of a line that cites no rule shows no "The rule\'s words" heading, and the detail of a line that cites one shows it with its words', async (t) => {
  const { page, world, matter } = await demoPage(t, ['broken-state', 'encrypted']);
  world.chosen = [path.join(matter, 'encrypted', 'encrypted.pdf'), path.join(matter, 'broken-state', 'agreed.pdf')];
  await page.press('check-add');
  await page.press('check-run');
  assert.deepEqual(shown(page), ['check-report'], said(page));
  // The line of the file that was not read has no rule and no words. The heading
  // is of the words, so it goes with them.
  const at = lines(page).findIndex((b) => b.children[2].text === 'encrypted.pdf');
  assert.ok(at >= 0, 'a line of encrypted.pdf with no paragraph');
  await page.press(`check-line-${at}`);
  assert.match(page.element('check-detail-found').text, /password-protected/);
  assert.equal(detail(page).rule, check.NO_RULE);
  assert.equal(page.element('check-detail-quote').text, '');
  assert.equal(page.element('check-detail-note').text, '');
  assert.equal(page.element('check-detail-rule').hidden, true);
  // A line that cites a rule shows the heading, with the rule's words under it.
  const cited = lines(page).findIndex((b) => b.children[2].text.startsWith('agreed.pdf, '));
  assert.ok(cited >= 0, 'a line of agreed.pdf');
  await page.press(`check-line-${cited}`);
  assert.notEqual(page.element('check-detail-quote').text, '');
  assert.equal(page.element('check-detail-rule').hidden, false);
  // Back to the line with no rule: the heading goes again.
  await page.press(`check-line-${at}`);
  assert.equal(page.element('check-detail-rule').hidden, true);
});
