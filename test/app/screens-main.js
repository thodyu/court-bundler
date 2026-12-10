'use strict';

// The Electron main process of the screens' run (screens-electron.test.js), in
// the pinned Electron, by hand on the build machine. It starts the app as
// app/main/main.js does, with the app's own window, preload and page, and does
// each step of the demo's moments as a person at the keyboard would: only Tab,
// Shift+Tab, arrow keys and Enter, sent to the page as key events. What the page
// shows after each step, what each call's engine gave, a tour of each screen's
// focus, a move in the bundle screen's Order list after the moments (build issue 30), the
// line a changed Bundle or Exhibit set form shows before it is replaced and the
// Bundle form's columns of its kind (build issue 220, ruling 12), and
// the layout at the demo's window sizes the display holds (build issue 44), go to --result
// as JSON. The layout's reading scrolls the work area by script, as a person
// scrolls it with the wheel, and is not one of the moments' steps. The matter of
// --matter is the one demo-reset made, opened as the dialog would.
//
// Before the moments it reads the shell and the Matter screen of build issue 201: the
// first screen with no key pressed, the rail by keyboard, then the Matter
// screen on the empty folder of --empty and on the demo matter. After them it
// adds the files of --names, which are named in Chinese, Malay and Tamil, to
// the bundle form and reads the fonts their names were drawn with. Every screen
// is opened from the rail: Tab to its one stop, the arrow keys, and Enter.
//
// The steps on the Bundle, Exhibit set, Data panel and Licences screens (build issue 203)
// are screens-working.js's: moments 1, 3 and 5, each screen's empty, working,
// done and failed states, its list by keyboard, and the signal colour on a
// check line that fails. Where a step needs a refusal, the run gives the
// page's call one in place of the engine, which is the one thing here that a
// person at the keyboard does not do.
//
// Moment 2 is on the Check report screen of build issue 202, and reads each of its
// states: no check run yet, a check that cannot run, a check running, a report
// with failures and a report with none. It checks the files of --names too,
// and walks the report's list of lines with the arrow keys.
//
// Moment 4 is on the Deadlines screen of build issue 204, and reads each of its states:
// no matter open (before a matter is chosen), a matter with no proposal, a
// proposal the screen refuses for a field left empty, a proposal being made, and the proposals
// of the moment, as the staff user and as the lawyer. It walks the list of
// proposals with the arrow keys, and reads the matter's lock at the run's end.
//
// Before the rail's tour it reads the logo's mark in the top bar, its pixels too, and captures the app's own
// window with its title bar, with the window's icon beside it, and nothing of another window (build issue 206,
// screens-capture.js). It captures the window twice, with the theme set dark and then light (build issue 234),
// to the file of --capture with -dark and -light before its .png, and then puts the theme back.
//
//   electron.exe test/app/screens-main.js --result=<json file> --matter=<folder>
//     --empty=<folder> --names=<folder> --capture=<png file> --log-net-log=<json file>

const block = require('../../app/main/net-block');
const electron = require('electron');

block.blockElectron(electron);
electron.app.commandLine.appendSwitch(require('../../app/main/start').NO_PROXY);
// The page stays visible when other windows cover the app window (build issue 44). Without
// this, Chromium marks a covered window's page hidden and runs no rendering
// steps, so the page takes no new size and the layout is read at the size
// before. What covers the window is the
// desktop's state at the time, which the run does not control. A person at a
// window they can see does not meet this.
electron.app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

const fs = require('node:fs');
const path = require('node:path');
const page = require('./screens-page');
const working = require('./screens-working');
const { SIZES, sizesToRun, takes, hiddenPage } = require('./screens-sizes');
const { startShell } = require('../../app/main/shell');
const { blockLog } = require('../../app/main/session');
const { captureWindow, captureEachTheme, grabWindow } = require('./screens-capture');

const { app, BrowserWindow } = electron;
const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').slice(name.length + 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mark = (step) => process.stderr.write(`screens step ${step}\n`);

// Stops the run by name when the page is not visible (ruled on build issue 44, review F2).
async function requireVisible(k, what) {
  const failure = hiddenPage(await k.js('document.visibilityState'), what);
  if (failure) throw new Error(failure);
}

// The pixels of the logo's mark in the top bar (build issue 206, ruling 1), as the page drew them: the box of the
// mark's reading, in CSS px, captured at the display's scale, as blue, green, red and alpha in base64. The test judges
// them (screens-judge.js's markPixelProblems), where CI can test the judge.
async function markPixels(wc, reading) {
  const { box } = reading;
  const rect = { x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) };
  const image = await wc.capturePage(rect);
  return { rect, ...image.getSize(), bgra: image.toBitmap().toString('base64') };
}

