'use strict';

// The shell of the interface and the Matter screen (build issue 201, spec 12.2), read as
// text from app/renderer/index.html: the top bar with the wordmark, the
// tagline, the release marker and the acting user, the rail as one list of the
// screens, the Matter screen first and shown, with the plain notice and its
// empty state, and the Deadlines screen with the demo-mode notice, which is
// its own (build issue 204). The words build issue 193 gives are held here word for word. What
// the page does with them is checked in views.test.js (the rail's keys and the
// Matter screen's rows) and in the Electron screen run on Windows
// (screens-electron.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const views = require('../../app/renderer/views');
const { readXml } = require('../../tools/lib/svg');

// The colours of docs/logo/mark-bar.svg: the ink and the white of the sheets.
const INK = '#0b0b0c';
const PANEL = '#ffffff';

const root = path.join(__dirname, '..', '..');
const page = fs.readFileSync(path.join(root, 'app', 'renderer', 'index.html'), 'utf8');

// The part of the page from an opening tag to its closing tag, by the tag's
// name, for a tag the page holds once.
function part(tag) {
  const [open, close] = [page.indexOf(`<${tag}`), page.indexOf(`</${tag}>`)];
  assert.ok(open >= 0 && close > open, `the page holds no <${tag}>`);
  assert.equal(page.indexOf(`<${tag}`, open + 1), -1, `the page holds two <${tag}>`);
  return page.slice(open, close);
}
// The text of the element with an id, which holds no element of its own.
function textOf(id, within = page) {
  const m = new RegExp(`<[a-z0-9]+ [^>]*\\bid="${id}"[^>]*>([^<]*)<`).exec(within);
  assert.ok(m, `no element with the id ${id}`);
  return m[1];
}
// Each screen of the page: its id, its heading's id and whether it starts hidden.
const sections = () => [...part('main').matchAll(/<section id="([a-z]+)" aria-labelledby="([a-z-]+)"( hidden)?>/g)].map((m) => ({ id: m[1], title: m[2], hidden: Boolean(m[3]) }));
// Each item of the rail, in order.
const items = () =>
  [...part('nav').matchAll(/<li>\s*<button type="button" id="show-([a-z]+)" aria-controls="([a-z]+)" aria-labelledby="([a-z-]+)" aria-describedby="([a-z-]+)" tabindex="(-?\d)"( aria-current="page")?>\s*<span id="([a-z-]+)" class="rail-name">([^<]+)<\/span>\s*<span id="([a-z-]+)" class="rail-line">([^<]+)<\/span>\s*<\/button>\s*<\/li>/g)].map((m) => ({
    id: m[1],
    controls: m[2],
    ids: [m[3], m[4], m[7], m[9]],
    tabindex: m[5],
    current: Boolean(m[6]),
    name: m[8],
    line: m[10],
  }));

const NOTICE = 'Court Bundler is a free tool, not legal advice. Check every bundle, exhibit set and date before you file. It has no tie to the Singapore courts or the judiciary. The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.';

test('the app opens on the Matter screen: it is the first screen of the page and the only one not hidden', () => {
  const all = sections();
  assert.deepEqual(all.map((s) => s.id), ['matter', 'bundle', 'check', 'exhibits', 'deadlines', 'panel', 'licences']);
  assert.deepEqual(all.filter((s) => !s.hidden).map((s) => s.id), ['matter']);
  for (const s of all) assert.equal(s.title, `${s.id}-title`);
  // The script that shows a screen knows the same screens, in the same order.
  assert.deepEqual(views.SCREENS, all.map((s) => s.id));
  assert.equal(textOf('matter-title'), 'Matter');
});

