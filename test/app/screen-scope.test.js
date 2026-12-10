'use strict';

// The scope of each screen's own stylesheet (build issue 203, ruling 14, tightened by
// build issue 220, ruling 6). The shell and the screens share class names (.field,
// .run, .st, .list-h, .state and others), so a rule of a screen's stylesheet
// that names a class alone restyles every other screen as well. Every
// selector of every rule of such a file must therefore have its subject, the
// element it styles, inside one of the file's screens: the chain of compounds
// that leads to the subject by descendant and child combinators holds the id
// of a screen of the file, or of an element inside one in index.html. An id
// in :not() or :has() says nothing of where the subject is, nor does one
// before a sibling combinator, and an :is() or :where() scopes only when each
// of its arguments does. What the reader cannot judge, a rule nested in
// another, one that names the nesting selector, an at-rule other than @media,
// @keyframes and @font-face, a stray closing brace or a block never closed,
// is listed with the rules out of scope, so it fails the file. The files are read as text
// (css-read.js), and so is the page.
// Where the page draws is for the Windows run (screens-electron.test.js),
// since the page stand-in computes no style.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '..', '..', 'app', 'renderer');
// Each screen's own stylesheet, with the screens it styles.
const FILES = {
  'working-screens.css': ['bundle', 'exhibits', 'panel', 'licences'],
  'check-report.css': ['check'],
  'deadlines.css': ['deadlines'],
};

const { selectors, parse } = require('./css-read');

// Every rule of a stylesheet, as { selector, body }, read as css-read.js reads
// them: a rule inside @media is read as a rule, and the frames of @keyframes
// are no selectors. refused: what the reader does not read as a plain rule (a
// statement at-rule, an at-rule it does not know, a nested rule and the
// nesting selector), each of which the guard refuses (review-220, F2).
function rules(css) {
  const { rules: all, refused } = parse(css);
  return { refused, rules: all.filter((r) => !r.at.some((a) => a.startsWith('@keyframes'))) };
}

// A selector as its compounds and the combinators between them:
// [{ compound, before }], where before is the combinator that joins the
// compound to the one before it (' ', '>', '+', '~', or null for the first).
function compounds(selector) {
  const out = [];
  let depth = 0;
  let current = '';
  let pending = null;
  const push = () => {
    if (current) out.push({ compound: current, before: out.length ? pending || ' ' : null });
    current = '';
    pending = null;
  };
  for (const ch of selector.trim()) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (depth === 0 && /[\s>+~]/.test(ch)) {
      if (current) push();
      if (ch !== ' ' && !/\s/.test(ch)) pending = ch;
      continue;
    }
    current += ch;
  }
  push();
  return out;
}