// The keyboard, and nothing else, on the app's page.
function keyboard(wc) {
  const js = (source) => wc.executeJavaScript(source, true);
  const keys = [];
  async function press(keyCode, modifiers = []) {
    keys.push(modifiers.length ? `${modifiers.join('+')}+${keyCode}` : keyCode);
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(25);
  }
  // Tab, or Shift+Tab when the control comes before the focus, until it has the
  // focus. Throws if it is never reached. find: the script that finds a control
  // with no id, which id then only names.
  async function tabTo(id, find = `document.getElementById(${JSON.stringify(id)})`) {
    for (let i = 0; i < 600; i += 1) {
      const where = await js(`(() => {
        const t = ${find};
        const a = document.activeElement;
        if (!t) return 'missing';
        if (a === t) return 'here';
        return a && a !== document.body && (t.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) ? 'before' : 'after';
      })()`);
      if (where === 'here') return;
      if (where === 'missing') throw new Error(`no control #${id} on the page`);
      await press('Tab', where === 'before' ? ['shift'] : []);
    }
    throw new Error(`Tab never reached #${id}`);
  }
  // The arrow keys on a list that has the focus, until its value is the one
  // whose text is given.
  async function choose(id, text) {
    await tabTo(id);
    for (let i = 0; i < 200; i += 1) {
      const at = await js(`(() => { const s = document.getElementById(${JSON.stringify(id)}); const want = [...s.options].findIndex((o) => o.textContent === ${JSON.stringify(text)}); return want < 0 ? 'missing' : want - s.selectedIndex; })()`);
      if (at === 0) return;
      if (at === 'missing') throw new Error(`#${id} has no option ${text}`);
      await press(at > 0 ? 'Down' : 'Up');
    }
    throw new Error(`the arrow keys never chose ${text} in #${id}`);
  }
  // The arrow keys in a list that Tab enters once (build issue 203), from its one stop,
  // until the focus is on the item whose name is given. The item is not opened.
  async function pick(box, text) {
    await tabTo(`the one stop of #${box}`, `document.querySelector('#${box} button.pick[tabindex="0"]')`);
    for (let i = 0; i < 400; i += 1) {
      const at = await js(`(() => { const items = [...document.querySelectorAll('#${box} button.pick')]; const want = items.findIndex((b) => b.firstElementChild.textContent === ${JSON.stringify(text)}); return want < 0 ? 'missing' : want - items.indexOf(document.activeElement); })()`);
      if (at === 0) return;
      if (at === 'missing') throw new Error(`#${box} has no item ${text}`);
      await press(at > 0 ? 'Down' : 'Up');
    }
    throw new Error(`the arrow keys never reached ${text} in #${box}`);
  }
  async function enter(id) {
    await tabTo(id);
    await press('Enter');
  }
  // A screen opened from the rail as a person opens it (build issue 201, ruling 7): Tab or
  // Shift+Tab to the rail's one stop, the arrow keys to the screen's item, and
  // Enter.
  async function open(screen) {
    await tabTo('the rail', "document.querySelector('#rail button[tabindex=\"0\"]')");
    for (let i = 0; i < 20; i += 1) {
      const at = await js(`(() => { const items = [...document.querySelectorAll('#rail button')]; const want = items.findIndex((b) => b.id === ${JSON.stringify(`show-${screen}`)}); return want < 0 ? 'missing' : want - items.indexOf(document.activeElement); })()`);
      if (at === 'missing') throw new Error(`the rail has no item #show-${screen}`);
      if (at === 0) {
        await press('Enter');
        return;
      }
      await press(at > 0 ? 'Down' : 'Up');
    }
    throw new Error(`the arrow keys never reached #show-${screen} in the rail`);
  }
  // Waits for a test on the page, then gives what `then` reads.
  const until = (test, then, ms = 60000) =>
    js(`new Promise((done) => {
      const t = setInterval(() => { if (${test}) { clearInterval(t); done(${then}); } }, 100);
      setTimeout(() => { clearInterval(t); done({ timedOut: true, last: ${then} }); }, ${ms});
    })`);
  return { js, keys, press, tabTo, choose, pick, enter, open, until };
}

// What a result box shows: its facts and each table as text.
const SHOWN = (id) => `(() => {
  const box = document.getElementById(${JSON.stringify(id)});
  const cells = (tr) => [...tr.children].map((c) => c.textContent);
  return {
    facts: [...box.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]),
    tables: [...box.querySelectorAll('table')].map((t) => ({ caption: t.previousElementSibling.textContent, columns: cells(t.tHead.rows[0]), rows: [...t.tBodies[0].rows].map(cells) })),
    notes: [...box.querySelectorAll('p.result-note')].map((p) => p.textContent),
    status: document.getElementById('status').textContent,
  };
})()`;

// Every control Tab can reach on the page, in document order, which is the order
// a person reads them in. A summary is one: Tab stops on it, and Enter opens
// its details (the Deadlines screen's "Words and source", build issue 204).
const TABBABLE = "[...document.querySelectorAll('a[href], button, input, select, textarea, iframe, summary, [tabindex]')].filter((e) => e.tabIndex >= 0 && !e.disabled && e.getClientRects().length)";

// Where the focus is: its place in TABBABLE (-1 on an element Tab does not reach,
// such as a screen's heading or an item of the rail that is not the open
// screen's), whether it is in the rail, whether it shows (it holds the focus and
// has an outline of 2px or more: a date or time input matches only
// :focus-within, since a field inside it holds the focus), whether it lies in
// view, and whether a control outside the header lies below the header's
// bottom, so the top bar never covers it. In view is in the window and, for a
// control of the open screen, in the part of the work area that shows (build issue 201:
// the work area scrolls between the top bar and the status line, so the
// window's own edges no longer say what is seen). A
// control in a screen's list or detail is in view in the part of that pane that
// shows too, since each pane scrolls on its own inside a screen that fills the
// work area (build issue 220, ruling 3).
const FOCUS = `(() => {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  const s = getComputedStyle(a);
  const r = a.getBoundingClientRect();
  const header = document.querySelector('header').getBoundingClientRect();
  const work = a.closest('#scroll') ? document.getElementById('scroll').getBoundingClientRect() : { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
  const paneOf = a.closest('.panes > .list, .panes > .detail');
  const paneBox = paneOf ? paneOf.getBoundingClientRect() : { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
  const view = { top: Math.max(work.top, paneBox.top, 0), bottom: Math.min(work.bottom, paneBox.bottom, innerHeight), left: Math.max(work.left, paneBox.left, 0), right: Math.min(work.right, paneBox.right, innerWidth) };
  return {
    at: ${TABBABLE}.indexOf(a),
    id: a.id || a.getAttribute('aria-label') || a.textContent.trim().slice(0, 40),
    type: a.tagName === 'INPUT' ? a.type : a.tagName.toLowerCase(),
    inRail: Boolean(a.closest('#rail')),
    shown: a.matches(':focus-within') && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2,
    inView: r.top >= view.top - 1 && r.top < view.bottom && r.left >= view.left - 1 && r.left < view.right,
    isPane: a === paneOf,
    ringOffset: parseFloat(s.outlineOffset),
    belowHeader: Boolean(a.closest('header')) || r.top >= header.bottom - 1,
    why: { pageFocused: document.hasFocus(), page: document.visibilityState, focusVisible: a.matches(':focus-visible'), outline: s.outlineStyle + ' ' + s.outlineWidth, box: [r.top, r.left], view, header: header.bottom, pageScrolled: scrollY },
  };
})()`;

