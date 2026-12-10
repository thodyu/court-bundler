'use strict';

// The screens' run (screens-main.js) on the Bundle, Exhibit set, Data panel and
// Licences screens of build issue 203: the scripts that read each screen's list, detail
// and state from the page, and the steps a person at the keyboard takes on
// them, moments 1, 3 and 5 among them. They are here, apart from
// screens-main.js, since the Check report and Deadlines screens change that
// file at the same time (build issues 202 and 204). The scripts are text, so
// screens-working.test.js compiles each one in plain Node and checks every id
// it names against index.html.
//
// k is screens-main.js's keyboard. h is what else of the run a step needs:
// mark(step), calls (every call the page made, with its argument and what it
// was given), callOf, SHOWN and FOCUS, give(call, answer), pdf() (the PDF
// window's page count), fonts(selectors), addOutputs() and tour() (the tour of
// the screen's focus, which only the licences' steps ask for, since the others'
// are toured by screens-main.js's moment).
//
// A state that does not stay, such as a build that is running, is read by a
// watch: a MutationObserver the run starts before the key that brings the
// state, which writes down every text and colour of the page at each change.
// A refusal is given by the run in place of the engine (h.give), since a real
// one would write an error code to the diagnostic log, which the run checks
// holds none.

const page = require('./screens-page');

const BUILD_STATES = ['empty', 'working', 'failed', 'built'];
const STATES = { bundle: BUILD_STATES, exhibits: BUILD_STATES, panel: ['working', 'failed', 'done'], licences: ['working', 'failed', 'empty', 'done'] };

// Each screen's list, by the id of the element that holds its buttons, and the
// stops Tab reaches after it, the last of them the detail.
const LISTS = {
  bundle: ['bundle-picks', ['bundle-fill', 'bundle-detail']],
  exhibits: ['exhibits-picks', ['exhibits-fill', 'exhibits-detail']],
  panel: ['files', ['panel-detail']],
  licences: ['licences-list', ['licences-detail']],
};

// A refusal as the main process gives one, and a licences answer that lists
// nothing, both synthetic.
const REFUSAL = { ok: false, error: { name: 'Refusal', code: 'input', message: 'The screen run gave this refusal in place of the engine (synthetic).', ruleId: 'SYN-1' } };
const NO_LICENCES = { ok: true, value: { packages: [], failures: [], fonts: [], fontFailures: [], electron: { licence: null, credits: null } } };

const STATUS = "document.getElementById('status').textContent";

// The ids of a screen's states, as a script's list.
const stateIds = (screen) => JSON.stringify(STATES[screen].map((s) => `${screen}-${s}`));

// Which of a screen's states are on show, by name.
const STATE = (screen) => `${stateIds(screen)}.filter((id) => !document.getElementById(id).hidden).map((id) => id.slice(${screen.length + 1}))`;

// Starts the watch of a screen's states, and gives the state at the start.
const WATCH = (screen) => `(() => {
  const ids = ${stateIds(screen)};
  const shown = () => ids.filter((id) => !document.getElementById(id).hidden).map((id) => id.slice(${screen.length + 1})).join();
  const seen = [];
  let last = shown();
  const watch = new MutationObserver(() => {
    const now = shown();
    if (now === last) return;
    last = now;
    seen.push({ state: now, status: ${STATUS}, texts: ${page.TEXTS}, colours: ${page.COLOURS}, heads: ${page.STATE_HEADS} });
  });
  for (const id of ids) watch.observe(document.getElementById(id), { attributes: true, attributeFilter: ['hidden'] });
  window.cbWatch = { seen, watch };
  return last;
})()`;
// What the watch saw, in order, and the watch ended.
const WATCHED = '(() => { window.cbWatch.watch.disconnect(); return window.cbWatch.seen; })()';

// A list of buttons: each item's parts as text, and whether it is the opened
// one, the one Tab reaches and the one that has the focus. box: the id of the
// element that holds the list's buttons.
const LIST = (box) => `[...document.querySelectorAll('#${box} button.pick')].map((b) => ({ id: b.id, parts: [...b.children].map((c) => c.textContent), current: b.getAttribute('aria-current') === 'true', stop: b.tabIndex === 0, focus: b === document.activeElement }))`;

