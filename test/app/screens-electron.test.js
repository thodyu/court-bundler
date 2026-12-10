'use strict';

// The screens of the demo's five moments (build issues 22, 32) in the pinned Electron,
// named by CB_ELECTRON, by hand on the build machine and only when that file
// matches tools/electron-pin.json. demo-reset makes the demo matter, and one
// Electron process (test/app/screens-main.js) does each moment's steps on the
// app's own page with Tab, Shift+Tab, arrow keys and Enter only, the data panel
// the fifth, then a move in the bundle screen's Order list (build issue 30). Before the
// moments it reads the shell and the Matter screen of build issue 201: the first screen
// with no key pressed, the rail by keyboard, the Matter screen with no matter,
// with an empty one and with the demo matter, the contrast of each text as the
// page computed it, and the signal colour, which no element has. After them it
// reads the fonts that drew a document name in Chinese, in Malay and in Tamil.
// On the Bundle, Exhibit set, Data panel and Licences screens (build issue 203) it reads
// each screen's empty, working, done and failed states as the run met them
// (screens-working.js), its list by keyboard, the signal colour on a check
// line that fails and nowhere else, and the data panel's and the licences'
// facts beside what the main process gave.
// Moment 2 is on the Check report screen of build issue 202, in layout E2: each of its
// states is read (no check run, a check that cannot run, a check running, a
// report with failures and one with none), with the contrast of its texts, the
// signal colour, which only what says fail has, its list of lines by keyboard,
// and a check of files named in the three scripts.
// Moment 4 is on the Deadlines screen of build issue 204 (app/renderer/deadlines.js): the
// run reads each of its states, with the demo-mode notice, which is that
// screen's own, and who the top bar says acts, walks its list of proposals by
// keyboard, and reads the matter's lock at its end.
// Each screen shows what its engine gave, as its view makes it
// (app/renderer/views.js, check-report.js for the Check report and
// deadlines.js for the Deadlines screen), the focus on each moves in reading
// order and always shows, the acting user stays in view at the demo's window
// sizes the display holds, no call writes an error code to the diagnostic log,
// and the run makes no network request. It is watched for free memory and
// stopped after 300 s.
// CB_ELECTRON_ARGS, off by default, gives Chromium switches for the run, split
// on spaces, such as --force-device-scale-factor=1.25 for a second display state
// (ruled on build issue 44, R4) with no Windows setting changed. An argument that does not
// start with -- is refused (screens-sizes.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { watched } = require('../../tools/lib/spike/run');
const { waitingReason } = require('../../tools/lib/spike/electron');
const { hasPdftoppm } = require('../../fixtures/lib/scan');
const { demoReset } = require('../../tools/lib/demo-reset');
const { parseNetLog, checkNetLog } = require('../../tools/lib/net-log');
const views = require('../../app/renderer/views');
const working = require('../../app/renderer/working-screens');
const { REFUSAL } = require('./screens-working');
const check = require('../../app/renderer/check-report');
const deadlines = require('../../app/renderer/deadlines');
const contrast = require('./contrast');
const { contrastProblems, signalUses, deadlineColourProblems, fontProblems, markerProblems, stateHeadsOf, stateHeadProblems, markPixelProblems, listedIconProblems, titleBarGround, titleBarLine } = require('./screens-judge');
const { notCapturedLine } = require('./screens-capture');
const { rasterize } = require('../../tools/lib/svg');
const { PLAIN_NOTICE } = require('../../tools/lib/smoke');
const { readIco, readPng } = require('../../tools/lib/icon');
const { ICON, ICON_DARK } = require('../../app/main/icon');
const { sizesToRun, notTaken, electronArgs } = require('./screens-sizes');
const bundleEngine = require('../../engine/bundle');
const { BANNER } = require('../../engine/time');

const ELECTRON = process.env.CB_ELECTRON;
const ELECTRON_ARGS = electronArgs(process.env.CB_ELECTRON_ARGS);
const SKIP = process.env.CI
  ? 'needs Electron, which CI does not have. Run by hand on the build machine'
  : !ELECTRON
    ? 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>'
    : !hasPdftoppm()
      ? "needs Poppler's pdftoppm on the PATH, for state-agreed"
      : false;
const HARNESS = path.join(__dirname, 'screens-main.js');
const ROOT = path.join(__dirname, '..', '..');
// Where the run keeps its captures of the app's window with its title bar, and the window's icon beside each, with
// -icon before the .png (build issue 206, ruling 7). The run captures the window on a dark title bar and on a light one
// (build issue 234, ruling 5), so this name is taken with -dark and -light before its .png: cb-screens-window-dark.png,
// cb-screens-window-dark-icon.png, cb-screens-window-light.png and cb-screens-window-light-icon.png in the temporary
// folder. They outlast the run, so they can be fetched and looked at, and the next run writes over them.
// CB_WINDOW_CAPTURE names another file, which is taken with -dark and -light the same way.
const CAPTURE = process.env.CB_WINDOW_CAPTURE || path.join(os.tmpdir(), 'cb-screens-window.png');

// Synthetic document names, one in each of Chinese, Malay and Tamil, as file
// names sort them (build issue 201, ruling 5). Each ends in the same Latin words, which
// Geist draws: a space, "(synthetic).pdf".
const NAMES = ['Surat perjanjian (synthetic).pdf', 'ஒப்பந்தம் (synthetic).pdf', '合同副本 (synthetic).pdf'].sort();
// The characters of a name that Geist holds: the Latin letters, the space, the
// brackets and the full stop.
const latin = (name) => [...name].filter((c) => /[A-Za-z ().]/.test(c)).length;

let run;
function result() {
  if (!run) {
    run = (async () => {
      assert.equal(waitingReason(ELECTRON), null, 'CB_ELECTRON must be the pinned electron.exe');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-screens-'));
      const matter = path.join(dir, 'Demo Root', 'Demo Matter');
      await demoReset({ folder: matter });
      // A matter folder with nothing in it, and three synthetic files named in
      // Chinese, Malay and Tamil, which the run adds to the bundle form (build
      // issue 201) and checks on the Check report screen (build issue 202).
      // Each is a copy of a fixture's PDF, since the check reads it.
      const empty = path.join(dir, 'Demo Root', 'Empty Matter');
      fs.mkdirSync(empty);
      const names = path.join(dir, 'names');
      fs.mkdirSync(names);
      for (const name of NAMES) fs.copyFileSync(path.join(matter, 'broken-state', 'disputed.pdf'), path.join(names, name));
      const local = path.join(dir, 'local');
      fs.mkdirSync(local);
      const env = { ...process.env, LOCALAPPDATA: local };
      delete env.ELECTRON_RUN_AS_NODE;
      const file = path.join(dir, 'result.json');
      const netLog = path.join(dir, 'net-log.json');
      const r = await watched(ELECTRON, [...ELECTRON_ARGS, HARNESS, `--result=${file}`, `--matter=${matter}`, `--empty=${empty}`, `--names=${names}`, `--capture=${CAPTURE}`, `--log-net-log=${netLog}`], { label: 'the screens in Electron', env, timeMs: 300000 });
      assert.ok(fs.existsSync(file), `no result (exit ${r.code})\n${r.stderr.slice(-2000)}`);
      const out = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(out.error, undefined, `${out.error}\n${r.stderr.slice(-2000)}`);
      return { out, dir, matter, empty, netLog };
    })();
  }
  return run;
}