// From where the focus is, Shift+Tab back to the page's first control, then Tab
// to its last: where the focus was at each stop, and how many controls Tab
// reaches. Tab stops on each of a date input's three fields and a time input's
// two, and Shift+Tab stops once more on a date input (docs/notes/libraries.md,
// Electron 10), so a tour may take up to four stops a control.
async function tour(k) {
  await requireVisible(k, 'the tour');
  const count = await k.js(`${TABBABLE}.length`);
  const back = [];
  for (let i = 0; i < 3 * count + 5; i += 1) {
    const f = await k.js(FOCUS);
    back.push(f);
    if (!f || f.at === 0) break;
    await k.press('Tab', ['shift']);
  }
  const forward = [];
  for (let i = 0; i < 3 * count + 5; i += 1) {
    await k.press('Tab');
    const f = await k.js(FOCUS);
    forward.push(f);
    if (!f || f.at === count - 1 || f.at < 0) break;
  }
  return { count, back, forward };
}

// The first call of a name made since calls held `before`, once it is made.
async function callOf(calls, before, name) {
  for (let i = 0; i < 600; i += 1) {
    const c = calls.slice(before).find((x) => x.name === name);
    if (c) return c.result;
    await sleep(100);
  }
  return null;
}

// The page count the PDF window's built-in viewer shows, read from its toolbar,
// then the window closed.
async function pdfPageCount() {
  let win;
  for (let i = 0; i < 50 && !win; i += 1) {
    win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('app://pdf/'));
    if (!win) await sleep(200);
  }
  if (!win) return { error: 'no PDF window' };
  const wc = win.webContents;
  const toolbar = "document.querySelector('pdf-viewer').shadowRoot.querySelector('viewer-toolbar').shadowRoot";
  let pageCount = null;
  for (let i = 0; i < 150 && !pageCount; i += 1) {
    const f = wc.mainFrame.framesInSubtree.find((x) => x.origin === 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai');
    if (f) {
      const read = await f.executeJavaScript(`(() => { try { return ${toolbar}.querySelector('viewer-page-selector').shadowRoot.querySelector('#pagelength').textContent; } catch (e) { return ''; } })()`).catch(() => '');
      const n = parseInt(String(read).split('/').join('').trim(), 10);
      if (n > 0) pageCount = n;
    }
    if (!pageCount) await sleep(200);
  }
  const url = wc.getURL();
  // Closed as the person closes it, with Alt+F4. The app window takes the focus
  // back (shell.js).
  win.close();
  await sleep(300);
  return { url, pageCount };
}

// The bundle screen's Order list (ruled on build issue 30, R2 and R5), after the five
// moments, so they run as before (R4): state-disputed filled, document 3 moved
// down, a move past the heading after it and a move up of the first row tried,
// and the bundle built. Then the first document's date changed with the arrow
// keys, which asks the engine for the order again.
const ORDER_SHOWN = `[...document.querySelectorAll('#bundle-order li')].map((li) => {
  const [up, down] = li.querySelectorAll('button');
  const heading = li.parentElement.previousElementSibling;
  return { heading: heading && heading.tagName === 'H4' ? heading.textContent : null, no: li.parentElement.start + [...li.parentElement.children].indexOf(li), text: li.firstChild.textContent, up: [up.id, up.getAttribute('aria-disabled'), up.title], down: [down.id, down.getAttribute('aria-disabled'), down.title] };
})`;
const STATUS = "document.getElementById('status').textContent";
async function reorderMoment(k, calls) {
  const out = {};
  await k.open('bundle');
  mark('reorder');
  await k.pick('bundle-picks', 'state-disputed');
  let before = calls.length;
  await k.enter('bundle-fill');
  out.proposal = await callOf(calls, before, 'proposeOrder');
  out.proposed = await k.until(`${ORDER_SHOWN}.length === 8`, ORDER_SHOWN);
  const after = async (status) => ({ ...(await k.until(`${STATUS} === ${JSON.stringify(status)}`, `({ status: ${STATUS}, focus: document.activeElement.id })`, 10000)), focusShown: await k.js(FOCUS), order: await k.js(ORDER_SHOWN) });
  await k.enter('order-down-3');
  out.moved = await after('Document 3 is now 4 of 8.');
  await k.press('Enter');
  out.pastHeading = await after("Document 3 is the last of Claimant's Documents, so it cannot move down.");
  await k.enter('order-up-1');
  out.refused = await after('Document 1 is first, so it cannot move up.');
  before = calls.length;
  // The fill took what was built before off the screen (build issue 203), so the result
  // that shows next is this build's.
  await k.enter('bundle-build');
  await k.until(`${working.STATE('bundle')}.join() === 'built' && !document.getElementById('bundle-show').disabled`, STATUS, 120000);
  const r = calls.slice(before).find((c) => c.name === 'buildBundle');
  out.built = { shown: await k.js(SHOWN('bundle-built')), result: r ? r.result : null };
  mark('reorder date');
  before = calls.length;
  // Tab, not Shift+Tab, into the date, which follows the description in a row:
  // Shift+Tab stops first where an arrow key does nothing, and Tab stops on the
  // date's first field (docs/notes/libraries.md, Electron 10).
  await k.tabTo('the first description', "document.querySelector('#bundle-documents [data-key=\"description\"]')");
  await k.press('Tab');
  await k.press('Up');
  const proposal = await callOf(calls, before, 'proposeOrder');
  const values = (key) => k.js(`[...document.querySelectorAll('#bundle-documents [data-key="${key}"]')].map((i) => i.value)`);
  out.again = { ...(await after('The order was proposed again.')), proposal, dates: await values('date'), parties: await values('party') };
  return out;
}

