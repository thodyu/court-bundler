'use strict';

// The scripts and steps the screens' run uses on the Bundle, Exhibit set, Data
// panel and Licences screens (build issue 203, test/app/screens-working.js), in plain
// Node, since the run itself needs the pinned Electron on the build machine:
// - each script compiles, and every id and list it names is in index.html,
// - the states it watches are the states the page has, and no other,
// - the steps press only what the keyboard gives them, in the order the demo's
//   steps word (a saved input chosen, "Fill the form", then the build), and a
//   refusal is given before the key that meets it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const run = require('./screens-working');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');
const html = read('app/renderer/index.html');
const SCREENS = ['bundle', 'exhibits', 'panel', 'licences'];

// Every script the run sends to the page, by name.
function scripts() {
  const out = { PANEL: run.PANEL, LICENCES: run.LICENCES, SIGNALLED: run.SIGNALLED, WATCHED: run.WATCHED };
  // The fact marked a fail and put back, on the tally of a build and on the checksum check.
  out['MARK_FACT checksum'] = run.MARK_FACT('#electron', 'Checksum check', 'fail');
  out['MARK_FACT put back'] = run.MARK_FACT('#electron', 'Checksum check', null);
  for (const screen of SCREENS) {
    out[`STATE ${screen}`] = run.STATE(screen);
    out[`WATCH ${screen}`] = run.WATCH(screen);
    out[`LIST ${screen}`] = run.LIST(run.LISTS[screen][0]);
  }
  for (const kind of ['bundle', 'exhibits']) {
    out[`BUILD ${kind}`] = run.BUILD(kind);
    out[`FAIL ${kind}`] = run.FAIL(kind);
    out[`UNFAIL ${kind}`] = run.UNFAIL(kind, 'pass');
    out[`MARK_FACT ${kind}`] = run.MARK_FACT(`#${kind}-built dl`, 'Checks', 'fail');
    out[`UNSAVED ${kind}`] = run.UNSAVED(kind);
  }
  out.COLUMNS = run.COLUMNS;
  return out;
}