test('the rail is one list of the seven screens in order: six buttons each with its name and one plain line, then Licences at its foot, and only the Matter item is current and in the Tab order', () => {
  const nav = part('nav');
  assert.match(nav, /^<nav id="rail" aria-label="Screens">/);
  assert.equal(nav.match(/<ul/g).length, 1);
  assert.equal(nav.match(/<li>/g).length, 7);
  assert.equal(nav.match(/<button/g).length, 7);
  const rail = items();
  // Licences is the last item, by its name alone (spec 12.2).
  const foot = /<li>\s*<button type="button" id="show-licences" aria-controls="licences" tabindex="-1">Licences<\/button>\s*<\/li>\s*<\/ul>/.exec(nav);
  assert.ok(foot, 'Licences is not the last item of the rail');
  assert.deepEqual([...rail.map((i) => i.id), 'licences'], views.SCREENS);
  assert.deepEqual([...nav.matchAll(/id="show-([a-z]+)"/g)].map((m) => m[1]), views.SCREENS);
  for (const i of rail) {
    assert.equal(i.controls, i.id);
    assert.deepEqual(i.ids, [`rail-${i.id}-name`, `rail-${i.id}-line`, `rail-${i.id}-name`, `rail-${i.id}-line`]);
    assert.match(i.line, /^[A-Z][^.]*\.$/, `${i.id}: one sentence`);
  }
  assert.deepEqual(rail.map((i) => i.name), ['Matter', 'Bundle', 'Check report', 'Exhibit set', 'Deadlines', 'Data panel']);
  assert.deepEqual(rail.map((i) => i.line), [
    'Choose a matter folder and see what it holds.',
    'Build an agreed or a disputed bundle with its index.',
    'Check a bundle or an affidavit against the Practice Directions.',
    'Mark and divide the exhibits of an affidavit.',
    'Propose court dates for a lawyer to confirm.',
    'See what the app wrote on this PC and what it blocked.',
  ]);
  assert.deepEqual(rail.map((i) => [i.current, i.tabindex]), [[true, '0'], ...Array(5).fill([false, '-1'])]);
  assert.equal(nav.match(/aria-current/g).length, 1);
  assert.equal(nav.match(/tabindex="0"/g).length, 1);
  // The rail comes after the top bar and before the screens, so Tab reaches it between them.
  assert.ok(page.indexOf('</header>') < page.indexOf('<nav') && page.indexOf('</nav>') < page.indexOf('<main'));
});

test('the top bar holds the wordmark, the tagline and the release marker word for word, and the marker names the version of the package', () => {
  const header = part('header');
  assert.match(header, /<h1>Court Bundler<\/h1>/);
  assert.equal(textOf('tagline', header), 'free, open-source and offline court bundles for Singapore litigation');
  assert.equal(textOf('release-marker', header), 'Public preview 0.1.0');
  assert.equal(textOf('release-marker', header), `Public preview ${JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version}`);
  // The note the demo build showed is gone (build issue 193).
  assert.doesNotMatch(page, /Demo build|Not ready for live use/);
});