// A Bundle or Exhibit set screen: its list, what "Fill the form" says it will
// do, the name of the detail, and the state of its build with its words.
const BUILD = (kind) => `(() => {
  const text = (id) => document.getElementById(id).textContent;
  return {
    state: ${STATE(kind)},
    items: ${LIST(`${kind}-picks`)},
    count: text('${kind}-saved-count'),
    note: document.getElementById('${kind}-saved-note').hidden ? '' : text('${kind}-saved-note'),
    fillWhat: text('${kind}-fill-what'),
    name: text('${kind}-name'),
    what: text('${kind}-working-what'),
    why: text('${kind}-failed-why'),
    show: !document.getElementById('${kind}-show').disabled,
    status: ${STATUS},
  };
})()`;

// The data panel: its state, its facts, its list of files and the opened file.
const PANEL = `(() => {
  const pairs = (id) => [...document.getElementById(id).querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]);
  const items = (id) => [...document.getElementById(id).children].map((li) => li.textContent);
  const text = (id) => document.getElementById(id).textContent;
  return {
    state: ${STATE('panel')},
    what: text('panel-working-what'),
    why: text('panel-failed-why'),
    busy: document.getElementById('panel-done').getAttribute('aria-busy'),
    where: pairs('where'),
    electron: pairs('electron'),
    blockedCount: text('blocked-count'),
    blocked: items('blocked'),
    mainBlockedCount: text('main-blocked-count'),
    mainBlocked: items('main-blocked'),
    filesCount: text('files-count'),
    files: ${LIST('files')},
    note: document.getElementById('files-note').hidden ? '' : text('files-note'),
    opened: document.getElementById('panel-file').hidden ? null : { name: text('panel-file-name'), facts: pairs('panel-file-facts') },
    status: ${STATUS},
  };
})()`;

// The Licences screen: its state, each group's count and refusals, its list,
// and the opened item's detail.
const LICENCES = `(() => {
  const text = (id) => document.getElementById(id).textContent;
  const lines = (id) => [...document.getElementById(id).children].map((li) => li.textContent);
  return {
    state: ${STATE('licences')},
    why: text('licences-failed-why'),
    counts: [text('packages-count'), text('fonts-count'), text('runtime-count')],
    failures: [lines('packages-failures'), lines('fonts-failures'), lines('runtime-failures')],
    groups: [${LIST('packages')}, ${LIST('fonts')}, ${LIST('runtime')}],
    items: ${LIST('licences-list')},
    opened: {
      name: text('licences-name'),
      licence: text('licences-licence'),
      texts: [...document.getElementById('licences-texts').children].map((n) => [n.tagName.toLowerCase(), n.textContent]),
      credits: !document.getElementById('licences-credits').hidden,
      frame: !document.getElementById('credits').hidden,
    },
    status: ${STATUS},
  };
})()`;

// Every element on show whose text or background is the signal colour or its
// wash: its tag and class, which of the two it has, the status of the check
// line or of the fact it is in, and the build's result it is in.
const SIGNALLED = `(() => {
  const root = getComputedStyle(document.documentElement);
  const rgb = (name) => { const hex = root.getPropertyValue(name).trim(); return 'rgb(' + [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ') + ')'; };
  const tokens = [rgb('--signal'), rgb('--signal-wash')];
  const out = [];
  for (const e of document.querySelectorAll('body *')) {
    if (!e.getClientRects().length) continue;
    const s = getComputedStyle(e);
    if (!tokens.includes(s.color) && !tokens.includes(s.backgroundColor)) continue;
    const row = e.closest('[data-status]');
    const built = e.closest('#bundle-built, #exhibits-built');
    out.push({ tag: e.tagName.toLowerCase(), cls: e.className, text: s.color === tokens[0], wash: s.backgroundColor === tokens[1], status: row ? row.dataset.status : null, built: built ? built.id : null });
  }
  return out;
})()`;

