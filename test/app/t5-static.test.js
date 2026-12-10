'use strict';

// The searches of spec T5.4 and T5.6 (i) and (j), over the app's own shipped
// source, engine/ and app/. app/main/net-block.js names what it blocks, so it is
// the one file left out of each search.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const BLOCK = 'app/main/net-block.js';

// Every source file of engine/ and app/, as [path from the repository, text].
function shipped() {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(child);
      else if (/\.(js|html|css)$/.test(e.name)) out.push([child, fs.readFileSync(path.join(root, child), 'utf8')]);
    }
  };
  walk('engine');
  walk('app');
  return out;
}

const MODULES = '(?:node:)?(?:http|https|net|tls|dgram|dns)';
// T5.4's list: the strings, then an import of a network module in each form.
const T54 = [
  /http:/,
  /https:/,
  /net\.request/,
  /fetch\(/,
  /XMLHttpRequest/,
  /WebSocket/,
  /sendBeacon/,
  /shell\.openExternal/,
  new RegExp(`require\\(\\s*['"\`]${MODULES}['"\`]\\s*\\)`),
  new RegExp(`\\bfrom\\s+['"]${MODULES}['"]`),
  new RegExp(`\\bimport\\s*\\(\\s*['"\`]${MODULES}['"\`]\\s*\\)`),
  new RegExp(`\\bimport\\s+['"]${MODULES}['"]`),
];

const hits = (patterns, files = shipped()) => files.filter(([file]) => file !== BLOCK).flatMap(([file, text]) => patterns.filter((p) => p.test(text)).map((p) => `${file}: ${p}`));

test('T5.4: no network string or import in engine/ or app/ outside app/main/net-block.js', () => {
  assert.ok(shipped().length > 40, 'the search found too few files');
  assert.deepEqual(hits(T54), []);
});

test('T5.4: a module of tools/ that app/ or engine/ loads, and so ships, passes the same search', () => {
  const loaded = new Set();
  for (const [file, text] of shipped()) {
    for (const m of text.matchAll(/require\(\s*'(\.[^']+)'\s*\)/g)) {
      const target = path.relative(root, require.resolve(path.join(root, path.dirname(file), m[1]))).split(path.sep).join('/');
      if (target.startsWith('tools/')) loaded.add(target);
    }
  }
  assert.deepEqual([...loaded].sort(), ['tools/lib/licences.js']);
  const files = [...loaded].map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]);
  assert.deepEqual(hits(T54, files), []);
  // And it loads nothing but Node's fs and path.
  for (const [f, text] of files) assert.deepEqual([...text.matchAll(/require\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]).sort(), ['node:fs', 'node:path'], f);
});

test('T5.4: the search finds each form it looks for', () => {
  const samples = ["fetch('x')", 'new XMLHttpRequest()', "require('node:dns')", 'require("tls")', "import x from 'node:http'", "import('net')", "import 'dgram'", 'navigator.sendBeacon(u)', 'shell.openExternal(u)', 'net.request(u)', 'new WebSocket(u)', 'see https://x', 'see http://x'];
  for (const s of samples) assert.notDeepEqual(hits(T54, [['app/x.js', s]]), [], s);
  for (const s of ["require('node:fs')", "require('netlify')", "require('./net-block')", 'app://ui/index.html'])assert.deepEqual(hits(T54, [['app/x.js', s]]), [], s);
  assert.deepEqual(hits(T54, [[BLOCK, "require('node:http')"]]), []);
});

test('T5.6 (i): app/ holds no autoUpdater and no crashReporter.start outside app/main/net-block.js, which blocks the updater', () => {
  const app = shipped().filter(([file]) => file.startsWith('app/'));
  assert.deepEqual(hits([/autoUpdater/, /crashReporter\.start/], app), []);
  assert.match(fs.readFileSync(path.join(root, BLOCK), 'utf8'), /\['autoUpdater', 'autoUpdater', \['setFeedURL', 'checkForUpdates'\]\]/);
});

test('T5.6 (j): every pdf.js getDocument call in engine/ passes isEvalSupported: false', () => {
  const calls = shipped().filter(([file]) => file.startsWith('engine/')).flatMap(([file, text]) => [...text.matchAll(/getDocument\(\s*([A-Za-z_$][\w$]*)\s*\)/g)].map((m) => [file, text, m[1]]));
  const all = shipped().flatMap(([file, text]) => [...text.matchAll(/getDocument\(/g)].map(() => file));
  assert.ok(calls.length > 0, 'no getDocument call found');
  assert.equal(calls.length, all.filter((f) => f.startsWith('engine/')).length, 'a getDocument call not given a named options object');
  for (const [file, text, name] of calls) {
    assert.match(text, new RegExp(`const ${name.replace('$', '\\$')} = \\{ isEvalSupported: false,`), file);
    // Nothing sets it again.
    assert.equal(text.match(/isEvalSupported/g).length, 2, `${file}: isEvalSupported named other than in its comment and its options`);
  }
});
