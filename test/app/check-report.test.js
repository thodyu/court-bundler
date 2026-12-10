'use strict';

// What the Check report screen shows (app/renderer/check-report.js, build issue 202), in
// plain Node, from reports written here in the shape the check report's engine
// gives (engine/report/run.js): the counts that lead, the lines as a list in
// groups by status, the lines only a lawyer can judge grouped as questions, and
// the detail of each line. The view shows what the engine gave and adds no
// rule of its own. screens.test.js makes the same view from a real check of
// broken-state, check-page.test.js runs the page's script on it, and the
// Windows screen run (screens-electron.test.js) reads the page as drawn.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const check = require('../../app/renderer/check-report');
const { STATUSES } = require('../../engine/report');
const { NO_RULE } = require('../../engine/report/html');

// One line as the engine gives it, a failed stamp unless told otherwise.
const line = (over = {}) => ({
  file: 'agreed.pdf',
  fileIndex: 0,
  check: 'Stamp at the top right, equal to the PDF page number',
  ruleId: 'ST-PAGE',
  status: 'fail',
  detail: 'Page 37: missing.',
  paragraph: 'PD 88',
  quote: '"All pages must be paginated."',
  note: null,
  ...over,
});

// A report as runCheck gives it, with the count of each status among its lines.
function report(lines, over = {}) {
  return {
    title: 'Check report',
    name: 'Check report agreed',
    profile: 'STATE-CIVIL-EFS',
    check: 'bundle',
    filingDate: null,
    appVersion: '0.1.0',
    sources: [{ name: 'State Courts Practice Directions 2021', address: 'a.invalid', lastUpdated: '15 Jul 2026' }],
    files: [{ name: 'agreed.pdf', path: 'C:\\m\\agreed.pdf', bytes: 101804, pageCount: 53, sha256: 'a'.repeat(64), record: 'used' }],
    lines,
    counts: Object.fromEntries(STATUSES.map((s) => [s, lines.filter((l) => l.status === s).length])),
    outputs: { pdf: 'C:\\m\\court-bundler-output\\reports\\Check report agreed v1.pdf', html: 'C:\\m\\court-bundler-output\\reports\\Check report agreed v1.html' },
    build: 'b7',
    ...over,
  };
}

const relevance = (file, fileIndex) => line({ file, fileIndex, check: 'Relevance of documents', ruleId: 'ST-RELEVANCE', status: 'needs a lawyer', detail: 'Whether each document is relevant or necessary for the trial is for a lawyer.', paragraph: 'PD 73(6)', quote: '"q"' });

test("the statuses are the engine's own, in its order: fail, warn, needs a lawyer, needs a person, not triggered, pass", () => {
  assert.deepEqual(check.STATUSES, ['fail', 'warn', 'needs a lawyer', 'needs a person', 'not triggered', 'pass']);
  assert.deepEqual(check.STATUSES, STATUSES);
});

// Edge case 1.
test('the counts lead in the order fail, warn, needs a lawyer, needs a person, not triggered, pass, each with its number, zero included, whatever order the engine gave them in', () => {
  const lines = [line({ status: 'pass', detail: 'ok' }), line(), line({ detail: 'Page 50: wrong place.' }), relevance('agreed.pdf', 0)];
  const shuffled = { pass: 1, 'needs a lawyer': 1, fail: 2, 'not triggered': 0, 'needs a person': 0, warn: 0 };
  const view = check.reportView(report(lines, { counts: shuffled }));
  assert.deepEqual(view.counts, [
    { status: 'fail', count: 2 },
    { status: 'warn', count: 0 },
    { status: 'needs a lawyer', count: 1 },
    { status: 'needs a person', count: 0 },
    { status: 'not triggered', count: 0 },
    { status: 'pass', count: 1 },
  ]);
  // A report with no line of any status still shows each of the six, at zero.
  assert.deepEqual(check.reportView(report([], { counts: {} })).counts.map((c) => [c.status, c.count]), check.STATUSES.map((s) => [s, 0]));
});