test.after(async () => {
  if (run) {
    const { dir } = await run.catch(() => ({}));
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The data panel's view as the page shows it: each fact a term and a value. A
// status the view marks a row with is not text, so it is left out here.
function shownPanel(facts) {
  const v = views.panelView(facts);
  return { ...v, electron: v.electron.map(([term, value]) => [term, value]) };
}

// The first fact of a build's result: the tally of its checks, which is no
// "None run" and holds no fail in a moment's build.
function tallied(view) {
  const tally = working.checkTally(view);
  assert.equal(tally.fails, 0, tally.text);
  assert.match(tally.text, /^\d+ \S/);
  return [['Checks', tally.text]];
}

// What the page shows equals the view of what the engine gave, table by table.
// A build's result starts with the tally of its checks (build issue 203).
function showsTheView(shown, view, tally = []) {
  assert.deepEqual(shown.facts, [...tally, ...view.facts]);
  assert.deepEqual(
    shown.tables,
    view.tables.map((t) => ({ caption: t.caption, columns: t.columns, rows: t.rows })),
  );
  assert.deepEqual(shown.notes, view.notes);
}

test("the run used only Tab, Shift+Tab, arrow keys and Enter, and the matter's saved inputs were listed once it was opened", { skip: SKIP }, async () => {
  const { out } = await result();
  for (const key of out.keys) assert.match(key, /^(shift\+)?Tab$|^(Up|Down|Enter)$/, key);
  assert.ok(out.keys.includes('Enter') && out.keys.includes('Tab'), JSON.stringify(out.keys));
  assert.deepEqual(out.opened, ['state-agreed', 'state-disputed']);
});

// The shell and the Matter screen of build issue 201, read before the moments.

test('the app opens on the Matter screen with no key pressed: it alone is on show, its item of the rail is the current one and the one Tab reaches, and the plain notice, the release marker and the tagline read word for word (build issue 201, cases 1 and 2)', { skip: SKIP }, async () => {
  const { out } = await result();
  const { shell, settled, keys } = out.first;
  assert.equal(settled, true, `the Matter screen never showed its rules and this PC: ${JSON.stringify(settled)}`);
  assert.equal(keys, 0, 'the first screen was read after a key');
  assert.deepEqual(shell.screens, ['matter']);
  assert.deepEqual(shell.rail, views.SCREENS.map((s) => `show-${s}`));
  assert.deepEqual([shell.current, shell.stops], [['show-matter'], ['show-matter']]);
  assert.equal(shell.focus, null);
  assert.deepEqual([shell.title, shell.heading], ['Court Bundler', 'Court Bundler']);
  assert.equal(shell.tagline, 'free, open-source and offline court bundles for Singapore litigation');
  assert.equal(shell.marker, `Public preview ${JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version}`);
  assert.deepEqual([shell.notice, shell.noticeShown], [PLAIN_NOTICE, true]);
});

// Build issue 206, ruling 1: the top bar shows the logo's mark before the wordmark, at its own size, in ink and the
// panel's white by their tokens, with no signal colour, hidden from a screen reader. Its pixels have no hue, and at a
// scale of 1 they are the pixels of docs/logo/mark-bar.svg.
test("the top bar shows the logo's mark 8 px before the wordmark at 17 by 20 px in ink and white with no hue (build issue 206)", { skip: SKIP }, async (t) => {
  const { out } = await result();
  const { mark, tokens } = out.first;
  assert.deepEqual([mark.shown, mark.inTop, mark.hidden], [true, true, 'true']);
  assert.deepEqual([mark.box.width, mark.box.height], [17, 20]);
  assert.equal(mark.heading.left - (mark.box.left + mark.box.width), 8, 'the space between the mark and the wordmark');
  assert.ok(Math.abs(mark.box.top + mark.box.height / 2 - (mark.heading.top + mark.heading.height / 2)) <= 1, `the mark is not level with the wordmark: ${JSON.stringify(mark)}`);
  assert.deepEqual([tokens.ink, tokens.panel], ['#0b0b0c', '#ffffff']);
  assert.equal(mark.fills.length, 7);
  for (const [kind, fill, stroke] of mark.fills) {
    assert.ok(contrast.names(fill, contrast.parse(kind === 'ink' ? tokens.ink : tokens.panel)), `a ${kind} path is filled ${fill}`);
    assert.ok(!contrast.names(fill, contrast.parse(tokens.signal)), `a ${kind} path has the signal colour`);
    assert.equal(stroke, 'none');
  }
  const p = out.markPixels;
  t.diagnostic(`the mark's pixels at a scale of ${mark.scale}: ${p.width} by ${p.height} px from ${JSON.stringify(p.rect)}`);
  const drawn = rasterize(fs.readFileSync(path.join(ROOT, 'docs', 'logo', 'mark-bar.svg'), 'utf8'), p.rect.width, p.rect.height);
  assert.deepEqual(markPixelProblems({ width: p.width, height: p.height, bgra: Buffer.from(p.bgra, 'base64') }, drawn), []);
  // At a scale of 1 the capture is the drawing's size, so the judge holds each pixel to it.
  if (mark.scale === 1) assert.deepEqual([p.width, p.height], [17, 20]);
});

// Build issue 206, rulings 7, 9 and 11 (a): the run captures the app's own window with its title bar, for a person to
// look at, and nothing of another window: screens-capture.js lists the windows with a picture of none and takes the
// picture of the app's own source alone, through a display-media stream of that one window. It reads the window's icon
// as Windows lists it, which is the app's icon file's frame of its size, or at a size the file has no frame of, the
// logo's ink and white (screens-judge.js's listedIconProblems).
// A run started from a session that is not an interactive desktop (a Bash tool on the PC) gets a desktop list that does
// not hold the app's window (ruling 14). The case then passes and its report line says that no capture was made and
// why, since the title bar and taskbar shot is taken by hand at the release gate. Every other fault still fails it:
// an empty picture, a capture that is not of the whole window, a window listed with no icon, and an icon that is not
// the app's. screens-capture.test.js holds that the run tells the two apart by captureWindow's `reason`.
// Build issue 234, rulings 5 and 8: the run does this twice, with Electron's theme set dark and then light
// (screens-capture.js's captureEachTheme). On each theme Electron's colours are the theme's, and the icon Windows lists
// for the window is the icon file of that theme and not the other's: court-bundler-dark.ico on the dark theme and
// court-bundler.ico on the light one. The case's report says what Electron said when the theme was set and what
// ground the title bar has in each capture, and says so when the ground is not the theme's. It does not fail on the
// ground, since a person reads the captures for the mark on a dark and on a light title bar.
const capturedOn = (theme) => async (t) => {
  const { out } = await result();
  const c = out.windowCaptures[theme];
  assert.equal(c.darkColours, theme === 'dark', `the run set the theme ${theme}, and Electron's colours are ${c.darkColours ? 'dark' : 'light'} (what Electron said of a change: ${c.word})`);
  t.diagnostic(`on the ${theme} theme, what Electron said of a change of its colours: ${c.word}`);
  const notCaptured = notCapturedLine(c);
  if (notCaptured) {
    t.diagnostic(notCaptured);
    return;
  }
  assert.equal(c.made, true, `no capture of the window: ${c.why}`);
  t.diagnostic(`the window with its title bar: ${c.file}, ${c.size.width} by ${c.size.height} px, of a window ${c.window.join(' by ')} with content ${c.content.join(' by ')}`);
  assert.equal(c.name, 'Court Bundler');
  assert.ok(c.window[1] > c.content[1], 'the window has no title bar above its content');
  assert.ok(Math.abs(c.size.width / c.size.height - c.window[0] / c.window[1]) < 0.02, 'the capture is not of the whole window');
  const picture = readPng(fs.readFileSync(c.file));
  assert.equal(picture.width, c.size.width);
  t.diagnostic(titleBarLine(theme, titleBarGround(picture, c.window, c.content)));
  assert.ok(c.iconFile, 'Windows lists the window with no icon');
  const listed = readPng(fs.readFileSync(c.iconFile));
  t.diagnostic(`the window's icon as Windows lists it: ${c.iconFile}, ${listed.width} by ${listed.height} px`);
  const [own, other] = (theme === 'dark' ? [ICON_DARK, ICON] : [ICON, ICON_DARK]).map((file) => readIco(fs.readFileSync(file)));
  assert.deepEqual(listedIconProblems(listed, own, other), []);
};
test("on the dark theme the run captures the app's window with its title bar and the window's icon is the app's icon file for a dark title bar, or records that the desktop's list did not hold the window (build issues 206 and 234)", { skip: SKIP }, capturedOn('dark'));
test("on the light theme the run captures the app's window with its title bar and the window's icon is the app's icon file for a light title bar, or records that the desktop's list did not hold the window (build issues 206 and 234)", { skip: SKIP }, capturedOn('light'));

test('with no matter open the Matter screen shows its empty state, which says how to choose a folder, and the rules and this PC as its view makes them from what the main process gave (build issue 201, case 3)', { skip: SKIP }, async () => {
  const { out } = await result();
  const { matter, facts, profile } = out.first;
  assert.deepEqual([facts.ok, profile.ok], [true, true], JSON.stringify([facts.error, profile.error]));
  assert.deepEqual([matter.emptyShown, matter.openShown, matter.detailShown, matter.noInputsShown], [true, false, false, false]);
  assert.deepEqual(matter.empty, [
    'No matter is open',
    'A matter folder holds the documents of one case. Choose it with "Choose matter folder", and the app lists its saved inputs here and writes each bundle, exhibit set and report to a folder inside it.',
    'Choosing a folder changes nothing in it.',
  ]);
  const v = views.matterView({ matter: null, fields: {}, facts: facts.value, profile: profile.value });
  assert.deepEqual([matter.inputs, matter.where], [[], []]);
  assert.deepEqual([matter.rules, matter.pc], [v.rules, v.pc]);
  assert.equal(profile.value.id, 'STATE-CIVIL-EFS');
  assert.deepEqual(matter.pc.map(([, value]) => value).slice(0, 2), ["0 requests blocked by the session's filter", '0 calls stopped in the main process']);
  assert.match(matter.pc[2][1], /, matches the pinned hash of Electron's electron\.exe$/);
});

// What the Matter screen shows of an open matter equals its view of what the
// main process gave for that matter.
function showsTheMatter(got, folder, profile) {
  assert.equal(got.settled, true, `the Matter screen never showed ${folder} with the words that say it is open: ${JSON.stringify(got.settled)}, and the status line read ${JSON.stringify(got.status)}`);
  assert.deepEqual([got.opened.ok, got.facts.ok], [true, true], JSON.stringify([got.opened.error, got.facts.error]));
  const v = views.matterView({ matter: folder, fields: got.opened.value.state.fields, facts: got.facts.value, profile });
  const m = got.matter;
  assert.deepEqual([m.emptyShown, m.openShown, m.detailShown], [false, true, true]);
  assert.deepEqual([m.title, m.folderName, m.folder, m.inputsCount], [v.title, v.title, folder, v.inputsCount]);
  assert.deepEqual(m.inputs, v.inputs);
  assert.deepEqual([m.where, m.rules, m.pc], [v.where, v.rules, v.pc]);
  assert.equal(m.noInputsShown, v.inputs.length === 0);
  assert.deepEqual(got.shell.screens, ['matter']);
  // The choice of the folder ended with the words a screen reader says, naming the matter as the screen does (build issue 219).
  assert.equal(got.status, `Opened the matter ${v.title}.`);
  return v;
}

test('the Matter screen on a matter with no saved inputs names its folder, says it holds none and counts no output, and on the demo matter lists each saved input with its screen, in the order of the rail (build issue 201, case 4)', { skip: SKIP }, async () => {
  const { out, matter, empty } = await result();
  const profile = out.first.profile.value;
  const none = showsTheMatter(out.emptyMatter, empty, profile);
  assert.equal(none.title, 'Empty Matter');
  assert.deepEqual([none.inputs, none.inputsCount], [[], '0']);
  assert.equal(out.emptyMatter.matter.noInputs, 'This matter holds no saved inputs. Each screen starts with an empty form, which you fill by hand.');
  assert.deepEqual(none.where, [['Matter folder', empty], ['Output folder', path.join(empty, 'court-bundler-output')], ['Outputs written', 'None yet']]);
  // Choosing the folder, and every read of it, left it as it was.
  assert.deepEqual(fs.readdirSync(empty), []);
  const demo = showsTheMatter(out.matter, matter, profile);
  assert.equal(demo.title, 'Demo Matter');
  assert.ok(demo.inputs.length >= 7, JSON.stringify(demo.inputs));
  for (const [name, kind] of [['state-agreed', 'Bundle'], ['state-disputed', 'Bundle'], ['broken-state', 'Check report'], ['aff-state-11', 'Exhibit set'], ['aff-state-10', 'Exhibit set'], ['T4.2 statement of claim served in Singapore at 17:30', 'Deadlines']]) {
    assert.ok(out.matter.matter.inputs.some((i) => i.name === name && i.kind === kind), `${name}, ${kind}`);
  }
  const kinds = out.matter.matter.inputs.map((i) => i.kind);
  assert.deepEqual([...new Set(kinds)], ['Bundle', 'Check report', 'Exhibit set', 'Deadlines']);
  assert.equal(out.matter.matter.inputsCount, String(kinds.length));
  assert.deepEqual(demo.where[0], ['Matter folder', matter]);
});

test('the rail is one list by keyboard: Tab enters it once at the open screen, the arrow keys move through every item and stop at its ends, Tab leaves it in one press, Enter opens the item, and the focus shows at every stop (build issue 201, case 5 and ruling 7)', { skip: SKIP }, async () => {
  const { out } = await result();
  const r = out.rail;
  const ids = views.SCREENS.map((s) => `show-${s}`);
  const shown = (stops) => {
    for (const f of stops) assert.deepEqual(f && [f.shown, f.inView], [true, true], JSON.stringify(f));
  };
  // The first Tab of the run lands on the Matter item, the rail's one stop.
  assert.deepEqual([r.before.focus, r.before.stops], [null, ['show-matter']]);
  assert.deepEqual([r.entered.id, r.entered.inRail], ['show-matter', true]);
  // Down through the other six and once more, which stays on the last. Up the same.
  assert.deepEqual(r.down.map((f) => f.id), [...ids.slice(1), ids.at(-1)]);
  assert.deepEqual(r.up.map((f) => f.id), [...ids.slice(0, -1).reverse(), ids[0]]);
  for (const f of [r.entered, ...r.down, ...r.up]) assert.equal(f.inRail, true, JSON.stringify(f));
  // The arrow keys moved the focus and opened nothing.
  assert.deepEqual([r.left.id, r.left.inRail], ['choose-matter', false]);
  assert.deepEqual([r.back.id, r.back.inRail], ['show-matter', true]);
  // Enter on Bundle opens it: the heading has the focus, and Bundle is the rail's one stop.
  assert.equal(r.opened.focus.id, 'bundle-title');
  assert.deepEqual([r.opened.shell.screens, r.opened.shell.current, r.opened.shell.stops], [['bundle'], ['show-bundle'], ['show-bundle']]);
  assert.deepEqual([r.returned.id, r.returned.inRail], ['show-bundle', true]);
  assert.equal(r.home.focus.id, 'matter-title');
  assert.deepEqual([r.home.shell.screens, r.home.shell.current, r.home.shell.stops], [['matter'], ['show-matter'], ['show-matter']]);
  shown([r.entered, ...r.down, ...r.up, r.left, r.back, r.opened.focus, r.returned, r.home.focus]);
});

test('every text of the shell and the Matter screen, with no matter, with an empty one and with the demo matter, meets WCAG AA against what lies behind it as the page computed them: 4.5 to 1, or 3 to 1 for large text (build issue 201, ruling 7)', { skip: SKIP }, async () => {
  const { out } = await result();
  for (const [state, texts] of [['no matter', out.first.texts], ['an empty matter', out.emptyMatter.texts], ['the demo matter', out.matter.texts]]) {
    const judged = texts.filter((t) => !t.disabled);
    assert.ok(judged.length >= 30, `${state}: ${judged.length} texts`);
    // The reading holds the texts the design is made of.
    for (const where of ['tagline', 'release-marker', 'plain-notice', 'rail-matter-name', 'rail-panel-line', 'show-licences', 'matter-title', 'choose-matter', 'disclaimer']) assert.ok(judged.some((t) => t.where === where), `${state}: no text of ${where}`);
    assert.deepEqual(contrastProblems(texts), [], state);
  }
  // The demo-mode notice is the Deadlines screen's own (build issue 204, ruling 2), so the Matter screen is read without it.
  assert.ok(out.matter.texts.some((t) => t.where === 'acting') && out.matter.texts.some((t) => t.where === 'acting-user' && !t.disabled), 'the demo matter shows who acts and the list of users');
});

test('every text of each other screen, as its moment left it with its results on show, and of the licences screen meets WCAG AA as the page computed them (build issue 201, ruling 7)', { skip: SKIP }, async () => {
  const { out } = await result();
  for (const screen of ['bundle', 'check', 'exhibits', 'deadlines', 'panel']) {
    const { texts } = out[screen];
    // The reading is of that screen, with the shell around it.
    for (const where of [`${screen}-title`, 'tagline', 'rail-matter-name', 'disclaimer']) assert.ok(texts.some((t) => t.where === where), `${screen}: no text of ${where}`);
    assert.equal(texts.some((t) => t.where === 'matter-title'), false, `${screen}: the Matter screen is on show`);
    assert.ok(texts.filter((t) => !t.disabled).length >= 30, `${screen}: ${texts.length} texts`);
    assert.deepEqual(contrastProblems(texts), [], screen);
  }
  // The licences as the app's own read left them, the first package opened (build issue 203).
  const licences = out.licences.done;
  assert.equal(licences.settled, true, `the licences screen never showed its list: ${JSON.stringify(licences.settled)}`);
  assert.deepEqual(licences.shell.screens, ['licences']);
  for (const where of ['licences-title', 'packages-count', 'fonts-count', 'licences-name', 'licences-licence']) assert.ok(licences.texts.some((t) => t.where === where), `licences: no text of ${where}`);
  assert.deepEqual(contrastProblems(licences.texts), [], 'licences');
});

// ---- The Bundle, Exhibit set, Data panel and Licences screens (build issue 203) ----

const KINDS = [
  ['bundle', ['state-agreed', 'state-disputed'], 'bundle'],
  ['exhibits', ['aff-state-11', 'aff-state-10'], 'exhibit set'],
];
const REFUSED = `${REFUSAL.error.message} (${REFUSAL.error.ruleId})`;
// A size as the data panel says it: the bytes with a comma between each three digits.
const sized = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'byte' : 'bytes'}`;
const states = (seen) => seen.map((s) => s.state);

// Every reading the run took of the four screens that holds each text and each
// colour of the page, by name: each state of each screen as the run met it.
function readings(out) {
  const all = [];
  const add = (name, reading) => all.push([name, reading]);
  const seen = (name, list) => list.forEach((s, i) => add(`${name}, change ${i + 1} of the watch, to ${s.state}`, s));
  for (const screen of ['bundle', 'exhibits', 'panel']) add(`${screen} with no matter open`, out.noMatter[screen]);
  for (const [kind, names] of KINDS) {
    add(`${kind} with nothing built`, out[kind].empty);
    add(`${kind} refused`, out[kind].refused);
    seen(`${kind} refused`, out[kind].refused.seen);
    for (const name of names) seen(`${kind} ${name}`, out[kind][name].seen);
    add(`${kind} built`, out[kind].fail.built);
  }
  add('panel read', out.panel);
  add('panel refused', out.panel.failed);
  seen('panel', out.panel.seen);
  for (const state of ['failed', 'empty', 'done', 'geist']) add(`licences ${state}`, out.licences[state]);
  seen('licences', out.licences.seen);
  return all;
}

test('with no matter open the Bundle and Exhibit set screens each hold the one item that starts a new form and say where the saved inputs come from, and the Data panel shows this PC and says there is no file to list (build issue 203, case 5)', { skip: SKIP }, async () => {
  const { out } = await result();
  for (const [kind, , thing] of KINDS) {
    const s = out.noMatter[kind].shown;
    assert.deepEqual(s.state, ['empty'], kind);
    assert.deepEqual(s.items.map((i) => [i.id, i.parts[0], i.current, i.stop]), [[`${kind}-new`, `New ${thing}`, true, true]], kind);
    assert.deepEqual([s.count, s.note, s.name, s.fillWhat, s.show], ['', 'No matter is open. Choose a matter folder on the Matter screen, and its saved inputs are listed here.', `New ${thing}`, `Empties the form, for a new ${thing}.`, false], kind);
  }
  const p = out.noMatter.panel.shown;
  assert.deepEqual([p.state, p.files, p.opened, p.busy], [['done'], [], null, null]);
  assert.equal(p.note, 'No matter is open, so there is no file to list. Choose a matter folder on the Matter screen.');
  const v = shownPanel(out.first.facts.value);
  assert.deepEqual([p.where, p.electron, p.blockedCount, p.mainBlockedCount, p.filesCount], [v.where, v.electron, v.blockedCount, v.mainBlockedCount, v.filesCount]);
});

test('the Bundle and Exhibit set screens go through their states: nothing built with the saved inputs listed, a build that is running, a build that was refused with its reason and its rule, and what was built, and "Fill the form" fills from the saved input the arrow keys reached (build issue 203, cases 1, 2, 5 and 6)', { skip: SKIP }, async () => {
  const { out } = await result();
  const { fields } = out.matter.opened.value.state;
  for (const [kind, names, thing] of KINDS) {
    const m = out[kind];
    const fresh = `New ${thing}`;
    // The matter is open and nothing is built: the saved inputs are listed
    // under the item that starts a new form, which is the opened one.
    const listed = views.savedInputs(fields, kind).map((s) => s.name);
    for (const name of names) assert.ok(listed.includes(name), `${kind}: ${name} is not a saved input of the demo matter`);
    const e = m.empty.shown;
    assert.deepEqual(e.state, ['empty'], kind);
    assert.deepEqual(e.items.map((i) => i.parts[0]), [fresh, ...listed], kind);
    assert.deepEqual([e.items.filter((i) => i.current).map((i) => i.id), e.items.filter((i) => i.stop).map((i) => i.id)], [[`${kind}-new`], [`${kind}-new`]], kind);
    assert.deepEqual([e.count, e.note, e.name, e.show], [String(listed.length), '', fresh, false], kind);
    // A build of the empty form, which the run refused: working, then failed,
    // with the reason and its rule in the screen and in the status line.
    const r = m.refused;
    assert.equal(r.settled, true, `${kind}: the refused build never showed the failed state: ${JSON.stringify(r.settled)}`);
    assert.deepEqual([r.from, states(r.seen)], ['empty', ['working', 'failed']], kind);
    assert.deepEqual([r.shown.state, r.shown.why, r.shown.status, r.shown.show], [['failed'], REFUSED, REFUSED, false], kind);
    assert.equal(r.shown.what, working.BUILD[kind].working(0), kind);
    // The words of the working state were on show while the build ran.
    assert.ok(r.seen[0].texts.some((t) => t.where === `${kind}-working-what` && working.BUILD[kind].working(0).startsWith(t.text)), `${kind}: the working state's words were not on show`);
    for (const name of names) {
      const got = m[name];
      // The arrow keys reached the saved input and opened nothing: "Fill the
      // form" says what it will fill from, and Tab now comes back to that item.
      const at = got.picked.items.findIndex((i) => i.parts[0] === name);
      assert.deepEqual([got.picked.items[at].focus, got.picked.items[at].stop, got.picked.fillWhat], [true, true, `Fills the form from ${name}.`], `${kind} ${name}`);
      assert.notEqual(got.picked.name, name, `${kind} ${name}: the arrow keys opened the item`);
      // "Fill the form" opened it: the detail is named after it, and what was
      // built before is off the screen.
      assert.deepEqual([got.filled.name, got.filled.state, got.filled.items.filter((i) => i.current).map((i) => i.parts[0])], [name, ['empty'], [name]], `${kind} ${name}`);
      // The build: working, with the count of the form's rows, then built.
      assert.deepEqual([got.from, states(got.seen)], ['empty', ['working', 'built']], `${kind} ${name}`);
      assert.equal(got.after.what, working.BUILD[kind].working(got.rows), `${kind} ${name}`);
      assert.match(got.seen[0].status, /^Building the /, `${kind} ${name}`);
      // The status line reads "Built" and the PDF's name (moments 1 and 3).
      assert.ok(String(got.settled).startsWith(`Built ${got.result.value.files.pdf.split(/[\\/]/).pop()}.`), `${kind} ${name}: ${JSON.stringify(got.settled)}`);
      assert.deepEqual([got.after.state, got.after.show, got.after.name], [['built'], true, name], `${kind} ${name}`);
    }
  }
});

