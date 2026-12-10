'use strict';

// Which of the demo's window sizes the layout case of screens-electron.test.js
// runs on a display, judged against the page of a maximised window, and how it
// names the others (ruled on build issue 44, R2 and review F1), and when the page took a
// size, within 1 px where the display's pixels cannot give it exactly (Q1), and
// the switches CB_ELECTRON_ARGS may give (review F5). Plain Node, so CI runs it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SIZES, sizesToRun, allowance, notTaken, electronArgs, hiddenPage } = require('./screens-sizes');

const display = (width, height, scaleFactor = 1) => ({ workAreaSize: { width, height }, scaleFactor });

// The page a maximised window has on the display, as the harness measures it
// (ruled on build issue 44, review F1). The title bar and the taskbar make the sizes of
// screens-sizes.js a maximised page on the displays they came from, such as
// 1920 by 1001 in a work area of 1920 by 1032 at 100%.
const AREA = display(1920, 1032);
const MAXIMISED = [1920, 1001];

test('a maximised page that holds every size runs all five and names none', () => {
  assert.deepEqual(sizesToRun(display(2560, 1400), [2560, 1361]), { run: SIZES, notRun: [], none: null });
});

test("a maximised page of 1920 by 1001 runs four sizes, 1920 by 1001 among them, and names 1920 by 1080 with both pages, the work area and the scale", () => {
  const got = sizesToRun(AREA, MAXIMISED);
  assert.deepEqual(got.run, [[1366, 689], [1366, 768], [1536, 785], [1920, 1001]]);
  assert.deepEqual(got.notRun, ["not run: 1920 by 1080 needs a page larger than a maximised window's page of 1920 by 1001 (work area 1920 by 1032 at 100%)"]);
  assert.equal(got.none, null);
});

test('a size equal to the maximised page on a side runs, and one a pixel over on either side does not', () => {
  // 1366 by 768 equals the page on both sides, and 1366 by 689 on the width.
  assert.deepEqual(sizesToRun(AREA, [1366, 768]).run, [[1366, 689], [1366, 768]]);
  // 1920 by 1001 is a pixel over a page 1000 high, and a pixel over a page 1919 wide.
  assert.deepEqual(sizesToRun(AREA, [1920, 1000]).run, [[1366, 689], [1366, 768], [1536, 785]]);
  assert.deepEqual(sizesToRun(AREA, [1919, 1080]).run, [[1366, 689], [1366, 768], [1536, 785]]);
  // 1536 by 785 is a pixel over a page 1535 wide, and a pixel over one 784 high.
  assert.deepEqual(sizesToRun(AREA, [1535, 1080]).run, [[1366, 689], [1366, 768]]);
  assert.deepEqual(sizesToRun(AREA, [1920, 784]).run, [[1366, 689], [1366, 768]]);
});

test("a maximised page of 1366 by 700 runs only 1366 by 689 and names each other size with the maximised page", () => {
  const got = sizesToRun(display(1366, 728), [1366, 700]);
  assert.deepEqual(got.run, [[1366, 689]]);
  assert.deepEqual(got.notRun, [
    "not run: 1366 by 768 needs a page larger than a maximised window's page of 1366 by 700 (work area 1366 by 728 at 100%)",
    "not run: 1536 by 785 needs a page larger than a maximised window's page of 1366 by 700 (work area 1366 by 728 at 100%)",
    "not run: 1920 by 1001 needs a page larger than a maximised window's page of 1366 by 700 (work area 1366 by 728 at 100%)",
    "not run: 1920 by 1080 needs a page larger than a maximised window's page of 1366 by 700 (work area 1366 by 728 at 100%)",
  ]);
  assert.equal(got.none, null);
});