test('each script of the run on the four screens compiles, and every id it reads, by getElementById, by its own helpers, in a list of ids or by selector, is in the page', () => {
  const ids = new Set();
  for (const [name, script] of Object.entries(scripts())) {
    assert.doesNotThrow(() => new vm.Script(`(${script})`), name);
    for (const [, id] of script.matchAll(/(?:getElementById|text|pairs|items|lines)\('([^']+)'\)/g)) ids.add(id);
    for (const [, id] of script.matchAll(/#([a-z][a-z-]*)/g)) ids.add(id);
    for (const [, list] of script.matchAll(/(\["[a-z-]+"(?:,"[a-z-]+")*\])\.filter/g)) for (const id of JSON.parse(list)) ids.add(id);
  }
  for (const id of ['bundle-picks', 'exhibits-picks', 'files', 'licences-list', 'packages', 'fonts', 'runtime', 'bundle-built', 'exhibits-built', 'bundle-failed', 'panel-working', 'licences-empty', 'bundle-fill-what', 'panel-file-name', 'licences-name', 'status', 'bundle-unsaved', 'exhibits-unsaved-what', 'bundle-documents-head', 'bundle-kind']) assert.ok(ids.has(id), `the scan of ids missed ${id}`);
  assert.ok(ids.size >= 50, [...ids].join());
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `index.html has no id ${id}`);
  // A script that names an id the page lacks is caught by the same check.
  assert.equal(html.includes('id="bundle-saved-list"'), false);
});

test('the states the run watches on each screen are the states the page holds for it, each an element named <screen>-<state>, and no other element of the page is named so', () => {
  assert.deepEqual(Object.keys(run.STATES), SCREENS);
  for (const screen of SCREENS) {
    const inPage = [...html.matchAll(new RegExp(`id="${screen}-(empty|working|failed|built|done)"`, 'g'))].map((m) => m[1]);
    assert.deepEqual([...run.STATES[screen]].sort(), inPage.sort(), screen);
  }
});

test('each list the run tours is in the page with the stops it names after it, in the order of the page, the last of them the detail', () => {
  assert.deepEqual(Object.keys(run.LISTS), SCREENS);
  for (const screen of SCREENS) {
    const [box, next] = run.LISTS[screen];
    const at = [box, ...next].map((id) => html.indexOf(`id="${id}"`));
    assert.ok(at.every((i) => i > 0), `${screen}: ${JSON.stringify(at)}`);
    assert.deepEqual([...at].sort((a, b) => a - b), at, `${screen}: the stops are not in the order of the page`);
    assert.equal(next.at(-1), `${screen}-detail`);
    // The detail is a stop of its own.
    assert.match(html, new RegExp(`<div id="${screen}-detail" class="detail"[^>]* tabindex="0">`), screen);
  }
});

// A keyboard and a run that write down what a step does, and answer a script
// with what the step waits for.
function standIn({ files = [] } = {}) {
  const did = [];
  const calls = [];
  let state = 'empty';
  const k = {
    async js(script) {
      if (script === run.WATCHED) return [];
      if (script.includes('new MutationObserver')) return state;
      return script.includes('querySelectorAll(\'#') && script.startsWith('[...') ? [{ id: 'a', parts: ['a'], current: true, stop: true, focus: true }] : {};
    },
    async until(testOf) {
      // A wait for the form names no state. A wait for a state leaves it on show.
      if (testOf.includes('-name')) return { rows: 3, shown: {} };
      state = /=== '(\w+)'/.exec(testOf)[1];
      return true;
    },
    async open(screen) {
      did.push(`open ${screen}`);
    },
    async pick(box, name) {
      did.push(`pick ${name} in ${box}`);
    },
    async enter(id) {
      did.push(`enter ${id}`);
      if (id.endsWith('-fill')) state = 'empty';
      if (id === 'refresh') calls.push({ name: 'panelFacts', arg: undefined, result: { ok: true, value: { files: files.map((file) => ({ file })) } } });
      if (id.endsWith('-build')) calls.push({ name: id === 'bundle-build' ? 'buildBundle' : 'buildExhibitSet', result: { ok: true, value: {} } });
    },
    async press(key, modifiers = []) {
      did.push(`press ${[...modifiers, key].join('+')}`);
    },
    async tabTo(id) {
      did.push(`tab to ${id}`);
    },
  };
  const h = {
    mark() {},
    calls,
    callOf: async (list, before, name) => (list.slice(before).find((c) => c.name === name) || { result: { ok: true, value: {} } }).result,
    SHOWN: (id) => `shown ${id}`,
    FOCUS: 'focus',
    give: (name, answer) => did.push(`give ${name} ${answer.ok ? 'an answer' : 'a refusal'}`),
    pdf: async () => (did.push('read the PDF window'), { pageCount: 1 }),
    fonts: async (selectors) => (did.push(`fonts of ${selectors.length}`), []),
    addOutputs: async () => did.push('add the outputs'),
    tour: async () => ({ count: 3, back: [], forward: [] }),
  };
  return { k, h, did };
}

test('moment 1 as the run takes it: the screen opened, a build refused before any saved input is chosen, then each saved input chosen in the list, "Fill the form", "Build the bundle" and "Show the PDF", in the words of the demo\'s steps, and the list toured last', async () => {
  const { k, h, did } = standIn();
  const out = await run.bundleMoment(k, h);
  assert.deepEqual(did.slice(0, 12), [
    'open bundle',
    'give buildBundle a refusal',
    'enter bundle-build',
    'pick state-agreed in bundle-picks',
    'enter bundle-fill',
    'enter bundle-build',
    'enter bundle-show',
    'read the PDF window',
    'pick state-disputed in bundle-picks',
    'enter bundle-fill',
    'enter bundle-build',
    'enter bundle-show',
  ]);
  assert.equal(did[13], 'tab to the one stop of #bundle-picks');
  // After the list: its two stops on, and back.
  assert.deepEqual(did.slice(-4), ['press Tab', 'press Tab', 'press shift+Tab', 'press shift+Tab']);
  assert.deepEqual(Object.keys(out), ['focusAfterOpen', 'titleFocus', 'empty', 'refused', 'state-agreed', 'state-disputed', 'fail', 'list']);
  // The exhibit set's moment is the same steps on its own screen and names.
  const other = standIn();
  await run.exhibitMoment(other.k, other.h);
  assert.deepEqual(other.did.slice(0, 7), ['open exhibits', 'give buildExhibitSet a refusal', 'enter exhibits-build', 'pick aff-state-11 in exhibits-picks', 'enter exhibits-fill', 'enter exhibits-build', 'enter exhibits-show']);
});

test('moment 5 as the run takes it: the panel opened and "Refresh" pressed, which gives the call no argument, then the first file opened by keyboard, then a refusal given before the next "Refresh", and "Refresh" once more', async () => {
  const { k, h, did } = standIn();
  const out = await run.panelMoment(k, h);
  assert.deepEqual(did.slice(0, 7), ['open panel', 'enter refresh', 'tab to the one stop of #files', 'press Enter', 'give panelFacts a refusal', 'enter refresh', 'enter refresh']);
  assert.deepEqual([out.arg, out.again.arg], ['none', 'none']);
  // A call that was given an argument is told as it was.
  h.calls.length = 0;
  k.enter = async () => h.calls.push({ name: 'panelFacts', arg: { reuseHashes: true }, result: { ok: true, value: { files: [] } } });
  assert.deepEqual((await run.panelMoment(k, h)).arg, { reuseHashes: true });
});

// A stand-in whose scripts are written down, and which answers the marking of a
// fact with the mark it had.
function writingDown(had) {
  const { k, h } = standIn();
  const sent = [];
  const answer = k.js;
  k.js = async (script) => {
    sent.push(script);
    if (script.includes('const dd = dt.nextElementSibling')) return { was: had, text: 'the fact' };
    if (script === run.SIGNALLED) return [];
    return answer(script);
  };
  return { k, h, sent };
}

test('ruling 9: the run reads the signal colour on the tally of a build\'s checks and on the checksum check once with the fact marked a fail, with the status markers then on show, and once with its mark put back, as it had been', async () => {
  const { MARKERS } = require('./screens-page');
  for (const kind of ['bundle', 'exhibits']) {
    const { k, sent } = writingDown('warn');
    const { tally } = await run.failColours(k, kind);
    const at = sent.indexOf(run.MARK_FACT(`#${kind}-built dl`, 'Checks', 'fail'));
    assert.ok(at >= 0, `${kind}: the tally is never marked a fail`);
    assert.deepEqual(sent.slice(at, at + 4), [run.MARK_FACT(`#${kind}-built dl`, 'Checks', 'fail'), run.SIGNALLED, MARKERS, run.MARK_FACT(`#${kind}-built dl`, 'Checks', 'warn')], kind);
    assert.equal(sent[at + 4], run.SIGNALLED, `${kind}: the colours are not read again once the mark is back`);
    assert.deepEqual(Object.keys(tally), ['fact', 'off', 'on', 'markers', 'after'], kind);
  }
  const { k, h, sent } = writingDown(null);
  const { checksum } = await run.panelMoment(k, h);
  const at = sent.indexOf(run.MARK_FACT('#electron', 'Checksum check', 'fail'));
  assert.ok(at >= 0, 'the checksum check is never marked a fail');
  assert.deepEqual(sent.slice(at, at + 5), [run.MARK_FACT('#electron', 'Checksum check', 'fail'), run.SIGNALLED, MARKERS, run.MARK_FACT('#electron', 'Checksum check', null), run.SIGNALLED]);
  assert.deepEqual(Object.keys(checksum), ['fact', 'off', 'on', 'markers', 'after']);
  // A fact that is not on the page is not marked and not read.
  const gone = { js: async (script) => (script.includes('const dd = dt.nextElementSibling') ? null : []) };
  const notThere = await run.factColours(gone, '#electron', 'Checksum check');
  assert.deepEqual([notThere.on, notThere.markers], [null, null]);
});

// Ruling 12: the step the Windows run takes for the line a changed form shows,
// held here (CODING_STANDARDS.md, rule 13). The line takes the focus to "Keep
// the form", so a bare Enter answers it with that button.
test('ruling 12: the run answers the line of the Bundle form and of the Exhibit set form by keyboard alone, keeping the form once and discarding the changes once on each, and changes the Bundle form\'s kind with the arrow keys, builds the agreed bundle and changes the kind back', async () => {
  const did = [];
  const calls = [];
  const k = {
    js: async (script) => {
      if (script.includes('bundle-scope')) did.push('set the scope by script');
      return script.endsWith('.selectedIndex') ? 2 : script === "document.getElementById('exhibits-oath').value" ? 'sworn' : {};
    },
    until: async () => ({}),
    open: async (screen) => did.push(`open ${screen}`),
    enter: async (id) => {
      did.push(`enter ${id}`);
      if (id === 'bundle-build') calls.push({ name: 'buildBundle', arg: { documents: [{ id: 1 }] }, result: { ok: true, value: {} } });
    },
    press: async (key) => did.push(`press ${key}`),
    tabTo: async (id) => did.push(`tab to ${id}`),
    choose: async (id, text) => did.push(`choose ${text} in ${id}`),
    pick: async (box, name) => did.push(`pick ${name} in ${box}`),
  };
  const out = await run.formMoment(k, { mark() {}, FOCUS: 'the focus', calls });
  assert.deepEqual(did, [
    'open bundle',
    'enter bundle-fill',
    'press Enter',
    'enter bundle-fill',
    'enter bundle-unsaved-go',
    'enter bundle-fill',
    'tab to the first Party',
    'press Up',
    'choose Agreed bundle in bundle-kind',
    'set the scope by script',
    'enter bundle-build',
    'choose Disputed bundle in bundle-kind',
    'open exhibits',
    'choose Affirmed in exhibits-oath',
    'pick New exhibit set in exhibits-picks',
    'press Enter',
    'press Enter',
    'press Enter',
    'enter exhibits-unsaved-go',
  ]);
  assert.deepEqual([out.agreedBuild.request, out.agreedBuild.result], [{ documents: [{ id: 1 }] }, { ok: true, value: {} }], 'the build of the agreed bundle is the call that its Enter made');
  assert.deepEqual(Object.keys(out), ['before', 'asked', 'kept', 'discarded', 'unchanged', 'disputed', 'partyChanged', 'agreed', 'agreedBuild', 'back', 'oath', 'exhibitsAsked', 'exhibitsKept', 'exhibitsDiscarded']);
});

test('the files named in three scripts are put in the output folder before the panel is read, and each is reached with the arrow keys and opened with Enter', async () => {
  const names = ['Surat perjanjian (synthetic).pdf', '合同副本 (synthetic).pdf'];
  const { k, h, did } = standIn({ files: ['court-bundler-output/a.pdf', ...names.map((n) => `court-bundler-output/${n}`)] });
  const out = await run.panelNames(k, h, names);
  assert.deepEqual(did, [
    'add the outputs',
    'open panel',
    'enter refresh',
    `pick court-bundler-output/${names[0]} in files`,
    'press Enter',
    'fonts of 2',
    `pick court-bundler-output/${names[1]} in files`,
    'press Enter',
    'fonts of 2',
  ]);
  assert.deepEqual(out.opened.map((o) => o.file), names.map((n) => `court-bundler-output/${n}`));
});

test('the licences as the run takes them: a refusal and an answer that lists nothing are given before the first opening, the screen is opened three times, and Geist is reached with the arrow keys and opened with Enter', async () => {
  const { k, h, did } = standIn();
  await run.licences(k, h);
  assert.deepEqual(did.slice(0, 7), ['give licences a refusal', 'give licences an answer', 'open licences', 'open licences', 'open licences', 'pick Geist in licences-list', 'press Enter']);
  assert.deepEqual([run.REFUSAL.ok, run.REFUSAL.error.name, run.NO_LICENCES.ok, run.NO_LICENCES.value.packages, run.NO_LICENCES.value.fonts], [false, 'Refusal', true, [], []]);
});

// What the Windows cases (screens-electron.test.js) read from each reading of
// this file's steps, as paths into it: the top-level fields of the reading and
// the fields under them that the steps put there. A field that the page's own
// scripts fill is not listed, since the stand-in answers those with nothing. A
// case that reads a new field of a reading adds it here. The licences reading
// once lacked `texts`, which the case of the demo-mode notice reads of every
// screen, and only the Windows run found it.
const LOOKED = ['texts', 'colours'];
const LIST = ['entered', 'up', 'down', 'on', 'back'].map((f) => `list.${f}`);
const BUILT = ['picked', 'rows', 'filled', 'from', 'settled', 'seen', 'shown', 'after', 'result', 'pdf'];
const buildReads = (names) => [
  'focusAfterOpen',
  'titleFocus',
  ...LIST,
  'empty.shown',
  ...LOOKED.map((f) => `empty.${f}`),
  ...['settled', 'from', 'shown', 'seen', ...LOOKED].map((f) => `refused.${f}`),
  ...names.flatMap((n) => BUILT.map((f) => `${n}.${f}`)),
  ...['texts', 'colours', 'signalled'].flatMap((f) => [`fail.built.${f}`, `fail.marked.${f}`]),
  'fail.line',
  ...['fact', 'off', 'on', 'after'].map((f) => `fail.tally.${f}`),
];
const READS = {
  noMatter: ['bundle', 'exhibits', 'panel'].flatMap((s) => ['shown', ...LOOKED].map((f) => `${s}.${f}`)),
  bundle: buildReads(['state-agreed', 'state-disputed']),
  exhibits: buildReads(['aff-state-11', 'aff-state-10']),
  panel: ['focusAfterOpen', 'titleFocus', 'arg', 'result', 'settled', 'shown', 'first', 'from', 'seen', ...LOOKED, ...LIST, ...['fact', 'off', 'on', 'after'].map((f) => `checksum.${f}`), ...['settled', 'shown', ...LOOKED].map((f) => `failed.${f}`), ...['arg', 'result', 'settled', 'shown'].map((f) => `again.${f}`)],
  names: ['arg', 'result', 'settled', 'shown', 'opened'],
  licences: ['from', 'focusAfterOpen', 'titleFocus', 'result', 'seen', 'picked', 'texts', 'tour', ...LIST, ...['failed', 'empty', 'done'].flatMap((s) => ['settled', 'shown', 'shell', ...LOOKED].map((f) => `${s}.${f}`)), ...['shown', ...LOOKED].map((f) => `geist.${f}`)],
};

// The first field of a path that the reading does not have set, or null.
const lacking = (reading, path) => {
  let at = reading;
  for (const field of path.split('.')) {
    if (at === null || at[field] === undefined) return field;
    at = at[field];
  }
  return null;
};
const missing = (name, reading) => READS[name].filter((path) => lacking(reading, path) !== null).map((path) => `${name}.${path}`);

test('each reading the steps give the Windows cases has every field those cases read from it, the licences among them with its texts and its tour', async () => {
  const readings = {
    noMatter: (k, h) => run.noMatter(k, h),
    bundle: (k, h) => run.bundleMoment(k, h),
    exhibits: (k, h) => run.exhibitMoment(k, h),
    panel: (k, h) => run.panelMoment(k, h),
    names: (k, h) => run.panelNames(k, h, ['a.pdf']),
    licences: (k, h) => run.licences(k, h),
  };
  for (const [name, take] of Object.entries(readings)) {
    const { k, h } = standIn({ files: ['court-bundler-output/a.pdf'] });
    assert.deepEqual(missing(name, await take(k, h)), [], name);
  }
});

test('the check of a reading names each field it lacks, and passes a reading that has them all', () => {
  const names = { arg: 'none', result: null, settled: true, shown: {}, opened: [] };
  assert.deepEqual(missing('names', names), []);
  assert.deepEqual(missing('names', { ...names, opened: undefined }), ['names.opened']);
  // A step of a path that is no object, or is null, is a missing field too.
  const some = { shown: 1, texts: 1, colours: 1 };
  const none = ['noMatter.exhibits.shown', 'noMatter.exhibits.texts', 'noMatter.exhibits.colours'];
  for (const exhibits of ['none', null]) assert.deepEqual(missing('noMatter', { bundle: some, exhibits, panel: some }), none, String(exhibits));
});

test('screens-main.js gives the Bundle, Check report, Exhibit set, Deadlines and Data panel readings their texts and their tour through moment, and writes every top-level field of the run that the Windows cases read', () => {
  const main = read('test/app/screens-main.js');
  for (const screen of ['bundle', 'check', 'exhibits', 'deadlines', 'panel']) {
    assert.equal(main.split(`out.${screen} = await moment(k, calls, `).length - 1, 1, `out.${screen} is not given by moment, which adds its texts and its tour`);
  }
  const reads = new Set([...read('test/app/screens-electron.test.js').matchAll(/(?<![\w.])out\.([A-Za-z]+)/g)].map((m) => m[1]));
  assert.ok(reads.size >= 20, [...reads].join());
  for (const key of reads) assert.ok(key === 'error' || new RegExp(`(?<![\\w.])out\\.${key}\\b`).test(main), `no step of screens-main.js writes out.${key}, which the Windows cases read`);
});

// The lines of a source that write to h once it is made: an assignment to h.tour
// or to a computed key of h, in any operator form, and a call that copies into
// or redefines h. A scan of the text, since the object's keys are read by the
// test below.
const writesToH = (source) =>
  source
    .split('\n')
    .map((line, i) => [i + 1, line])
    .filter(([, line]) => /(?<![\w.$])h\s*(?:\.\s*tour|\[[^\]]*\])\s*(?:\*\*|<<|>>>?|&&|\|\||\?\?|[-+*/%&|^])?=(?!=)/.test(line) || /(?<![\w.$])Object\s*\.\s*(?:assign|defineProperty|defineProperties|setPrototypeOf)\s*\(\s*h\b/.test(line))
    .map(([n, line]) => `${n}: ${line.trim()}`);

// Build issue 203, ruling 18, held here by build issue 220, ruling 6: each helper a step of
// screens-working.js takes from the run is one screens-main.js gives it, and
// tour is the run's own tour on the run's keyboard. Without it the Licences
// reading would throw, and only on Windows.
test("every helper screens-working.js takes from the run is in the run's h, and h's tour is tour(k)", () => {
  const main = read('test/app/screens-main.js');
  const block = main.match(/\n {2}const h = \{\n([^]*?)\n {2}\};\n/);
  assert.ok(block, 'screens-main.js has no const h = { ... } for the steps');
  const given = new Set([...block[1].matchAll(/^ {4}([A-Za-z]+)(?=[,:])/gm)].map((m) => m[1]));
  const used = new Set([...read('test/app/screens-working.js').matchAll(/(?<![\w.])h\.([A-Za-z]+)/g)].map((m) => m[1]));
  assert.ok(used.size >= 8 && used.has('tour'), [...used].join());
  for (const name of used) assert.ok(given.has(name), `screens-working.js takes h.${name}, which screens-main.js's h does not give`);
  assert.match(block[1], /^ {4}tour: \(\) => tour\(k\),$/m, "h's tour is not the run's tour(k)");
  // A later key of h takes the place of an earlier one, so h names its tour once,
  // in no other form (a method, a quoted or a computed key), and spreads in no
  // object that could hold one (review-220, F6).
  assert.equal((block[1].match(/^ {4}(?:['"]?tour['"]?\s*[:(,]|tour$)/gm) || []).length, 1, "h names its tour more than once");
  assert.doesNotMatch(block[1], /^ {4}(?:\.\.\.|\[)/m, 'h spreads an object or has a computed key, either of which could hold a tour');
  // Nor does a line after the object write to h, which the object's own keys do
  // not show (review-220, R4).
  assert.deepEqual(writesToH(main), [], 'a line of screens-main.js writes to h after it is made');
});

test('a write to h after it is made is found in every form that takes the place of its tour, and the run of screens-main.js has none', () => {
  const forms = [
    'h.tour = async () => 1;',
    'h .tour= tour;',
    "h['tour'] = tour;",
    'h["tour"]=tour;',
    'h[`tour`] = tour;',
    'h[name] = tour;',
    'h.tour ||= tour;',
    'h.tour ??= tour;',
    'h.tour &&= tour;',
    'h.tour += 1;',
    'Object.assign(h, { tour });',
    'Object.defineProperty(h, "tour", { value: tour });',
    'Object.defineProperties(h, {});',
    'Object.setPrototypeOf(h, null);',
  ];
  for (const form of forms) assert.equal(writesToH(`const h = {};\n  ${form}\n`).length, 1, form);
  // A read, a comparison, another object's tour and another call are no write.
  for (const fine of ['await h.tour();', 'if (h.tour === tour) return;', 'if (h.tour == null) return;', 'g.tour = 1;', 'this.h.tour = 1;', 'const hh = h.tour;', 'Object.assign(g, h);', 'out.tour = await h.tour();', 'h.touring = 1;']) assert.deepEqual(writesToH(fine), [], fine);
  assert.deepEqual(writesToH(''), []);
});