test('a status the screen does not know is still counted and listed, after the six, so no line the engine gave is left out', () => {
  const view = check.reportView(report([line(), line({ status: 'held', detail: 'Held for a later check.' })], { counts: { fail: 1, held: 1 } }));
  assert.deepEqual(view.counts.map((c) => [c.status, c.count]), [['fail', 1], ['warn', 0], ['needs a lawyer', 0], ['needs a person', 0], ['not triggered', 0], ['pass', 0], ['held', 1]]);
  assert.deepEqual(view.groups.map((g) => [g.status, g.items.map((i) => i.title)]), [['fail', ['Page 37: missing.']], ['held', ['Held for a later check.']]]);
  // A line whose status the counts leave out is listed all the same, with the count the engine gave, which is none.
  const uncounted = check.reportView(report([line(), line({ status: 'held', detail: 'Held for a later check.' })], { counts: { fail: 1 } }));
  assert.deepEqual(uncounted.groups.map((g) => g.status), ['fail', 'held']);
  assert.deepEqual(uncounted.counts.at(-1), { status: 'held', count: 0 });
});

test('the lines are listed in groups by status in the same order, each group with its count, the lines of a group in the order the engine gave them, and a status with no line has no group', () => {
  const lines = [
    line({ status: 'pass', check: 'Pages per document', ruleId: 'ST-LIMIT-PAGES', detail: '53 pages, limit 9,999.', paragraph: 'PD 86(1)' }),
    line(),
    line({ status: 'not triggered', check: 'Scan resolution', ruleId: 'ST-DPI', detail: 'No page has an image.', paragraph: 'PD 86(3)' }),
    line({ file: 'disputed.pdf', fileIndex: 1, check: 'Each bundle file has its own index', ruleId: 'ST-VOL-INDEX', detail: 'No index found at the index pages.', paragraph: 'PD 72(6)(a)' }),
  ];
  const view = check.reportView(report(lines));
  assert.deepEqual(view.groups.map((g) => [g.status, g.count]), [['fail', '2 lines'], ['not triggered', '1 line'], ['pass', '1 line']]);
  assert.deepEqual(view.groups[0].items.map((i) => [i.title, i.ruleId, i.where, i.place]), [
    ['Page 37: missing.', 'ST-PAGE', 'agreed.pdf, PD 88', 'Line 1 of 2'],
    ['No index found at the index pages.', 'ST-VOL-INDEX', 'disputed.pdf, PD 72(6)(a)', 'Line 2 of 2'],
  ]);
  // The list is every item of every group, in order, and each line is in it once.
  assert.deepEqual(view.items, view.groups.flatMap((g) => g.items));
  assert.deepEqual(view.items.flatMap((i) => i.lines).sort((a, b) => lines.indexOf(a) - lines.indexOf(b)), lines);
});

// Edge case 2.
test("a line's detail shows what was found, the check, the file, the rule ID, the Practice Direction paragraph and the rule's words, as the engine gave them", () => {
  const l = line({ note: 'The report cites the forms.' });
  const [item] = check.reportView(report([l])).items;
  assert.equal(item.status, 'fail');
  assert.equal(item.title, 'Page 37: missing.');
  assert.deepEqual(item.detail.facts, [
    ['check', 'Check', 'Stamp at the top right, equal to the PDF page number'],
    ['file', 'File', 'agreed.pdf'],
    ['rule', 'Rule ID', 'ST-PAGE'],
    ['paragraph', 'Paragraph', 'PD 88'],
  ]);
  assert.equal(item.detail.quote, l.quote);
  assert.equal(item.detail.note, 'The report cites the forms.');
  assert.equal(item.detail.option, null);
  // What was found is the title, so the detail does not say it twice.
  assert.equal(item.detail.found, '');
});

test("a line of the submission names the submission as its file, and a line that cites no rule says so in the report's own words and shows no paragraph and no quote", () => {
  const limit = line({ file: null, fileIndex: null, status: 'pass', check: 'Documents per submission', ruleId: 'ST-LIMIT-DOCS', detail: '2 documents, limit 99.', paragraph: 'PD 86(1)' });
  const record = line({ status: 'needs a person', check: 'Build record', ruleId: null, detail: 'The build record beside agreed.pdf is not used: the file has changed since.', paragraph: null, quote: null });
  const view = check.reportView(report([limit, record]));
  const [person, pass] = view.items;
  assert.equal(pass.where, 'The submission, PD 86(1)');
  assert.deepEqual(pass.detail.facts[1], ['file', 'File', 'The submission']);
  assert.equal(check.NO_RULE, NO_RULE);
  assert.deepEqual([person.ruleId, person.where], ['', 'agreed.pdf']);
  assert.deepEqual(person.detail.facts, [
    ['check', 'Check', 'Build record'],
    ['file', 'File', 'agreed.pdf'],
    ['rule', 'Rule ID', NO_RULE],
  ]);
  assert.deepEqual([person.detail.quote, person.detail.note], ['', '']);
});