// Build issue 206, ruling 1: the top bar shows the logo's mark before the wordmark, drawn from docs/logo/mark-bar.svg
// path for path at its own size, hidden from a screen reader since the wordmark beside it says the name. Its paths are
// filled with the ink and the panel's white by their tokens, which are the SVG's own colours, and neither is the signal
// colour.
test('the top bar shows the mark of docs/logo/mark-bar.svg before the wordmark with its paths filled in ink and white only', () => {
  const header = part('header');
  const svgAt = header.indexOf('<svg');
  assert.match(header, /<div class="top">\s*<div class="brand">\s*<svg [^]*?<\/svg>\s*<h1>Court Bundler<\/h1>\s*<\/div>/, 'the mark and the wordmark, held together, open the top bar');
  assert.equal(header.indexOf('<svg', svgAt + 1), -1, 'the top bar holds one drawing');
  const inBar = readXml(header.slice(svgAt, header.indexOf('</svg>') + '</svg>'.length));
  assert.deepEqual(inBar.problems, []);
  const source = readXml(fs.readFileSync(path.join(root, 'docs', 'logo', 'mark-bar.svg'), 'utf8'));
  const [svg] = inBar.elements;
  const [width, height] = source.elements[0].attrs.viewBox.split(' ').slice(2);
  assert.deepEqual(svg.attrs, { id: 'logo-mark', class: 'mark', viewBox: source.elements[0].attrs.viewBox, width, height, 'aria-hidden': 'true', focusable: 'false' });
  const CLASS_OF = { [INK]: 'ink', [PANEL]: 'paper' };
  const want = source.elements.filter((e) => e.name === 'path').map((e) => [CLASS_OF[e.attrs.fill] ?? `a fill of ${e.attrs.fill}`, e.attrs.d]);
  assert.deepEqual(inBar.elements.slice(1).map((e) => (e.name === 'path' && Object.keys(e.attrs).sort().join() === 'class,d' ? [e.attrs.class, e.attrs.d] : `<${e.name} ${Object.keys(e.attrs).join(' ')}>`)), want);
  // The colours: each class of the mark is filled by one rule, from its token, and the tokens are the SVG's colours.
  const css = fs.readFileSync(path.join(root, 'app', 'renderer', 'style.css'), 'utf8');
  const markRules = [...css.matchAll(/([^{}]*\.(?:mark|brand)\b[^{}]*)\{([^}]*)\}/g)].map((m) => [m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(), m[2].trim()]);
  // The holder sets the 8 px between the mark and the wordmark itself, so the bar's own gap does not move them.
  assert.deepEqual(markRules, [
    ['.brand', 'display: flex;\n  flex: none;\n  align-items: center;\n  gap: var(--space-2);'],
    ['.brand > .mark', 'flex: none;'],
    ['.mark .ink', 'fill: var(--ink);'],
    ['.mark .paper', 'fill: var(--surface-panel);'],
  ]);
  const tokens = fs.readFileSync(path.join(root, 'app', 'renderer', 'tokens.css'), 'utf8');
  const token = (name) => new RegExp(`${name}:\\s*(#[0-9a-f]{6});`).exec(tokens)?.[1];
  assert.deepEqual([token('--ink'), token('--surface-panel')], [INK, PANEL]);
  assert.notEqual(token('--signal'), undefined, 'tokens.css names the signal colour');
  assert.ok(![INK, PANEL].includes(token('--signal')), 'the mark holds the signal colour');
  // No other rule of any stylesheet the page links has a selector that names the mark, its classes or a drawing's
  // element (svg, path or g), and no rule but the mark's own two sets a fill or a stroke. This reads selectors and those
  // two properties only: a rule that reaches the mark through another selector and changes its colour another way,
  // such as a filter on .brand > *, passes here. The Windows run judges the mark's pixels for a hue
  // (screens-judge.js's markPixelProblems).
  const REACHES = /\.mark\b|#logo-mark|\.ink\b|\.paper\b|(?<![\w-])(svg|path|g)(?![\w-])/;
  const sheets = [...page.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.ok(sheets.includes('style.css') && sheets.length > 1, 'the page links its stylesheets');
  for (const sheet of sheets) {
    const text = fs.readFileSync(path.join(root, 'app', 'renderer', sheet), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...text.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@') && !/^(from|to|\d+%)$/.test(s));
    const others = selectors.filter((s) => REACHES.test(s) && !(sheet === 'style.css' && markRules.some(([own]) => own === s)));
    assert.deepEqual(others, [], sheet);
    const paints = [...text.matchAll(/(?<![\w-])(fill|stroke)\s*:\s*([^;}]+)/g)].map((m) => `${m[1]}: ${m[2].trim()}`);
    assert.deepEqual(paints, sheet === 'style.css' ? ['fill: var(--ink)', 'fill: var(--surface-panel)'] : [], sheet);
  }
});

test('the top bar holds the acting user and the switch of the acting user, and no demo-mode notice (build issue 204, ruling 2)', () => {
  const header = part('header');
  assert.match(header, /<p id="acting" aria-live="polite"><\/p>\s*<label for="acting-user">Act as<\/label>\s*<select id="acting-user" disabled><\/select>\s*<button type="button" id="switch-user" disabled>Switch user<\/button>/);
  assert.doesNotMatch(header, /demo/i);
});

// The Deadlines screen (build issue 204), as index.html writes it.
const deadlines = () => {
  const all = part('main');
  return all.slice(all.indexOf('<section id="deadlines"'), all.indexOf('<section id="panel"'));
};

