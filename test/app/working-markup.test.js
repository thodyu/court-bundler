'use strict';

// The Bundle, Exhibit set, Data panel and Licences screens (build issue 203), read as text
// from app/renderer/index.html: each is layout E2, a list beside its detail,
// each holds its states with their words, and the names that the demo steps of
// docs/building.md tell a person to press are on the screen they name. What
// the page's script does with this markup is in working-page.test.js, and how
// it is drawn is in the Windows run (screens-electron.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const page = fs.readFileSync(path.join(root, 'app', 'renderer', 'index.html'), 'utf8');
const building = fs.readFileSync(path.join(root, 'docs', 'building.md'), 'utf8');

// A screen's part of the page, from its <section> to the end of it.
function section(id) {
  const open = page.indexOf(`<section id="${id}"`);
  assert.ok(open >= 0, `the page holds no screen ${id}`);
  return page.slice(open, page.indexOf('</section>', open));
}
// The opening tag of the element with an id.
function tag(id, within = page) {
  const m = new RegExp(`<[a-z0-9]+ [^>]*\\bid="${id}"[^>]*>`).exec(within);
  assert.ok(m, `no element with the id ${id}`);
  return m[0];
}
// The text of the element with an id, which holds no element of its own.
function textOf(id, within = page) {
  const m = new RegExp(`<[a-z0-9]+ [^>]*\\bid="${id}"[^>]*>([^<]*)<`).exec(within);
  assert.ok(m, `no element with the id ${id}`);
  return m[1];
}
const hidden = (id, within) => /\shidden(?=[\s>])/.test(tag(id, within));
// Every text of a part of the page that a person reads: what lies between two tags.
const texts = (html) => [...html.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter(Boolean);

const SCREENS = ['bundle', 'exhibits', 'panel', 'licences'];

test('each of the four screens is layout E2: one list beside one detail, the detail a named region that Tab reaches', () => {
  for (const id of SCREENS) {
    const s = section(id);
    assert.equal([...s.matchAll(/class="panes"/g)].length, 1, `${id}: one split view`);
    assert.equal([...s.matchAll(/<div class="list">/g)].length, 1, `${id}: one list`);
    const detail = tag(`${id}-detail`, s);
    assert.match(detail, /class="detail"/, id);
    assert.match(detail, /role="region"/, id);
    assert.match(detail, /tabindex="0"/, id);
    const name = /aria-labelledby="([a-z-]+)"/.exec(detail);
    if (name) assert.ok(s.includes(`id="${name[1]}"`), `${id}: the detail is named by #${name[1]}, which the screen does not hold`);
    else assert.match(detail, /aria-label="[^"]+"/, `${id}: the detail has no name`);
    assert.ok(s.indexOf('<div class="list">') < s.indexOf(`id="${id}-detail"`), `${id}: the list comes before the detail`);
  }
});

test('edge 5: the Bundle and Exhibit set screens hold the four states of a build, the empty one on show first, each with its words', () => {
  const words = {
    bundle: {
      'bundle-empty-title': 'No bundle has been built from this form',
      'bundle-empty-how': 'Add the documents with "Add files", fill in each row, then press "Build the bundle". Its index and the checks run on the built file show here.',
      'bundle-empty-safe': "A build changes no document it reads. It writes the bundle to the matter's output folder.",
      'bundle-working-title': 'Building the bundle',
      'bundle-failed-title': 'The bundle was not built',
    },
    exhibits: {
      'exhibits-empty-title': 'No exhibit set has been built from this form',
      'exhibits-empty-how': 'Name the deponent, add the exhibits with "Add files" in the order the affidavit refers to them, then press "Build the exhibit set". Its contents table, its marks and the next mark in the deponent\'s register show here.',
      'exhibits-empty-safe': "A build changes no document it reads. It writes the set to the matter's output folder.",
      'exhibits-working-title': 'Building the exhibit set',
      'exhibits-failed-title': 'The exhibit set was not built',
    },
  };
  for (const kind of ['bundle', 'exhibits']) {
    const s = section(kind);
    assert.deepEqual(['empty', 'working', 'failed', 'built'].map((state) => hidden(`${kind}-${state}`, s)), [false, true, true, true], kind);
    for (const [id, text] of Object.entries(words[kind])) assert.equal(textOf(id, s), text, id);
    // What a state says of this build is written by the script, so it starts empty.
    for (const id of [`${kind}-working-what`, `${kind}-failed-why`]) assert.equal(textOf(id, s), '', id);
    // The states lie in the detail, under the buttons that build.
    const order = [`id="${kind}-detail"`, `id="${kind}-run"`, `id="${kind}-build"`, `id="${kind}-show"`, `id="${kind}-result"`, `id="${kind}-empty"`].map((mark) => s.indexOf(mark));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `${kind}: the order of the detail`);
    assert.ok(order.every((at) => at >= 0), kind);
    assert.match(tag(`${kind}-show`, s), /\sdisabled(?=[\s>])/, `${kind}: "Show the PDF" waits for a build`);
  }
});