// Marks the first check line of a build's result as a fail, by script, as the
// engine marks one, and gives the status it had and how many cells it has. The
// run reads the colours and puts the status back with UNFAIL. No moment's
// build has a line that fails, so this is how the run sees the signal colour
// where it belongs.
const FAIL = (kind) => `(() => { const tr = document.querySelector('#${kind}-built tr[data-status]'); if (!tr) return null; const was = tr.dataset.status; tr.dataset.status = 'fail'; return { was, cells: tr.cells.length }; })()`;
const UNFAIL = (kind, was) => `(() => { document.querySelector('#${kind}-built tr[data-status]').dataset.status = ${JSON.stringify(was)}; return true; })()`;

// Marks a fact of a list of facts a fail by script, as the page marks one
// (writeFacts), or takes its mark off with status null. dl: the selector of the
// list, term: the fact's term. Gives the mark the fact had and its text, or
// null when the page holds no such fact. The tally of a build's checks and the
// checksum check fail in no moment of the run (no check line of a moment's
// build fails, and the pinned electron.exe matches its hash), so this is how
// the run sees the signal colour where it belongs (ruling 9).
const MARK_FACT = (dl, term, status) => `(() => {
  const dt = [...document.querySelectorAll(${JSON.stringify(`${dl} dt`)})].find((x) => x.textContent === ${JSON.stringify(term)});
  if (!dt) return null;
  const dd = dt.nextElementSibling;
  const was = dd.dataset.status || null;
  if (${JSON.stringify(status)} === null) delete dd.dataset.status;
  else dd.dataset.status = ${JSON.stringify(status)};
  return { was, text: dd.textContent };
})()`;

// A screen as it is: every text and every colour of the page.
// With them, the heading of each state on show (build issue 220, review-220 F1).
const look = async (k) => ({ texts: await k.js(page.TEXTS), colours: await k.js(page.COLOURS), heads: await k.js(page.STATE_HEADS) });

// With no matter open (edge case 5, the empty states): the Bundle, Exhibit set
// and Data panel screens opened from the rail and read, then the Matter screen
// again, whose read of the facts is waited for.
async function noMatter(k, h) {
  const out = {};
  for (const kind of ['bundle', 'exhibits']) {
    h.mark(`no matter ${kind}`);
    await k.open(kind);
    out[kind] = { shown: await k.js(BUILD(kind)), ...(await look(k)) };
  }
  h.mark('no matter panel');
  await k.open('panel');
  out.panel = { shown: await k.js(PANEL), ...(await look(k)) };
  const before = h.calls.length;
  await k.open('matter');
  await h.callOf(h.calls, before, 'panelFacts');
  return out;
}

// A build that the run refuses (edge case 5, the failed state), with the watch
// on: "Build" pressed with Enter on the form as it is, the refusal given in
// place of the engine, and the screen read once it shows the failed state.
async function refusedBuild(k, h, kind, call) {
  h.mark(`${kind} refused`);
  h.give(call, REFUSAL);
  const from = await k.js(WATCH(kind));
  await k.enter(`${kind}-build`);
  const settled = await k.until(`${STATE(kind)}.join() === 'failed'`, 'true', 30000);
  return { from, settled, shown: await k.js(BUILD(kind)), seen: await k.js(WATCHED), ...(await look(k)) };
}

// A saved input chosen in the list with the arrow keys and filled with "Fill
// the form", as the demo's steps word it, then built with the watch on. Gives
// what the list said before the fill, the form's rows, and what the watch saw.
// rows: the script that counts the form's rows.
async function builtFrom(k, h, kind, name, rows, call) {
  await k.pick(`${kind}-picks`, name);
  const picked = await k.js(BUILD(kind));
  await k.enter(`${kind}-fill`);
  const filled = await k.until(`document.getElementById('${kind}-name').textContent === ${JSON.stringify(name)} && ${rows}`, `({ rows: ${rows}, shown: ${BUILD(kind)} })`);
  const before = h.calls.length;
  const from = await k.js(WATCH(kind));
  await k.enter(`${kind}-build`);
  const settled = await k.until(`${STATE(kind)}.join() === 'built' && !document.getElementById('${kind}-show').disabled`, STATUS, 120000);
  const r = h.calls.slice(before).find((c) => c.name === call);
  return { picked, rows: filled && filled.rows, filled: filled && filled.shown, from, settled, seen: await k.js(WATCHED), shown: await k.js(h.SHOWN(`${kind}-built`)), after: await k.js(BUILD(kind)), result: r ? r.result : null };
}