test('the Data panel goes through its states: a read that was refused says why and how to read again, the next Refresh shows that every file is read in full and then the facts, and each Refresh asks for the facts with no kept hash (build issue 203, cases 3 and 5, ruling 3)', { skip: SKIP }, async () => {
  const { out } = await result();
  const p = out.panel;
  assert.deepEqual([p.arg, p.again.arg, out.names.panel.arg], ['none', 'none', 'none']);
  assert.deepEqual([p.settled, p.shown.state, p.shown.busy], [true, ['done'], null]);
  // The refused read: the facts go, and the screen says why.
  assert.equal(p.failed.settled, true, `the refused read never showed the failed state: ${JSON.stringify(p.failed.settled)}`);
  assert.deepEqual([p.failed.shown.state, p.failed.shown.why, p.failed.shown.status], [['failed'], REFUSED, REFUSED]);
  assert.ok(p.failed.texts.some((t) => t.where === 'panel-failed-how' && t.text.startsWith('Press "Refresh" to read it again.')));
  // Refresh again: reading, then the facts of that read.
  assert.deepEqual([p.from, states(p.seen)], ['done', ['failed', 'working', 'done']]);
  assert.equal(p.again.shown.what, 'Reading this PC and the matter. Every file the app wrote is read in full for its SHA-256.');
  assert.ok(p.seen[1].texts.some((t) => t.where === 'panel-working-what'), 'the working state\'s words were not on show');
  assert.deepEqual([p.again.settled, p.again.result.ok, p.again.shown.state, p.again.shown.busy], [true, true, ['done'], null]);
  assert.deepEqual(p.again.shown.files.map((i) => i.parts), p.again.result.value.files.map((x) => [x.file, sized(x.size), x.modified, x.sha256]));
});

test('the Licences screen goes through its states: a read that was refused, a read that listed nothing, each read again at the next opening, then every package and font the main process gave with its licence, Electron and Chromium after them, and Geist opened by keyboard shows the whole of its OFL (build issue 203, cases 4 and 5)', { skip: SKIP }, async () => {
  const { out } = await result();
  const l = out.licences;
  assert.equal(l.focusAfterOpen, 'licences-title');
  assert.deepEqual([l.from, states(l.seen)], ['working', ['failed', 'working', 'empty', 'working', 'done']]);
  assert.deepEqual([l.failed.settled, l.failed.shown.state, l.failed.shown.why, l.failed.shown.status], [true, ['failed'], REFUSED, REFUSED]);
  assert.deepEqual([l.empty.settled, l.empty.shown.state], [true, ['empty']]);
  assert.ok(l.empty.texts.some((t) => t.where === 'licences-empty-title' && t.text === 'No package or font is listed'));
  // The app's own read: what the page lists is what the main process gave.
  assert.deepEqual([l.done.settled, l.done.shown.state], [true, ['done']]);
  assert.equal(l.result.ok, true, JSON.stringify(l.result.error));
  const given = l.result.value;
  const s = l.done.shown;
  assert.ok(given.packages.length >= 2, `${given.packages.length} packages`);
  assert.ok(given.packages.some((x) => x.name === 'pdf-lib'), given.packages.map((x) => x.name).join());
  assert.deepEqual(s.groups[0].map((i) => i.parts), given.packages.map((x) => [`${x.name} ${x.version}`, x.licence]));
  assert.deepEqual(s.groups[1].map((i) => i.parts), [['Geist', 'OFL-1.1']]);
  assert.deepEqual(s.groups[2].map((i) => i.parts), [['Electron', 'LICENSE'], ['Chromium', 'Credits']]);
  assert.deepEqual(s.counts, [String(given.packages.length), '1', '2']);
  assert.deepEqual(s.failures, [given.failures.map((f) => `${f.name} ${f.version}: ${f.reason}`), given.fontFailures.map((f) => `${f.name}: ${f.reason}`), []]);
  // The list is one list: its items are the three groups' in order, the first opened.
  assert.deepEqual(s.items.map((i) => i.id), s.groups.flat().map((i) => i.id));
  assert.deepEqual([s.items.filter((i) => i.current).map((i) => i.id), s.items.filter((i) => i.stop).map((i) => i.id)], [['licence-0'], ['licence-0']]);
  assert.deepEqual([s.opened.name, s.opened.licence, s.opened.credits], [`${given.packages[0].name} ${given.packages[0].version}`, given.packages[0].licence, false]);
  // Geist: the arrow keys reach it and open nothing, and Enter opens it.
  const at = given.packages.length;
  assert.deepEqual([l.picked.items[at].focus, l.picked.items[at].current, l.picked.opened.name], [true, false, s.opened.name]);
  const g = l.geist.shown;
  assert.deepEqual([g.items[at].current, g.items[at].stop, g.opened.name, g.opened.licence, g.opened.credits], [true, true, 'Geist', 'OFL-1.1', false]);
  const ofl = fs.readFileSync(path.join(ROOT, 'app', 'renderer', 'fonts', 'geist', 'OFL.txt'), 'utf8');
  assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.deepEqual(given.fonts.map((f) => f.name), ['Geist']);
  assert.ok(given.fonts[0].files.length === 1 && given.fonts[0].files[0].endsWith('Geist[wght].ttf'), JSON.stringify(given.fonts[0].files));
  assert.deepEqual(g.opened.texts, [['p', `Files: ${given.fonts[0].files[0]}`], ['h4', 'OFL.txt'], ['pre', ofl]]);
});

test('every text of every state of the Bundle, Exhibit set, Data panel and Licences screens meets WCAG AA against what lies behind it as the page computed them (build issue 203, build issue 201 ruling 7)', { skip: SKIP }, async () => {
  const { out } = await result();
  const all = readings(out);
  assert.ok(all.length >= 30, `${all.length} readings`);
  for (const [name, reading] of all) {
    assert.ok(reading.texts.filter((t) => !t.disabled).length >= 15, `${name}: ${reading.texts.length} texts`);
    assert.deepEqual(contrastProblems(reading.texts), [], name);
  }
  // Each state's own words were among the texts judged.
  for (const [name, where] of [['bundle refused', 'bundle-failed-why'], ['exhibits refused', 'exhibits-failed-why'], ['panel refused', 'panel-failed-why'], ['licences failed', 'licences-failed-why'], ['licences empty', 'licences-empty-how'], ['bundle with nothing built', 'bundle-empty-how'], ['licences geist', 'licences-name']]) {
    const [, reading] = all.find(([n]) => n === name);
    assert.ok(reading.texts.some((t) => t.where === where), `${name}: no text of ${where}`);
  }
});

test('on the Bundle, Exhibit set, Data panel and Licences screens the signal colour and its wash are on a check line that fails, on its status and its cells, and on nothing else in any state (build issue 203, case 7)', { skip: SKIP }, async () => {
  const { out } = await result();
  const { tokens } = out.first;
  for (const [name, reading] of readings(out)) {
    assert.ok(reading.colours.elements >= 40, `${name}: ${reading.colours.elements} elements`);
    assert.deepEqual(signalUses(reading.colours, tokens), [], name);
  }
  for (const [kind] of KINDS) {
    const { built, line, marked } = out[kind].fail;
    // No check line of the moment's build fails, and nothing has the colour.
    assert.ok(line && line.was !== 'fail' && line.cells >= 3, `${kind}: ${JSON.stringify(line)}`);
    assert.deepEqual(built.signalled, [], kind);
    // The same result with its first check line marked a fail, and nothing
    // else changed: the colour is in use, on that line's status and cells only.
    assert.ok(signalUses(marked.colours, tokens).length >= 2, `${kind}: the fail line has no signal colour: ${JSON.stringify(marked.signalled)}`);
    for (const e of marked.signalled) assert.deepEqual([e.status, e.built], ['fail', `${kind}-built`], `${kind}: ${JSON.stringify(e)}`);
    assert.deepEqual(marked.signalled.filter((e) => e.text).map((e) => [e.tag, e.cls]), [['span', 'st']], kind);
    assert.deepEqual(marked.signalled.filter((e) => e.wash).map((e) => e.tag), Array.from({ length: line.cells }, () => 'td'), kind);
    assert.deepEqual(contrastProblems(marked.texts), [], `${kind} with a line that fails`);
  }
});

test('the signal colour is on the tally of a build\'s checks while a check fails and on a checksum check that does not match, in the colour the page computed, and on neither once the failure is gone (build issue 203, ruling 9)', { skip: SKIP }, async () => {
  const { out } = await result();
  // The element that has the colour: a value of a list of facts, in its own text colour and no wash.
  const only = (signalled, built) => signalled.length === 1 && signalled[0].tag === 'dd' && signalled[0].text === true && signalled[0].wash === false && signalled[0].status === 'fail' && signalled[0].built === built;
  for (const [kind] of KINDS) {
    const { tally } = out[kind].fail;
    // The tally is a fact of the result, and no check of the moment's build fails.
    assert.ok(tally.fact && tally.fact.was !== 'fail' && /^\d/.test(tally.fact.text), `${kind}: ${JSON.stringify(tally.fact)}`);
    assert.deepEqual(tally.off, [], `${kind}: the tally has the signal colour with no check failing`);
    assert.ok(only(tally.on, `${kind}-built`), `${kind}: the tally marked a fail is not alone in the signal colour: ${JSON.stringify(tally.on)}`);
    assert.deepEqual(tally.after, [], `${kind}: the tally keeps the signal colour once the failure is gone`);
  }
  // The checksum check of the pinned electron.exe matches here.
  const { checksum } = out.panel;
  assert.ok(checksum.fact && checksum.fact.was === null && /^matches/.test(checksum.fact.text), JSON.stringify(checksum.fact));
  assert.deepEqual(checksum.off, [], 'the checksum check has the signal colour while it matches');
  assert.ok(only(checksum.on, null), `the checksum check that does not match is not alone in the signal colour: ${JSON.stringify(checksum.on)}`);
  assert.deepEqual(checksum.after, [], 'the checksum check keeps the signal colour once it matches again');
});