test('edge 1 and 2: the Bundle and Exhibit set screens hold "New" as the first item of the list and the one opened, then the saved inputs, then "Fill the form"', () => {
  const fresh = { bundle: ['New bundle', 'Empties the form, for a new bundle.'], exhibits: ['New exhibit set', 'Empties the form, for a new exhibit set.'] };
  for (const kind of ['bundle', 'exhibits']) {
    const s = section(kind);
    const first = tag(`${kind}-new`, s);
    assert.match(first, /^<button type="button"/, kind);
    assert.match(first, /tabindex="0"/, kind);
    assert.match(first, /aria-current="true"/, kind);
    assert.ok(s.includes(`<span class="t">${fresh[kind][0]}</span><span class="s">An empty form, filled by hand.</span>`), kind);
    assert.equal(textOf(`${kind}-name`, s), fresh[kind][0], `${kind}: the detail is named after the opened item`);
    assert.match(tag(`${kind}-saved`, s), /^<ul /, kind);
    assert.equal(textOf(`${kind}-fill`, s), 'Fill the form', kind);
    assert.match(tag(`${kind}-fill`, s), new RegExp(`aria-describedby="${kind}-fill-what"`), kind);
    assert.equal(textOf(`${kind}-fill-what`, s), fresh[kind][1], kind);
    const order = [`id="${kind}-picks"`, `id="${kind}-new"`, '<h3>Saved inputs</h3>', `id="${kind}-saved"`, `id="${kind}-saved-note"`, `id="${kind}-fill"`, `id="${kind}-detail"`].map((mark) => s.indexOf(mark));
    assert.ok(order.every((at) => at >= 0), `${kind}: ${order}`);
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `${kind}: the order of the list`);
    // The list is a list of buttons now, and holds no <select> of saved inputs.
    assert.doesNotMatch(s, new RegExp(`<select id="${kind}-saved"`), kind);
  }
});