test('a line with no detail is listed by its check, and its detail does not say the check twice', () => {
  const [item] = check.reportView(report([line({ detail: null })])).items;
  assert.equal(item.title, 'Stamp at the top right, equal to the PDF page number');
  assert.deepEqual(item.detail.facts.map((f) => f[0]), ['file', 'rule', 'paragraph']);
  assert.equal(item.detail.found, '');
  // A question with no detail is the same: its check is its title, once.
  const [asked] = check.reportView(report([{ ...relevance('a.pdf', 0), detail: null }])).items;
  assert.deepEqual([asked.title, asked.detail.found, asked.detail.facts.map((f) => f[0])], ['Relevance of documents', '', ['file', 'rule', 'paragraph']]);
});

test('a finding too long to head a line is shown in full under the check, which heads the line in its place', () => {
  const long = 'The index on pages 2 and 3 is on Form 21: its heading lines, its four columns, and 20 rows numbered 1 to 20 with the "Page" values of the build record.';
  const at = (detail, over = {}) => check.reportView(report([line({ status: 'pass', check: 'The index is on the form', ruleId: 'ST-INDEX-FORM', detail, ...over })])).items[0];
  const item = at(long);
  assert.equal(item.title, 'The index is on the form');
  assert.equal(item.detail.found, long);
  assert.deepEqual(item.detail.facts.map((f) => f[0]), ['file', 'rule', 'paragraph']);
  // A finding of 80 characters heads its line, and one of 81 does not.
  assert.equal(check.TITLE_MAX, 80);
  assert.deepEqual([at('a'.repeat(80)).title, at('a'.repeat(80)).detail.found], ['a'.repeat(80), '']);
  assert.deepEqual([at('a'.repeat(81)).title, at('a'.repeat(81)).detail.found], ['The index is on the form', 'a'.repeat(81)]);
  // With no check to name it, a long finding still heads its line, since nothing else can.
  assert.deepEqual([at(long, { check: null }).title, at(long, { check: null }).detail.found], [long, '']);
});

// Edge case 3.
test('the lines only a lawyer can judge are grouped as questions, apart from the other lines: lines that are the same but for their file are one question, asked of each file', () => {
  const order = (file, fileIndex) => line({ file, fileIndex, check: 'Order of documents', ruleId: 'ST-BUNDLE-GENERAL', status: 'needs a lawyer', detail: 'Whether the order is right is for a lawyer.', paragraph: 'PD 72(6)(a) to (d)', quote: '"o"' });
  const scope = line({ check: 'The content of the scope and of the sections of authenticity', ruleId: 'ST-AUTH-SECTIONS', status: 'needs a lawyer', detail: 'Whether the scope is right is for a lawyer.', paragraph: 'PD 73(7)(c)', quote: '"s"' });
  const lines = [line(), scope, relevance('agreed.pdf', 0), order('agreed.pdf', 0), line({ file: 'disputed.pdf', fileIndex: 1, status: 'pass', detail: 'Every page is numbered.' }), relevance('disputed.pdf', 1), order('disputed.pdf', 1)];
  const view = check.reportView(report(lines));
  assert.deepEqual(view.groups.map((g) => g.status), ['fail', 'needs a lawyer', 'pass']);
  const questions = view.groups[1];
  assert.equal(questions.count, '5 lines, 3 questions');
  // A question is named by its check, in the order first asked.
  assert.deepEqual(questions.items.map((i) => [i.title, i.ruleId, i.where, i.place]), [
    ['The content of the scope and of the sections of authenticity', 'ST-AUTH-SECTIONS', 'agreed.pdf, PD 73(7)(c)', 'Question 1 of 3'],
    ['Relevance of documents', 'ST-RELEVANCE', 'agreed.pdf and disputed.pdf, PD 73(6)', 'Question 2 of 3'],
    ['Order of documents', 'ST-BUNDLE-GENERAL', 'agreed.pdf and disputed.pdf, PD 72(6)(a) to (d)', 'Question 3 of 3'],
  ]);
  assert.deepEqual(questions.items.map((i) => i.lines.length), [1, 2, 2]);
  // Its detail says what the engine found, and names each file it is asked of.
  assert.equal(questions.items[1].detail.found, 'Whether each document is relevant or necessary for the trial is for a lawyer.');
  assert.deepEqual(questions.items[1].detail.facts, [
    ['file', 'Files', 'agreed.pdf\ndisputed.pdf'],
    ['rule', 'Rule ID', 'ST-RELEVANCE'],
    ['paragraph', 'Paragraph', 'PD 73(6)'],
  ]);
  // The count that leads is the engine's count of lines, not of questions.
  assert.deepEqual(view.counts[2], { status: 'needs a lawyer', count: 5 });
  // No other status is grouped: two lines that fail the same way stay two lines.
  const twice = check.reportView(report([line(), line({ file: 'disputed.pdf', fileIndex: 1 })]));
  assert.deepEqual(twice.groups.map((g) => [g.count, g.items.length]), [['2 lines', 2]]);
});