test('on each of the four screens Tab reaches the list at one stop and then the detail, the arrow keys move the focus within the list and stop at its ends and open nothing, and the focus shows at every stop (build issue 203, case 9)', { skip: SKIP }, async () => {
  const { out } = await result();
  for (const [screen, box, next, follows] of [
    ['bundle', 'bundle-picks', ['bundle-fill', 'bundle-detail'], true],
    ['exhibits', 'exhibits-picks', ['exhibits-fill', 'exhibits-detail'], true],
    ['panel', 'files', ['panel-detail'], false],
    ['licences', 'licences-list', ['licences-detail'], false],
  ]) {
    const t = out[screen].list;
    const ids = t.entered.list.map((i) => i.id);
    const count = ids.length;
    assert.ok(count >= 3, `${screen}: ${count} items in #${box}`);
    const stops = [t.entered, ...t.up, ...t.down, ...t.on, t.back];
    for (const s of stops) assert.deepEqual(s.focus && [s.focus.shown, s.focus.inView], [true, true], `${screen}: ${JSON.stringify(s.focus)}`);
    // Tab came to the one item of the list that takes it, the opened one.
    const opened = t.entered.list.findIndex((i) => i.current);
    assert.deepEqual([t.entered.focus.id, t.entered.list.filter((i) => i.stop).map((i) => i.id)], [ids[opened], [ids[opened]]], screen);
    // Up to the first item and once more, which stays. Down the same way.
    const upTo = Array.from({ length: opened + 1 }, (_, i) => ids[Math.max(0, opened - 1 - i)]);
    const downTo = Array.from({ length: Math.min(count, 6) }, (_, i) => ids[Math.min(count - 1, i + 1)]);
    assert.deepEqual([t.up.map((s) => s.focus.id), t.down.map((s) => s.focus.id)], [upTo, downTo], screen);
    for (const s of [...t.up, ...t.down]) {
      // The keys moved the focus alone: the opened item is the one it was.
      assert.deepEqual(s.list.filter((i) => i.current).map((i) => i.id), [ids[opened]], screen);
      assert.deepEqual(s.list.filter((i) => i.focus).map((i) => i.id), [s.focus.id], screen);
      // One item takes Tab: the one the keys reached on a form's list, which
      // "Fill the form" fills from, and the opened one on the other two.
      assert.deepEqual(s.list.filter((i) => i.stop).map((i) => i.id), [follows ? s.focus.id : ids[opened]], screen);
    }
    // Tab leaves the list in one press, and reaches the detail.
    assert.deepEqual(t.on.map((s) => s.focus.id), next, screen);
    for (const s of t.on) assert.deepEqual(s.list.filter((i) => i.focus), [], screen);
    // Shift+Tab comes back to the list's one stop.
    assert.deepEqual([t.back.focus.id], t.back.list.filter((i) => i.stop).map((i) => i.id), screen);
    assert.equal(t.back.focus.id, follows ? downTo.at(-1) : ids[opened], screen);
  }
});

test('a file named in Chinese, in Malay and in Tamil is listed by the Data panel with its size and its hash, which is that of the file on disk, and opened by keyboard it shows its name and its full path, each drawn with a font that holds its characters (build issue 203, cases 3 and 8)', { skip: SKIP }, async (t) => {
  const { out, matter } = await result();
  const p = out.names.panel;
  assert.deepEqual([p.settled, p.result.ok], [true, true], JSON.stringify(p.result.error));
  const { files } = p.result.value;
  assert.deepEqual(p.shown.files.map((i) => i.parts), files.map((x) => [x.file, sized(x.size), x.modified, x.sha256]));
  // No build follows this read, so the hash of each output is the file's now.
  const outputs = files.filter((x) => x.file.startsWith('court-bundler-output/'));
  assert.ok(outputs.length >= 4 + NAMES.length, `${outputs.length} outputs`);
  for (const x of outputs) assert.equal(x.sha256, crypto.createHash('sha256').update(fs.readFileSync(path.join(matter, ...x.file.split('/')))).digest('hex'), x.file);
  assert.deepEqual(p.opened.map((o) => o.file), NAMES.map((name) => `court-bundler-output/${name}`).sort());
  // The characters of a path that Geist holds: those of a name, the hyphen and the slash.
  const held = (text) => [...text].filter((c) => /[A-Za-z ().\/-]/.test(c)).length;
  for (const o of p.opened) {
    const name = o.file.split('/').pop();
    const x = files.find((f) => f.file === o.file);
    assert.deepEqual(o.shown.files.filter((i) => i.current).map((i) => i.parts[0]), [o.file]);
    assert.deepEqual(o.shown.opened, { name, facts: [['File', path.join(matter, 'court-bundler-output', name)], ['Written', x.modified], ['Size', sized(x.size)], ['SHA-256', x.sha256]] });
    assert.ok(Array.isArray(o.fonts), `the fonts were not read: ${JSON.stringify(o.fonts)}`);
    const [inList, inDetail] = o.fonts.map((f) => f.fonts);
    t.diagnostic(`${o.file}: ${(inList || []).map((f) => `${f.familyName} (${f.glyphCount})`).join(', ')}`);
    assert.deepEqual(fontProblems(o.file, inList, held(o.file)), []);
    assert.deepEqual(fontProblems(name, inDetail, latin(name)), []);
  }
});

test('the Matter screen opened from the rail reads the facts again, so after the builds its count of outputs is the folder\'s now and not what it was when the matter was opened (build issue 201, review)', { skip: SKIP }, async () => {
  const { out, matter } = await result();
  // With no matter open too: the rail tour's last Enter on Matter made the call.
  assert.equal(out.rail.facts && out.rail.facts.ok, true);
  const again = out.matterAgain;
  assert.equal(again.changed, true, `"Outputs written" stayed ${JSON.stringify(again.was)}: ${JSON.stringify(again.changed)}`);
  assert.equal(again.facts && again.facts.ok, true);
  assert.deepEqual(again.shell.screens, ['matter']);
  assert.deepEqual(again.shell.current, ['show-matter']);
  const v = views.matterView({ matter, fields: {}, facts: again.facts.value, profile: out.first.profile.value });
  assert.deepEqual(again.matter.where, v.where);
  assert.match(again.matter.where[2][1], /^[1-9]\d* files?$/);
  assert.notEqual(again.matter.where[2][1], again.was);
});

test('no element of the shell or of the Matter screen has the signal colour or its wash, in any state (build issue 201, case 6)', { skip: SKIP }, async () => {
  const { out } = await result();
  const { tokens } = out.first;
  assert.deepEqual([tokens.signal, tokens.wash], ['#c2410c', '#fff3ed']);
  for (const [state, colours] of [['no matter', out.first.colours], ['an empty matter', out.emptyMatter.colours], ['the demo matter', out.matter.colours]]) {
    assert.ok(colours.elements >= 60, `${state}: ${colours.elements} elements`);
    // The reading is of the page's own colours: the ink is among them.
    assert.ok(colours.values.some((v) => contrast.names(v.value, contrast.parse(tokens.ink))), `${state}: the ink is not in use`);
    assert.deepEqual(signalUses(colours, tokens), [], state);
    // Nothing on these screens says fail, so no element was read apart as a fail's own.
    assert.deepEqual(colours.fail, [], state);
  }
});

test('Geist is loaded from inside the app and draws the page, and a document name in Chinese, in Malay and in Tamil is each drawn with a font that holds its characters (build issue 201, cases 7 and 8, ruling 5)', { skip: SKIP }, async (t) => {
  const { out } = await result();
  assert.deepEqual(out.first.fonts, [{ family: 'Geist', status: 'loaded' }]);
  const n = out.names;
  assert.deepEqual([n.files, n.shown, n.after], [NAMES, NAMES, n.before + NAMES.length]);
  assert.ok(Array.isArray(n.fonts), `the fonts were not read: ${JSON.stringify(n.fonts)}`);
  const fonts = n.fonts.map((f) => f.fonts);
  NAMES.forEach((name, i) => {
    t.diagnostic(`${name}: ${(fonts[i] || []).map((f) => `${f.familyName} (${f.glyphCount})`).join(', ')}`);
    assert.deepEqual(fontProblems(name, fonts[i], latin(name)), []);
  });
  // The screen's heading, in Latin letters, is drawn by the app's Geist alone.
  assert.deepEqual(fontProblems('Bundle of documents', fonts[NAMES.length], 'Bundle of documents'.length), []);
});

test('moment 1: each saved bundle built from the bundle screen shows its index and every check line as the engine gave them, and its PDF in the window', { skip: SKIP }, async () => {
  const { out } = await result();
  assert.equal(out.bundle.focusAfterOpen, 'bundle-title');
  for (const [name, documents, bundle] of [
    ['state-agreed', 25, 'agreed'],
    ['state-disputed', 8, 'disputed'],
  ]) {
    const got = out.bundle[name];
    assert.equal(got.rows, documents, name);
    assert.equal(got.result.ok, true, JSON.stringify(got.result.error));
    const { value } = got.result;
    assert.equal(value.record.bundle, bundle);
    assert.equal(value.record.entries.length, documents);
    showsTheView(got.shown, views.bundleView(value), tallied(views.bundleView(value)));
    // Every check line carries its rule ID and quote, and none fails.
    assert.ok(value.checks.length >= 6);
    for (const l of value.checks) {
      assert.ok(l.ruleId && l.quote, JSON.stringify(l));
      assert.ok(!['fail', 'warn'].includes(l.status), JSON.stringify(l));
    }
    assert.equal(got.pdf.pageCount, value.pageCount, JSON.stringify(got.pdf));
    assert.match(got.pdf.url, new RegExp(`^app://pdf/${value.build}/`));
  }
});

// The Check report screen of build issue 202. What the page shows of a report equals the
// screen's view of what the engine gave (app/renderer/check-report.js): the
// counts that lead, in their order and above the list and the detail, the words
// under them, each group with its lines, and the report's own facts with the
// files checked.
function showsTheReport(shown, view) {
  assert.deepEqual(shown.states, ['check-report']);
  assert.deepEqual(shown.counts, view.counts.map((c) => [c.status, String(c.count)]));
  assert.deepEqual(shown.counts.slice(0, 6).map((c) => c[0]), ['fail', 'warn', 'needs a lawyer', 'needs a person', 'not triggered', 'pass']);
  assert.equal(shown.countsLead, true, 'the counts do not lead the report');
  assert.deepEqual([shown.subject, shown.verdict, shown.name], [view.subject, view.verdict, view.name]);
  // The report is of the form as it stands, and no check is running.
  assert.deepEqual([shown.stale, shown.busy], ['', false]);
  assert.deepEqual(shown.groups, view.groups.map((g) => ({ status: g.status, said: [g.status, g.count], lines: g.items.map((i) => [i.title, i.ruleId, i.where]) })));
  assert.deepEqual(shown.lines, view.items.map((_, i) => `check-line-${i}`));
  assert.deepEqual(shown.about.facts, view.about.facts);
  assert.deepEqual(shown.about.files, [view.about.files]);
  assert.equal(shown.canShow, true);
  assert.equal(shown.status, `Wrote ${view.name}. ${view.verdict}`);
}
// The detail the page shows of one item of the view, beside the list.
const detailOf = (item) => ({ title: item.title, status: item.status, place: item.place, found: item.detail.found, facts: item.detail.facts, quote: item.detail.quote, note: item.detail.note, beside: true });

test("moment 2: the check of broken-state leads with its counts and lists T3.1's five failures, each citing its paragraph, with the selected line's detail beside the list and the questions to a lawyer apart, and the check of moment 1's files has no fail and no warn and still says what is for a lawyer, each report in the PDF window (build issue 202, cases 1, 2, 3, 7, 9 and 10)", { skip: SKIP }, async () => {
  const { out, matter } = await result();
  assert.equal(out.check.focusAfterOpen, 'check-title');
  const { broken, built } = out.check;
  assert.deepEqual(broken.files, [path.join(matter, 'broken-state', 'agreed.pdf'), path.join(matter, 'broken-state', 'disputed.pdf')]);
  for (const got of [broken, built]) {
    assert.equal(got.result.ok, true, JSON.stringify(got.result.error));
    const view = check.reportView(got.result.value);
    showsTheReport(got.shown, view);
    // A new report selects its first line, which is the one line Tab reaches.
    assert.deepEqual([got.shown.current, got.shown.stops], [['check-line-0'], ['check-line-0']]);
    assert.deepEqual(got.shown.detail, detailOf(view.items[0]));
    assert.equal(got.pdf.pageCount > 0, true, JSON.stringify(got.pdf));
    assert.match(got.pdf.url, new RegExp(`^app://pdf/${got.result.value.build}/`));
  }
  // The counts, zero included, and the five failures, as the page wrote them.
  assert.deepEqual(broken.shown.counts, [['fail', '5'], ['warn', '0'], ['needs a lawyer', '7'], ['needs a person', '0'], ['not triggered', '4'], ['pass', '11']]);
  assert.equal(broken.shown.verdict, '5 lines fail. 7 lines need a lawyer.');
  assert.equal(broken.shown.subject, 'Bundle check of agreed.pdf and disputed.pdf');
  // Once the form holds other files, the report still on show says it is not
  // of them: the names' report when broken-state fills the form, and
  // broken-state's when the built bundles do. With no report on show there is
  // nothing to say.
  assert.deepEqual([out.check.names.changed, broken.changed, built.changed], ['', check.staleText, check.staleText]);
  assert.deepEqual(broken.shown.groups[0], {
    status: 'fail',
    said: ['fail', '5 lines'],
    lines: [
      ['Page 37: missing.', 'ST-PAGE', 'agreed.pdf, PD 88'],
      ['Page 50: wrong place, found at the top left.', 'ST-PAGE', 'agreed.pdf, PD 88'],
      ['19 bookmarks, 20 index references.', 'ST-BM-COUNT', 'agreed.pdf, PD 73(7)(a), with 72(6)(b)'],
      ['Index entry 7: bookmark title has a trailing space.', 'ST-BM-NAME', 'agreed.pdf, PD 73(7)(b), with 72(6)(c)'],
      ['No index found at the index pages.', 'ST-VOL-INDEX', 'disputed.pdf, PD 72(6)(a)'],
    ],
  });
  // Each failure's detail, as the arrow keys reached it, cites its file, its
  // rule ID, its paragraph and the rule's words as the engine gave them.
  const fails = broken.result.value.lines.filter((l) => l.status === 'fail');
  assert.equal(fails.length, 5);
  const walked = [out.check.list.entered, ...out.check.list.down];
  fails.forEach((l, i) => {
    const { detail } = walked[i];
    const said = Object.fromEntries(detail.facts.map(([key, , value]) => [key, value]));
    assert.ok(l.paragraph && l.quote, JSON.stringify(l));
    assert.deepEqual([detail.title, detail.status, said.check, said.file, said.rule, said.paragraph, detail.quote], [l.detail, 'fail', l.check, l.file, l.ruleId, l.paragraph, l.quote]);
    assert.equal(detail.beside, true);
  });
  // The lines only a lawyer can judge are a group of their own, as questions.
  assert.deepEqual([broken.shown.groups[1].status, broken.shown.groups[1].said, broken.shown.groups[1].lines.length], ['needs a lawyer', ['needs a lawyer', '7 lines, 4 questions'], 4]);
  // The good build: moment 1's two files, in the order built.
  assert.deepEqual(built.files, [out.bundle['state-agreed'].result.value.files.pdf, out.bundle['state-disputed'].result.value.files.pdf]);
  const lines = built.result.value.lines;
  assert.deepEqual(lines.filter((l) => l.status === 'fail' || l.status === 'warn'), []);
  assert.ok(lines.some((l) => l.status === 'needs a lawyer'));
  // Nothing fails, and the screen says so and still lists what is for a lawyer.
  assert.deepEqual(built.shown.counts.slice(0, 2), [['fail', '0'], ['warn', '0']]);
  assert.match(built.shown.verdict, /^No line fails\. .*\b\d+ lines? needs? a lawyer\./);
  assert.equal(built.shown.groups.some((g) => g.status === 'fail'), false);
  assert.ok(built.shown.groups.some((g) => g.status === 'needs a lawyer' && g.lines.length > 0));
});