// The Check report's list of lines by keyboard (build issue 202, case 11), on the report
// on show: Tab or Shift+Tab reaches the list at its selected line, the Down
// arrow goes through every line and one past the last, the Up arrow comes back
// two, Tab leaves the list in one press to the detail, and Shift+Tab comes
// back. At each stop: the focus, the selected line, the line Tab reaches and
// the detail.
const LIST_STOP = "document.querySelector('#check-lines button[tabindex=\"0\"]')";
async function listWalk(k) {
  const stop = async () => {
    const { current, stops, detail } = await k.js(page.CHECK);
    return { focus: await k.js(FOCUS), current, stops, detail };
  };
  await k.tabTo('the list of lines', LIST_STOP);
  const out = { entered: await stop(), down: [], up: [] };
  const count = await k.js("document.querySelectorAll('#check-lines button').length");
  for (let i = 0; i < count; i += 1) {
    await k.press('Down');
    out.down.push(await stop());
  }
  for (let i = 0; i < 2; i += 1) {
    await k.press('Up');
    out.up.push(await stop());
  }
  await k.press('Tab');
  out.left = await k.js(FOCUS);
  await k.press('Tab', ['shift']);
  out.back = await stop();
  return out;
}

// Moment 2, on the Check report screen of build issue 202. First its states with no
// report: no check run yet, then a run with no file in the form, which cannot
// run and makes no call. Then a check of the files of --names, named in
// Chinese, Malay and Tamil, each read in the detail with the fonts that drew
// it. Then the moment itself: the check run on the saved broken-state
// submission, held while the page is read with the check running and Enter
// pressed again, its list walked by keyboard, then the check of the files
// built in moment 1, each report shown in the PDF window. Each state is read
// with its texts and its colours.
// wc: the page's web contents. chosen: what the file dialog gives. gate: the
// hold the run may put on runCheck, and each call's name as it was asked.
const CHECK_FILES = "[...document.getElementById('check-files').rows].map((r) => r.dataset.file)";
const CHECK_DONE = "!document.getElementById('check-report').hidden && !document.getElementById('check-show').disabled && document.getElementById('status').textContent.startsWith('Wrote ')";
const DETAIL_FILE = '#check-detail-facts dd[data-fact="file"]';
async function checkMoment(k, calls, { wc, chosen, gate }) {
  const out = {};
  await k.open('check');
  out.focusAfterOpen = await k.js('document.activeElement.id');
  out.titleFocus = await k.js(FOCUS);
  const read = async () => ({ shown: await k.js(page.CHECK), texts: await k.js(page.TEXTS), colours: await k.js(page.COLOURS), heads: await k.js(page.STATE_HEADS) });
  const asked = () => gate.asked.filter((name) => name === 'runCheck').length;
  mark('check empty');
  out.empty = await read();
  mark('check no file');
  const none = asked();
  await k.enter('check-run');
  await k.until("!document.getElementById('check-failed').hidden", 'true', 10000);
  out.noFile = { ...(await read()), asked: asked() - none };
  // A run: the form filled, which changes its files, then Enter on "Run the
  // check", what `during` does while the check runs, and the report once the
  // status line says it was written.
  const run = async (fill, during) => {
    const was = await k.js(CHECK_FILES);
    await fill();
    const rows = await k.until(`${CHECK_FILES}.length && JSON.stringify(${CHECK_FILES}) !== ${JSON.stringify(JSON.stringify(was))}`, CHECK_FILES, 30000);
    // What the screen says of the report still on show, now that the form has changed.
    const changed = (await k.js(page.CHECK)).stale;
    const before = calls.length;
    const runs = asked();
    await k.enter('check-run');
    if (during) await during(runs);
    await k.until(CHECK_DONE, STATUS, 120000);
    const r = calls.slice(before).find((c) => c.name === 'runCheck');
    return { files: rows, changed, ...(await read()), result: r ? r.result : null };
  };
  const show = async () => {
    await k.enter('check-show');
    return pdfPageCount();
  };
  mark('check names');
  const files = fs.readdirSync(arg('names')).sort().map((name) => path.join(arg('names'), name));
  chosen.files = files;
  out.names = await run(() => k.enter('check-add'));
  chosen.files = [];
  // Each name in the detail: from the first line, the Down arrow until the
  // detail's file is the one named.
  out.names.details = [];
  await k.tabTo('the list of lines', LIST_STOP);
  for (const file of files) {
    const name = path.basename(file);
    const shown = `document.querySelector(${JSON.stringify(DETAIL_FILE)}).textContent`;
    for (let i = 0; i < 80 && (await k.js(shown)) !== name; i += 1) await k.press('Down');
    out.names.details.push({ name, shown: await k.js(shown), line: await k.js("[...document.activeElement.children].map((c) => c.textContent)"), fonts: await platformFonts(wc, [DETAIL_FILE]) });
  }
  mark('check broken-state');
  gate.hold = new Promise((resolve) => {
    gate.release = resolve;
  });
  out.broken = await run(
    async () => {
      await k.choose('check-saved', 'broken-state');
      await k.enter('check-fill');
    },
    async (runs) => {
      await k.until("!document.getElementById('check-working').hidden", 'true', 10000);
      out.working = await read();
      // Enter again, with the focus still on "Run the check".
      await k.press('Enter');
      out.working.again = await k.until(`${STATUS} !== 'Running the check.'`, STATUS, 10000);
      out.working.after = (await k.js(page.CHECK)).states;
      // How many checks the page asked for since before the first Enter.
      out.working.asked = asked() - runs;
      gate.hold = null;
      gate.release();
    },
  );
  mark('check list');
  out.list = await listWalk(k);
  out.broken.pdf = await show();
  mark('check built');
  out.built = await run(() => k.enter('check-built'));
  out.built.pdf = await show();
  return out;
}