// The signal colour on one fact (ruling 9): read as the page has it, with the
// fact marked a fail, and again with its mark put back as it was, so that the
// test sees the colour while the failure holds and no longer once it does not.
// While the fact is marked a fail, the screen's status markers are read too,
// the fact's among them (build issue 220, ruling 4, and review-220 F7).
async function factColours(k, dl, term) {
  const off = await k.js(SIGNALLED);
  const fact = await k.js(MARK_FACT(dl, term, 'fail'));
  const on = fact === null ? null : await k.js(SIGNALLED);
  const markers = fact === null ? null : await k.js(page.MARKERS);
  if (fact !== null) await k.js(MARK_FACT(dl, term, fact.was));
  return { fact, off, on, markers, after: await k.js(SIGNALLED) };
}

// The colours of a build's result (edge case 7, ruling 9): as the build left
// it, with its first check line marked a fail by script, then put back, and
// with the tally of its checks marked a fail, then put back.
async function failColours(k, kind) {
  const built = { ...(await look(k)), signalled: await k.js(SIGNALLED) };
  const line = await k.js(FAIL(kind));
  const marked = line === null ? null : { ...(await look(k)), signalled: await k.js(SIGNALLED) };
  if (line !== null) await k.js(UNFAIL(kind, line.was));
  const tally = await factColours(k, `#${kind}-built dl`, 'Checks');
  return { built, line, marked, tally };
}

// A screen's list by keyboard (edge case 9): Tab or Shift+Tab to its one stop,
// Up to its first item and once more, Down over its items, Tab on to each stop
// after it, the last of them the detail, and Shift+Tab back into the list. The
// focus and the list are read at every stop, so the test sees that the focus
// showed, that only it moved, and that nothing was opened.
async function listTour(k, h, screen) {
  const [box, next] = LISTS[screen];
  const stop = async () => ({ focus: await k.js(h.FOCUS), list: await k.js(LIST(box)) });
  await k.tabTo(`the one stop of #${box}`, `document.querySelector('#${box} button.pick[tabindex="0"]')`);
  const out = { entered: await stop(), up: [], down: [], on: [] };
  const count = out.entered.list.length;
  const at = out.entered.list.findIndex((i) => i.focus);
  for (let i = 0; i <= at; i += 1) {
    await k.press('Up');
    out.up.push(await stop());
  }
  for (let i = 0; i < Math.min(count, 6); i += 1) {
    await k.press('Down');
    out.down.push(await stop());
  }
  for (let i = 0; i < next.length; i += 1) {
    await k.press('Tab');
    out.on.push(await stop());
  }
  for (let i = 0; i < next.length; i += 1) await k.press('Tab', ['shift']);
  out.back = await stop();
  return out;
}

// Moment 1 or 3 on its screen (kind: 'bundle' or 'exhibits'). The screen is
// read as the open matter left it, with nothing built. A build of the empty
// form is refused by the run. Then each saved input of names is chosen, filled,
// built and shown in the PDF window. The last result's colours are read, with
// a check line marked a fail, and the list is toured.
async function buildMoment(k, h, kind, names, rows, call) {
  const out = {};
  await k.open(kind);
  out.focusAfterOpen = await k.js('document.activeElement.id');
  out.titleFocus = await k.js(h.FOCUS);
  out.empty = { shown: await k.js(BUILD(kind)), ...(await look(k)) };
  out.refused = await refusedBuild(k, h, kind, call);
  for (const name of names) {
    h.mark(`${kind} ${name}`);
    out[name] = await builtFrom(k, h, kind, name, rows, call);
    await k.enter(`${kind}-show`);
    out[name].pdf = await h.pdf();
  }
  out.fail = await failColours(k, kind);
  out.list = await listTour(k, h, kind);
  return out;
}