test('the Check report screen shows one state at a time: no check run yet, a check that cannot run, with why in the status line too and no call made, and a check running, where a second Enter starts no second run (build issue 202, cases 5, 6 and 8)', { skip: SKIP }, async () => {
  const { out } = await result();
  const { empty, noFile, working } = out.check;
  assert.deepEqual(empty.shown.states, ['check-empty']);
  assert.deepEqual(empty.shown.empty, [
    'No check has been run',
    'Fill the form from a saved input, or add the PDFs of one submission, then press "Run the check". The report lists every line the check made. A line that cites a rule shows its rule ID, its Practice Direction paragraph and the rule\'s words, and a line that cites none says so.',
    'A check changes nothing in the files it reads.',
  ]);
  assert.deepEqual([empty.shown.noFiles, empty.shown.files, empty.shown.canShow], [true, [], false]);
  // With no file in the form there is nothing to check: no call, and why.
  assert.deepEqual(noFile.shown.states, ['check-failed']);
  assert.deepEqual(noFile.shown.failed, ['The check did not run', check.noFilesText]);
  assert.deepEqual([noFile.shown.status, noFile.asked, noFile.shown.canShow], [check.noFilesText, 0, false]);
  // While the check of broken-state's two files runs.
  assert.deepEqual(working.shown.states, ['check-working']);
  assert.deepEqual(working.shown.working, ['Running the check', check.workingText(2)]);
  assert.deepEqual([working.shown.status, working.shown.canShow, working.shown.busy], ['Running the check.', false, true]);
  assert.deepEqual([empty.shown.busy, noFile.shown.busy], [false, false]);
  assert.deepEqual([working.again, working.after, working.asked], [check.runningText, ['check-working'], 1]);
});

test('on the Check report screen the signal colour and its wash are on what says fail and on no other element, in each state, and a report with no failure has neither (build issue 202, case 4)', { skip: SKIP }, async () => {
  const { out } = await result();
  const { tokens } = out.first;
  const [signal, wash] = [contrast.parse(tokens.signal), contrast.parse(tokens.wash)];
  const c = out.check;
  for (const [state, reading, fails] of [
    ['no check run', c.empty, false],
    ['a check that cannot run', c.noFile, false],
    ['a check running', c.working, false],
    ['the files named in three scripts', c.names, true],
    ['broken-state', c.broken, true],
    ["moment 1's files", c.built, false],
  ]) {
    const { colours } = reading;
    assert.ok(colours.elements >= 60, `${state}: ${colours.elements} elements`);
    assert.ok(colours.values.some((v) => contrast.names(v.value, contrast.parse(tokens.ink))), `${state}: the ink is not in use`);
    // No element but a fail's own has the colour or the wash.
    assert.deepEqual(signalUses(colours, tokens), [], state);
    if (fails) {
      assert.ok(colours.fail.some((v) => contrast.names(v.value, signal)), `${state}: nothing that says fail has the signal colour`);
      assert.ok(colours.fail.some((v) => contrast.names(v.value, wash)), `${state}: the count of fail has no wash`);
    } else {
      // With no failure there is no fail's own element, the count of 0 among them.
      assert.deepEqual(colours.fail, [], state);
    }
  }
});

test("the Check report's lines are one list by keyboard: Tab reaches it at the selected line, the Down arrow moves through every line and stops at the last, each line's detail shows beside the list as the line is reached, Tab goes on to the detail in one press and Shift+Tab comes back, and the focus shows and lies in view at every stop (build issue 202, case 11)", { skip: SKIP }, async () => {
  const { out } = await result();
  const { list, broken } = out.check;
  const view = check.reportView(broken.result.value);
  const ids = view.items.map((_, i) => `check-line-${i}`);
  assert.ok(ids.length >= 20, `${ids.length} lines`);
  const seen = (f) => assert.deepEqual(f && [f.shown, f.inView, f.belowHeader, f.at >= 0], [true, true, true, true], JSON.stringify(f));
  const at = (stop, i) => {
    seen(stop.focus);
    assert.equal(stop.focus.id, ids[i]);
    // The line with the focus is the selected one and the one Tab reaches.
    assert.deepEqual([stop.current, stop.stops], [[ids[i]], [ids[i]]]);
    assert.deepEqual(stop.detail, detailOf(view.items[i]));
  };
  // Entered at the first line, then down to each, and one press past the last.
  assert.equal(list.down.length, ids.length);
  [list.entered, ...list.down].forEach((stop, i) => at(stop, Math.min(i, ids.length - 1)));
  list.up.forEach((stop, i) => at(stop, ids.length - 2 - i));
  // Tab leaves the list in one press, to the detail, which is the next stop.
  seen(list.left);
  assert.deepEqual([list.left.id, list.left.at], ['check-detail', list.up[1].focus.at + 1]);
  at(list.back, ids.length - 3);
});

test('a file named in Chinese, in Malay and in Tamil is checked, and its name shows in the form, in the list and in the detail, drawn with a font that holds its characters (build issue 202, case 12)', { skip: SKIP }, async (t) => {
  const { out } = await result();
  const n = out.check.names;
  assert.equal(n.result.ok, true, JSON.stringify(n.result.error));
  assert.deepEqual([n.files.map((f) => path.basename(f)), n.shown.files], [NAMES, NAMES]);
  showsTheReport(n.shown, check.reportView(n.result.value));
  assert.deepEqual(n.shown.about.files[0].rows.map((row) => row[0]), NAMES);
  assert.deepEqual(n.details.map((d) => [d.name, d.shown]), NAMES.map((name) => [name, name]));
  for (const d of n.details) {
    // The line that had the focus is of this file alone.
    assert.ok(d.line[2].startsWith(`${d.name}, `), JSON.stringify(d.line));
    assert.ok(Array.isArray(d.fonts) && d.fonts.length === 1, `the fonts were not read: ${JSON.stringify(d.fonts)}`);
    t.diagnostic(`${d.name}: ${(d.fonts[0].fonts || []).map((f) => `${f.familyName} (${f.glyphCount})`).join(', ')}`);
    assert.deepEqual(fontProblems(d.name, d.fonts[0].fonts, latin(d.name)), []);
  }
});

test('every text of the Check report screen meets WCAG AA as the page computed them, in each of its states: no check run, a check that cannot run, a check running, a report with failures and a report with none (build issue 202, ruling 4)', { skip: SKIP }, async () => {
  const { out } = await result();
  const c = out.check;
  for (const [state, reading, wheres] of [
    ['no check run', c.empty, ['check-empty-title', 'check-empty-how', 'check-empty-safe', 'check-no-files']],
    ['a check that cannot run', c.noFile, ['check-failed-title', 'check-failed-why']],
    ['a check running', c.working, ['check-working-title', 'check-working-what']],
    ['the files named in three scripts', c.names, ['check-verdict', 'check-detail-title']],
    ['broken-state', c.broken, ['check-subject', 'check-verdict', 'check-name', 'check-detail-title', 'check-detail-status', 'check-detail-place', 'check-detail-quote']],
    ["moment 1's files", c.built, ['check-verdict', 'check-detail-title', 'check-detail-found']],
  ]) {
    const { texts } = reading;
    for (const where of ['check-title', 'tagline', ...wheres]) assert.ok(texts.some((x) => x.where === where && !x.disabled), `${state}: no text of ${where}`);
    assert.ok(texts.filter((x) => !x.disabled).length >= 30, `${state}: ${texts.length} texts`);
    assert.deepEqual(contrastProblems(texts), [], state);
  }
  // The reading holds a fail's own words in the signal colour, so they were judged.
  const signal = contrast.parse(out.first.tokens.signal);
  assert.ok(c.broken.texts.some((x) => x.text === 'fail' && contrast.names(`color: ${x.color}`, signal)), 'no word "fail" in the signal colour was read');
});

test('moment 3: aff-state-11 shows TAK-1 to TAK-11, its contents table and the next mark TAK-12, and the second affidavit starts at TAK-12, each set in the PDF window', { skip: SKIP }, async () => {
  const { out } = await result();
  assert.equal(out.exhibits.focusAfterOpen, 'exhibits-title');
  for (const [name, exhibits, first, next, pageCount] of [
    ['aff-state-11', 11, 'TAK-1', 'TAK-12', 48],
    ['aff-state-10', 10, 'TAK-12', 'TAK-22', 44],
  ]) {
    const got = out.exhibits[name];
    assert.equal(got.rows, exhibits, name);
    assert.equal(got.result.ok, true, JSON.stringify(got.result.error));
    const { value } = got.result;
    showsTheView(got.shown, views.exhibitView(value), tallied(views.exhibitView(value)));
    assert.equal(value.marks[0].mark, first);
    assert.equal(value.marks.length, exhibits);
    assert.equal(value.next, next);
    assert.equal(value.pageCount, pageCount);
    for (const l of value.checks) assert.ok(l.ruleId && l.quote, JSON.stringify(l));
    assert.equal(got.pdf.pageCount, value.pageCount, JSON.stringify(got.pdf));
    assert.match(got.pdf.url, new RegExp(`^app://pdf/${value.build}/`));
  }
  assert.deepEqual(out.exhibits['aff-state-11'].result.value.contents, { firstPage: 15, pageCount: 1 });
  assert.equal(out.exhibits['aff-state-10'].result.value.contents, null);
});

// The Deadlines screen of build issue 204: moment 4's steps, as docs/building.md gives
// them, and each state of the screen the run read.