test('two lawyer lines of one check that say different things are two questions, and a question of three files counts them', () => {
  const view = check.reportView(report([relevance('a.pdf', 0), relevance('b.pdf', 1), relevance('c.pdf', 2), { ...relevance('d.pdf', 3), detail: 'Another finding.' }]));
  assert.deepEqual(view.groups[0].items.map((i) => [i.where, i.lines.length]), [['3 files, PD 73(6)', 3], ['d.pdf, PD 73(6)', 1]]);
  assert.equal(view.groups[0].count, '4 lines, 2 questions');
  assert.equal(check.reportView(report([relevance('a.pdf', 0)])).groups[0].count, '1 line, 1 question');
});

test('the words under the counts say how many lines fail, warn, need a lawyer and need a person, and say so when none fails', () => {
  const said = (counts) => check.reportView(report([], { counts })).verdict;
  assert.equal(said({ fail: 5, warn: 0, 'needs a lawyer': 7, 'needs a person': 0, 'not triggered': 4, pass: 11 }), '5 lines fail. 7 lines need a lawyer.');
  assert.equal(said({ fail: 0, warn: 0, 'needs a lawyer': 3, 'needs a person': 0, 'not triggered': 1, pass: 9 }), 'No line fails. 3 lines need a lawyer.');
  assert.equal(said({ fail: 1, warn: 1, 'needs a lawyer': 1, 'needs a person': 1, 'not triggered': 0, pass: 0 }), '1 line fails. 1 line warns. 1 line needs a lawyer. 1 line needs a person.');
  assert.equal(said({ fail: 0, warn: 2, 'needs a lawyer': 0, 'needs a person': 2, 'not triggered': 0, pass: 3 }), 'No line fails. 2 lines warn. 2 lines need a person.');
  assert.equal(said({ fail: 0, warn: 0, 'needs a lawyer': 0, 'needs a person': 0, 'not triggered': 0, pass: 4 }), 'No line fails.');
});

test('the report says what it is a check of: the kind of check, its files by name or by their count, and the filing date when one was given', () => {
  const file = (name) => ({ name, path: `C:\\m\\${name}`, bytes: 1, pageCount: 1, sha256: 'a'.repeat(64), record: 'used' });
  const subject = (over) => check.reportView(report([line()], over)).subject;
  assert.equal(subject({}), 'Bundle check of agreed.pdf');
  assert.equal(subject({ files: [file('agreed.pdf'), file('disputed.pdf')] }), 'Bundle check of agreed.pdf and disputed.pdf');
  assert.equal(subject({ check: 'affidavit', files: [file('a.pdf'), file('b.pdf'), file('c.pdf')] }), 'Affidavit check of 3 files');
  assert.equal(subject({ filingDate: '2026-11-30' }), 'Bundle check of agreed.pdf, intended filing date 2026-11-30');
  // A kind of check the screen does not know is named as the engine named it.
  assert.equal(subject({ check: 'other' }), 'other of agreed.pdf');
});

test("the kinds of check are named as the form's own list names them", () => {
  const page = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'renderer', 'index.html'), 'utf8');
  const options = [...page.match(/<select id="check-kind">(.+?)<\/select>/)[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(options, [['bundle', 'Bundle check'], ['affidavit', 'Affidavit check']]);
  for (const [value, words] of options) assert.equal(check.reportView(report([line()], { check: value })).subject, `${words} of agreed.pdf`);
});

