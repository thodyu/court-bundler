'use strict';

// The app's page: the shell (build issue 201, spec 12.2), which is the top bar, the rail of
// the screens and the open screen, then the Matter screen the app opens on, the
// screens of the demo's moments (build issue 22), the data panel (spec F5) and the
// licences screen (T5.3), shown from the preload API's answers
// (window.courtBundler). What each screen shows is made by views.js, and what
// the Check report screen shows of a run by check-report.js (build issue 202), and every
// value is written as text, never as markup. The Deadlines screen is drawn and
// run by deadlines.js (build issue 204), which this script only opens. The lists
// and the states of the Bundle, Exhibit set, Data panel and Licences screens are
// written by their own file (working-screens.js, build issue 203). Every control is a
// native button, select or input, so each step can be done with Tab, arrow keys
// and Enter.

const cb = window.courtBundler;
const views = window.cbViews;
const working = window.cbWorking;
const checkReport = window.cbCheckReport;
const $ = (id) => document.getElementById(id);

// The open matter, its fields, the firm's users, the acting user and the lock,
// as the main process last gave them, the data panel's facts and the profile as
// last read, the PDF of each screen's last result, each bundle and exhibit
// set built in this run, in order, as { kind, bundle, pdf } for
// views.builtBundles, and whether the licences were read.
const state = { matter: null, fields: {}, users: {}, acting: null, lock: null, facts: null, profile: null, builds: {}, built: [], licences: false };

// The bundle screen's order, its proposals and its build, in sequence.
const orders = views.bundleOrder({ propose: cb.proposeOrder, build: cb.buildBundle });

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function status(text) {
  $('status').textContent = text;
}

const refusal = (r) => views.refusalText(r.error);

function facts(dl, rows) {
  clear(dl);
  for (const [term, value] of rows) {
    dl.append(el('dt', term), el('dd', value === null || value === undefined ? 'None' : value));
  }
}

// A table of text cells, its columns as headers.
function table(columns, rows) {
  const t = el('table');
  const head = el('tr');
  for (const c of columns) {
    const th = el('th', c);
    th.scope = 'col';
    head.append(th);
  }
  t.append(el('thead'));
  t.tHead.append(head);
  const body = el('tbody');
  for (const row of rows) {
    const tr = el('tr');
    for (const cell of row) tr.append(el('td', cell));
    body.append(tr);
  }
  t.append(body);
  return t;
}

// A control for one field of a row: a select with its options, or an input.
function control(field, value, label) {
  let c;
  if (field.type === 'select') {
    c = el('select');
    for (const o of field.options) {
      const option = el('option', o === '' ? 'None' : o);
      option.value = o;
      c.append(option);
    }
  } else {
    c = el('input');
    c.type = field.type;
  }
  c.value = value;
  c.dataset.key = field.key;
  c.setAttribute('aria-label', label);
  return c;
}