test("a maximised page at 125% is compared in the pixels the screen module gives, and the line names the scale", () => {
  // 1920 by 1032 device pixels at 125% is a work area of 1536 by 826.
  const got = sizesToRun(display(1536, 826, 1.25), [1536, 787]);
  assert.deepEqual(got.run, [[1366, 689], [1366, 768], [1536, 785]]);
  assert.deepEqual(got.notRun, [
    "not run: 1920 by 1001 needs a page larger than a maximised window's page of 1536 by 787 (work area 1536 by 826 at 125%)",
    "not run: 1920 by 1080 needs a page larger than a maximised window's page of 1536 by 787 (work area 1536 by 826 at 125%)",
  ]);
});

test('a maximised page that holds no size gives the failure of the case, with both pages, the work area and the scale', () => {
  const got = sizesToRun(display(1280, 760), [1280, 720]);
  assert.deepEqual(got.run, []);
  assert.equal(got.notRun.length, 5);
  assert.equal(got.none, "no size of the layout fits a maximised window's page of 1280 by 720 (work area 1280 by 760 at 100%), so the layout case reads nothing");
});

test('a size the page did not take gives a failure with what the page took and the px allowed, and a size it took gives none', () => {
  const l = { width: 1536, height: 785, screen: 'bundle', took: [1366, 768], visibility: 'hidden' };
  assert.equal(notTaken(l, 1), 'the page did not take 1536 by 785 within 5 s (it took 1366 by 768, with 0 px allowed on the width and 0 on the height, the page hidden), so 1536 by 785, bundle reads no layout');
  assert.equal(notTaken({ ...l, took: [1536, 785], visibility: 'visible' }, 1), null);
});

// Ruled on build issue 44, Q1: a window is a whole number of device pixels, so a side whose
// length times the scale is not one is taken within 1 CSS px. A side that is one
// stays exact.
const reading = (took) => ({ width: 1366, height: 689, screen: 'bundle', took, visibility: 'visible' });

test('at 100% a page 1 px short of the size did not take it', () => {
  assert.equal(notTaken(reading([1365, 689]), 1), 'the page did not take 1366 by 689 within 5 s (it took 1365 by 689, with 0 px allowed on the width and 0 on the height, the page visible), so 1366 by 689, bundle reads no layout');
  assert.match(notTaken(reading([1366, 688]), 1), /^the page did not take 1366 by 689 /);
});

test('at 125% a page within 1 px of 1366, which is 1707.5 device pixels, took it', () => {
  for (const took of [[1367, 690], [1365, 688], [1366, 689]]) assert.equal(notTaken(reading(took), 1.25), null, JSON.stringify(took));
});