// The Deadlines screen with no matter open (build issue 204), before a matter is chosen:
// opened from the rail and read (its colours too), with each call asked for while it opened.
// Then the Matter screen is opened again, and its read of the facts is
// answered before the next step counts its own.
async function deadlinesNone(k, calls, gate) {
  const asked = gate.asked.length;
  await k.open('deadlines');
  const out = { focusAfterOpen: await k.js('document.activeElement.id'), shell: await k.js(page.SHELL), shown: await k.js(page.DEADLINES), acting: await k.js(page.ACTING), texts: await k.js(page.TEXTS), colours: await k.js(page.COLOURS), heads: await k.js(page.STATE_HEADS) };
  out.asked = gate.asked.slice(asked);
  const before = calls.length;
  await k.open('matter');
  out.facts = await callOf(calls, before, 'panelFacts');
  return out;
}

// The list of proposals by keyboard (build issue 204, case 12 and ruling 9), with two
// proposals and the second on show: Tab or Shift+Tab reaches the list at the
// proposal on show, the Up arrow goes to the first and one past it, Enter shows
// the proposal that holds the focus, the Down arrow goes to the last and one
// past it, Tab leaves the list in one press, and Shift+Tab comes back. At each
// stop: the focus, the proposal marked as on show, the one Tab reaches and the
// caption of the detail.
const PROPOSAL_STOP = "document.querySelector('#deadlines-list button[tabindex=\"0\"]')";
async function proposalWalk(k) {
  const stop = async () => {
    const focus = await k.js(FOCUS);
    const { items, detail } = await k.js(page.DEADLINES);
    return { focus, current: items.filter((i) => i.current).map((i) => i.at), stops: items.filter((i) => i.stop).map((i) => i.at), caption: detail && detail.caption };
  };
  await k.tabTo('the list of proposals', PROPOSAL_STOP);
  const out = { entered: await stop(), up: [], down: [] };
  for (let i = 0; i < 2; i += 1) {
    await k.press('Up');
    out.up.push(await stop());
  }
  await k.press('Enter');
  out.chosen = await stop();
  for (let i = 0; i < 2; i += 1) {
    await k.press('Down');
    out.down.push(await stop());
  }
  await k.press('Tab');
  out.left = await k.js(FOCUS);
  await k.press('Tab', ['shift']);
  out.back = await stop();
  return out;
}

// Moment 4, on the Deadlines screen of build issue 204. First its states with no
// proposal: the demo matter's empty state, then Enter on "Propose the dates"
// with the form as the page starts it, which the screen refuses with no call,
// since it holds no date. Then the moment itself: as the staff user, service at
// 17:30 proposed, held in the main process while the page is read with the
// proposal being made and Enter pressed again, and the first date's Action
// read, which offers no confirmation (ruled on build issue 32, moment 4). Then the lawyer
// chosen in the top bar's list and the date confirmed, then the service whose
// notice ends on Christmas Day, then the list walked by keyboard. Each state is
// read with the notice, who the top bar says acts, its texts and its colours.
// gate: the hold the run may put on recordProposal, and each call's name as it
// was asked.
async function deadlineMoment(k, calls, gate) {
  const out = {};
  const start = calls.length;
  const read = async () => ({ shown: await k.js(page.DEADLINES), acting: await k.js(page.ACTING), texts: await k.js(page.TEXTS), colours: await k.js(page.COLOURS), heads: await k.js(page.STATE_HEADS) });
  const last = (name) => {
    const c = [...calls].reverse().find((x) => x.name === name);
    return c ? c.result : null;
  };
  const asked = () => gate.asked.filter((name) => name === 'recordProposal').length;
  const IDLE = "document.getElementById('deadlines').getAttribute('aria-busy') === 'false'";
  const proposed = (caption) => `document.getElementById('deadlines-caption') && document.getElementById('deadlines-caption').textContent === ${JSON.stringify(caption)} && ${STATUS}.startsWith('Proposed') && ${IDLE}`;
  const actAs = async (text) => {
    await k.choose('acting-user', text);
    await k.enter('switch-user');
    await k.until(`document.getElementById('acting').textContent === ${JSON.stringify(`Acting as ${text}.`)}`, "document.getElementById('acting').textContent");
  };
  // The users of the matter, as the page was given them when it was opened.
  out.users = last('openUsers');
  await k.open('deadlines');
  out.focusAfterOpen = await k.js('document.activeElement.id');
  out.titleFocus = await k.js(FOCUS);
  mark('deadlines empty');
  out.emptyShown = await k.until(`!document.getElementById('deadlines-empty').hidden && ${IDLE}`, 'true', 30000);
  out.empty = { ...(await read()), result: last('readDeadlines') };
  mark('deadlines refused');
  // The form as the page starts it holds no date of service.
  const none = asked();
  await k.enter('deadlines-propose');
  out.failedShown = await k.until(`!document.getElementById('deadlines-failed').hidden && ${IDLE}`, 'true', 30000);
  out.failed = { focus: await k.js(FOCUS), ...(await read()), asked: asked() - none };
  mark('deadlines T4.2');
  await k.choose('deadlines-saved', 'T4.2 statement of claim served in Singapore at 17:30');
  await k.enter('deadlines-fill');
  gate.hold = new Promise((resolve) => {
    gate.release = resolve;
  });
  const asks = asked();
  await k.enter('deadlines-propose');
  out.workingShown = await k.until("!document.getElementById('deadlines-working').hidden", 'true', 10000);
  out.working = await read();
  // Enter again, with the focus still on "Propose the dates".
  await k.press('Enter');
  await sleep(300);
  // How many proposals the page asked for since before the first Enter.
  out.working.asked = asked() - asks;
  gate.hold = null;
  gate.release();
  out.lateShown = await k.until(proposed('Proposal 1: Statement of claim served, in Singapore, originating claim served in Singapore'), 'true', 30000);
  // The proposals asked for by now, which does not rest on the wait above.
  out.late = { ...(await read()), result: last('readDeadlines'), asked: asked() - asks };
  mark('deadlines lawyer');
  const before = calls.length;
  await actAs('Synthetic Lawyer One (lawyer)');
  await k.until("document.getElementById('confirm-1-TIME-NOI-SG')", STATUS);
  // The switch draws the screen from what it holds: the calls it made are read.
  out.lawyer = { ...(await read()), calls: calls.slice(before).map((c) => c.name) };
  mark('deadlines confirm');
  await k.js("document.getElementById('status').textContent = ''; 'cleared'");
  await k.enter('confirm-1-TIME-NOI-SG');
  out.lawyerConfirm = await k.until(STATUS, STATUS);
  out.confirmed = { focus: await k.js(FOCUS), ...(await read()), result: last('readDeadlines') };
  mark('deadlines T4.5');
  await k.choose('deadlines-saved', 'T4.5 statement of claim served in Singapore on Fri 11 Dec 2026');
  await k.enter('deadlines-fill');
  await k.enter('deadlines-propose');
  out.christmasShown = await k.until(proposed('Proposal 2: Statement of claim served, in Singapore, originating claim served in Singapore'), 'true', 30000);
  out.christmas = { ...(await read()), result: last('readDeadlines') };
  mark('deadlines list');
  out.list = await proposalWalk(k);
  // Each call the page made in the moment, by name.
  out.calls = [...new Set(calls.slice(start).map((c) => c.name))].sort();
  return out;
}

