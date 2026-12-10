'use strict';

// The demo's window sizes for the layout of build issue 32's step 4, and which of them a
// display can hold (ruled on build issue 44, R2, read as the review ruling on F1 says). The
// sizes are the pages of 1366 by 768 and 1920 by 1080, and the page a maximised
// window has on each screen, less Windows 11's taskbar of 48 px and a title bar
// of 31 px, and on 1920 by 1080 at Windows' display scale of 125%. The smallest
// is first. screens-main.js measures the page a maximised window has on the
// display, once before the layout, and runs each size whose width and height are
// each no larger than it. screens-electron.test.js checks what it ran.

const SIZES = [
  [1366, 689],
  [1366, 768],
  [1536, 785],
  [1920, 1001],
  [1920, 1080],
];

// display: the primary display as Electron's screen module gives it, its
// workAreaSize in device-independent pixels. maximised: [width, height], the
// page of the harness's window maximised on that display, in CSS px. A window's
// own frame is not added, since a normal window's frame holds Windows' invisible
// resize borders, which no maximised window has. Gives the sizes whose width and
// height are each no larger than the maximised page, a line naming each other
// with both pages, the work area and the scale, and the case's failure when none
// fits.
function sizesToRun(display, maximised) {
  const { width, height } = display.workAreaSize;
  const [pageWidth, pageHeight] = maximised;
  const area = `(work area ${width} by ${height} at ${Math.round(display.scaleFactor * 100)}%)`;
  const page = `a maximised window's page of ${pageWidth} by ${pageHeight} ${area}`;
  const run = [];
  const notRun = [];
  for (const [w, h] of SIZES) {
    if (w <= pageWidth && h <= pageHeight) run.push([w, h]);
    else notRun.push(`not run: ${w} by ${h} needs a page larger than ${page}`);
  }
  return { run, notRun, none: run.length ? null : `no size of the layout fits ${page}, so the layout case reads nothing` };
}

// How far, in CSS px, the page's width and height may be from a size at a
// scale (ruled on build issue 44, Q1). A window is a whole number of device pixels, so a
// side whose length times the scale is not one, such as 1366 at 125% (1707.5),
// is taken within 1 px. A side that is one stays exact. The scale is rounded to
// two decimals first, as sizesToRun does for its line, since Chromium gives 120%
// as a 32-bit float (1.2000000476837158), which would make 2304 not whole.
function allowance([width, height], scaleFactor) {
  const scale = Math.round(scaleFactor * 100) / 100;
  const whole = (side) => Math.abs(side * scale - Math.round(side * scale)) < 1e-6;
  return [width, height].map((side) => (whole(side) ? 0 : 1));
}

// Whether a page whose inner size is took has taken the size [width, height]
// at the scale, within the allowance.
function takes([width, height], scaleFactor, took) {
  const [w, h] = allowance([width, height], scaleFactor);
  return Math.abs(took[0] - width) <= w && Math.abs(took[1] - height) <= h;
}

// The failure of a size the layout ran whose page did not take it within the
// harness's wait of 5 s, or null. l: one reading of screens-main.js's layout.
function notTaken(l, scaleFactor) {
  if (takes([l.width, l.height], scaleFactor, l.took)) return null;
  const size = `${l.width} by ${l.height}`;
  const [w, h] = allowance([l.width, l.height], scaleFactor);
  return `the page did not take ${size} within 5 s (it took ${l.took[0]} by ${l.took[1]}, with ${w} px allowed on the width and ${h} on the height, the page ${l.visibility}), so ${size}, ${l.screen} reads no layout`;
}

// The Chromium switches of CB_ELECTRON_ARGS, split on spaces (ruled on build issue 44,
// review F5). They go before the harness's path in Electron's command line, so
// a word that does not start with -- would be taken as the app to run, and is
// refused by name.
function electronArgs(value) {
  const args = (value || '').split(' ').filter(Boolean);
  const bad = args.find((a) => !a.startsWith('--'));
  if (bad) throw new Error(`CB_ELECTRON_ARGS: "${bad}" does not start with --, so Electron would take it as the app to run`);
  return args;
}

// The failure of a run whose page is not visible, or null (ruled on build issue 44, review
// F2). A hidden page runs no rendering steps, so it takes no new size and its
// layout stays as it was at the size before: the run stops at once and by
// name, in place of reading a stale layout or a tour that looks like a fault of
// the app. visibility: document.visibilityState. what: what the run cannot read.
function hiddenPage(visibility, what) {
  if (visibility === 'visible') return null;
  return `the page is ${visibility}, so the run cannot read ${what}. Chromium hides the page of a covered window unless screens-main.js appends disable-backgrounding-occluded-windows (build issue 44)`;
}

module.exports = { SIZES, sizesToRun, allowance, takes, notTaken, electronArgs, hiddenPage };