const bundleMoment = (k, h) => buildMoment(k, h, 'bundle', ['state-agreed', 'state-disputed'], "document.getElementById('bundle-documents').rows.length", 'buildBundle');
const exhibitMoment = (k, h) => buildMoment(k, h, 'exhibits', ['aff-state-11', 'aff-state-10'], "document.getElementById('exhibits-list').rows.length", 'buildExhibitSet');

// "Refresh" pressed with Enter and waited for: the argument the page gave the
// call, 'none' when it gave none, which is the read of every file in full
// (ruling 3), what the call gave, and the panel once it shows the facts.
async function refreshed(k, h) {
  const before = h.calls.length;
  await k.enter('refresh');
  const result = await h.callOf(h.calls, before, 'panelFacts');
  const c = h.calls.slice(before).find((x) => x.name === 'panelFacts');
  const settled = await k.until(`${STATE('panel')}.join() === 'done' && ${STATUS} === ''`, 'true', 60000);
  return { arg: !c || c.arg === undefined || c.arg === null ? 'none' : c.arg, result, settled, shown: await k.js(PANEL) };
}

// Moment 5: the data panel opened and read again, as the presenter shows it
// beside the T5.1 harness. A read opens no file, so the first is then opened
// by keyboard, and it is the open one after each read that follows. Then (edge
// cases 3 and 5) a read the run refuses,
// which shows the failed state, and "Refresh" once more, which shows that it
// is reading and then the facts, with the watch on. Then the list is toured.
async function panelMoment(k, h) {
  const out = {};
  await k.open('panel');
  out.focusAfterOpen = await k.js('document.activeElement.id');
  out.titleFocus = await k.js(h.FOCUS);
  h.mark('panel');
  Object.assign(out, await refreshed(k, h), await look(k));
  await k.tabTo('the one stop of #files', `document.querySelector('#files button.pick[tabindex="0"]')`);
  await k.press('Enter');
  out.first = await k.js(PANEL);
  out.checksum = await factColours(k, '#electron', 'Checksum check');
  h.mark('panel refused');
  h.give('panelFacts', REFUSAL);
  out.from = await k.js(WATCH('panel'));
  await k.enter('refresh');
  out.failed = { settled: await k.until(`${STATE('panel')}.join() === 'failed'`, 'true', 30000), shown: await k.js(PANEL), ...(await look(k)) };
  h.mark('panel again');
  out.again = await refreshed(k, h);
  out.seen = await k.js(WATCHED);
  out.list = await listTour(k, h, 'panel');
  return out;
}

// The data panel with files named in Chinese, Malay and Tamil (edge case 8):
// the run puts the files of names in the matter's output folder, the panel is
// read again, and each is opened in the list with the arrow keys and Enter.
// The fonts its name was drawn with are read in the list and in the detail.
async function panelNames(k, h, names) {
  h.mark('panel names');
  await h.addOutputs();
  await k.open('panel');
  const out = { ...(await refreshed(k, h)), opened: [] };
  const files = out.result && out.result.ok ? out.result.value.files.map((x) => x.file).filter((file) => names.includes(file.split('/').pop())) : [];
  for (const file of files) {
    await k.pick('files', file);
    await k.press('Enter');
    out.opened.push({ file, shown: await k.js(PANEL), fonts: await h.fonts(['#files button[aria-current="true"] .t', '#panel-file-name']) });
  }
  return out;
}