test('the demo-mode notice is in the Deadlines screen alone, under its title, with a place for the banner, the lock note and the acting user', () => {
  const screen = deadlines();
  assert.match(screen, /<h2 id="deadlines-title">Deadlines<\/h2>/);
  assert.match(
    screen,
    /<div id="demo" role="note" aria-labelledby="demo-title">\s*<p><strong id="demo-title"><\/strong> <span id="demo-banner"><\/span> <span id="demo-note" hidden><\/span><\/p>\s*<p id="demo-acting" aria-live="polite"><\/p>\s*<\/div>/,
  );
  // It comes before the form and the list, so it is read first, and it is never hidden by the page.
  assert.ok(screen.indexOf('id="demo"') > screen.indexOf('id="deadlines-title"') && screen.indexOf('id="demo"') < screen.indexOf('id="deadlines-form"'));
  for (const id of ['demo', 'demo-title', 'demo-banner', 'demo-note', 'demo-acting']) assert.equal(page.split(`id="${id}"`).length, 2, id);
  assert.equal(page.match(/\bdemo-/g).length, screen.match(/\bdemo-/g).length, 'a part of the notice is outside the Deadlines screen');
});

test('the Deadlines screen holds the saved inputs, the form with each field in a row of its own, the list of proposals and the detail with its states', () => {
  const screen = deadlines();
  assert.match(screen, /<label for="deadlines-saved">Saved inputs<\/label>\s*<select id="deadlines-saved"><\/select>\s*<button type="button" id="deadlines-fill">Fill the form<\/button>/);
  assert.match(screen, /<fieldset id="deadlines-form">\s*<legend>The trigger<\/legend>/);
  // Each field the form may hide is in a row with the id of its control and "-field".
  for (const [id, label] of [
    ['served-date', 'Date of service'],
    ['served-time', 'Time of service, 24-hour, Singapore time'],
    ['hearing', 'Hearing day'],
    ['from', 'Period from'],
    ['days', 'Days'],
  ]) {
    assert.match(screen, new RegExp(`<p id="deadlines-${id}-field"><label for="deadlines-${id}">${label}</label> <input type="[a-z]+" id="deadlines-${id}"[^>]*></p>`), id);
  }
  for (const id of ['where', 'claim-where']) assert.match(screen, new RegExp(`<p id="deadlines-${id}-field">\\s*<label for="deadlines-${id}"`), id);
  assert.match(screen, /<button type="button" id="deadlines-propose" class="solid">Propose the dates<\/button>/);
  assert.equal(screen.match(/class="solid"/g).length, 1);
  // The list is named by its heading, and "Read the deadlines again" is at its foot.
  assert.match(screen, /<h3 id="deadlines-list-title">Proposals in this matter<\/h3>\s*<span id="deadlines-count"><\/span>/);
  assert.match(screen, /<ul id="deadlines-list" aria-labelledby="deadlines-list-title"><\/ul>/);
  assert.match(screen, /<p id="deadlines-foot" class="list-foot" hidden>\s*<span id="deadlines-calendar"><\/span>\s*<button type="button" id="deadlines-read">Read the deadlines again<\/button>\s*<\/p>/);
  // The detail is a stop of its own, so the arrow keys scroll it (build issue 220). Its
  // states start hidden, and the script shows the one that holds. Each is one
  // of the shell's states, the same on every screen.
  assert.match(screen, /<div class="detail" id="deadlines-detail" role="region" aria-label="The proposal and its dates" tabindex="0">/);
  assert.match(screen, /<p id="deadlines-working" class="state working" hidden><\/p>/);
  assert.match(screen, /<div id="deadlines-failed" class="state failed" hidden>\s*<h3 id="deadlines-failed-title"><\/h3>\s*<p id="deadlines-failed-text"><\/p>\s*<\/div>/);
  assert.match(screen, /<div id="deadlines-none" class="state" hidden>\s*<h3>No matter is open<\/h3>\s*<p>The proposed dates are kept in a matter folder\. Choose one on the Matter screen, and each proposal made for it is listed here with its dates\.<\/p>\s*<\/div>/);
  assert.match(
    screen,
    /<div id="deadlines-empty" class="state" hidden>\s*<h3>No dates are proposed yet<\/h3>\s*<p>Fill the form by hand, or from a saved input with "Fill the form", then press "Propose the dates"\. Each proposal is listed with its dates, and a lawyer confirms each date\.<\/p>\s*<\/div>/,
  );
  assert.match(screen, /<div id="deadlines-proposal" hidden><\/div>\s*<div id="deadlines-notes"><\/div>/);
  // No control of the screen names the lock.
  assert.doesNotMatch(screen, /lock|lift/i);
});