const STAFF = { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' };
const LAWYER = { id: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' };
const says = (user) => `Acting as ${user.name} (${user.role}).`;
const CAPTION = (n) => `Proposal ${n}: Statement of claim served, in Singapore, originating claim served in Singapore`;

// What the Deadlines screen shows equals its view of what readDeadlines gave
// (app/renderer/deadlines.js): the list of proposals, the calendar's line, the
// proposal on show with each date, and the notes.
function showsTheDeadlines(shown, value, { matter, acting, selected = null }) {
  const v = deadlines.screenView(value, { matter, acting, selected });
  const marks = (d, ruleId) => [ruleId, d.status, d.flag, d.next].filter(Boolean);
  const rules = (title, list) => ({
    title,
    rules: list.map((x) => ({ n: x.n, texts: [`${x.title} ${[x.ruleId, x.label].filter(Boolean).join(', ')}. ${x.effect}`, ...(x.quote ? [x.source, x.quote] : []), ...(x.note ? [x.note] : [])], summary: x.quote ? ['Words and source'] : [] })),
  });
  assert.equal(shown.count, v.count);
  assert.deepEqual(
    shown.items,
    v.items.map((i) => ({ at: i.at, current: i.current, stop: i.current, name: i.name, entered: i.entered, title: i.title, dates: i.dates.map((d) => ({ document: d.document, date: d.date, marks: marks(d, d.ruleId) })) })),
  );
  assert.equal(shown.calendar, `${v.calendar[0]} ${v.calendar[1]}`);
  assert.deepEqual(
    shown.detail,
    v.detail && {
      caption: v.detail.caption,
      service: v.detail.service,
      dates: v.detail.dates.map((d) => ({
        id: d.id,
        labelled: d.id,
        document: d.document,
        date: d.date,
        marks: marks(d),
        facts: [...d.facts, ...(d.action ? [['Action', d.action.label]] : d.actionNote ? [['Action', d.actionNote]] : [])],
        controls: d.action ? [d.action.id] : [],
        words: [d.words.source, d.words.quote, ...(d.words.note ? [d.words.note] : [])],
        rules: [rules('Time rules', d.rules), ...(d.extensionRules ? [rules('Time rules of the extension', d.extensionRules)] : [])],
        notes: d.notes,
      })),
    },
  );
  assert.deepEqual(shown.notes, v.notes);
  assert.equal(shown.beside, true, 'the detail does not lie beside the list');
  return v;
}

test('moment 4 on the Deadlines screen: service at 17:30 moves the day of service, the staff user reads "Only a lawyer can confirm" and has no button, the lawyer has Confirm and confirms, a Christmas Day end is flagged confirm with the next working day beside it and is not moved, and at each step the screen shows its view of what the engine gave (build issue 204, cases 4 to 7)', { skip: SKIP }, async () => {
  const { out, matter } = await result();
  const d = out.deadlines;
  assert.equal(d.focusAfterOpen, 'deadlines-title');
  for (const [name, shown] of [['T4.2', d.lateShown], ['T4.5', d.christmasShown]]) assert.equal(shown, true, `the proposal of ${name} never showed: ${JSON.stringify(shown)}`);
  for (const step of [d.late, d.confirmed, d.christmas]) assert.equal(step.result.ok, true, JSON.stringify(step.result.error));
  // The switch to the lawyer made no read, so its screen is drawn from the reading before it.
  assert.deepEqual(d.lawyer.calls, ['switchUser']);
  for (const [step, value, acting] of [[d.late, d.late.result.value, STAFF], [d.lawyer, d.late.result.value, LAWYER], [d.confirmed, d.confirmed.result.value, LAWYER], [d.christmas, d.christmas.result.value, LAWYER]]) {
    showsTheDeadlines(step.shown, value, { matter, acting });
    assert.deepEqual(step.shown.states, ['deadlines-proposal']);
  }
  // The form shows the fields its trigger takes, and no other.
  assert.equal(d.late.shown.trigger, 'statement-of-claim');
  assert.deepEqual(d.late.shown.fields, ['deadlines-served-date-field', 'deadlines-served-time-field', 'deadlines-where-field', 'deadlines-claim-where-field']);
  // "The date moves": served on Mon 2 Nov 2026 at 17:30, deemed served the day after.
  const late = d.late.result.value.proposals[0];
  assert.equal(late.service.display, 'Tue 3 Nov 2026');
  assert.deepEqual(late.rows.map((r) => [r.ruleId, r.display, r.status]), [
    ['TIME-NOI-SG', 'Tue 17 Nov 2026', 'Proposed'],
    ['TIME-DEF-SG', 'Tue 24 Nov 2026', 'Proposed'],
  ]);
  assert.equal(d.late.shown.detail.caption, CAPTION(1));
  assert.deepEqual(d.late.shown.detail.service.slice(0, 3), [
    ['Entered', '2026-11-02 17:30'],
    ['Deemed served', 'Tue 3 Nov 2026'],
    ['After 5 pm', 'Served at 17:30, after 5 pm: deemed served on Tue 3 Nov 2026, the following day.'],
  ]);
  assert.equal(d.late.shown.status, 'Proposed 2 dates.');
  // As the staff user each date's Action says only a lawyer can confirm, and
  // the detail holds no button, so no call is made (ruled on build issue 32, moment 4).
  assert.deepEqual(d.late.shown.detail.dates.map((x) => [x.id, x.facts.at(-1), x.controls]), [
    ['deadlines-date-1-TIME-NOI-SG', ['Action', 'Only a lawyer can confirm'], []],
    ['deadlines-date-1-TIME-DEF-SG', ['Action', 'Only a lawyer can confirm'], []],
  ]);
  assert.deepEqual(d.late.shown.buttons, []);
  // As the lawyer each date has its Confirm button.
  assert.deepEqual(d.lawyer.shown.buttons, [['confirm-1-TIME-NOI-SG', 'Confirm'], ['confirm-1-TIME-DEF-SG', 'Confirm']]);
  assert.deepEqual(d.lawyer.shown.detail.dates.map((x) => x.facts.at(-1)), [['Action', 'Confirm'], ['Action', 'Confirm']]);
  // The lawyer's Confirm: the status line says so, the date's heading takes
  // the focus and shows it, and the date's button is gone.
  assert.equal(d.lawyerConfirm, 'Notice of intention to contest or not contest: Tue 17 Nov 2026 is confirmed.');
  const confirmed = d.confirmed.result.value.proposals[0].rows[0];
  assert.equal(confirmed.status, 'Confirmed');
  assert.equal(confirmed.confirmedBy.name, 'Synthetic Lawyer One');
  assert.deepEqual(d.confirmed.shown.buttons, [['confirm-1-TIME-DEF-SG', 'Confirm']]);
  assert.deepEqual([d.confirmed.focus.id, d.confirmed.focus.shown, d.confirmed.focus.inView], ['deadlines-date-1-TIME-NOI-SG', true, true], JSON.stringify(d.confirmed.focus));
  assert.equal(d.confirmed.shown.detail.dates[0].marks[0], 'Confirmed');
  // The Christmas Day end: flagged confirm, the next working day beside it, and not moved.
  const notice = d.christmas.result.value.proposals[1].rows[0];
  assert.deepEqual([notice.display, notice.status, notice.nextWorkingDayDisplay, notice.confirm.map((c) => c.ruleId)], ['Fri 25 Dec 2026', 'Proposed', 'Mon 28 Dec 2026', ['TIME-NONCOURT']]);
  const christmas = d.christmas.shown.detail.dates[0];
  assert.equal(d.christmas.shown.detail.caption, CAPTION(2));
  assert.deepEqual([christmas.document, christmas.date, christmas.marks], ['Notice of intention to contest or not contest', 'Fri 25 Dec 2026', ['Proposed', 'confirm', 'Next working day Mon 28 Dec 2026']]);
  assert.deepEqual(christmas.facts.filter(([term]) => term === 'Next working day'), [['Next working day', 'Mon 28 Dec 2026']]);
  assert.match(new Map(christmas.facts).get('Flag'), /^confirm: TIME-NONCOURT: Fri 25 Dec 2026 is a non-court day \(Christmas Day\)\. The date is not moved\. The next working day is Mon 28 Dec 2026\.$/m);
  // The list holds both proposals, the new one on show, with the same date and marks.
  assert.deepEqual(d.christmas.shown.items.map((i) => [i.at, i.name, i.current]), [['deadlines-item-1', 'Proposal 1', false], ['deadlines-item-2', 'Proposal 2', true]]);
  assert.deepEqual(d.christmas.shown.items[1].dates[0], { document: 'Notice of intention to contest or not contest', date: 'Fri 25 Dec 2026', marks: ['TIME-NOI-SG', 'Proposed', 'confirm', 'Next working day Mon 28 Dec 2026'] });
  for (const step of [d.late, d.confirmed, d.christmas]) {
    for (const p of step.result.value.proposals) for (const r of p.rows) assert.ok(r.ruleId && r.quote, JSON.stringify(r));
  }
});

test('the demo-mode notice is on show in every state of the Deadlines screen, under its title, and names the acting user and role as the top bar does: with no matter open, with no proposal, with a proposal refused, with one being made, and with the proposals of moment 4 as the staff user and as the lawyer, and every text of each state meets WCAG AA (build issue 204, case 1)', { skip: SKIP }, async () => {
  const { out } = await result();
  const d = out.deadlines;
  const notice = (acting) => ({ shown: true, within: 'deadlines', underTitle: true, title: 'Demo mode for deadlines', banner: BANNER, note: null, acting });
  const readable = (name, texts) => {
    for (const where of ['deadlines-title', 'demo-title', 'demo-banner', 'demo-acting']) assert.ok(texts.some((t) => t.where === where), `${name}: no text of ${where}`);
    assert.deepEqual(contrastProblems(texts), [], name);
  };
  // No matter open: no lock is read and nobody acts, and the notice says both.
  const none = out.deadlinesNone;
  assert.deepEqual([none.focusAfterOpen, none.shell.screens], ['deadlines-title', ['deadlines']]);
  assert.deepEqual(none.shown.states, ['deadlines-none']);
  assert.deepEqual(none.shown.notice, { ...notice('Open a matter folder to choose who the app acts as.'), banner: 'The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.' });
  // It lists nothing, and opening it asked the main process for nothing.
  assert.deepEqual([none.shown.items, none.shown.calendar, none.shown.detail, none.asked], [[], null, null, []]);
  readable('no matter open', none.texts);
  // The demo matter, each state in the order the run made it.
  for (const [name, shown] of [['empty', d.emptyShown], ['failed', d.failedShown], ['working', d.workingShown]]) assert.equal(shown, true, `the ${name} state never showed: ${JSON.stringify(shown)}`);
  for (const [name, step, states, user] of [
    ['no proposal', d.empty, ['deadlines-empty'], STAFF],
    ['a proposal refused', d.failed, ['deadlines-failed', 'deadlines-empty'], STAFF],
    ['a proposal being made', d.working, ['deadlines-working', 'deadlines-empty'], STAFF],
    ['a proposal, as staff', d.late, ['deadlines-proposal'], STAFF],
    ['a proposal, as the lawyer', d.lawyer, ['deadlines-proposal'], LAWYER],
    ['a date confirmed', d.confirmed, ['deadlines-proposal'], LAWYER],
    ['two proposals', d.christmas, ['deadlines-proposal'], LAWYER],
  ]) {
    assert.deepEqual(step.shown.states, states, name);
    assert.deepEqual(step.shown.notice, notice(says(user)), name);
    assert.deepEqual([step.acting.acting, step.acting.actingShown], [says(user), true], name);
    readable(name, step.texts);
  }
  // No proposal: the matter holds none, and the list says so.
  assert.deepEqual([d.empty.result.ok, d.empty.result.value.proposals], [true, []]);
  assert.deepEqual([d.empty.shown.count, d.empty.shown.items, d.empty.shown.busy], ['0', [], 'false']);
  // Refused: the form as the page starts it holds no date, so the screen asks
  // for no proposal and says what to enter above the empty state, in the
  // screen's own words. The field is marked and holds the focus, in view.
  const enter = deadlines.missingField(views.proposalForm(null));
  assert.deepEqual(enter, { field: 'servedDate', text: 'Enter the date of service.' });
  assert.equal(d.failed.asked, 0);
  assert.deepEqual(d.failed.shown.failed, ['No dates were proposed', enter.text]);
  assert.deepEqual([d.failed.shown.status, d.failed.shown.busy, d.failed.shown.items], [enter.text, 'false', []]);
  assert.deepEqual(d.failed.shown.marked, [['deadlines-served-date', 'deadlines-failed-text']]);
  assert.deepEqual([d.failed.focus.id, d.failed.focus.shown, d.failed.focus.inView], ['deadlines-served-date', true, true], JSON.stringify(d.failed.focus));
  // The form filled from the saved input is marked no longer.
  assert.deepEqual(d.working.shown.marked, []);
  // Being made: the screen and the status line say so, and Enter again asks
  // for no second proposal.
  assert.deepEqual([d.working.shown.working, d.working.shown.status, d.working.shown.busy], ['Proposing the dates.', 'Proposing the dates.', 'true']);
  assert.equal(d.working.asked, 1);
  // Nor did one come late: once the proposal is on show the page has asked for one, and the matter holds one.
  assert.equal(d.late.asked, 1);
  assert.equal(d.late.result.value.proposals.length, 1);
  // The proposal that followed cleared the refusal.
  assert.deepEqual(d.late.shown.failed, ['', '']);
});

test("no element of the Deadlines screen has the signal colour or its wash, in any of its states: with no matter open, with no proposal, with a proposal refused, with one being made, as the staff user, as the lawyer, with a date confirmed and with two proposals (build issue 204, and build issue 201's ruling 3)", { skip: SKIP }, async () => {
  const { out } = await result();
  const { tokens } = out.first;
  assert.deepEqual([tokens.signal, tokens.wash], ['#c2410c', '#fff3ed']);
  // Each state's reading is of the page's own colours (the ink is among them), and names no use of the signal colour.
  assert.deepEqual(deadlineColourProblems(out, tokens), []);
});

test("the demo-mode notice is the Deadlines screen's own, so no other screen shows a text of it and the top bar holds none of it, and the top bar's list of users shows as its choice the one its line says is acting, or the Windows user when no user acts (build issue 204, cases 2 and 3, ruling 2)", { skip: SKIP }, async () => {
  const { out } = await result();
  const d = out.deadlines;
  const ofNotice = (texts) => texts.filter((t) => /^demo/.test(t.where)).map((t) => t.where);
  for (const [screen, texts] of [['matter, no matter open', out.first.texts], ['matter, an empty matter', out.emptyMatter.texts], ['matter, the demo matter', out.matter.texts], ...['bundle', 'check', 'exhibits', 'panel', 'licences'].map((s) => [s, out[s].texts])]) {
    assert.deepEqual(ofNotice(texts), [], screen);
    // The screen is read with the top bar, which says who acts once a matter is open.
    assert.equal(texts.some((t) => t.where === 'acting'), screen !== 'matter, no matter open', screen);
  }
  assert.deepEqual([...new Set(ofNotice(d.texts))].sort(), ['demo-acting', 'demo-banner', 'demo-title']);
  const readings = [['no matter open', out.first.acting], ['Deadlines, no matter open', out.deadlinesNone.acting], ['an empty matter', out.emptyMatter.acting], ['the demo matter', out.matter.acting], ...['empty', 'failed', 'working', 'late', 'lawyer', 'confirmed', 'christmas'].map((step) => [`Deadlines, ${step}`, d[step].acting])];
  for (const [name, top] of readings) {
    // The top bar: the mark (build issue 206), the tagline, the release marker, the acting user and the switch.
    assert.deepEqual(top.topBar, ['logo-mark', 'tagline', 'release-marker', 'acting', 'acting-user', 'switch-user'], name);
    // The list has one choice. It is the Windows user, which cannot be chosen,
    // unless the line beside it names that choice as acting.
    const chosen = top.users.filter((u) => u.selected);
    assert.equal(chosen.length, 1, `${name}: ${JSON.stringify(top.users)}`);
    if (chosen[0].text === 'The Windows user') {
      // With no matter open the line is empty, and with one open it says so.
      assert.equal(top.acting, name.endsWith('no matter open') ? '' : 'Acting as the Windows user.', name);
      assert.deepEqual([chosen[0].disabled, top.canSwitch], [true, false], name);
    } else {
      assert.equal(top.acting, `Acting as ${chosen[0].text}.`, name);
      assert.equal(top.users.some((u) => u.text === 'The Windows user'), false, name);
    }
    assert.equal(top.actingShown, top.acting !== '', name);
  }
  // With no matter open the top bar names nobody, and the list is off.
  for (const top of [out.first.acting, out.deadlinesNone.acting]) assert.deepEqual([top.acting, top.users, top.listOn, top.canSwitch], ['', [{ text: 'The Windows user', selected: true, disabled: true }], false, false]);
  // The demo matter: the list is the view of the matter's users, with the
  // acting one chosen, before the switch and after it.
  assert.equal(d.users.ok, true, JSON.stringify(d.users.error));
  assert.deepEqual(d.users.value.acting, STAFF);
  const options = (acting) => views.userOptions(d.users.value.state.users, acting).map((o) => ({ text: o.text, selected: o.selected, disabled: Boolean(o.disabled) }));
  for (const [name, top, user] of [['the demo matter', out.matter.acting, STAFF], ['empty', d.empty.acting, STAFF], ['late', d.late.acting, STAFF], ['lawyer', d.lawyer.acting, LAWYER], ['christmas', d.christmas.acting, LAWYER]]) {
    assert.deepEqual([top.acting, top.users, top.listOn, top.canSwitch], [says(user), options(user), true, true], name);
    // In the list's own words, whatever the view gave: the demo's two users, and the acting one alone as the choice.
    assert.deepEqual(top.users.map((u) => u.text).sort(), ['Synthetic Lawyer One (lawyer)', 'Synthetic Staff One (staff)'], name);
    assert.deepEqual(top.users.filter((u) => u.selected).map((u) => u.text), [`${user.name} (${user.role})`], name);
  }
});

test("nothing in the run lifts the live-use lock: after the lawyer's Confirm, after the last proposal and at the run's end the lock is on and the notice shows its banner, the Deadlines screen made only its own calls and the switch, no call the run asked for is named for a lock, and the matter holds one confirmation and no event of a lock (build issue 204, case 8 and ruling 5)", { skip: SKIP }, async () => {
  const { out, matter } = await result();
  const d = out.deadlines;
  const ON = { lifted: false, banner: BANNER, note: null, record: null };
  for (const step of [d.confirmed, d.christmas]) {
    assert.deepEqual(step.result.value.lock, ON);
    assert.equal(step.shown.notice.banner, BANNER);
  }
  assert.equal(out.lock.ok, true, JSON.stringify(out.lock.error));
  assert.deepEqual(out.lock.value.lock, ON);
  assert.deepEqual(d.calls, ['confirmDeadline', 'readDeadlines', 'recordProposal', 'switchUser']);
  assert.ok(out.asked.includes('confirmDeadline') && out.asked.length >= 10, out.asked.join());
  assert.deepEqual(out.asked.filter((name) => /lift|lock/i.test(name)), []);
  const folder = path.join(matter, '.court-bundler', 'events');
  const events = fs.readdirSync(folder).map((f) => JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')).type);
  assert.equal(events.filter((type) => type === 'deadline.confirm').length, 1, events.join());
  assert.equal(events.filter((type) => type === 'deadline.propose').length, 2, events.join());
  assert.deepEqual(events.filter((type) => /lock|lift/i.test(type)), []);
});

test('the list of proposals is one stop by keyboard: Tab enters it at the proposal on show, the arrow keys move the focus through it, stop at its ends and show nothing, Enter shows the proposal that holds the focus and keeps the focus on it, Tab leaves the list in one press and Shift+Tab comes back to the proposal on show, the tour of the screen stops on the switch, the list and the controls of the detail, and the focus shows at every stop of the list (build issue 204, case 12 and ruling 9)', { skip: SKIP }, async () => {
  const { out } = await result();
  const l = out.deadlines.list;
  const [first, second] = ['deadlines-item-1', 'deadlines-item-2'];
  const at = (stop) => [stop.focus.id, stop.current, stop.stops, stop.caption];
  // Tab reaches the list at the proposal on show, the second.
  assert.deepEqual(at(l.entered), [second, [second], [second], CAPTION(2)]);
  // Up to the first and once more, which stays. The detail still shows the second.
  assert.deepEqual(l.up.map(at), [[first, [second], [second], CAPTION(2)], [first, [second], [second], CAPTION(2)]]);
  // Enter shows the first, which keeps the focus and is now the list's stop.
  assert.deepEqual(at(l.chosen), [first, [first], [first], CAPTION(1)]);
  // Down to the second and once more, which stays. The detail still shows the first.
  assert.deepEqual(l.down.map(at), [[second, [first], [first], CAPTION(1)], [second, [first], [first], CAPTION(1)]]);
  // Tab leaves the list in one press, and Shift+Tab comes back at the proposal on show.
  assert.equal(l.left.id, 'deadlines-read');
  assert.deepEqual(at(l.back), [first, [first], [first], CAPTION(1)]);
  for (const f of [l.entered.focus, ...l.up.map((s) => s.focus), l.chosen.focus, ...l.down.map((s) => s.focus), l.left, l.back.focus]) assert.deepEqual([f.shown, f.inView], [true, true], JSON.stringify(f));
  // The tour of the screen (its focus at every stop is judged with the other
  // screens' tours): Tab stops on the list of users and the switch, on the
  // list at its one stop, and in the detail on the Confirm that is left and on
  // the words of a time rule.
  const { back, forward } = out.deadlines.tour;
  const stops = [...back, ...forward].map((f) => f.id);
  for (const id of ['acting-user', 'switch-user', 'deadlines-saved', 'deadlines-propose', first, 'deadlines-read', 'confirm-1-TIME-DEF-SG', 'Words and source']) assert.ok(stops.includes(id), `Tab did not stop on ${id}: ${stops.join()}`);
  assert.deepEqual([...new Set(stops.filter((id) => id.startsWith('deadlines-item-')))], [first]);
});

test('moment 5: the data panel, opened and read again by keyboard, shows where the data lives, the files the moments wrote with their hashes in its list, no file opened until one is pressed and that one open still after the next read, the checksum check, and nothing blocked, as its view makes it', { skip: SKIP }, async () => {
  const { out, matter } = await result();
  const p = out.panel;
  assert.equal(p.focusAfterOpen, 'panel-title');
  assert.equal(p.result.ok, true, JSON.stringify(p.result.error));
  const f = p.result.value;
  const v = shownPanel(f);
  for (const key of ['where', 'electron', 'blockedCount', 'blocked', 'mainBlockedCount', 'mainBlocked', 'filesCount']) assert.deepEqual(p.shown[key], v[key], key);
  // The list holds each file with its size, its time and its whole hash. A
  // read opens no file. The first, opened by keyboard, shows its full path in
  // the detail, and is the open one still after the read that follows (build issue 203).
  assert.deepEqual(p.shown.files.map((i) => i.parts), f.files.map((x) => [x.file, sized(x.size), x.modified, x.sha256]));
  assert.deepEqual([p.shown.files.filter((i) => i.current).map((i) => i.id), p.shown.files.filter((i) => i.stop).map((i) => i.id), p.shown.opened, p.shown.note], [[], ['file-0'], null, '']);
  const first = f.files[0];
  assert.deepEqual(p.first.files.filter((i) => i.current).map((i) => i.id), ['file-0']);
  assert.deepEqual(p.again.shown.opened, p.first.opened);
  assert.deepEqual(p.first.opened, { name: first.file.split('/').pop(), facts: [['File', path.join(matter, ...first.file.split('/'))], ['Written', first.modified], ['Size', sized(first.size)], ['SHA-256', first.sha256]] });
  assert.equal(f.where.matter, matter);
  assert.equal(f.where.output, path.join(matter, 'court-bundler-output'));
  assert.equal(f.electronCheck.result, "matches the pinned hash of Electron's electron.exe");
  // Every PDF the moments built is listed, with its SHA-256.
  const built = [...['state-agreed', 'state-disputed'].map((n) => out.bundle[n].result.value.files.pdf), ...['aff-state-11', 'aff-state-10'].map((n) => out.exhibits[n].result.value.files.pdf)];
  const listed = new Map(f.files.map((x) => [x.file, x.sha256]));
  for (const pdf of built) assert.match(listed.get(`court-bundler-output/${path.basename(pdf)}`) || '', /^[0-9a-f]{64}$/, pdf);
  assert.equal(p.shown.blockedCount, "0 requests blocked by the session's filter.");
  assert.equal(p.shown.mainBlockedCount, '0 calls stopped in the main process.');
});

test("the bundle screen's Order list by keyboard (ruled on build issue 30, R2, R5 and S1): document 3 moved down keeps the focus on its Move down and says where it went, a move past the heading and the first row's Move up each say why they cannot, the built index follows the list, and a date changed with the arrow keys asks the engine again and says so", { skip: SKIP }, async () => {
  const { out } = await result();
  const r = out.reorder;
  const C = "Claimant's Documents";
  const D = "Defendant's Documents";
  // Moment 1 built state-disputed in the proposed order, documents 1 to 8.
  const descriptions = out.bundle['state-disputed'].result.value.record.entries.map((e) => e.description);
  const texts = (ids) => ids.map((id) => `Document ${id}: ${descriptions[id - 1]}`);
  const sectionOf = (id) => (id <= 4 ? C : D);
  assert.deepEqual(r.proposal, { ok: true, value: { order: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id, section: sectionOf(id) })) } });
  // The harness's wait for the eight rows gives { timedOut, last } if they
  // never came.
  assert.ok(Array.isArray(r.proposed), `the Order list never showed 8 rows: ${JSON.stringify(r.proposed)}`);
  // The rows under the engine's two headings, numbered on across them.
  assert.deepEqual(r.proposed.map((row) => [row.heading, row.no, row.text]), texts([1, 2, 3, 4, 5, 6, 7, 8]).map((t, i) => [sectionOf(i + 1), i + 1, t]));
  // A move is not offered from the first row up, from the last row down, nor
  // past the heading between the sections, each with its reason.
  const reason = { up: { 1: 'Document 1 is first, so it cannot move up.', 5: "Document 5 is the first of Defendant's Documents, so it cannot move up." }, down: { 4: "Document 4 is the last of Claimant's Documents, so it cannot move down.", 8: 'Document 8 is last, so it cannot move down.' } };
  assert.deepEqual(r.proposed.map((row) => [row.up, row.down]), [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ['up', 'down'].map((way) => [`order-${way}-${id}`, reason[way][id] ? 'true' : null, reason[way][id] || ''])));
  const moved = [1, 2, 4, 3, 5, 6, 7, 8];
  assert.deepEqual([r.moved.status, r.moved.focus], ['Document 3 is now 4 of 8.', 'order-down-3']);
  assert.deepEqual([r.moved.focusShown.shown, r.moved.focusShown.inView], [true, true], JSON.stringify(r.moved.focusShown));
  assert.deepEqual(r.moved.order.map((row) => row.text), texts(moved));
  // Enter again on the same button: document 3 is now the last of its section.
  assert.deepEqual([r.pastHeading.status, r.pastHeading.focus], ["Document 3 is the last of Claimant's Documents, so it cannot move down.", 'order-down-3']);
  assert.deepEqual(r.pastHeading.order.map((row) => row.text), texts(moved));
  assert.deepEqual([r.refused.status, r.refused.focus], ['Document 1 is first, so it cannot move up.', 'order-up-1']);
  assert.deepEqual(r.refused.order.map((row) => row.text), texts(moved));
  assert.equal(r.built.result.ok, true, JSON.stringify(r.built.result.error));
  assert.deepEqual(r.built.result.value.record.entries.map((e) => e.description), moved.map((id) => descriptions[id - 1]));
  showsTheView(r.built.shown, views.bundleView(r.built.result.value), tallied(views.bundleView(r.built.result.value)));
  // The arrow key changed the first document's date, the engine proposed the
  // order again from the form as shown, the list shows it, and the move is gone.
  assert.equal(r.again.status, views.reproposedText, JSON.stringify(r.again));
  assert.notEqual(r.again.dates[0], '2026-04-01');
  assert.equal(r.again.proposal.ok, true, JSON.stringify(r.again.proposal.error));
  const again = r.again.proposal.value.order;
  const documents = r.again.dates.map((date, i) => ({ id: i + 1, date, party: r.again.parties[i] }));
  assert.deepEqual(again, bundleEngine.indexOrder({ bundle: 'disputed', documents }).map((d) => ({ id: Number(d.id), section: d.section })));
  assert.deepEqual(r.again.order.map((row) => [row.heading, row.text]), again.map((x) => [x.section, texts([x.id])[0]]));
  const at = (id) => again.findIndex((x) => x.id === id);
  assert.ok(at(3) < at(4), JSON.stringify(again));
});