// The Licences screen, which no moment opens (edge cases 4 and 5): opened from
// the rail three times with the watch on. The run refuses the first read and
// answers the second with nothing listed, so the failed and the empty state
// show, and the third read is the app's own. Then Geist is opened with the
// arrow keys and Enter, and the list is toured. Last come every text of the
// page and the tour of its focus, as a moment's reading has them.
async function licences(k, h) {
  const out = {};
  h.give('licences', REFUSAL);
  h.give('licences', NO_LICENCES);
  out.from = await k.js(WATCH('licences'));
  const read = async (state, ms = 30000) => ({ settled: await k.until(`${STATE('licences')}.join() === '${state}'`, 'true', ms), shown: await k.js(LICENCES), shell: await k.js(page.SHELL), ...(await look(k)) });
  h.mark('licences refused');
  await k.open('licences');
  out.focusAfterOpen = await k.js('document.activeElement.id');
  out.titleFocus = await k.js(h.FOCUS);
  out.failed = await read('failed');
  h.mark('licences empty');
  await k.open('licences');
  out.empty = await read('empty');
  h.mark('licences');
  const before = h.calls.length;
  await k.open('licences');
  out.done = await read('done', 60000);
  out.result = await h.callOf(h.calls, before, 'licences');
  out.seen = await k.js(WATCHED);
  h.mark('licences Geist');
  await k.pick('licences-list', 'Geist');
  out.picked = await k.js(LICENCES);
  await k.press('Enter');
  out.geist = { shown: await k.js(LICENCES), ...(await look(k)) };
  out.list = await listTour(k, h, 'licences');
  // As screens-main.js's moment does for the other screens: every text of the
  // page as the steps left it, then the tour of the screen. The case of the
  // demo-mode notice reads the texts of every screen, and the case of the focus
  // reads the tour. Here and not in screens-main.js, so that a test in Node
  // holds both fields (CODING_STANDARDS.md, rule 13).
  out.texts = await k.js(page.TEXTS);
  out.tour = await h.tour();
  return out;
}

// The line a Bundle or Exhibit set form shows before it is replaced while it
// holds changes no build has used (ruling 12): whether it is on show, its
// words, its buttons, where the focus is, the detail's name and the status line.
const UNSAVED = (kind) => `(() => {
  const box = document.getElementById('${kind}-unsaved');
  return { shown: !box.hidden && box.getClientRects().length > 0, says: document.getElementById('${kind}-unsaved-what').textContent, buttons: [...box.querySelectorAll('button')].map((b) => b.textContent), focus: document.activeElement.id, name: document.getElementById('${kind}-name').textContent, status: ${STATUS} };
})()`;

// The Bundle form's columns as drawn (ruling 12): the bundle kind, the heads on
// show, the value of each row's Party and "Authenticity disputed by" with
// whether it is on show, and the first row's Description field's width in px.
const COLUMNS = `(() => {
  const shown = (e) => e.getClientRects().length > 0;
  const rows = [...document.getElementById('bundle-documents').rows];
  const of = (key) => rows.map((tr) => { const c = tr.querySelector('[data-key="' + key + '"]'); return { value: c.value, shown: shown(c) }; });
  return {
    kind: document.getElementById('bundle-kind').value,
    head: [...document.querySelectorAll('#bundle-documents-head th')].filter(shown).map((th) => th.textContent),
    party: of('party'),
    authenticity: of('authenticityDisputedBy'),
    description: rows.length ? Math.round(rows[0].querySelector('[data-key="description"]').getBoundingClientRect().width) : null,
  };
})()`;