// What a compound says outside its parentheses, with each :is() and :where()
// apart: { ids, lists }.
function partsOf(compound) {
  const ids = [];
  const lists = [];
  let plain = '';
  for (let i = 0; i < compound.length; i++) {
    if (compound[i] === '(') {
      let depth = 1;
      let j = i + 1;
      while (depth) {
        if (compound[j] === '(') depth++;
        if (compound[j] === ')') depth--;
        j++;
      }
      if (/:(?:is|where)$/.test(plain)) lists.push(compound.slice(i + 1, j - 1));
      i = j - 1;
      plain += '()';
      continue;
    }
    if (compound[i] === '[') {
      i = compound.indexOf(']', i);
      plain += '[]';
      continue;
    }
    plain += compound[i];
  }
  for (const m of plain.matchAll(/#([A-Za-z_][\w-]*)/g)) ids.push(m[1]);
  return { ids, lists };
}

// How a compound places what follows it inside a screen: 'inner' when it has
// the id of an element inside a screen, whose siblings and their descendants
// are inside it too; 'root' when it has a screen's own id, or an :is() or
// :where() whose every argument is a selector inside a screen, whose
// descendants are inside but whose siblings need not be; or null.
function anchors(compound, scope) {
  const { ids, lists } = partsOf(compound);
  if (ids.some((id) => scope.inside.has(id) && !scope.roots.has(id))) return 'inner';
  if (ids.some((id) => scope.roots.has(id))) return 'root';
  if (lists.some((list) => selectors(list).every((s) => scoped(s, scope)))) return 'root';
  return null;
}

const SIBLING = new Set(['+', '~']);

// Whether a selector's subject lies inside a screen: back from the subject, a
// compound anchors it, and a 'root' anchor only when the subject is the root
// itself or the step after the root is a descendant or child combinator.
function scoped(selector, scope) {
  const chain = compounds(selector);
  for (let i = chain.length - 1; i >= 0; i--) {
    const how = anchors(chain[i].compound, scope);
    if (how === 'inner') return true;
    if (how === 'root') return i === chain.length - 1 || !SIBLING.has(chain[i + 1].before);
  }
  return false;
}

// The ids of the named screens' sections of index.html: each section's own and
// every id inside it, as { inside, roots }, roots the sections' own.
function idsOfScreens(html, screens) {
  const inside = new Set();
  for (const name of screens) {
    const open = html.indexOf(`<section id="${name}"`);
    assert.notEqual(open, -1, `index.html has the section #${name}`);
    const close = html.indexOf('</section>', open);
    assert.notEqual(close, -1, `the section #${name} is closed`);
    // A section holds no other section, so the first close ends it.
    assert.equal(html.slice(open + 1, close).includes('<section'), false, `the section #${name} holds no other section`);
    for (const m of html.slice(open, close).matchAll(/\bid="([^"]+)"/g)) inside.add(m[1]);
  }
  return { inside, roots: new Set(screens) };
}

// What the reader refused of a stylesheet, then the selectors whose subject
// lies in none of the screens.
function unscoped(css, scope) {
  const read = rules(css);
  const out = [...read.refused];
  for (const rule of read.rules) {
    for (const selector of selectors(rule.selector)) if (!scoped(selector, scope)) out.push(selector);
  }
  return out;
}

const HTML = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');

for (const [file, screens] of Object.entries(FILES)) {
  test(`${file}: the subject of every selector of every rule lies inside ${screens.map((s) => `#${s}`).join(', ')}`, () => {
    const css = fs.readFileSync(path.join(RENDERER, file), 'utf8');
    assert.ok(rules(css).rules.length > 20, 'the file is read, with its rules');
    assert.deepEqual(unscoped(css, idsOfScreens(HTML, screens)), [], `selectors that style an element outside ${file}'s screens`);
  });
}

test('the scope reader tells a scoped selector from an unscoped one', () => {
  const inside = { inside: new Set(['bundle', 'bundle-built']), roots: new Set(['bundle']) };
  assert.deepEqual(unscoped('.field { margin: 0; }', inside), ['.field']);
  assert.deepEqual(unscoped('.field :is(label, .term) { margin: 0; }', inside), ['.field :is(label, .term)']);
  assert.deepEqual(unscoped('#bundle .a, .b { margin: 0; }', inside), ['.b']);
  assert.deepEqual(unscoped(':is(#bundle, #bundle-built) .a, #bundle-built .b { margin: 0; }', inside), []);
  assert.deepEqual(unscoped('#check .a { margin: 0; }', inside), ['#check .a']);
  assert.deepEqual(unscoped('/* .x { } */ #bundle .a { margin: 0; }', inside), []);
  assert.deepEqual(unscoped('@media (max-height: 760px) { #bundle .a { margin: 0; } .b { margin: 0; } }', inside), ['.b']);
  assert.deepEqual(unscoped('@keyframes x { from { opacity: 0; } to { opacity: 1; } } #bundle .a { margin: 0; }', inside), []);
});

// Build issue 220, ruling 6: naming an allowed id anywhere in a selector is not
// enough. Each of these names #bundle, and each styles an element outside it.
test("a selector is scoped only when its subject lies inside the screen: an id in :not() or :has(), in an :is() with an id of another screen, or before a sibling combinator does not scope it", () => {
  const inside = { inside: new Set(['bundle', 'bundle-built']), roots: new Set(['bundle']) };
  for (const selector of ['.field:not(#bundle)', ':is(#bundle, #check) .field', '#bundle ~ section .field', 'main:has(#bundle) .field', '#bundle + .field', ':where(#bundle, .x) .field']) {
    assert.deepEqual(unscoped(`${selector} { margin: 0; }`, inside), [selector], selector);
  }
  for (const selector of ['#bundle .field', '#bundle > .field:not(.x)', ':is(#bundle, #bundle-built) .field', '#bundle-built tr + tr', '.x ~ #bundle-built .field', '#bundle .a:has(+ .b)', '#bundle:not([hidden]) .field::before']) {
    assert.deepEqual(unscoped(`${selector} { margin: 0; }`, inside), [], selector);
  }
});

// Review-220, F2: a browser applies a rule nested in another and a rule after a
// statement at-rule, so the reader judges the rule each holds or refuses it.
test('a rule nested in another, the nesting selector, a statement at-rule, an at-rule the reader does not know, a stray closing brace and a block never closed are refused, and the rule after a statement or a stray brace is judged', () => {
  const inside = { inside: new Set(['bundle', 'bundle-built']), roots: new Set(['bundle']) };
  assert.deepEqual(unscoped('.field { margin: 0; #bundle-built & { margin: 0; } }', inside), ['".field" holds a rule nested in it', '.field']);
  assert.deepEqual(unscoped('#bundle .field { margin: 0; & .x { margin: 0; } }', inside), ['"#bundle .field" holds a rule nested in it']);
  assert.deepEqual(unscoped('#bundle-built & { margin: 0; }', inside), ['"#bundle-built &" names the nesting selector &']);
  assert.deepEqual(unscoped('@layer screens;\n.field { margin: 0; }', inside), ['"@layer screens" is a statement, which no rule reads', '.field']);
  assert.deepEqual(unscoped('@charset "utf-8";\n#bundle .a { margin: 0; }', inside), ['"@charset "utf-8"" is a statement, which no rule reads']);
  assert.deepEqual(unscoped('@import url(x.css);\n#bundle .a { margin: 0; }', inside), ['"@import url(x.css)" is a statement, which no rule reads']);
  assert.deepEqual(unscoped('@supports (display: grid) { #bundle .a { margin: 0; } }', inside), ['"@supports (display: grid)" is an at-rule the reader does not know']);
  assert.deepEqual(unscoped('@layer screens { #bundle .a { margin: 0; } }', inside), ['"@layer screens" is an at-rule the reader does not know']);
  assert.deepEqual(unscoped('@font-face { font-family: x; }', inside), ['@font-face']);
  // A sheet cut off or with a brace too many is refused, and the rules it can read are judged.
  assert.deepEqual(unscoped('#bundle .a { margin: 0; }\n}\n.field { margin: 0; }', inside), ['a closing brace closes no block', '.field']);
  assert.deepEqual(unscoped('#bundle .a { margin: 0;', inside), ['"#bundle .a" opens a block that is never closed']);
  assert.deepEqual(unscoped('@media (min-width: 1px) { #bundle .a { margin: 0; }', inside), ['"@media (min-width: 1px)" opens a block that is never closed']);
});

test('the screens of each stylesheet are sections of index.html, with ids inside, and no screen is in two', () => {
  const of = (file) => idsOfScreens(HTML, FILES[file]).inside;
  for (const id of ['bundle', 'exhibits', 'panel', 'licences', 'bundle-built', 'exhibits-built', 'files', 'electron', 'refresh']) assert.ok(of('working-screens.css').has(id), `#${id} lies in a screen of build issue 203`);
  for (const id of ['check', 'check-form', 'deadlines', 'matter']) assert.equal(of('working-screens.css').has(id), false, `#${id} is no screen of build issue 203`);
  for (const id of ['check', 'check-form', 'check-counts', 'check-side']) assert.ok(of('check-report.css').has(id), `#${id} lies in the Check report screen`);
  for (const id of ['deadlines', 'demo', 'deadlines-list', 'deadlines-detail']) assert.ok(of('deadlines.css').has(id), `#${id} lies in the Deadlines screen`);
  const all = Object.values(FILES).flat();
  assert.equal(new Set(all).size, all.length);
});