// The rows of a screen's form, one per file: its name, a control per field and
// a Remove button, after which removed() runs, when given. The head and the
// cell of a field that belongs to one kind of form carry that kind, for the
// page to show or hide (showBundleKind).
function editRows(head, body, fields, items, removed) {
  clear(head);
  const tr = el('tr');
  const cell = (tag, f, text) => {
    const c = el(tag, text);
    if (f && f.kind) c.dataset.kind = f.kind;
    return c;
  };
  tr.append(el('th', 'No.'), el('th', 'File'), ...fields.map((f) => cell('th', f, f.label)), el('th', ''));
  head.append(tr);
  clear(body);
  items.forEach((item, i) => {
    const row = el('tr');
    row.dataset.file = item.file;
    row.append(el('td', i + 1), el('td', item.file.split(/[\\/]/).pop()));
    for (const f of fields) {
      const td = cell('td', f);
      td.append(control(f, item[f.key], `${f.label}, row ${i + 1}`));
      row.append(td);
    }
    const remove = el('button', 'Remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove row ${i + 1}`);
    remove.addEventListener('click', () => {
      const left = readRows(body, fields).filter((_, j) => j !== i);
      editRows(head, body, fields, left, removed);
      if (removed) removed();
    });
    const td = el('td');
    td.append(remove);
    row.append(td);
    body.append(row);
  });
}

function readRows(body, fields) {
  return [...body.rows].map((row) => {
    const item = { file: row.dataset.file };
    for (const f of fields) item[f.key] = row.querySelector(`[data-key="${f.key}"]`).value;
    return item;
  });
}

// The list of saved inputs of a screen, or one line saying there are none.
function savedList(select, button, kind) {
  clear(select);
  const saved = views.savedInputs(state.fields, kind);
  for (const s of saved) {
    const option = el('option', s.name);
    option.value = s.field;
    select.append(option);
  }
  if (!saved.length) select.append(el('option', 'No saved inputs'));
  select.disabled = !saved.length;
  button.disabled = !saved.length;
}

// The value of the saved input of a field of the matter, and of the one chosen
// in a list.
const savedField = (field) => (Object.hasOwn(state.fields, field) ? state.fields[field].value : null);
const savedValue = (select) => savedField(select.value);

// What working-screens.js writes the page with: the page's own helpers.
const page = { document, $, el, clear, listKey: views.listKey };

// A call's answer, or, for a call that threw, a refusal that says what it
// threw, so a screen's working state always ends.
const answered = (call) => Promise.resolve(call).catch((error) => ({ ok: false, error: { message: String((error && error.message) || error), ruleId: null } }));

// The data panel (moment 5), with its states.
const panelScreen = working.panelScreen(page);

// The Matter screen (build issue 201), as views.matterView makes it from what the main
// process last gave: the open matter and its saved inputs, or what to do when
// none is open, and beside them where its data lives, the rules and this PC.
// It only shows. Nothing on it but "Choose matter folder" makes a call.
function showMatter() {
  const v = views.matterView(state);
  $('matter-empty').hidden = v.open;
  $('matter-open').hidden = !v.open;
  $('matter-folder-name').textContent = v.title;
  $('matter-folder').textContent = v.folder;
  $('matter-inputs-count').textContent = v.inputsCount;
  const inputs = $('matter-inputs');
  clear(inputs);
  for (const input of v.inputs) {
    const li = el('li');
    const kind = el('span', input.kind);
    kind.className = 'kind';
    li.append(el('span', input.name), kind);
    inputs.append(li);
  }
  $('matter-no-inputs').hidden = v.inputs.length > 0;
  $('matter-detail').hidden = !v.open;
  $('matter-name').textContent = v.title;
  facts($('matter-where'), v.where);
  facts($('matter-rules'), v.rules);
  facts($('matter-pc'), v.pc);
}

// The data panel's facts, which the Matter screen's rows of this PC show too,
// read and shown on both. It says whether they were read, and a refusal goes to
// the status line. reuseHashes is true only for the Matter screen opened from the
// rail, which may be given the hashes the main process kept; every other read
// hashes each file again (ruling 18).
async function readFacts(reuseHashes) {
  const r = await answered(reuseHashes ? cb.panelFacts({ reuseHashes: true }) : cb.panelFacts());
  if (!r.ok) {
    const why = refusal(r);
    panelScreen.failed(why);
    status(why);
    return false;
  }
  state.facts = r.value;
  // The top bar's version (build issue 256). The page holds "Public preview"
  // alone, so facts with no version leave it naming none.
  if (r.value.versions.app) $('release-marker').textContent = `Public preview ${r.value.versions.app}`;
  panelScreen.done(r.value);
  showMatter();
  return true;
}

// It runs at start and on a choice of matter, with the Matter screen on show, and
// on Refresh, with the data panel on show, so its words name neither screen. At
// start no matter is open and it reads only this PC, so the words name only this
// PC (ruling 19). It ends with an empty status line, except after a choice of
// matter, which gives the words to end with (`end`): the words that say a matter
// opened, once, for a screen reader (build issue 219, rulings 2 and 3), or the
// words of a refusal that the choice's other reads met, which stay (ruling 8).
async function refresh(end = '') {
  status(state.matter ? 'Reading this PC and the matter.' : 'Reading this PC.');
  panelScreen.working(state.matter);
  if (await readFacts()) status(end);
}

// The Matter screen, opened from the rail, reads the facts again, so its count
// of outputs is the folder's now and not what it was before a build, with the
// file hashes the main process kept. It leaves the status line as it is, which
// may hold what the last build said.
function openMatter() {
  openScreen('matter');
  return readFacts(true);
}

// The profile whose rules the app uses, for the Matter screen.
async function readProfile() {
  const r = await cb.profile();
  if (!r.ok) return status(refusal(r));
  state.profile = r.value;
  return showMatter();
}

// "Switch user" is off while the list is, and while its choice is the Windows
// user, which no call switches to.
function showSwitch() {
  $('switch-user').disabled = $('acting-user').disabled || $('acting-user').value === '';
}

// The top bar's acting user and the switch of the acting user (ruled on build issue 22,
// D2, and build issue 204, ruling 2). The list shows the one acting as its choice, so it
// never shows a user who is not. The switch is off with no matter open, while
// the lock is lifted or not read, and while the list offers no user. The
// demo-mode notice is the Deadlines screen's own (deadlines.js).
function showDemo() {
  const acting = views.actingText(state);
  $('acting').textContent = acting;
  $('acting').hidden = !acting;
  const select = $('acting-user');
  const options = views.userOptions(state.users, state.acting);
  clear(select);
  for (const o of options) {
    const option = el('option', o.text);
    option.value = o.value;
    option.selected = o.selected;
    option.disabled = Boolean(o.disabled);
    select.append(option);
  }
  select.value = options.find((o) => o.selected).value;
  select.disabled = !state.matter || !views.bannerView(state).banner || !options.some((o) => !o.disabled);
  showSwitch();
}

// The users of the open matter and who acts. It says whether the read was not
// refused, which it was not either when no matter is open.
async function readUsers() {
  if (!state.matter) return true;
  const users = await cb.openUsers();
  if (!users.ok) {
    status(refusal(users));
    return false;
  }
  state.users = users.value.state.users;
  state.acting = users.value.acting;
  return true;
}

// The users of the open matter, then the Deadlines screen, which reads the
// matter's deadlines and its lock and draws the top bar again (showDemo). It
// says whether both were read, and the Deadlines screen is waited for, so what
// follows comes after the lock's banner is drawn.
async function readDemo() {
  const read = await readUsers();
  const deadlinesRead = await deadlinesScreen.open();
  return read && deadlinesRead;
}

async function switchUser() {
  const r = await cb.switchUser({ id: $('acting-user').value });
  if (r.ok) state.acting = r.value.acting;
  else await readUsers();
  showDemo();
  // The notice and the Action of each date follow the acting user and role.
  deadlinesScreen.show();
  status(r.ok ? `${r.value.acting.name} is now the acting user.` : refusal(r));
}

// The matter's fields, then the Matter screen and each screen's list of saved
// inputs. It says whether the fields were read, which a refusal says it was not.
async function readMatter() {
  state.fields = {};
  if (state.matter) {
    const r = await cb.openMatter();
    if (!r.ok) {
      showMatter();
      status(refusal(r));
      return false;
    }
    state.fields = r.value.state.fields;
  }
  showMatter();
  bundleScreen.refresh(state);
  savedList($('check-saved'), $('check-fill'), 'check');
  exhibitScreen.refresh(state);
  savedList($('deadlines-saved'), $('deadlines-fill'), 'deadlines');
  return true;
}

async function chooseMatter() {
  const r = await cb.chooseMatter();
  if (!r.ok) return status(refusal(r));
  if (r.value.matter) Object.assign(state, { matter: r.value.matter, fields: {}, users: {}, acting: null, lock: null, facts: null, builds: {}, built: [] });
  // A read that was refused has written its refusal to the status line. The
  // refresh that ends the choice would write an empty line over it, so the last
  // refusal is kept and given to the refresh to end with (ruling 8).
  let refused = '';
  const keep = (read) => {
    if (!read) refused = $('status').textContent;
  };
  keep(await readMatter());
  keep(await readDemo());
  // Only a choice that gave a folder opened a matter, and not a closed dialog, and
  // only when the matter's fields, users, deadlines and lock were read, so a
  // refusal is not followed by the words.
  return refresh(refused || (r.value.matter ? `Opened the matter ${views.matterView(state).title}.` : ''));
}

// A screen's PDF, shown by its build's ID in the PDF window (ruled on build issue 22, D1).
async function showBuild(screen) {
  const r = await cb.showBuild({ build: state.builds[screen] });
  status(r.ok ? `${r.value.name} is shown in the PDF window.` : refusal(r));
}

// A build's answer on its screen (working-screens.js): the failed state with
// the refusal, which the status line says too, or the built state with the
// build's view, and its PDF's ID kept. For a refusal it gives null, and for a
// build what the status line adds: how many of its checks fail, or nothing.
// ticket is what screen.working gave when the build began. If the matter has
// changed since, the answer is for a matter no longer open: nothing of it is
// shown or kept, the screen goes to the open matter's empty state, the status
// line is left as the change of matter made it, and the answer is null.
function shownBuild(kind, screen, r, view, ticket) {
  if (screen.stale(ticket)) {
    screen.dropped();
    return null;
  }
  if (!r.ok) {
    const why = refusal(r);
    screen.failed(why);
    status(why);
    return null;
  }
  const v = view(r.value);
  const { fails } = screen.built(v);
  state.builds[kind] = v.build;
  $(`${kind}-show`).disabled = !v.build;
  return fails ? ` ${fails === 1 ? '1 check fails' : `${fails} checks fail`}.` : '';
}

// The bundle screen (moment 1). Its list and its build's states are
// working-screens.js's, and its form is here.
// The form as it stands is what the screen compares with what was last built
// from. The Order list is in it once Move up or Move down has changed it
// (review-220, R2). The order as the engine proposed it is not a change, so an
// answer that comes after the form was filled leaves the form as it was.
const bundleScreen = working.buildScreen(page, 'bundle', openBundle, () => JSON.stringify([readBundleForm(), orders.moved() ? orders.order.map((r) => r.id) : null]));

function showBundleForm(form) {
  $('bundle-kind').value = form.bundle;
  $('bundle-cover').value = form.cover ? 'on' : 'off';
  $('bundle-scope').value = form.scope;
  $('bundle-date').value = form.bundleDate;
  const box = $('bundle-details');
  clear(box);
  for (const [key, term] of views.DETAILS) {
    const p = el('p');
    p.className = 'field';
    const label = el('label', term);
    const input = el('input');
    input.type = 'text';
    input.id = `bundle-detail-${key}`;
    input.value = form.details[key];
    label.htmlFor = input.id;
    p.append(label, ' ', input);
    box.append(p);
  }
  editRows($('bundle-documents-head'), $('bundle-documents'), views.BUNDLE_DOCUMENT, form.documents, rowRemoved);
  showBundleKind();
  // The order shown before was for the documents before. Each caller of this
  // function then asks the engine for the new documents' order.
  orders.empty();
  showOrder();
}

// The bundle screen's Order list (ruled on build issue 30, R2 and S1): each document in the
// order the build sends, under its section's heading as the engine names it,
// with its Move up and Move down. A move the row cannot make is marked disabled
// with its reason, and its button keeps its place in the Tab order, so the focus
// can stay on it after a move, and a press says why. Each list numbers its rows
// on from the one before, as the index numbers them.
function showOrder() {
  const box = $('bundle-order');
  clear(box);
  let n = 0;
  for (const section of views.orderView(readBundleForm(), orders.order)) {
    if (section.heading) box.append(el('h4', section.heading));
    const ol = el('ol');
    ol.start = n + 1;
    n += section.rows.length;
    for (const row of section.rows) {
      const li = el('li');
      const label = el('span', row.text);
      label.id = `order-label-${row.id}`;
      li.append(label);
      for (const [way, words, by] of [
        ['up', 'Move up', -1],
        ['down', 'Move down', 1],
      ]) {
        const button = el('button', words);
        button.type = 'button';
        button.id = `order-${way}-${row.id}`;
        button.setAttribute('aria-describedby', label.id);
        if (row[way]) {
          button.setAttribute('aria-disabled', 'true');
          button.title = row[way];
        }
        button.addEventListener('click', () => move(row.id, by, button.id));
        li.append(' ', button);
      }
      ol.append(li);
    }
    box.append(ol);
  }
}

// A move, then the focus on the same button of the moved row.
function move(id, by, focus) {
  const moved = views.moveOrder(orders.order, id, by);
  orders.order = moved.order;
  showOrder();
  $(focus).focus();
  status(moved.status);
}

// Asks the engine for the order of the form's documents and shows it, then the
// status said, when given. An answer that came after a newer proposal's is not
// taken (views.bundleOrder). A refused proposal leaves no order, and its
// refusal in the status.
async function proposeOrder(said) {
  const r = await orders.ask(readBundleForm());
  if (!r) return undefined;
  showOrder();
  if (!r.ok) return status(refusal(r));
  return said ? status(said) : undefined;
}

// The order asked for again after a change to the documents or their dates.
const repropose = () => proposeOrder(views.reproposedText);

// The Bundle form shows the column of its own bundle kind only (ruling 12):
// "Party" on a disputed bundle and "Authenticity disputed by" on an agreed one,
// so the Description field has the room. A value in the other kind's column
// stays in its field, hidden, and shows again when the kind changes back. The
// build and the order are sent the fields of the bundle's kind only
// (views.bundleRequest), since the engine refuses the other kind's.
function showBundleKind() {
  const kind = $('bundle-kind').value;
  for (const tr of [...$('bundle-documents-head').children, ...$('bundle-documents').children]) {
    for (const c of tr.children) if (c.dataset.kind) c.hidden = c.dataset.kind !== kind;
  }
}

// A row removed draws the rows again, in the columns of the kind, and asks the
// engine for the order again.
function rowRemoved() {
  showBundleKind();
  return repropose();
}

function readBundleForm() {
  return {
    bundle: $('bundle-kind').value,
    cover: $('bundle-cover').value === 'on',
    scope: $('bundle-scope').value,
    bundleDate: $('bundle-date').value,
    details: Object.fromEntries(views.DETAILS.map(([key]) => [key, $(`bundle-detail-${key}`).value])),
    documents: readRows($('bundle-documents'), views.BUNDLE_DOCUMENT),
  };
}

// An item of the bundle screen's list opened: the form filled from the saved
// input of a field of the matter, or emptied for null, and the order asked for
// again. pressed: a person opened it, and it is not the matter that changed. It
// gives false, and the status says why, when the saved input cannot be used or
// a build is running, so the item is not opened. The PDF of the build before
// was built from the form before, so "Show the PDF" waits for the next build.
function openBundle(field, pressed) {
  if (pressed && bundleScreen.running()) {
    status(bundleScreen.runningText);
    return false;
  }
  try {
    showBundleForm(views.bundleForm(field === null ? null : savedField(field), state.matter));
  } catch (error) {
    status(error.message);
    return false;
  }
  $('bundle-show').disabled = true;
  if (pressed) status(field === null ? 'The form is empty.' : 'The form holds the saved inputs.');
  // At the start no matter is open and the form is empty, so nothing is asked.
  if (pressed || state.matter) proposeOrder();
  return true;
}

async function addBundleFiles() {
  const r = await cb.chooseFiles();
  if (!r.ok) return status(refusal(r));
  const form = readBundleForm();
  showBundleForm({ ...form, documents: [...form.documents, ...r.value.files.map(views.blankDocument)] });
  return repropose();
}

// A build of the bundle, through the screen's states: a build running, then its
// index and checks, or why it was not built. A press while a build runs starts
// no second build.
async function buildBundle() {
  if (bundleScreen.running()) return status(bundleScreen.runningText);
  status('Building the bundle.');
  $('bundle-show').disabled = true;
  const ticket = bundleScreen.working(readBundleForm().documents.length);
  // After the latest proposal, in the order the list then shows.
  const r = await answered(orders.build(readBundleForm));
  const fails = shownBuild('bundle', bundleScreen, r, views.bundleView, ticket);
  if (fails === null) return undefined;
  state.built.push({ kind: 'bundle', bundle: r.value.record.bundle, pdf: r.value.files.pdf });
  return status(`Built ${r.value.files.pdf.split(/[\\/]/).pop()}.${fails}`);
}

// The check report screen (moment 2). Its form is here, and what it shows of a
// run is written by the screen's own file (check-report.js, build issue 202).
const checkScreen = checkReport.screen({ document, $, el, clear, table, listKey: views.listKey });

function readCheckForm() {
  return { check: $('check-kind').value, filingDate: $('check-date').value, files: readRows($('check-files'), []).map((row) => row.file) };
}

// The form has changed: its line that says no file is chosen shows while it
// holds none, and the screen is told the form as it stands, so a report of a
// form that has changed since says so.
function checkFormChanged() {
  $('check-no-files').hidden = $('check-files').rows.length > 0;
  checkScreen.form(JSON.stringify(readCheckForm()));
}

function showCheckForm(form) {
  $('check-kind').value = form.check;
  $('check-date').value = form.filingDate;
  editRows($('check-files-head'), $('check-files'), [], form.files.map((file) => ({ file })), checkFormChanged);
  checkFormChanged();
}

function fillCheck() {
  try {
    showCheckForm(views.checkForm(savedValue($('check-saved')), state.matter));
    status('The form holds the saved inputs.');
  } catch (error) {
    status(error.message);
  }
}

async function addCheckFiles() {
  const r = await cb.chooseFiles();
  if (!r.ok) return status(refusal(r));
  const form = readCheckForm();
  return showCheckForm({ ...form, files: [...form.files, ...r.value.files] });
}

function useBuilt() {
  const files = views.builtBundles(state.built);
  showCheckForm({ ...readCheckForm(), files });
  status(views.builtText(files));
}

// A run of the check, through the screen's states: a check running, then its
// report, or why it did not run. A press while a check runs starts no second
// run. A form with no file makes no call, since there is nothing to check.
async function runCheck() {
  if (checkScreen.running()) return status(checkReport.runningText);
  const form = readCheckForm();
  $('check-show').disabled = true;
  const failed = (why) => {
    checkScreen.failed(why);
    status(why);
  };
  if (!form.files.length) return failed(checkReport.noFilesText);
  status('Running the check.');
  checkScreen.working(form.files.length);
  let r;
  try {
    r = await cb.runCheck(views.checkRequest(form));
  } catch (error) {
    // A call answers with a refusal and does not throw. One that does throw
    // still ends the working state, with what it threw as the reason.
    return failed(String((error && error.message) || error));
  }
  if (!r.ok) return failed(refusal(r));
  const shown = checkScreen.done(r.value);
  state.builds.check = shown.build;
  $('check-show').disabled = !shown.build;
  // The status line is what a screen reader hears when the check ends, so it
  // says what the counts come to as well as the file written.
  return status(`Wrote ${shown.name}. ${shown.verdict}`);
}

// The exhibit set screen (moment 3). Its list and its build's states are
// working-screens.js's, and its form is here.
const exhibitScreen = working.buildScreen(page, 'exhibits', openExhibits, () => JSON.stringify(readExhibitForm()));

function showBody(file) {
  $('exhibits-body').dataset.file = file;
  $('exhibits-body').textContent = file ? file.split(/[\\/]/).pop() : 'None';
}

function showExhibitForm(form) {
  for (const key of ['affidavit', 'deponent', 'initials', 'oath', 'date']) $(`exhibits-${key}`).value = form[key];
  showBody(form.bodyFile);
  $('exhibits-body-pages').value = form.bodyPages;
  $('exhibits-contents').value = form.contents ? 'yes' : 'no';
  $('exhibits-sgd').value = form.sgd ? 'yes' : 'no';
  editRows($('exhibits-list-head'), $('exhibits-list'), views.EXHIBIT, form.exhibits);
}

function readExhibitForm() {
  const form = Object.fromEntries(['affidavit', 'deponent', 'initials', 'oath', 'date'].map((key) => [key, $(`exhibits-${key}`).value]));
  return {
    ...form,
    bodyFile: $('exhibits-body').dataset.file,
    bodyPages: $('exhibits-body-pages').value,
    contents: $('exhibits-contents').value === 'yes',
    sgd: $('exhibits-sgd').value === 'yes',
    exhibits: readRows($('exhibits-list'), views.EXHIBIT),
  };
}

// An item of the exhibit set screen's list opened, as openBundle opens one.
function openExhibits(field, pressed) {
  if (pressed && exhibitScreen.running()) {
    status(exhibitScreen.runningText);
    return false;
  }
  try {
    showExhibitForm(views.exhibitForm(field === null ? null : savedField(field), state.matter));
  } catch (error) {
    status(error.message);
    return false;
  }
  $('exhibits-show').disabled = true;
  if (pressed) status(field === null ? 'The form is empty.' : 'The form holds the saved inputs.');
  return true;
}

async function addExhibitFiles() {
  const r = await cb.chooseFiles();
  if (!r.ok) return status(refusal(r));
  const form = readExhibitForm();
  return showExhibitForm({ ...form, exhibits: [...form.exhibits, ...r.value.files.map(views.blankExhibit)] });
}

async function chooseBody() {
  const r = await cb.chooseFiles();
  if (!r.ok) return status(refusal(r));
  if (r.value.files.length) showBody(r.value.files[0]);
  return undefined;
}

// A build of the exhibit set, through the screen's states, as buildBundle's.
async function buildExhibits() {
  if (exhibitScreen.running()) return status(exhibitScreen.runningText);
  status('Building the exhibit set.');
  $('exhibits-show').disabled = true;
  const form = readExhibitForm();
  const ticket = exhibitScreen.working(form.exhibits.length);
  const r = await answered(cb.buildExhibitSet(views.exhibitRequest(form)));
  const fails = shownBuild('exhibits', exhibitScreen, r, views.exhibitView, ticket);
  if (fails === null) return undefined;
  state.built.push({ kind: 'exhibits', pdf: r.value.files.pdf });
  return status(`Built ${r.value.files.pdf.split(/[\\/]/).pop()}. The next mark for ${r.value.record.deponent} is ${r.value.next}.${fails}`);
}

// The licences screen (T5.3), with its states.
const licencesScreen = working.licencesScreen(page);

// Shows one screen and hides the others, from the top, its heading given the
// focus. Its item of the rail becomes the current one, and the one Tab reaches.
function openScreen(id) {
  for (const s of views.SCREENS) {
    $(s).hidden = s !== id;
    const item = $(`show-${s}`);
    item.tabIndex = s === id ? 0 : -1;
    if (s === id) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  $('scroll').scrollTop = 0;
  $(`${id}-title`).focus();
}

// The rail is one list (ruling 7): Tab enters it at the open screen's item, the
// arrow keys, Home and End move the focus within it (views.listKey), and Enter
// opens the item that holds the focus, as a press of its button.
function railKey(event) {
  const items = views.SCREENS.map((s) => $(`show-${s}`));
  const to = views.listKey(items.length, items.indexOf(document.activeElement), event.key);
  if (to === null) return;
  event.preventDefault();
  items[to].focus();
}

// The licences are read once in a run, since what the app ships does not change
// while it runs. A read that failed, or that listed nothing, is tried again when
// the screen is opened again. While they are read, a second press of the rail's
// item starts no second read.
async function openLicences() {
  openScreen('licences');
  if (state.licences) return undefined;
  state.licences = true;
  status('Reading the licences.');
  licencesScreen.working();
  const r = await answered(cb.licences());
  if (!r.ok) {
    state.licences = false;
    const why = refusal(r);
    licencesScreen.failed(why);
    return status(why);
  }
  state.licences = licencesScreen.done(r.value).listed;
  return status('');
}

function showCredits() {
  const frame = $('credits');
  frame.src = $('show-credits').dataset.url;
  frame.hidden = false;
}

for (const s of views.SCREENS) $(`${s}-title`).tabIndex = -1;
$('rail').addEventListener('keydown', railKey);
$('show-matter').addEventListener('click', openMatter);
$('choose-matter').addEventListener('click', chooseMatter);
// The click's event is not the words to end with.
$('refresh').addEventListener('click', () => refresh());
$('show-bundle').addEventListener('click', () => openScreen('bundle'));
$('show-panel').addEventListener('click', () => openScreen('panel'));
$('show-licences').addEventListener('click', openLicences);
$('show-credits').addEventListener('click', showCredits);
$('switch-user').addEventListener('click', switchUser);
$('bundle-add').addEventListener('click', addBundleFiles);
$('bundle-build').addEventListener('click', buildBundle);
$('bundle-show').addEventListener('click', () => showBuild('bundle'));
// A changed bundle, date, party or authenticity mark asks the engine for the
// order again. A changed description is shown in the Order list as it is.
$('bundle-kind').addEventListener('change', () => {
  showBundleKind();
  return repropose();
});
$('bundle-documents').addEventListener('change', (e) => {
  if (['date', 'party', 'authenticityDisputedBy'].includes(e.target.dataset.key)) repropose();
});
$('bundle-documents').addEventListener('input', (e) => {
  if (e.target.dataset.key === 'description') showOrder();
});
$('show-check').addEventListener('click', () => openScreen('check'));
$('check-fill').addEventListener('click', fillCheck);
$('check-add').addEventListener('click', addCheckFiles);
$('check-built').addEventListener('click', useBuilt);
$('check-kind').addEventListener('change', checkFormChanged);
$('check-date').addEventListener('change', checkFormChanged);
$('check-run').addEventListener('click', runCheck);
$('check-show').addEventListener('click', () => showBuild('check'));
$('show-exhibits').addEventListener('click', () => openScreen('exhibits'));
$('exhibits-add').addEventListener('click', addExhibitFiles);
$('exhibits-body-choose').addEventListener('click', chooseBody);
$('exhibits-body-clear').addEventListener('click', () => showBody(''));
$('exhibits-build').addEventListener('click', buildExhibits);
$('exhibits-show').addEventListener('click', () => showBuild('exhibits'));
// The Deadlines screen (moment 4), which deadlines.js draws and runs. Opened
// from the rail, it reads the matter's deadlines again.
const deadlinesScreen = window.cbDeadlines.screen({ document, cb, state, status, shell: showDemo, $, el, clear, facts });
$('show-deadlines').addEventListener('click', () => {
  openScreen('deadlines');
  deadlinesScreen.open();
});
$('acting-user').addEventListener('change', showSwitch);
showCheckForm(views.checkForm(null, null));
// With no matter open this empties the bundle form and the exhibit form too
// (working-screens.js), and lists no saved input.
readMatter();
showDemo();
// The profile is read once the facts are, so the empty status line that ends a
// refresh never takes the place of a refusal of the profile.
refresh().then(readProfile);
