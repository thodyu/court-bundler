'use strict';

// The strings the app's screens show hold no em dash, no en dash and no
// semicolon (build issue 32). Plain British English is read by a person, not here. The
// strings are read from the page's own files, every string and template
// literal of app/renderer/*.js and the whole of index.html, and from app/main/
// and app/preload/, whose refusals and errors the screens show as given. The
// engines' refusals, which keep the Rules' own words, are not scanned. A code's
// own semicolons, its comments and its regular expressions are not strings, so
// they are passed over.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const MARKS = /[–—;]/;

// Every string and template literal of a script, with its line. A template's
// text is its literal parts, each ${} part read as code for literals of its own.
function literals(src) {
  const out = [];
  let i = 0;
  let last = '';
  let word = '';
  const lineAt = (p) => src.slice(0, p).split('\n').length;
  function quoted(q) {
    const start = i;
    let text = '';
    i += 1;
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') {
        text += src[i + 1];
        i += 2;
      } else {
        text += src[i];
        i += 1;
      }
    }
    i += 1;
    out.push({ text, line: lineAt(start) });
  }
  function template() {
    const start = i;
    let text = '';
    i += 1;
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') {
        text += src[i + 1];
        i += 2;
      } else if (src[i] === '$' && src[i + 1] === '{') {
        i += 2;
        code('}');
        text += ' ';
      } else {
        text += src[i];
        i += 1;
      }
    }
    i += 1;
    out.push({ text, line: lineAt(start) });
  }
  function regex() {
    let inClass = false;
    i += 1;
    while (i < src.length && (inClass || src[i] !== '/')) {
      if (src[i] === '\\') i += 1;
      else if (src[i] === '[') inClass = true;
      else if (src[i] === ']') inClass = false;
      i += 1;
    }
    i += 1;
    while (/[a-z]/.test(src[i] || '')) i += 1;
  }
  // Code up to the unmatched `end`, or to the end of the source.
  function code(end) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      if (end && c === end && depth === 0) {
        i += 1;
        return;
      }
      if (c === '/' && src[i + 1] === '/') {
        const nl = src.indexOf('\n', i);
        i = nl < 0 ? src.length : nl;
      } else if (c === '/' && src[i + 1] === '*') {
        i = src.indexOf('*/', i + 2) + 2;
      } else if (c === "'" || c === '"') {
        quoted(c);
        last = 'x';
        word = '';
      } else if (c === '`') {
        template();
        last = 'x';
        word = '';
      } else if (c === '/' && (last === '' || /[(,=:[!&|?{};+\-*%~^<>]/.test(last) || /^(return|typeof|case)$/.test(word))) {
        regex();
        last = 'x';
        word = '';
      } else if (/[A-Za-z0-9_$]/.test(c)) {
        let w = '';
        while (i < src.length && /[A-Za-z0-9_$]/.test(src[i])) w += src[i++];
        word = w;
        last = 'a';
      } else if (/\s/.test(c)) {
        i += 1;
      } else {
        if ('{(['.includes(c)) depth += 1;
        if ('})]'.includes(c)) depth -= 1;
        last = c;
        word = '';
        i += 1;
      }
    }
  }
  code(null);
  return out;
}

const marked = (file) =>
  literals(fs.readFileSync(file, 'utf8'))
    .filter((l) => MARKS.test(l.text))
    .map((l) => `${path.relative(root, file)}:${l.line} ${JSON.stringify(l.text)}`);

const scripts = (dir) =>
  fs
    .readdirSync(path.join(root, dir))
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(root, dir, f));

test("the scanner finds a mark in a string, a template's text and a ${} part's own string, and passes over code, comments and regular expressions", () => {
  const src = [
    "const a = 'one; two';",
    'const b = `three — ${x ? "four – five" : y} six`;',
    '// a comment; with — marks',
    '/* another; */ const c = /[;—]/g.test(d) ? e / f : g;',
    'function h() { return /x;y/.source; }',
    // A quote in a regular expression starts no string.
    "const q = /'/.test(r) ? 'quote' : 'none';",
    "const k = 'plain';",
  ].join('\n');
  assert.deepEqual(literals(src).map((l) => [l.line, l.text]), [
    [1, 'one; two'],
    [2, 'four – five'],
    [2, 'three —   six'],
    [6, 'quote'],
    [6, 'none'],
    [7, 'plain'],
  ]);
  assert.deepEqual(literals(src).filter((l) => MARKS.test(l.text)).map((l) => l.line), [1, 2, 2]);
});

test('no string of the page holds an em dash, an en dash or a semicolon', () => {
  assert.deepEqual(scripts('app/renderer').flatMap(marked), []);
  const html = fs.readFileSync(path.join(root, 'app', 'renderer', 'index.html'), 'utf8');
  assert.deepEqual(html.split('\n').map((l, n) => [n + 1, l]).filter(([, l]) => MARKS.test(l)), []);
});

// The policies of spec 4.2 and a response's content type, whose syntax needs
// the semicolons, are not shown on a screen.
const POLICY = /^default-src |; charset=utf-8$/;

test('no string of the main process, whose refusals the screens show, holds an em dash, an en dash or a semicolon, but a content security policy', () => {
  const files = [...scripts('app/main'), ...scripts('app/preload')];
  // The preload's refusals reach the screens too, though it holds no mark today.
  const rel = files.map((file) => path.relative(root, file).split(path.sep).join('/'));
  assert.ok(rel.includes('app/preload/preload.js') && rel.includes('app/main/paths.js'), rel.join(', '));
  const found = files.flatMap((file) =>
    literals(fs.readFileSync(file, 'utf8'))
      .filter((l) => MARKS.test(l.text) && !POLICY.test(l.text))
      .map((l) => `${path.relative(root, file)}:${l.line} ${JSON.stringify(l.text)}`),
  );
  assert.deepEqual(found, []);
});

// Two files outside app/ whose strings the screens show. The profile
// (engine/profiles/state-civil-efs.js) also holds the Rules' own words, with
// their punctuation, which no screen shows, so what is scanned is what the
// Matter screen shows of it: the profile's facts(), its ID, its name and each
// source's name, address and date. tools/lib/licences.js, whose font lines and
// refusals the licences screen shows, is scanned as source, like app/main/.
const strings = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []);

test('no string the Matter screen shows of the profile, and no string of the licences reader, holds an em dash, an en dash or a semicolon', () => {
  const shown = strings(require('../../engine/profiles/state-civil-efs').facts());
  assert.ok(shown.length >= 5, `the profile shows ${shown.length} strings, so the scan reads too little`);
  assert.deepEqual(shown.filter((text) => MARKS.test(text)), []);
  const file = path.join(root, 'tools', 'lib', 'licences.js');
  assert.ok(literals(fs.readFileSync(file, 'utf8')).length > 0, 'tools/lib/licences.js holds no string, so the scan reads nothing');
  assert.deepEqual(marked(file), []);
});
