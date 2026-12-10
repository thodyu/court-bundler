'use strict';

// The status of a check line that fails, as the stylesheets draw it (build issue 220,
// fix round 3, ruling 16 and build issues 202 and 203): on every screen that shows check
// lines, a failing line's status word is in the signal colour with the
// shell's mark in the signal colour before it, and the same word on any other
// line is not. The Windows run met the fault as a line marked a fail on its
// row only, whose word kept the status it was written with. The page stand-in
// computes no style, so this reads the cascade of the stylesheets as the page
// links them (css-cascade.js) for the elements of the page's markup, and where
// the page really draws is still for the Windows run (screens-electron.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { drawn, split, parseCompound } = require('./css-cascade');

const RENDERER = path.join(__dirname, '..', '..', 'app', 'renderer');
const read = (name) => fs.readFileSync(path.join(RENDERER, name), 'utf8');
// The stylesheets in the order the page links them.
const SHEETS = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => read(m[1]));

const el = (tag, attrs = {}) => ({ tag, attrs });
// The page above the screens: the root, the body and the work area that holds main.
const PAGE = [el('html'), el('body'), el('div', { id: 'scroll' })];
const COLOUR = ['color'];
const FILL = ['background', 'background-color'];
const STATUSES = ['pass', 'warn', 'needs a lawyer', 'needs a person', 'not triggered'];

// The Bundle and the Exhibit set screens' check lines: a table of the build's
// result, each row marked with the status of its line, the word in a cell of
// its own as a span of the shell's .st. The word has no status of its own, so
// the row's is the line's (the Windows run marks a row a fail and reads the
// word it holds); word, when given, is a status the word carries too.
const row = (kind, line, word = null) => [
  ...PAGE,
  el('main'),
  el('section', { id: kind }),
  el('div', { id: `${kind}-detail`, class: 'detail' }),
  el('div', { id: `${kind}-built` }),
  el('table'),
  el('tbody'),
  el('tr', { 'data-status': line }),
  el('td'),
  el('span', word === null ? { class: 'st' } : { class: 'st', 'data-status': word }),
];

const signal = (found) => Boolean(found) && found.value === 'var(--signal)';

test('on the Bundle and the Exhibit set screens a line that fails has its status word and its mark in the signal colour when only its row says so, and its cells on the wash', () => {
  for (const kind of ['bundle', 'exhibits']) {
    // The word reads its row's status, or carries a fail itself.
    for (const word of [null, 'fail']) {
      const chain = row(kind, 'fail', word);
      const text = drawn(SHEETS, chain, COLOUR);
      assert.ok(signal(text), `${kind}: a failing line whose word carries ${JSON.stringify(word)} has the colour ${JSON.stringify(text)}`);
      const mark = drawn(SHEETS, chain, FILL, '::before');
      assert.ok(signal(mark), `${kind}: a failing line whose word carries ${JSON.stringify(word)} has the mark ${JSON.stringify(mark)}`);
      const cell = drawn(SHEETS, [...chain.slice(0, -1)], FILL);
      assert.equal(cell && cell.value, 'var(--signal-wash)', `${kind}: the cell of a failing line has ${JSON.stringify(cell)}`);
    }
    // Any other line has neither, and its cells no wash.
    for (const status of STATUSES) {
      const chain = row(kind, status);
      assert.equal(signal(drawn(SHEETS, chain, COLOUR)), false, `${kind}: a line that is "${status}" has the signal colour`);
      assert.equal(signal(drawn(SHEETS, chain, FILL, '::before')), false, `${kind}: a line that is "${status}" has the signal mark`);
      assert.notEqual((drawn(SHEETS, chain.slice(0, -1), FILL) || {}).value, 'var(--signal-wash)', `${kind}: a line that is "${status}" has the wash`);
    }
  }
});

test('a status word that reads its row is drawn with the mark and the colour of the same status on a word that carries it, for every status (one marker, build issue 220 ruling 4)', () => {
  for (const status of ['fail', ...STATUSES]) {
    const own = [...PAGE, el('main'), el('section', { id: 'deadlines' }), el('span', { class: 'st', 'data-status': status })];
    for (const [what, props, pseudo] of [['colour', COLOUR, null], ['fill', FILL, '::before'], ['ring', ['box-shadow'], '::before'], ['corners', ['border-radius'], '::before']]) {
      const byRow = drawn(SHEETS, row('bundle', status), props, pseudo);
      const byOwn = drawn(SHEETS, own, props, pseudo);
      assert.deepEqual(byRow && byRow.value, byOwn && byOwn.value, `"${status}": the ${what} of a word that reads its row, ${JSON.stringify(byRow)}, and of one that carries its status, ${JSON.stringify(byOwn)}`);
    }
  }
});

