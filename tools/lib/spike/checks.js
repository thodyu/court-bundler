'use strict';

// Plain helpers for the spike's Electron steps and the judging of their rows,
// kept apart from the Electron code so their tests run in plain Node. The ones
// that need Electron take its objects, or a render, as arguments.

const fs = require('node:fs');
const path = require('node:path');
const { codePoint } = require('./probe');

// The Tamil vowel signs written after their consonant but drawn before it:
// U+0BC6, U+0BC7 and U+0BC8. A PDF text layer may give them in drawn order
// (spec open fact 7).
const PREFIX_SIGNS = new Set(['ெ', 'ே', 'ை']);
const TAMIL_CONSONANT = /^[க-ஹ]$/;
const SPACE = /^\s$/;

// The word of chars around index i, as a string.
function wordAt(chars, i) {
  let start = i;
  let end = i;
  while (start > 0 && !SPACE.test(chars[start - 1])) start--;
  while (end < chars.length && !SPACE.test(chars[end])) end++;
  return chars.slice(start, end).join('');
}

// Each Tamil vowel sign that extracted gives before its consonant, as
// { sign, consonant, word }, when swapping those pairs back makes extracted equal
// expected. [] when the two are equal, null when they differ in any other way.
function tamilReorders(expected, extracted) {
  const e = Array.from(expected);
  const x = Array.from(extracted);
  if (e.length !== x.length) return null;
  const found = [];
  for (let i = 0; i < e.length; i++) {
    if (e[i] === x[i]) continue;
    const swapped = TAMIL_CONSONANT.test(e[i]) && PREFIX_SIGNS.has(e[i + 1]) && x[i] === e[i + 1] && x[i + 1] === e[i];
    if (!swapped) return null;
    found.push({ sign: codePoint(e[i + 1]), consonant: codePoint(e[i]), word: wordAt(e, i) });
    i++;
  }
  return found;
}

// Whether a raw 4-byte-per-pixel bitmap holds one colour only, as a screenshot
// taken before anything was drawn does.
function uniformBitmap(bitmap) {
  for (let i = 4; i < bitmap.length; i++) if (bitmap[i] !== bitmap[i % 4]) return false;
  return true;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Calls capture, which gives a picture with toBitmap() as capturePage does, until
// the picture holds more than one colour or timeMs has passed. A capture that
// throws is tried again, since the viewer's compositor may not have a frame yet.
// Returns { image, blank, error }, image being the last picture taken or null.
async function settledCapture(capture, { timeMs = 10000, everyMs = 250 } = {}) {
  let image = null;
  let error = null;
  for (const started = Date.now(); ; await sleep(everyMs)) {
    try {
      image = await capture();
      error = null;
      if (!uniformBitmap(image.toBitmap())) return { image, blank: false, error };
    } catch (e) {
      error = String((e && e.message) || e);
    }
    if (Date.now() - started >= timeMs) return { image, blank: true, error };
  }
}

// The rows of SP4's index, chosen to fill 3 pages. The row records the real count.
const SP4_ROWS = 50;

// Whether the session lets a request through. Wider than spec section 4.2's app:,
// devtools: and blob:, since the spike loads files and Chromium's PDF viewer. A
// file: URL passes only with no host, since file://host/share opens a connection
// to that host. The app's own filter is app/main/session.js.
const LOCAL_SCHEMES = new Set(['file:', 'data:', 'blob:', 'devtools:', 'chrome-extension:', 'chrome:']);
function isLocalUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return LOCAL_SCHEMES.has(parsed.protocol) && (parsed.protocol !== 'file:' || parsed.host === '');
}

// Locks down session, Electron's session.defaultSession: no spell checker, every
// permission refused, and every request that isLocalUrl does not let through
// cancelled, its URL kept in cancelled.
function lockDown(session, cancelled) {
  session.setSpellCheckerEnabled(false);
  session.setPermissionRequestHandler((_wc, _perm, done) => done(false));
  session.webRequest.onBeforeRequest((details, done) => {
    if (isLocalUrl(details.url)) return done({});
    cancelled.push(details.url);
    return done({ cancel: true });
  });
}

// The line the steps process prints as each step starts, followed by the step's
// key, so the parent's time limit is for each step (watched in run.js).
const STEP_MARK = 'SPIKE-STEP ';

// Runs each [key, fn] of steps in turn, printing STEP_MARK and the key as each
// starts. A step that throws records its error under its own key, and the later
// steps still run. The result also holds the session's cancelled requests and the
// block log of net-block.js, read after the last step.
async function runSteps(steps, { cancelled, blockLog, print = console.log }) {
  const result = {};
  for (const [key, fn] of steps) {
    print(`${STEP_MARK}${key}`);
    try {
      result[key] = await fn();
    } catch (error) {
      result[key] = { error: String((error && error.message) || error) };
    }
  }
  result.blocked = cancelled;
  result.netBlocked = blockLog.map((e) => `${e.name} ${e.target}`);
  return result;
}

// SP8: a build of an index with one character no installed font covers, and then
// the T1.11 description, which the fonts of the stack together should cover.
// render(name, text) renders text through the glyph probe, in a page saved as
// name, and gives the PDF.
async function sp8(keep, description, render) {
  const uncovered = 'Index check \u{10FFFD}';
  const out = path.join(keep, 'sp8-should-not-exist.pdf');
  // A file left by an earlier run in the same --keep folder is not this run's.
  fs.rmSync(out, { force: true });
  const result = {};
  try {
    fs.writeFileSync(out, await render('sp8-probe.html', uncovered));
    Object.assign(result, { stopped: false });
  } catch (error) {
    Object.assign(result, { stopped: true, message: error.message });
  }
  result.written = fs.existsSync(out);
  try {
    await render('sp8-description.html', description);
    result.descriptionPasses = true;
  } catch (error) {
    Object.assign(result, { descriptionPasses: false, descriptionMessage: error.message });
  }
  return result;
}

module.exports = { tamilReorders, uniformBitmap, settledCapture, sleep, isLocalUrl, lockDown, runSteps, sp8, SP4_ROWS, STEP_MARK };