test("the notice's detail shows its confirm flag as the report prints it, and the option to raise with the Registrar with its plan as the engine gave them", () => {
  const notice = line({
    file: null,
    fileIndex: null,
    check: 'Notice to the Registrar',
    ruleId: 'ST-LIMIT-NOTICE',
    status: 'warn',
    detail: 'Inform the Registrar by Fri 13 Nov 2026.',
    confirm: 'Not settled.',
    notifyBy: '2026-11-13',
    countedDay: '2026-11-15',
    option: { heading: 'An option to raise with the Registrar', plan: [{ files: ['a.pdf', 'b.pdf'], bytes: 2 }, { files: ['c.pdf'], bytes: 1 }], lines: ['2 submissions.', 'PD 86(4) names no split as the cure.'] },
    paragraph: 'PD 86(4)',
    quote: 'q',
    note: 'n',
  });
  const [item] = check.reportView(report([notice], { filingDate: '2026-11-30' })).items;
  assert.deepEqual(item.detail.facts, [
    ['check', 'Check', 'Notice to the Registrar'],
    ['file', 'File', 'The submission'],
    ['rule', 'Rule ID', 'ST-LIMIT-NOTICE'],
    ['paragraph', 'Paragraph', 'PD 86(4)'],
    ['flag', 'Flag', 'confirm: Not settled.'],
  ]);
  assert.deepEqual(item.detail.option, {
    heading: 'An option to raise with the Registrar',
    plan: {
      columns: ['Submission', 'Files', 'Size (bytes)'],
      rows: [
        ['1', 'a.pdf, b.pdf', '2'],
        ['2', 'c.pdf', '1'],
      ],
    },
    lines: ['2 submissions.', 'PD 86(4) names no split as the cure.'],
  });
});

test("an option with no plan, a document over a limit on its own, still shows the engine's heading above its lines", () => {
  const notice = line({ file: null, fileIndex: null, check: 'Notice to the Registrar', ruleId: 'ST-LIMIT-NOTICE', status: 'warn', detail: 'Inform the Registrar.', option: { heading: 'An option to raise with the Registrar', plan: null, lines: ['No plan: one document cannot be split.', 'The Registrar directs.'] } });
  const [item] = check.reportView(report([notice])).items;
  assert.deepEqual(item.detail.option, { heading: 'An option to raise with the Registrar', plan: null, lines: ['No plan: one document cannot be split.', 'The Registrar directs.'] });
});

test("the report's own facts are where it was written, the profile, the check, the filing date and the pages its rules were read from, with each file checked", () => {
  const r = report([line()], { filingDate: '2026-11-30' });
  const view = check.reportView(r);
  assert.equal(view.build, 'b7');
  assert.equal(view.name, 'Check report agreed v1.pdf');
  assert.deepEqual(view.about.facts, [
    ['Report', r.outputs.pdf],
    ['Report as HTML', r.outputs.html],
    ['Profile', 'STATE-CIVIL-EFS'],
    ['Check', 'bundle'],
    ['Intended filing date', '2026-11-30'],
    ['Rules read from', 'State Courts Practice Directions 2021, last updated 15 Jul 2026'],
  ]);
  assert.deepEqual(view.about.files, {
    caption: 'Files checked',
    columns: ['File', 'Path', 'Pages', 'Size (bytes)', 'SHA-256', 'Build record'],
    rows: [['agreed.pdf', 'C:\\m\\agreed.pdf', '53', '101804', 'a'.repeat(64), 'used']],
  });
  assert.equal(Object.fromEntries(check.reportView(report([line()])).about.facts)['Intended filing date'], 'None given');
  // A file that was not read has no page count and no hash, and its cells are empty.
  const unread = check.reportView(report([line()], { files: [{ name: 'big.pdf', path: 'C:\\m\\big.pdf', bytes: 9, pageCount: null, sha256: null, record: 'not read' }] }));
  assert.deepEqual(unread.about.files.rows, [['big.pdf', 'C:\\m\\big.pdf', '', '9', '', 'not read']]);
});

// Edge case 12.
test('a file name in Chinese, in Malay and in Tamil is shown in the list and in the detail as the engine gave it', () => {
  for (const name of ['合同副本 (synthetic).pdf', 'Surat perjanjian (synthetic).pdf', 'ஒப்பந்தம் (synthetic).pdf']) {
    const [item] = check.reportView(report([line({ file: name })])).items;
    assert.equal(item.where, `${name}, PD 88`);
    assert.deepEqual(item.detail.facts[1], ['file', 'File', name]);
  }
});

test('the words of the working state count the files, and the words that refuse a run name what to do', () => {
  assert.equal(check.workingText(1), 'Court Bundler is reading 1 file. The report shows here when the check is done.');
  assert.equal(check.workingText(2), 'Court Bundler is reading 2 files. The report shows here when the check is done.');
  assert.equal(check.noFilesText, 'There is no file to check. Add the PDFs of the submission with "Add files", or press "Use the bundles built in this run", then run the check.');
  assert.equal(check.runningText, 'A check is running. Its report shows when it is done.');
  assert.equal(check.staleText, 'The form has changed since this check was run. Run the check again for a report of what the form holds now.');
});