test('a Bundle or Exhibit set form with changes no build has used shows a line in the form before "Fill the form" or "New exhibit set" replaces it, which says what is lost and takes the focus to "Keep the form"; Enter there keeps the changes, "Discard the changes" goes on, and with no change "Fill the form" goes on at once (build issue 220, ruling 12)', { skip: SKIP }, async (t) => {
  const { out } = await result();
  const f = out.forms;
  const BUTTONS = ['Keep the form', 'Discard the changes'];
  // The Order step left the first date changed by the arrow keys and not built.
  assert.equal(f.before.columns.kind, 'disputed', JSON.stringify(f.before));
  assert.deepEqual([f.asked.shown, f.asked.says, f.asked.buttons, f.asked.focus, f.asked.name], [true, working.BUILD.bundle.unsaved('state-disputed'), BUTTONS, 'bundle-unsaved-keep', 'state-disputed'], JSON.stringify(f.asked));
  assert.deepEqual([f.asked.focusShown.shown, f.asked.focusShown.inView], [true, true], JSON.stringify(f.asked.focusShown));
  assert.deepEqual(f.asked.dates, f.before.dates, 'the form changed before the line was answered');
  assert.deepEqual(contrastProblems(f.asked.texts), [], 'the Bundle screen with the line on show');
  assert.deepEqual([f.kept.shown, f.kept.focus, f.kept.dates], [false, 'bundle-fill', f.before.dates], JSON.stringify(f.kept));
  assert.deepEqual([f.discarded.shown, f.discarded.focus, f.discarded.name, f.discarded.status], [false, 'bundle-fill', 'state-disputed', 'The form holds the saved inputs.'], JSON.stringify(f.discarded));
  assert.notDeepEqual(f.discarded.dates, f.before.dates, 'the saved dates were not put back');
  // With no change since the fill, "Fill the form" goes on at once.
  assert.deepEqual([f.unchanged.shown, f.unchanged.focus, f.unchanged.status], [false, 'bundle-fill', 'The form holds the saved inputs.'], JSON.stringify(f.unchanged));
  const e = [f.exhibitsAsked, f.exhibitsKept, f.exhibitsDiscarded];
  assert.notEqual(f.exhibitsAsked.oath, f.oath, 'the oath was not changed with the arrow keys');
  assert.deepEqual([e[0].shown, e[0].says, e[0].buttons, e[0].focus, e[0].focusShown.shown], [true, working.BUILD.exhibits.unsaved(null), BUTTONS, 'exhibits-unsaved-keep', true], JSON.stringify(e[0]));
  assert.deepEqual(contrastProblems(e[0].texts), [], 'the Exhibit set screen with the line on show');
  assert.deepEqual([e[1].shown, e[1].focus, e[1].oath], [false, 'exhibits-new', f.exhibitsAsked.oath], JSON.stringify(e[1]));
  assert.deepEqual([e[2].shown, e[2].name, e[2].status, e[2].rows], [false, 'New exhibit set', 'The form is empty.', 0], JSON.stringify(e[2]));
  t.diagnostic(`the first Description field is ${f.disputed.description} px wide at the size the moments run at`);
});