// Ruling 12, after the Order step, which left the Bundle form filled from
// state-disputed with its first date changed by the arrow keys and not built.
// "Fill the form" shows the line, Enter on "Keep the form" keeps the date, and
// "Fill the form" with "Discard the changes" puts the saved dates back. Then the
// form's columns: the first Party changed with the arrow keys, the bundle made
// agreed and disputed again with them. Then the Exhibit set form, built from
// aff-state-10 by moment 3: its oath changed with the arrow keys, "New exhibit
// set" kept and then discarded, which empties the form. Each step by keyboard.
async function formMoment(k, h) {
  const out = {};
  const dates = "[...document.querySelectorAll('#bundle-documents [data-key=\"date\"]')].map((i) => i.value)";
  h.mark('forms bundle');
  await k.open('bundle');
  out.before = { columns: await k.js(COLUMNS), dates: await k.js(dates) };
  await k.enter('bundle-fill');
  out.asked = { ...(await k.js(UNSAVED('bundle'))), focusShown: await k.js(h.FOCUS), texts: await k.js(page.TEXTS), dates: await k.js(dates) };
  await k.press('Enter');
  out.kept = { ...(await k.js(UNSAVED('bundle'))), dates: await k.js(dates) };
  await k.enter('bundle-fill');
  await k.enter('bundle-unsaved-go');
  out.discarded = { ...(await k.until(`${STATUS} === 'The form holds the saved inputs.'`, UNSAVED('bundle'), 10000)), dates: await k.js(dates) };
  // The form now holds what it was filled from, so "Fill the form" goes on with no line.
  await k.enter('bundle-fill');
  out.unchanged = await k.until(`${STATUS} === 'The form holds the saved inputs.'`, UNSAVED('bundle'), 10000);
  h.mark('forms columns');
  out.disputed = await k.js(COLUMNS);
  const party = "document.querySelector('#bundle-documents [data-key=\"party\"]')";
  await k.tabTo('the first Party', party);
  await k.press((await k.js(`${party}.selectedIndex`)) < 2 ? 'Down' : 'Up');
  out.partyChanged = await k.js(COLUMNS);
  await k.choose('bundle-kind', 'Agreed bundle');
  out.agreed = await k.js(COLUMNS);
  // The agreed bundle is built with the Party of each row still in its hidden
  // field (review-220, R1): the build is sent no Party, and the engine does not
  // refuse the bundle for one it cannot see. An agreed bundle needs its scope,
  // which the run's keyboard cannot type, so a script sets the field, and the
  // build is pressed with Enter.
  await k.js("(() => { document.getElementById('bundle-scope').value = 'The documents of the agreed bundle (synthetic).'; return true; })()");
  const built = h.calls.length;
  await k.enter('bundle-build');
  const settled = await k.until(`${STATE('bundle')}.join() === 'built' && !document.getElementById('bundle-show').disabled`, STATUS, 120000);
  const call = h.calls.slice(built).find((c) => c.name === 'buildBundle');
  out.agreedBuild = { settled, status: await k.js(STATUS), request: call ? call.arg : null, result: call ? call.result : null, columns: await k.js(COLUMNS) };
  await k.choose('bundle-kind', 'Disputed bundle');
  out.back = await k.js(COLUMNS);
  h.mark('forms exhibits');
  await k.open('exhibits');
  const oath = "document.getElementById('exhibits-oath').value";
  out.oath = await k.js(oath);
  await k.choose('exhibits-oath', out.oath === 'sworn' ? 'Affirmed' : 'Sworn');
  await k.pick('exhibits-picks', 'New exhibit set');
  await k.press('Enter');
  out.exhibitsAsked = { ...(await k.js(UNSAVED('exhibits'))), focusShown: await k.js(h.FOCUS), texts: await k.js(page.TEXTS), oath: await k.js(oath) };
  await k.press('Enter');
  out.exhibitsKept = { ...(await k.js(UNSAVED('exhibits'))), oath: await k.js(oath) };
  await k.press('Enter');
  await k.enter('exhibits-unsaved-go');
  out.exhibitsDiscarded = { ...(await k.until(`${STATUS} === 'The form is empty.'`, UNSAVED('exhibits'), 10000)), rows: await k.js("document.getElementById('exhibits-list').rows.length") };
  return out;
}

module.exports = { STATES, LISTS, REFUSAL, NO_LICENCES, STATE, WATCH, WATCHED, LIST, BUILD, PANEL, LICENCES, SIGNALLED, FAIL, UNFAIL, MARK_FACT, UNSAVED, COLUMNS, look, factColours, noMatter, refusedBuild, builtFrom, failColours, listTour, bundleMoment, exhibitMoment, panelMoment, panelNames, licences, formMoment };