test('at 125% a page 2 px from 1366 by 689 on either side did not take it, and a side that is a whole number of device pixels stays exact', () => {
  assert.match(notTaken(reading([1364, 689]), 1.25), /^the page did not take 1366 by 689 within 5 s \(it took 1364 by 689, with 1 px allowed on the width and 1 on the height,/);
  assert.match(notTaken(reading([1366, 691]), 1.25), /^the page did not take 1366 by 689 /);
  // 768 at 125% is 960 device pixels.
  assert.match(notTaken({ ...reading([1367, 769]), height: 768 }, 1.25), /^the page did not take 1366 by 768 /);
  assert.equal(notTaken({ ...reading([1367, 768]), height: 768 }, 1.25), null);
});

// Ruled on build issue 44 (review F4): Chromium gives a scale of 120% as a 32-bit float, so
// 1.2 arrives as 1.2000000476837158, and a side that is a whole number of device
// pixels (1920 by 1080 at 120% is 2304 by 1296) must still stay exact. 1366 by
// 768 at 125% is the other way round, and gets its 1 px as before.
test('at a scale that is a 32-bit float, such as 120%, a side that is a whole number of device pixels stays exact', () => {
  assert.deepEqual(allowance([1920, 1080], Math.fround(1.2)), [0, 0]);
  assert.deepEqual(allowance([1366, 768], 1.25), [1, 0]);
});

// Ruled on build issue 44 (review F5): CB_ELECTRON_ARGS goes before the harness's path in
// Electron's command line, so a word without a leading -- would be taken as the
// app to run in place of the harness.
test('CB_ELECTRON_ARGS refuses an argument that does not start with --, naming it, and takes the switches that do', () => {
  assert.throws(() => electronArgs('foo'), /CB_ELECTRON_ARGS: "foo" does not start with --/);
  assert.throws(() => electronArgs('-r'), /CB_ELECTRON_ARGS: "-r" does not start with --/);
  assert.throws(() => electronArgs('--force-device-scale-factor=1.25 C:\\other\\app'), /"C:\\other\\app" does not start with --/);
  assert.deepEqual(electronArgs('--force-device-scale-factor=1.25'), ['--force-device-scale-factor=1.25']);
  assert.deepEqual(electronArgs('--a  --b=1'), ['--a', '--b=1']);
  assert.deepEqual(electronArgs(undefined), []);
  assert.deepEqual(electronArgs(''), []);
});

// Ruled on build issue 44 (review F2, a): without the switch a covered window's page goes
// hidden, and no committed test fails until a desktop covers the window. The
// file calls no app.whenReady itself, so the switch must come before the line
// that requires startShell, which is what starts the app.
test('screens-main.js appends disable-backgrounding-occluded-windows at its top level, before the line that requires startShell (build issue 44)', () => {
  const lines = fs.readFileSync(path.join(__dirname, 'screens-main.js'), 'utf8').split('\n');
  const switchAt = lines.findIndex((l) => /^electron\.app\.commandLine\.appendSwitch\('disable-backgrounding-occluded-windows'\);/.test(l));
  const startShellAt = lines.findIndex((l) => /^const \{[^}]*\bstartShell\b[^}]*\} = require\(/.test(l));
  assert.notEqual(startShellAt, -1, 'screens-main.js has no top-level line that requires startShell, so this test cannot place the switch before it');
  assert.notEqual(switchAt, -1, "build issue 44: screens-main.js does not append disable-backgrounding-occluded-windows at its top level, so a covered window's page goes hidden and the layout and the focus tour read a page that renders nothing");
  assert.ok(switchAt < startShellAt, `build issue 44: screens-main.js appends disable-backgrounding-occluded-windows at line ${switchAt + 1}, after the line ${startShellAt + 1} that requires startShell, so the app may have started without it`);
});

// Ruled on build issue 44 (review F2, b): the harness checks the page is visible at the
// start of the tour and at each layout size. The check itself runs in Electron,
// so CI reads the harness for its calls: the tour's first statement, and the
// loop over the sizes the layout runs.
test('screens-main.js stops on a hidden page at the start of the tour and in the loop over the layout sizes (build issue 44)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'screens-main.js'), 'utf8');
  const body = (head) => {
    const from = src.indexOf(head);
    assert.notEqual(from, -1, `screens-main.js has no ${head}`);
    return src.slice(from, src.indexOf('\n}\n', from));
  };
  assert.ok(body('async function tour(k) {').startsWith("async function tour(k) {\n  await requireVisible(k, 'the tour');"), "build issue 44: the tour does not start with requireVisible(k, 'the tour')");
  const layout = body('async function layout(k, win) {');
  const loop = layout.slice(layout.indexOf('for (const [width, height] of sizes.run) {'));
  assert.match(loop, /await requireVisible\(k, `the layout at \$\{width\} by \$\{height\}`\);/, 'build issue 44: the loop over the layout sizes does not call requireVisible for each size');
});

// A page that is not visible runs no rendering steps, so the harness stops at
// once and by name, not as a stale layout.
test('a page that is not visible gives a failure that names what the run cannot read, and a visible page gives none', () => {
  assert.equal(hiddenPage('visible', 'the tour'), null);
  assert.equal(hiddenPage('hidden', 'the tour'), "the page is hidden, so the run cannot read the tour. Chromium hides the page of a covered window unless screens-main.js appends disable-backgrounding-occluded-windows (build issue 44)");
  assert.match(hiddenPage('hidden', 'the layout at 1536 by 785'), /^the page is hidden, so the run cannot read the layout at 1536 by 785\. /);
  assert.match(hiddenPage('prerender', 'the tour'), /^the page is prerender, /);
});