// The layout of build issue 32's step 4: at each size of screens-sizes.js that the
// display holds, each screen of the five moments opened by keyboard, and read
// with the work area at its top and scrolled to its bottom: the window's inner
// size, the page's width, the work area's width and the width of what it
// holds, how far the work area scrolled (build issue 201: the work area scrolls, and the
// top bar and the rail do not), how far the page itself scrolled, and the boxes
// of the demo-mode notice, which is the Deadlines screen's own and has no
// height on another screen (build issue 204, ruling 2), the acting user, the rail and the
// status line. Then the screen that fills the work area (build issue 220, ruling 3): the
// work area's box, the box of the screens' frame and of the disclaimer under
// it, and each pane of the open screen, at whatever depth its list and detail
// lie (the Check report's are under its result, review-220 F3), with its
// overflow and whether it holds more than it shows.
const LAYOUT = `(() => {
  const rect = (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; };
  const box = (id) => rect(document.getElementById(id));
  const work = document.getElementById('scroll');
  const open = document.querySelector('main > section:not([hidden])');
  const panes = [...open.querySelectorAll('.panes > :is(.list, .detail)')]
    .filter((e) => e.getClientRects().length)
    .map((e) => ({ id: e.id || e.className, overflow: getComputedStyle(e).overflowY, holdsMore: e.scrollHeight > e.clientHeight + 1, ...rect(e) }));
  return { innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth, workWidth: work.clientWidth, workHolds: work.scrollWidth, work: rect(work), scrollY: work.scrollTop, pageY: scrollY, notice: box('demo'), acting: box('acting'), rail: box('rail'), status: box('status'), main: rect(document.querySelector('main')), disclaimer: box('disclaimer'), panes };
})()`;
// The page a maximised window has on this display, at this scale (ruled on build issue 44,
// review F1): the window is maximised, its content size read, and it is restored.
// A normal window's frame holds Windows' invisible resize borders, so a size is
// judged against this page and not against the work area less a frame.
async function maximisedPage(win) {
  const settled = async (maximised, what) => {
    for (const end = Date.now() + 5000; win.isMaximized() !== maximised; await sleep(50)) {
      if (Date.now() > end) throw new Error(`the window did not ${what} within 5 s, so the run cannot measure the page of a maximised window`);
    }
    await sleep(300);
  };
  win.maximize();
  await settled(true, 'maximise');
  const page = win.getContentSize();
  win.unmaximize();
  await settled(false, 'restore');
  return page;
}

// The primary display's work area and scale are read first, with the page of a
// maximised window, and a size larger than that page on either side is named and
// not run (ruled on build issue 44, R2 and review F1). The window goes to the screen's
// corner first: one whose edge would pass the screen's keeps its native size,
// but its page stays at the size before (F1 of review-32). Each size waits until
// the page has it, and gives the size the page took and whether the page was
// visible, so a size that did not take reads as such and not as a fault of the
// layout.
async function layout(k, win) {
  const { workAreaSize, scaleFactor } = electron.screen.getPrimaryDisplay();
  const display = { workAreaSize, scaleFactor };
  const maximised = await maximisedPage(win);
  const sizes = { display, maximised, ...sizesToRun(display, maximised) };
  for (const line of sizes.notRun) mark(`layout ${line}`);
  const readings = [];
  for (const [width, height] of sizes.run) {
    win.setPosition(0, 0);
    win.setContentSize(width, height);
    await requireVisible(k, `the layout at ${width} by ${height}`);
    // Taken within 1 px on a side the scale's device pixels cannot give
    // exactly (Q1), as screens-sizes.js's takes judges it.
    let took;
    for (const end = Date.now() + 5000; ; await sleep(100)) {
      took = await k.js('[innerWidth, innerHeight]');
      if (takes([width, height], scaleFactor, took) || Date.now() > end) break;
    }
    const visibility = await k.js('document.visibilityState');
    await sleep(300);
    for (const screen of ['bundle', 'check', 'exhibits', 'deadlines', 'panel']) {
      mark(`layout ${width} ${screen}`);
      await k.open(screen);
      await sleep(300);
      await k.js("document.getElementById('scroll').scrollTop = 0");
      await sleep(100);
      const top = await k.js(LAYOUT);
      await k.js("document.getElementById('scroll').scrollTop = document.getElementById('scroll').scrollHeight");
      await sleep(100);
      const bottom = await k.js(LAYOUT);
      readings.push({ width, height, took, visibility, screen, top, bottom });
    }
  }
  return { sizes, readings };
}