test('edge 3 and 5: the data panel holds Refresh, its three states with the reading one on show first, and every part of its facts', () => {
  const s = section('panel');
  assert.equal(textOf('refresh', s), 'Refresh');
  assert.deepEqual(['working', 'failed', 'done'].map((state) => hidden(`panel-${state}`, s)), [false, true, true]);
  assert.equal(textOf('panel-working-title', s), 'Reading the data panel');
  assert.equal(textOf('panel-failed-title', s), 'The data panel could not be read');
  assert.equal(textOf('panel-failed-how', s), 'Press "Refresh" to read it again.');
  assert.equal(textOf('files-title', s), 'Files the app wrote for this matter');
  // The list is the files, and the detail holds the opened file, then where the data lives, the checksum check and what was blocked.
  const order = ['id="refresh"', 'id="panel-done"', 'id="files-count"', 'id="files"', 'id="files-note"', 'id="panel-detail"', 'id="panel-file"', 'id="panel-file-name"', 'id="panel-file-facts"', 'id="where"', 'id="electron"', 'id="blocked-count"', 'id="blocked"', 'id="main-blocked-count"', 'id="main-blocked"'].map((mark) => s.indexOf(mark));
  assert.ok(order.every((at) => at >= 0), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.deepEqual(texts(s.slice(s.indexOf('id="panel-detail"'))).filter((t) => !t.startsWith('id=')), ["Where this matter's data lives", 'Electron', 'Network requests blocked']);
  assert.equal(hidden('panel-file', s), true, 'no file is opened until the facts are read');
});

test('edge 4 and 5: the Licences screen holds its four states with the reading one on show first, and a list of packages, fonts, then Electron and Chromium', () => {
  const s = section('licences');
  assert.deepEqual(['working', 'failed', 'empty', 'done'].map((state) => hidden(`licences-${state}`, s)), [false, true, true, true]);
  assert.equal(textOf('licences-working-title', s), 'Reading the licences');
  assert.equal(textOf('licences-working-what', s), 'Court Bundler is reading the licence of every package and font it ships.');
  assert.equal(textOf('licences-failed-title', s), 'The licences could not be read');
  assert.equal(textOf('licences-failed-how', s), 'Open "Licences" again to read them again. The file THIRD_PARTY_NOTICES.txt in the app\'s own folder holds the same licences.');
  assert.equal(textOf('licences-empty-title', s), 'No package or font is listed');
  assert.equal(textOf('licences-empty-how', s), "The app found no shipped package and no font to list. Open \"Licences\" again to read them again. The file THIRD_PARTY_NOTICES.txt in the app's own folder holds the licences of what it ships.");
  // The file those words name is one the built app holds (tools/lib/portable.js).
  assert.match(fs.readFileSync(path.join(root, 'tools', 'lib', 'portable.js'), 'utf8'), /^\s*'THIRD_PARTY_NOTICES\.txt',$/m);
  const groups = [...s.matchAll(/<div class="list-h">\s*<h3>([^<]+)<\/h3>\s*<span id="([a-z-]+)"><\/span>\s*<\/div>\s*<ul id="([a-z]+)"><\/ul>\s*<ul id="([a-z-]+)" class="list-note"><\/ul>/g)].map((m) => m.slice(1));
  assert.deepEqual(groups, [
    ['Packages', 'packages-count', 'packages', 'packages-failures'],
    ['Fonts', 'fonts-count', 'fonts', 'fonts-failures'],
    ['Electron and Chromium', 'runtime-count', 'runtime', 'runtime-failures'],
  ]);
  // The three groups are one list to the arrow keys.
  const list = s.slice(s.indexOf('id="licences-list"'), s.indexOf('id="licences-detail"'));
  for (const [, , id] of groups) assert.ok(list.includes(`id="${id}"`), id);
  assert.equal(textOf('show-credits', s), "Show Chromium's credits");
  assert.equal(hidden('licences-credits', s), true);
  assert.equal(hidden('credits', s), true);
});

// Edge case 6: the demo's steps name what a person presses. Each name a step
// puts in double quotes is a text of the screen the step is on, word for word.
test('edge 6: every name that moments 1, 3 and 5 of docs/building.md put in quotes is on the screen the moment names', () => {
  const from = building.indexOf('### Run the five moments');
  assert.ok(from >= 0, 'docs/building.md holds no "Run the five moments"');
  const moments = building.slice(from, building.indexOf('\n### ', from + 1));
  const step = (n) => {
    const m = new RegExp(`^${n}\\. \\*\\*[^*]+\\*\\* (.*)$`, 'm').exec(moments);
    assert.ok(m, `docs/building.md holds no moment ${n}`);
    return m[1];
  };
  const quoted = (text) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const rail = texts(page.slice(page.indexOf('<nav'), page.indexOf('</nav>')));
  const on = { 1: 'bundle', 3: 'exhibits', 5: 'panel' };
  // What a moment quotes that is no part of its own screen: the Matter screen's button and a word of the status line.
  const elsewhere = { 1: ['Choose matter folder', 'Built'], 3: [], 5: [] };
  const expected = {
    1: ['Choose matter folder', 'Bundle', 'Saved inputs', 'Fill the form', 'Build the bundle', 'Built', 'Show the PDF'],
    3: ['Exhibit set', 'Build the exhibit set'],
    5: ['Data panel', 'Refresh'],
  };
  for (const n of [1, 3, 5]) {
    const names = quoted(step(n));
    assert.deepEqual(names, expected[n], `moment ${n} quotes other names than this test knows`);
    const screen = texts(section(on[n]));
    for (const name of names) {
      if (elsewhere[n].includes(name)) continue;
      assert.ok(screen.includes(name) || rail.includes(name), `moment ${n} names "${name}", which is on neither the rail nor the ${on[n]} screen`);
    }
  }
  // The same check fails on a name the screen does not hold.
  assert.equal(texts(section('bundle')).includes('Fill the forms'), false);
  assert.equal(texts(section('bundle')).includes('Saved inputs'), true);
  // Moment 5 says what the panel shows, and each part has its place on the screen.
  assert.match(step(5), /where the data lives, the files written with their hashes, the checksum check, and the count of blocked network requests/);
});