test("the Bundle form shows Party on a disputed bundle and \"Authenticity disputed by\" on an agreed one, and a Party changed with the arrow keys comes back when the kind is made agreed and disputed again (build issue 220, ruling 12)", { skip: SKIP }, async () => {
  const { out } = await result();
  const f = out.forms;
  const HEAD = ['No.', 'File', 'Description', 'Date', 'Original/Copy'];
  const shown = (cells) => [...new Set(cells.map((c) => c.shown))];
  for (const c of [f.disputed, f.partyChanged, f.back]) {
    assert.deepEqual([c.kind, c.head, shown(c.party), shown(c.authenticity)], ['disputed', [...HEAD, 'Party', ''], [true], [false]], JSON.stringify(c));
  }
  assert.deepEqual([f.agreed.kind, f.agreed.head, shown(f.agreed.party), shown(f.agreed.authenticity)], ['agreed', [...HEAD, 'Authenticity disputed by', ''], [false], [true]], JSON.stringify(f.agreed));
  assert.notEqual(f.partyChanged.party[0].value, f.disputed.party[0].value, 'the arrow keys did not change the first Party');
  assert.deepEqual(f.agreed.party, f.partyChanged.party.map((p) => ({ ...p, shown: false })), 'a hidden Party was not kept');
  assert.deepEqual(f.back.party, f.partyChanged.party, 'the Party did not come back');
});

test('a disputed bundle made agreed, with the Party of each row still in its hidden field, is built: the build is sent no Party, the engine does not refuse it for one, and the Party is still in its field afterwards (review-220, R1)', { skip: SKIP }, async () => {
  const { out } = await result();
  const b = out.forms.agreedBuild;
  assert.ok(!b.settled || !b.settled.timedOut, `the build of the agreed bundle never finished: ${JSON.stringify(b.settled)}`);
  assert.ok(b.request, 'the page made no buildBundle call');
  assert.equal(b.request.bundle, 'agreed');
  assert.ok(b.request.documents.length >= 2, JSON.stringify(b.request.documents));
  assert.deepEqual(b.request.documents.filter((d) => 'party' in d), [], 'the build was sent a Party the form hides');
  assert.equal(b.result.ok, true, JSON.stringify(b.result.error));
  assert.match(b.status, /^Built .+\.pdf\.( \d+ checks? fails?\.)?$/);
  assert.deepEqual(b.columns.party, out.forms.agreed.party, 'the build changed what the hidden Party holds');
  assert.deepEqual(b.columns.party.map((c) => c.shown), b.columns.party.map(() => false));
});

test('on every screen of the five moments, and on the Licences screen, the focus moves in reading order, Shift+Tab back to the first control and Tab on to the last, passes the rail as one stop at the open screen, and always shows and lies in view, in the work area for a control of the open screen, with the page itself never scrolled', { skip: SKIP }, async () => {
  const { out } = await result();
  // A list of build issue 203 is one stop of the way, as the rail is, and its detail the next.
  for (const name of ['bundle', 'check', 'exhibits', 'deadlines', 'panel', 'licences']) {
    const { titleFocus, tour } = out[name];
    // The heading a screen opens on shows its focus too.
    assert.deepEqual([titleFocus.shown, titleFocus.inView], [true, true], `${name}: ${JSON.stringify(titleFocus)}`);
    const { count, back, forward } = tour;
    assert.ok(count > 2, `${name}: ${count}`);
    // Each stop shows its focus, lies in view, and is not under the top bar.
    for (const f of [...back, ...forward]) assert.deepEqual(f && [f.shown, f.inView, f.belowHeader], [true, true, true], `${name}: ${JSON.stringify(f)}`);
    // A list or a detail that Tab stops on draws its ring inside its box,
    // where the work area's edge does not cut it off (build issue 220, the audit).
    for (const f of [...back, ...forward].filter((x) => x.isPane)) assert.ok(f.ringOffset < 0, `${name}: ${JSON.stringify(f)}`);
    // The top bar and the rail do not scroll (build issue 201): only the work area does, so
    // the page itself stays at its top, and the top bar's foot stays where it
    // was. This takes the place of the scroll padding the page set when its
    // header lay over a page that scrolled (build issue 44).
    for (const f of [...back, ...forward]) {
      assert.equal(f.why.pageScrolled, 0, `${name}: the page scrolled ${f.why.pageScrolled} px (${JSON.stringify(f)})`);
      assert.equal(f.why.header, forward[0].why.header, `${name}: the top bar's foot moved (${JSON.stringify(f)})`);
    }
    // The rail is one stop of the way, and it is the open screen's item (ruling 7).
    assert.deepEqual(forward.filter((f) => f.inRail).map((f) => f.id), [`show-${name}`], name);
    // Back: each step one control earlier, to the first. On: from the first,
    // each step the next, to the last. A step stays on a control only within a
    // date or time input, which Tab crosses field by field.
    const steps = (stops, by) => {
      const at = stops.map((f) => f.at);
      for (let i = 1; i < stops.length; i += 1) {
        const within = at[i] === at[i - 1] && ['date', 'time'].includes(stops[i].type);
        assert.ok(within || at[i] === at[i - 1] + by, `${name}: ${JSON.stringify(at)} at ${i}`);
      }
      return at;
    };
    assert.equal(steps(back, -1).at(-1), 0, name);
    const on = steps([{ at: 0 }, ...forward], 1);
    assert.equal(on.at(-1), count - 1, `${name}: ${JSON.stringify(on)}`);
    assert.deepEqual([...new Set(on)], Array.from({ length: count }, (_, i) => i), name);
  }
});

test('each status is drawn with one marker on every screen of the five moments, each marker carries its status, and the statuses are drawn apart (build issue 220, ruling 4)', { skip: SKIP }, async () => {
  const { out } = await result();
  const byScreen = Object.fromEntries(['bundle', 'check', 'exhibits', 'deadlines', 'panel'].map((name) => [name, out[name].markers]));
  // The Check report's counts and lines, the built bundle's check lines and the proposed dates are on show where the moments end.
  for (const name of ['bundle', 'check', 'deadlines']) assert.ok(byScreen[name] && byScreen[name].length, `${name}: no marker was read (${JSON.stringify(byScreen[name])})`);
  // A fact whose value fails, read while the run marks it a fail: a build's
  // tally of its checks and the checksum check (review-220, F7). Each was read
  // with its mark, as a fail, and is judged with the rest.
  const facts = { 'bundle tally': out.bundle.fail.tally.markers, 'exhibits tally': out.exhibits.fail.tally.markers, 'panel checksum': out.panel.checksum.markers };
  for (const [name, markers] of Object.entries(facts)) assert.equal((markers || []).filter((m) => m.fact && m.status === 'fail').length, 1, `${name}: ${JSON.stringify(markers)}`);
  Object.assign(byScreen, facts);
  assert.deepEqual(markerProblems(byScreen), [], JSON.stringify(byScreen));
});

test("the heading of every state the run read, on every screen, is drawn in the one look of a state and not as a label, the Deadlines detail's states among them (build issue 220, ruling 4, and review-220 F1)", { skip: SKIP }, async () => {
  const { out } = await result();
  const heads = stateHeadsOf(out);
  // The Deadlines detail's states, which a rule for a detail's headings drew as
  // labels (F1), and a state of each other kind of screen.
  for (const where of ['deadlines-none', 'deadlines-empty', 'deadlines-failed', 'matter-empty', 'bundle-empty', 'bundle-working', 'bundle-failed', 'exhibits-empty', 'check-empty', 'check-failed', 'panel-failed', 'licences-failed']) assert.ok(heads.some((x) => x.where === where), `no heading of #${where} was read: ${[...new Set(heads.map((x) => x.where))].join(', ')}`);
  assert.deepEqual(stateHeadProblems(heads), [], JSON.stringify(heads));
});

test("at each demo window size that a maximised window's page on the display holds, on each screen of the five moments, nothing is wider than the window or than the work area, the acting user, the rail and the status line are in view with the work area at its top and scrolled to its bottom, the demo-mode notice is in view on the Deadlines screen with the work area at its top and has no height on another screen, each screen fills the work area with its list and its detail scrolling on their own and the disclaimer one scroll below, and each size it does not hold is named and not run (build issue 32, step 4, and build issues 44, 201, 204 and 220)", { skip: SKIP }, async (t) => {
  const { out } = await result();
  // The sizes the harness ran are those the page of a maximised window on the
  // display it read holds, and at least one is (ruled on build issue 44, R2 and review F1).
  const { display, maximised, run, notRun } = out.layoutSizes;
  const chosen = sizesToRun(display, maximised);
  assert.deepEqual([run, notRun], [chosen.run, chosen.notRun]);
  for (const line of notRun) t.diagnostic(line);
  assert.ok(run.length, chosen.none);
  assert.deepEqual(out.layout.map((l) => `${l.width} ${l.height} ${l.screen}`), run.flatMap(([w, h]) => ['bundle', 'check', 'exhibits', 'deadlines', 'panel'].map((s) => `${w} ${h} ${s}`)));
  const inView = (b, l) => b.height > 0 && b.top >= 0 && b.bottom <= l.innerHeight && b.left >= 0 && b.right <= l.innerWidth;
  for (const l of out.layout) {
    const name = `${l.width} by ${l.height}, ${l.screen}`;
    const missed = notTaken(l, display.scaleFactor);
    assert.ok(!missed, missed);
    for (const at of [l.top, l.bottom]) {
      // Read at the size the page took, which Q1 lets differ by 1 px.
      assert.deepEqual([at.innerWidth, at.innerHeight], l.took, name);
      assert.ok(at.scrollWidth <= at.innerWidth, `${name}: the page is ${at.scrollWidth} px wide`);
      // The open screen fits the work area's width, so it scrolls one way only.
      assert.ok(at.workHolds <= at.workWidth, `${name}: the work area is ${at.workWidth} px wide and holds ${at.workHolds} px`);
      assert.equal(at.pageY, 0, `${name}: the page itself scrolled ${at.pageY} px`);
      assert.ok(inView(at.acting, at), `${name}: the acting user at ${JSON.stringify(at.acting)}, scrolled ${at.scrollY}`);
      assert.ok(inView(at.rail, at), `${name}: the rail at ${JSON.stringify(at.rail)}, scrolled ${at.scrollY}`);
      assert.ok(inView(at.status, at), `${name}: the status line at ${JSON.stringify(at.status)}, scrolled ${at.scrollY}`);
      // The demo-mode notice is the Deadlines screen's own (build issue 204, ruling 2): no
      // other screen draws it.
      if (l.screen !== 'deadlines') assert.equal(at.notice.height, 0, `${name}: the notice at ${JSON.stringify(at.notice)}`);
    }
    // On the Deadlines screen it lies under the title, so it is in view before
    // the work area is scrolled.
    if (l.screen === 'deadlines') assert.ok(inView(l.top.notice, l.top), `${name}: the notice at ${JSON.stringify(l.top.notice)}`);
    // Each screen fills the work area at its top, and its list and its detail
    // each scroll on their own inside it (build issue 220, ruling 3).
    assert.ok(Math.abs(l.top.main.top - l.top.work.top) <= 1 && Math.abs(l.top.main.height - l.top.work.height) <= 1, `${name}: the screen at ${JSON.stringify(l.top.main)} in the work area at ${JSON.stringify(l.top.work)}`);
    // Each screen of the five moments shows a list and a detail, the Check
    // report's side column among them (ruling 11, move 3, and review-220 F3).
    assert.ok(l.top.panes.length >= 2, `${name}: ${l.top.panes.length} panes were read (${JSON.stringify(l.top.panes)})`);
    if (l.screen === 'check') assert.ok(l.top.panes.some((p) => p.id === 'check-side'), `${name}: ${JSON.stringify(l.top.panes)}`);
    for (const p of l.top.panes) assert.equal(p.overflow, 'auto', `${name}: ${JSON.stringify(p)}`);
    // The disclaimer lies one scroll below the screen, so the reading at the
    // bottom is one the top bar and the rail had to stay in view for, and it
    // shows the disclaimer whole.
    assert.ok(l.bottom.scrollY > 0, `${name}: scrolled ${l.bottom.scrollY}`);
    assert.ok(l.bottom.disclaimer.top >= l.bottom.work.top - 1 && l.bottom.disclaimer.bottom <= l.bottom.work.bottom + 1, `${name}: the disclaimer at ${JSON.stringify(l.bottom.disclaimer)}`);
  }
  // The Deadlines screen, after moment 4's two proposals, holds more than a
  // pane shows at the smallest size, so that pane scrolls and the screen does not.
  const smallest = out.layout.filter((x) => x.screen === 'deadlines').sort((a, b) => a.height - b.height)[0];
  assert.ok(smallest.top.panes.some((p) => p.holdsMore), JSON.stringify(smallest.top.panes));
});

test('over the full keyboard run of the five moments, after demo-reset, every line of the diagnostic log is a call that succeeded, with no error code, and the proposal the Deadlines screen refused for its empty field wrote no line (build issue 32, step 5, and build issue 204)', { skip: SKIP }, async () => {
  const { dir } = await result();
  const lines = fs.readFileSync(path.join(dir, 'local', 'CourtBundler', 'logs', 'diagnostic.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(lines.length > 20, `${lines.length} lines`);
  // Moment 4's two proposals, and none for the form with no date.
  assert.equal(lines.filter((l) => l.call === 'recordProposal').length, 2);
  for (const l of lines) {
    assert.equal(l.ok, true, JSON.stringify(l));
    assert.equal(Object.hasOwn(l, 'code'), false, JSON.stringify(l));
  }
  // Each moment's calls are there: no moment was left out.
  const calls = new Set(lines.map((l) => l.call));
  for (const c of ['chooseMatter', 'buildBundle', 'runCheck', 'buildExhibitSet', 'recordProposal', 'confirmDeadline', 'panelFacts', 'showBuild']) assert.ok(calls.has(c), c);
});

test("the run's net log holds no URL request, no name lookup and no connect to a remote host, and nothing was blocked", { skip: SKIP }, async () => {
  const { out, netLog } = await result();
  const { log, truncated } = parseNetLog(fs.readFileSync(netLog, 'utf8'));
  assert.equal(truncated, false, 'the net log was cut off');
  const checked = checkNetLog(log);
  assert.deepEqual(checked.problems, []);
  assert.ok(checked.events > 0);
  assert.deepEqual(out.blockLog, []);
  assert.deepEqual(out.mainBlocked, []);
});