// The rail by keyboard (build issue 201, ruling 7), with no matter open, from the page's
// start: Tab enters the rail, the arrow keys go down through every item and one
// past the last, and up again and one past the first, Tab leaves it in one
// press and Shift+Tab comes back, and Enter on an item opens its screen. The
// focus is read at each stop.
async function railTour(k) {
  const out = { before: await k.js(page.SHELL) };
  const stop = async () => k.js(FOCUS);
  await k.press('Tab');
  out.entered = await stop();
  out.down = [];
  for (let i = 0; i < 7; i += 1) {
    await k.press('Down');
    out.down.push(await stop());
  }
  out.up = [];
  for (let i = 0; i < 7; i += 1) {
    await k.press('Up');
    out.up.push(await stop());
  }
  await k.press('Tab');
  out.left = await stop();
  await k.press('Tab', ['shift']);
  out.back = await stop();
  // Down to Bundle and Enter: its screen opens, with the focus on its heading.
  await k.press('Down');
  await k.press('Enter');
  out.opened = { focus: await stop(), shell: await k.js(page.SHELL) };
  // Shift+Tab from the heading is the rail again, now at Bundle's item.
  await k.press('Tab', ['shift']);
  out.returned = await stop();
  // Up to Matter and Enter: the Matter screen again.
  await k.press('Up');
  await k.press('Enter');
  out.home = { focus: await stop(), shell: await k.js(page.SHELL) };
  return out;
}

// The fonts Chromium drew each element's text with, by selector, as its
// debugger protocol says them (CSS.getPlatformFontsForNode): each font's family,
// whether the page loaded it, and how many glyphs it drew. A failure of the
// protocol is given as the reading, so its case fails and the run goes on.
async function platformFonts(wc, selectors) {
  try {
    wc.debugger.attach('1.3');
  } catch (error) {
    return { error: `the debugger did not attach: ${error.message}` };
  }
  try {
    await wc.debugger.sendCommand('DOM.enable');
    await wc.debugger.sendCommand('CSS.enable');
    const { root } = await wc.debugger.sendCommand('DOM.getDocument', { depth: 0 });
    const out = [];
    for (const selector of selectors) {
      const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector });
      if (!nodeId) {
        out.push({ selector, error: 'no element' });
        continue;
      }
      const { fonts } = await wc.debugger.sendCommand('CSS.getPlatformFontsForNode', { nodeId });
      out.push({ selector, fonts: fonts.map(({ familyName, isCustomFont, glyphCount }) => ({ familyName, isCustomFont, glyphCount })) });
    }
    return out;
  } catch (error) {
    return { error: `the debugger protocol failed: ${error.message}` };
  } finally {
    wc.debugger.detach();
  }
}

// Document names in Chinese, Malay and Tamil (build issue 201, ruling 5): the files of
// --names, synthetic and named in each, are added to the bundle form with "Add
// files" as the dialog would give them, and the fonts each row's file name was
// drawn with are read, with the screen's heading beside them. Then the same
// files are put in the matter's output folder, and the data panel lists them
// (build issue 203, edge case 8).
async function namesMoment(k, wc, chosen, h) {
  const files = fs.readdirSync(arg('names')).sort().map((name) => path.join(arg('names'), name));
  const rows = "document.getElementById('bundle-documents').rows.length";
  await k.open('bundle');
  const before = await k.js(rows);
  chosen.files = files;
  await k.enter('bundle-add');
  const after = await k.until(`${rows} === ${before + files.length}`, rows, 30000);
  chosen.files = [];
  const shown = await k.js(`[...document.getElementById('bundle-documents').rows].slice(${before}).map((tr) => tr.cells[1].textContent)`);
  const fonts = await platformFonts(wc, [...files.map((_, i) => `#bundle-documents tr:nth-child(${before + i + 1}) td:nth-child(2)`), '#bundle-title']);
  const names = files.map((f) => path.basename(f));
  return { files: names, before, after, shown, fonts, panel: await working.panelNames(k, h, names) };
}

// Each moment's steps, then every text of the page as its steps left it, for
// the contrast of ruling 7 on that screen, and its status markers (build issue 220),
// then the tour of its screen from where its steps left the focus.
async function moment(k, calls, run) {
  const out = await run(k, calls);
  out.texts = await k.js(page.TEXTS);
  out.markers = await k.js(page.MARKERS);
  out.tour = await tour(k);
  return out;
}

// The Matter screen opened from the rail after the moments' builds: it reads
// the facts again, so its count of outputs is the folder's now.
// was: what its "Outputs written" row said when the matter was opened.
async function matterAgain(k, calls, was) {
  const before = calls.length;
  await k.open('matter');
  const facts = await callOf(calls, before, 'panelFacts');
  const changed = await k.until(`document.getElementById('matter-where').lastElementChild.textContent !== ${JSON.stringify(was)}`, 'true', 30000);
  return { was, facts, changed, shell: await k.js(page.SHELL), matter: await k.js(page.MATTER) };
}