test('the Matter screen shows the plain notice word for word, and it is not on any other screen', () => {
  assert.equal(textOf('plain-notice'), NOTICE);
  assert.equal(page.split(NOTICE).length, 2);
  const all = part('main');
  const matter = all.slice(all.indexOf('<section id="matter"'), all.indexOf('<section id="bundle"'));
  assert.ok(matter.includes(`<p id="plain-notice">${NOTICE}</p>`));
});

test('the Matter screen holds the button that chooses the matter folder, and the data panel keeps its Refresh', () => {
  const all = part('main');
  const matter = all.slice(all.indexOf('<section id="matter"'), all.indexOf('<section id="bundle"'));
  const panel = all.slice(all.indexOf('<section id="panel"'), all.indexOf('<section id="licences"'));
  assert.match(matter, /<button type="button" id="choose-matter" class="solid">Choose matter folder<\/button>/);
  assert.equal(page.match(/id="choose-matter"/g).length, 1);
  assert.match(panel, /<button type="button" id="refresh">Refresh<\/button>/);
  assert.doesNotMatch(panel, /choose-matter/);
});

test('the Matter screen starts in its empty state, which says what a matter folder is and how to choose one, with the places its rows are written to', () => {
  const all = part('main');
  const matter = all.slice(all.indexOf('<section id="matter"'), all.indexOf('<section id="bundle"'));
  // Shown until a matter is open: the empty state. Hidden until then: the open matter and its saved inputs.
  assert.match(matter, /<div id="matter-empty" class="state">/);
  assert.match(matter, /<div id="matter-open" hidden>/);
  assert.equal(textOf('matter-empty-title', matter), 'No matter is open');
  assert.equal(textOf('matter-empty-how', matter), 'A matter folder holds the documents of one case. Choose it with "Choose matter folder", and the app lists its saved inputs here and writes each bundle, exhibit set and report to a folder inside it.');
  assert.equal(textOf('matter-empty-safe', matter), 'Choosing a folder changes nothing in it.');
  assert.equal(textOf('matter-no-inputs', matter), 'This matter holds no saved inputs. Each screen starts with an empty form, which you fill by hand.');
  // The detail of the open matter is hidden until there is one, so the state is said once.
  assert.match(matter, /<div id="matter-detail" hidden>\s*<h3 id="matter-name"><\/h3>\s*<h4>Where it lives<\/h4>\s*<dl id="matter-where" class="kv"><\/dl>\s*<\/div>/);
  // The list and the detail each scroll on their own, and each is a stop, so the arrow keys scroll it (build issue 220).
  assert.match(matter, /<div class="list" role="region" aria-labelledby="matter-list-title" tabindex="0">\s*<h3 id="matter-list-title" class="list-h">Open matter<\/h3>/);
  assert.match(matter, /<div id="matter-side" class="detail" role="region" aria-label="Where the matter lives, its rules and this PC" tabindex="0">\s*<div id="matter-detail" hidden>/);
  for (const id of ['matter-folder-name', 'matter-folder', 'matter-inputs-count', 'matter-inputs', 'matter-rules', 'matter-pc']) assert.ok(matter.includes(`id="${id}"`), id);
  // A heading names each group, and none has a label above it.
  assert.deepEqual([...matter.matchAll(/<h[34][^>]*>([^<]+)<\/h[34]>/g)].map((m) => m[1]), ['Open matter', 'No matter is open', 'Saved inputs in this matter', 'Where it lives', 'Rules', 'This PC']);
});

test('the status line and the disclaimer keep their places: the status after the screens, and one of each', () => {
  for (const id of ['status', 'disclaimer']) assert.equal(page.match(new RegExp(`id="${id}"`, 'g')).length, 1);
  assert.match(page, /<p id="status" role="status" aria-live="polite"><\/p>/);
  assert.ok(page.indexOf('id="status"') > page.indexOf('</main>'));
});