test('on the Check report a fail has its status word and its mark in the signal colour in its group heading and its detail, and the count of no fail has neither', () => {
  const top = [...PAGE, el('main'), el('section', { id: 'check' }), el('div', { id: 'check-result' }), el('div', { id: 'check-report' })];
  const heading = (status) => [...top, el('div', { class: 'panes' }), el('div', { id: 'check-list', class: 'list' }), el('div', { id: 'check-lines' }), el('h3', { class: 'group-h', 'data-status': status }), el('span', { class: 'st', 'data-status': status })];
  const detail = (status) => [...top, el('div', { class: 'panes' }), el('div', { id: 'check-side', class: 'detail' }), el('div', { id: 'check-detail', 'data-status': status }), el('p', { id: 'check-detail-meta' }), el('span', { id: 'check-detail-status', class: 'st', 'data-status': status })];
  const count = (status, n) => [...top, el('ul', { id: 'check-counts' }), el('li', { 'data-status': status, 'data-count': String(n) }), el('span', { class: 'st', 'data-status': status, 'data-count': String(n) })];
  for (const [name, of] of [['group heading', heading], ['detail', detail]]) {
    assert.ok(signal(drawn(SHEETS, of('fail'), COLOUR)), `the ${name} of a fail has no signal colour`);
    assert.ok(signal(drawn(SHEETS, of('fail'), FILL, '::before')), `the ${name} of a fail has no signal mark`);
    for (const status of STATUSES) {
      assert.equal(signal(drawn(SHEETS, of(status), COLOUR)), false, `the ${name} of "${status}" has the signal colour`);
      assert.equal(signal(drawn(SHEETS, of(status), FILL, '::before')), false, `the ${name} of "${status}" has the signal mark`);
    }
  }
  assert.ok(signal(drawn(SHEETS, count('fail', 5), COLOUR)));
  assert.ok(signal(drawn(SHEETS, count('fail', 5), FILL, '::before')));
  assert.equal(signal(drawn(SHEETS, count('fail', 0), COLOUR)), false, 'the count of no fail has the signal colour');
  assert.equal(signal(drawn(SHEETS, count('fail', 0), FILL, '::before')), false, 'the count of no fail has the signal mark');
});

// The reader of the cascade, on sheets of its own.
test('the cascade reader gives the declaration a browser would draw: the more specific selector, then the later one, !important first, the pseudo-element apart', () => {
  const page = [el('div', { id: 'a' }), el('p', { class: 'x y', 'data-s': 'fail' })];
  const win = (css, props = ['color'], pseudo = null) => (drawn([css], page, props, pseudo) || {}).value;
  assert.equal(win('p { color: red; } .x { color: blue; }'), 'blue');
  assert.equal(win('.x { color: blue; } p { color: red; }'), 'blue');
  assert.equal(win('.x { color: blue; } .y { color: red; }'), 'red');
  assert.equal(win('#a p { color: green; } .x.y { color: red; }'), 'green');
  assert.equal(win('#a p { color: green; } .x.y { color: red !important; }'), 'red');
  assert.equal(win('[data-s="fail"] { color: red; } [data-s="pass"] { color: blue; }'), 'red');
  assert.equal(win('[data-s] { color: red; } p { color: blue; }'), 'red');
  assert.equal(win('div > p { color: red; }'), 'red');
  assert.equal(win('body > p { color: red; }'), undefined);
  assert.equal(win('div p { color: red; }'), 'red');
  assert.equal(win('span p { color: red; }'), undefined);
  assert.equal(win('p:is(.x, .z) { color: red; } p { color: blue; }'), 'red');
  assert.equal(win('p:not(.x) { color: red; } p { color: blue; }'), 'blue');
  assert.equal(win('p:not([data-s="pass"]) { color: red; }'), 'red');
  assert.equal(win('p:where(.x) { color: red; } p { color: blue; }'), 'blue');
  assert.equal(win('p:hover { color: red; } p:focus-visible { color: red; }'), undefined);
  assert.equal(win('p { color: blue; } p::before { color: red; }'), 'blue');
  assert.equal(win('p { color: blue; } p::before { color: red; }', ['color'], '::before'), 'red');
  assert.equal(win('p { background: red; background-color: blue; }', ['background', 'background-color']), 'blue');
  assert.equal(win('p { background-color: blue; background: red; }', ['background', 'background-color']), 'red');
  assert.equal(win('p { color: var(--a); margin: 0 }'), 'var(--a)');
  assert.equal(win('p { content: "a;b"; color: red }'), 'red');
});

test('the cascade reader throws on a rule it cannot judge for the element, and on a sheet it cannot read, and on nothing it can rule out', () => {
  const page = [el('div', { id: 'a' }), el('p', { class: 'x' })];
  assert.throws(() => drawn(['p:first-child { color: red; }'], page, ['color']), /cannot judge "p:first-child"/);
  assert.throws(() => drawn(['div + p { color: red; }'], page, ['color']), /cannot judge "div \+ p"/);
  assert.throws(() => drawn(['@media (min-width: 1px) { p { color: red; } }'], page, ['color']), /cannot judge "p" in @media/);
  assert.throws(() => drawn(['@layer x; p { color: red; }'], page, ['color']), /cannot judge/);
  assert.throws(() => drawn(['p:has(b) { color: red; }'], page, ['color']), /cannot judge "p:has\(b\)"/);
  // A rule that cannot match the element is no matter, whatever it says.
  assert.equal(drawn(['span:first-child { color: red; } @media (min-width: 1px) { span { color: red; } } p:not(.x):has(b) { color: red; } @font-face { font-family: f; }'], page, ['color']), null);
  assert.equal(drawn(['@keyframes k { from { color: red; } }'], page, ['color']), null);
});

test('the cascade reader splits a selector into its compounds and reads a compound into its parts', () => {
  assert.deepEqual(split('#a > .b:is(.c, .d) [x="1 2"]::before'), [
    { compound: '#a', before: null },
    { compound: '.b:is(.c, .d)', before: '>' },
    { compound: '[x="1 2"]::before', before: ' ' },
  ]);
  assert.deepEqual(parseCompound('span.st[data-status="fail"]::before'), {
    parts: [{ kind: 'type', name: 'span' }, { kind: 'class', name: 'st' }, { kind: 'attr', name: 'data-status', operator: '=', value: 'fail' }],
    pseudo: '::before',
  });
  assert.throws(() => parseCompound('p?'), /cannot read/);
  assert.throws(() => parseCompound('[a~=b]'), /cannot read the attribute selector/);
});