async function steps({ win, api }) {
  const wc = win.webContents;
  // Every call the page makes, with its argument and what its engine gave. gate
  // holds each call's name as it was asked, and a hold a step may put on runCheck
  // or on recordProposal, so the page can be read while a check is running (build
  // issue 202, case 6) or a proposal is being made (build issue 204, case 1). A step
  // holds one call at a time and releases it before the next step. A step may also
  // give the next call of a name its answer in place of the engine (build issue 203):
  // a refusal, for a failed state, which the engine is not asked for, so it writes no
  // error code to the diagnostic log.
  const calls = [];
  const given = new Map();
  const gate = { asked: [], hold: null, release: null };
  const call = api.call;
  api.call = async (name, a) => {
    gate.asked.push(name);
    if ((name === 'runCheck' || name === 'recordProposal') && gate.hold) await gate.hold;
    const queued = given.get(name) || [];
    const result = queued.length ? queued.shift() : await call(name, a);
    calls.push({ name, arg: a, result });
    return result;
  };
  // The folder dialog gives the empty matter of --empty first and the demo
  // matter of --matter after it, and the file dialog gives what a step sets.
  const folders = [arg('empty'), arg('matter')];
  const chosen = { files: [] };
  api.state.dialog = { chooseFolder: async () => folders.shift() || arg('matter'), chooseFiles: async () => chosen.files };
  // The moments run at the smallest size, so each tour reads the focus there.
  win.setContentSize(...SIZES[0]);
  await sleep(300);
  win.focus();
  wc.focus();
  const k = keyboard(wc);
  // What a step of screens-working.js needs of the run, beside the keyboard.
  const h = {
    mark,
    calls,
    callOf,
    SHOWN,
    FOCUS,
    give: (name, answer) => given.set(name, [...(given.get(name) || []), answer]),
    pdf: pdfPageCount,
    fonts: (selectors) => platformFonts(wc, selectors),
    tour: () => tour(k),
    // The files of --names, copied to the matter's output folder, as outputs
    // the app wrote would lie there.
    addOutputs: () => {
      for (const name of fs.readdirSync(arg('names'))) fs.copyFileSync(path.join(arg('names'), name), path.join(arg('matter'), 'court-bundler-output', name));
    },
  };
  const out = {};
  // The first screen (build issue 201), read before any key: the shell and the Matter
  // screen with no matter open, each text and colour on show, and the fonts,
  // with what the main process gives for this PC and the profile beside them.
  mark('first');
  out.first = {
    settled: await k.until(page.SETTLED, 'true', 30000),
    shell: await k.js(page.SHELL),
    matter: await k.js(page.MATTER),
    acting: await k.js(page.ACTING),
    texts: await k.js(page.TEXTS),
    colours: await k.js(page.COLOURS),
    heads: await k.js(page.STATE_HEADS),
    fonts: await k.js(page.FONTS),
    tokens: await k.js(page.TOKENS),
    facts: await api.call('panelFacts'),
    profile: await api.call('profile'),
    mark: await k.js(page.MARK),
    keys: k.keys.length,
  };
  // The mark's pixels and the window with its title bar (build issue 206), before any key. The window is captured on
  // a dark title bar and on a light one (build issue 234, ruling 5).
  mark('logo');
  out.markPixels = await markPixels(wc, out.first.mark);
  out.windowCaptures = await captureEachTheme({ nativeTheme: electron.nativeTheme, file: arg('capture'), wait: sleep, capture: (file) => captureWindow({ desktopCapturer: electron.desktopCapturer, win, grab: (source) => grabWindow(electron, source), file }) });
  mark('rail');
  let before = calls.length;
  out.rail = await railTour(k);
  // The tour ends on the Matter screen, opened from the rail, which reads the
  // facts again. That call is answered before the next step counts its own.
  out.rail.facts = await callOf(calls, before, 'panelFacts');
  // The Bundle, Exhibit set and Data panel screens with no matter open (build issue 203).
  out.noMatter = await working.noMatter(k, h);
  mark('deadlines no matter');
  out.deadlinesNone = await deadlinesNone(k, calls, gate);
  // A matter with no saved inputs, then the demo matter, each chosen with Enter
  // on "Choose matter folder" and read once the Matter screen has its facts and
  // the status line says the matter is open, named by its folder (build issue 219).
  // status is the line as read then, which the test compares with the screen's own name.
  const matterShown = async (folder, before) => ({
    settled: await k.until(`document.getElementById('matter-folder').textContent === ${JSON.stringify(folder)} && document.getElementById('matter-where').children.length === 6 && ${page.FACTS_READ} && ${STATUS} === ${JSON.stringify(`Opened the matter ${path.basename(folder)}.`)}`, 'true', 30000),
    status: await k.js(STATUS),
    shell: await k.js(page.SHELL),
    matter: await k.js(page.MATTER),
    acting: await k.js(page.ACTING),
    texts: await k.js(page.TEXTS),
    colours: await k.js(page.COLOURS),
    opened: await callOf(calls, before, 'openMatter'),
    facts: await callOf(calls, before, 'panelFacts'),
  });
  mark('empty matter');
  before = calls.length;
  await k.enter('choose-matter');
  out.emptyMatter = await matterShown(arg('empty'), before);
  mark('open');
  before = calls.length;
  await k.enter('choose-matter');
  out.opened = await k.until("document.querySelectorAll('#bundle-saved button.pick').length > 1", "[...document.querySelectorAll('#bundle-saved button.pick')].map((b) => b.firstElementChild.textContent)");
  out.matter = await matterShown(arg('matter'), before);
  out.bundle = await moment(k, calls, () => working.bundleMoment(k, h));
  out.check = await moment(k, calls, (keys, made) => checkMoment(keys, made, { wc, chosen, gate }));
  out.exhibits = await moment(k, calls, () => working.exhibitMoment(k, h));
  out.deadlines = await moment(k, calls, (keys, made) => deadlineMoment(keys, made, gate));
  out.panel = await moment(k, calls, () => working.panelMoment(k, h));
  out.reorder = await reorderMoment(k, calls);
  // Ruling 12: the line before a changed form is replaced, and the Bundle form's columns.
  out.forms = await working.formMoment(k, h);
  out.licences = await working.licences(k, h);
  mark('matter again');
  out.matterAgain = await matterAgain(k, calls, out.matter.matter.where.length === 3 ? out.matter.matter.where[2][1] : null);
  mark('names');
  out.names = await namesMoment(k, wc, chosen, h);
  ({ sizes: out.layoutSizes, readings: out.layout } = await layout(k, win));
  // The matter's lock at the run's end, as the main process reads it, and each
  // call the run asked for, by name (build issue 204, ruling 5).
  out.lock = await api.call('readDeadlines');
  out.asked = [...new Set(gate.asked)].sort();
  out.keys = [...new Set(k.keys)].sort();
  out.blockLog = blockLog.slice();
  out.mainBlocked = block.log.slice();
  return out;
}

mark('start');
startShell(electron)
  .then(steps)
  .then(
    (out) => out,
    (error) => ({ error: String(error && error.stack) }),
  )
  .then((out) => {
    fs.writeFileSync(arg('result'), JSON.stringify(out));
    // quit, not exit, so Chromium writes the net log out as it closes.
    app.quit();
  });

process.on('uncaughtException', (error) => {
  fs.writeFileSync(arg('result'), JSON.stringify({ error: String(error && error.stack) }));
  app.exit(1);
});
