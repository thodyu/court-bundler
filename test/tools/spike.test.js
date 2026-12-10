'use strict';

// The spike's own mechanics, checked in plain Node: rotation-aware stamps, the
// hand-built outline read back with pdf.js, the page-object comparison of SP6, the
// gate that keeps the Electron steps waiting until the pinned binary is here, and
// the time limit for each step of the steps process.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { tempDir, writeFile } = require('./helpers');
const { stampAll, buildBundle } = require('../../fixtures/lib/bundle');
const { mergeDocuments } = require('../../engine/bundle/output');
const { writeOutline } = require('../../engine/bundle/outline');
const { makeDocument } = require('../../fixtures/lib/documents');
const { readManifest } = require('../../fixtures/lib/manifest');
const { openPdf, closePdf, outlineEntries } = require('../../engine/check/pdf');
const { findStamps } = require('../../tools/lib/spike/steps');
const { comparePageObjects, waitingReason, SP6_GAP_MS } = require('../../tools/lib/spike/electron');
const { indexHtml } = require('../../tools/lib/spike/index-html');
const { electronRowsFrom, closingNote, runSpike } = require('../../tools/lib/spike/spike');
const { tamilReorders, uniformBitmap, settledCapture, SP4_ROWS, STEP_MARK } = require('../../tools/lib/spike/checks');
const { watched, POLL_MS } = require('../../tools/lib/spike/run');

async function rotationBundle() {
  const m = readManifest('rotation');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  await mergeDocuments(pdf, [await makeDocument({ seed: '1', fixture: 'rotation', doc: m.documents[0] })]);
  return pdf;
}

test('stamps sit at the visible top right of portrait, landscape, rotated and cropped pages', async (t) => {
  const pdf = await rotationBundle();
  stampAll(pdf, await pdf.embedFont(StandardFonts.TimesRoman));
  const file = path.join(tempDir(t), 'stamped.pdf');
  fs.writeFileSync(file, await pdf.save());
  const r = await findStamps(file);
  assert.equal(r.pages, 4);
  assert.deepEqual(r.missing, []);
  assert.ok(r.worstRightMm < 0.5, `right edge off by ${r.worstRightMm} mm`);
  assert.ok(r.worstTopMm < 0.5, `top edge off by ${r.worstTopMm} mm`);
});

test('a stamp drawn without regard to rotation is not found on the rotated page', async (t) => {
  const pdf = await rotationBundle();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  pdf.getPages().forEach((page, i) => {
    const { width, height } = page.getMediaBox();
    page.drawText(String(i + 1), { x: width - 40, y: height - 31, size: 12, font });
  });
  const file = path.join(tempDir(t), 'naive.pdf');
  fs.writeFileSync(file, await pdf.save());
  const r = await findStamps(file);
  assert.ok(r.missing.includes(3), 'the /Rotate 90 page should fail');
});

test('the hand-built outline reads back with pdf.js, titles exact and targets right', async () => {
  const pdf = await rotationBundle();
  const titles = [readManifest('unicode').documents[0].description, 'Trailing space ', 'Plain'];
  writeOutline(pdf, titles.map((title, i) => ({ title, pageIndex: i + 1 })));
  const doc = await openPdf({ data: await pdf.save() });
  try {
    assert.deepEqual(await outlineEntries(doc), titles.map((title, i) => ({ title, page: i + 2 })));
  } finally {
    await closePdf(doc);
  }
});

test('a rendered index is laid out twice, copied in, and sets where each document starts', async () => {
  const m = readManifest('state-disputed');
  const sources = [];
  for (const doc of m.documents.slice(0, 2)) sources.push({ path: `state-disputed/${doc.file}`, doc, bytes: await makeDocument({ seed: '1', fixture: 'state-disputed', doc }) });
  const seen = [];
  const renderIndex = async ({ groups }) => {
    seen.push(groups.flatMap((g) => g.rows.map((r) => r.page)));
    const pdf = await PDFDocument.create({ updateMetadata: false });
    for (let i = 0; i < 3; i++) pdf.addPage().drawText('SYNTHETIC TEST DOCUMENT');
    return pdf.save();
  };
  const { bytes, record } = await buildBundle({ bundle: 'disputed', matter: readManifest('broken-state').matter, bundleDate: '2026-09-01', filingParty: 'Claimant', sources, outputFile: 'x.pdf', renderIndex });
  assert.deepEqual(seen, [[0, 0], [5, 7]]);
  assert.deepEqual(record.index, { firstPage: 2, pageCount: 3 });
  assert.deepEqual(record.entries.map((e) => e.startPage), [5, 7]);
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1 + 3 + 4);
});

test('SP6 comparison: the same pages compare the same, a changed page does not', async () => {
  const make = async (text, title) => {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    pdf.addPage().drawText(text);
    if (title) pdf.setTitle(title);
    return pdf.save();
  };
  const a = await make('SYNTHETIC TEST DOCUMENT');
  const b = await make('SYNTHETIC TEST DOCUMENT', 'only the Info dictionary differs');
  const c = await make('SYNTHETIC TEST DOCUMENT, changed');
  const same = await comparePageObjects(a, b);
  assert.equal(same.raw, 'differ beyond their dates');
  assert.equal(same.pageObjectsSame, true);
  const differs = await comparePageObjects(a, c);
  assert.equal(differs.pageObjectsSame, false);
  assert.ok(differs.firstDifference.offset > 0);
});

test('the Electron steps wait for the pin, and refuse an electron.exe that does not match it', (t) => {
  const dir = tempDir(t);
  const pin = path.join(dir, 'electron-pin.json');
  const exe = path.join(dir, 'electron.exe');
  writeFile(exe, 'synthetic electron.exe bytes');
  assert.match(waitingReason(exe, pin), /^waiting: tools\/electron-pin\.json does not exist/);
  writeFile(pin, JSON.stringify({ electronExeSha256: '0'.repeat(64) }));
  assert.match(waitingReason(undefined, pin), /^waiting: pass --electron/);
  assert.match(waitingReason(exe, pin), /^refused: .* does not match the pinned hash/);
  const sha = require('node:crypto').createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  writeFile(pin, JSON.stringify({ electronExeSha256: sha }));
  assert.equal(waitingReason(exe, pin), null);
});

test('the index HTML escapes descriptions and names the font stack of spec section 2.1', () => {
  const html = indexHtml({ scope: 'a & b', rows: [{ no: 1, description: '<x> "y"', originalCopy: 'Copy', page: 3 }] });
  assert.ok(html.includes('&lt;x&gt; &quot;y&quot;'));
  assert.ok(html.includes('a &amp; b'));
  assert.ok(html.includes('"Times New Roman", "Nirmala UI", "Microsoft YaHei", serif'));
});

// Values as the Electron steps would return them, every step passing.
function electronValues() {
  return {
    sp3viewer: { read: 30, correct: 30, screenshot: 's.png' },
    sp4: { indexPages: 3, renderMs: 900, insertMs: 50 },
    sp6: { pageObjectsSame: true, raw: 'differ only in their dates', gapMs: 2100 },
    sp7: { equal: true },
    sp8: { stopped: true, message: 'the index uses characters no installed font covers: U+10FFFD', written: false, descriptionPasses: true },
    sp9electron: { ms: 5000, peakRssMain: 4e8, peakWorkingSetAll: 9e8, ratio: 1.01, indexPages: 1, renders: 2 },
    sp10: { started: true, exit: 0, errors: [], blockIntact: true, blocked: { fetch: true, 'https.get': true, 'net.connect': true }, blockLog: 3, sqlite: 'works', versions: {} },
  };
}
const statusOf = (rows, step) => rows.find((r) => r.step === step).status;

test('every Electron step judged from passing values passes or is recorded', () => {
  const rows = electronRowsFrom(electronValues());
  assert.deepEqual(
    rows.map((r) => [r.step, r.status]),
    [
      ['SP3 (viewer)', 'pass'],
      ['SP4', 'recorded'],
      ['SP6', 'recorded'],
      ['SP7', 'recorded'],
      ['SP8', 'pass'],
      ['SP9 (Electron)', 'pass'],
      ['SP10', 'pass'],
    ],
  );
});

test('one failed Electron step fails its own row only, with its message', () => {
  const values = electronValues();
  values.sp4 = { error: 'printToPDF failed' };
  const rows = electronRowsFrom(values);
  const sp4 = rows.find((r) => r.step === 'SP4');
  assert.equal(sp4.status, 'fail');
  assert.match(sp4.result, /printToPDF failed/);
  assert.deepEqual(rows.filter((r) => r.status === 'fail').map((r) => r.step), ['SP4']);
});

test('SP9 in Electron fails when the process tree is over 1.5 GB though the main process is not', () => {
  const values = electronValues();
  values.sp9electron.peakWorkingSetAll = 1.6e9;
  assert.equal(statusOf(electronRowsFrom(values), 'SP9 (Electron)'), 'fail');
});

test('SP10 fails when a call got past the block or the block log is short', () => {
  const values = electronValues();
  values.sp10.blocked.fetch = false;
  assert.equal(statusOf(electronRowsFrom(values), 'SP10'), 'fail');
  const short = electronValues();
  short.sp10.blockLog = 2;
  assert.equal(statusOf(electronRowsFrom(short), 'SP10'), 'fail');
});

test('SP8 fails when the build was not stopped, or a PDF was still written', () => {
  const values = electronValues();
  values.sp8 = { stopped: false, written: true, descriptionPasses: true };
  assert.equal(statusOf(electronRowsFrom(values), 'SP8'), 'fail');
});

test('SP10 fails when the three calls tried are not fetch, https.get and net.connect', () => {
  const values = electronValues();
  values.sp10.blocked = { fetch: true, 'http.get': true, 'net.connect': true };
  assert.equal(statusOf(electronRowsFrom(values), 'SP10'), 'fail');
});

test('SP4 says when the index it rendered is not 3 pages, and stays recorded, its mark being time', () => {
  const values = electronValues();
  values.sp4.indexPages = 4;
  const row = electronRowsFrom(values).find((r) => r.step === 'SP4');
  assert.equal(row.status, 'recorded');
  assert.match(row.result, /4-page index, not 3/);
});

test('SP6 says what the result settles for the render cache', () => {
  const values = electronValues();
  values.sp6 = { pageObjectsSame: true, raw: 'differ only in their dates', gapMs: 2100 };
  assert.match(electronRowsFrom(values).find((r) => r.step === 'SP6').result, /^same page objects, so the render cache is not needed/);
  values.sp6 = { pageObjectsSame: false, firstDifference: { offset: 9 }, raw: 'differ beyond their dates', gapMs: 2100 };
  assert.match(electronRowsFrom(values).find((r) => r.step === 'SP6').result, /^page objects differ at byte 9, so the render cache is needed/);
});

test('SP3 in the viewer passes only when the viewer holds exactly the 30 bookmarks', () => {
  const values = electronValues();
  values.sp3viewer.read = 31;
  assert.equal(statusOf(electronRowsFrom(values), 'SP3 (viewer)'), 'needs a person');
});

test('SP6 tells raw files that differ only in their dates from files that differ beyond them', async () => {
  const make = async (text, date) => {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    pdf.addPage().drawText(text);
    pdf.setCreationDate(date);
    pdf.setModificationDate(date);
    return pdf.save({ useObjectStreams: false });
  };
  const a = await make('SYNTHETIC TEST DOCUMENT', new Date('2026-10-19T21:59:06Z'));
  const b = await make('SYNTHETIC TEST DOCUMENT', new Date('2026-10-19T21:59:08Z'));
  const c = await make('SYNTHETIC TEST DOCUMENT, changed', new Date('2026-10-19T21:59:08Z'));
  assert.equal((await comparePageObjects(a, a)).raw, 'identical');
  assert.equal((await comparePageObjects(a, b)).raw, 'differ only in their dates');
  assert.equal((await comparePageObjects(a, c)).raw, 'differ beyond their dates');
});

test('SP6 names how the raw files compare', () => {
  const values = electronValues();
  values.sp6 = { pageObjectsSame: true, raw: 'differ only in their dates', gapMs: 2100 };
  const row = electronRowsFrom(values).find((r) => r.step === 'SP6');
  assert.match(row.result, /^same page objects, so the render cache is not needed. The raw files differ only in their dates, rendered 2\.1 s apart/);
});

test('SP7 names each Tamil vowel sign that pdf.js gives before its consonant', () => {
  const expected = 'Tenancy குத்தகை ஒப்பந்தம்';
  const extracted = 'Tenancy குத்தைக ஒப்பந்தம்';
  assert.deepEqual(tamilReorders(expected, extracted), [{ sign: 'U+0BC8', consonant: 'U+0B95', word: 'குத்தகை' }]);
  assert.deepEqual(tamilReorders(expected, expected), []);
  assert.deepEqual(tamilReorders(expected, 'Tenancy something else'), null);
  // U+0BBE is written and drawn after its consonant, so a swap with it is not this reordering.
  assert.deepEqual(tamilReorders('கா', 'ாக'), null);
  // The sign moved but its consonant did not follow it.
  assert.deepEqual(tamilReorders('கை', 'ைை'), null);
  const values = electronValues();
  values.sp7 = { equal: false, extracted, expected, extractedPoints: [] };
  const row = electronRowsFrom(values).find((r) => r.step === 'SP7');
  assert.match(row.result, /^not equal: the vowel sign U\+0BC8 comes out before its consonant U\+0B95 in குத்தகை, and the text is otherwise equal/);
});

test('SP3 in the viewer says when its screenshot is blank', () => {
  assert.equal(uniformBitmap(Buffer.alloc(16, 0x27)), true);
  const mixed = Buffer.alloc(16, 0x27);
  mixed[9] = 0xff;
  assert.equal(uniformBitmap(mixed), false);
  const values = electronValues();
  values.sp3viewer.screenshotBlank = true;
  const row = electronRowsFrom(values).find((r) => r.step === 'SP3 (viewer)');
  assert.match(row.result, /the screenshot .* is blank/);
});

test('the closing note says the fixtures were removed only when the spike made them', () => {
  assert.match(closingNote({ keep: 'K', generated: true }), /The generated fixtures were removed/);
  assert.doesNotMatch(closingNote({ keep: 'K', generated: false }), /fixtures were removed/);
  assert.match(closingNote({ keep: 'K', generated: false }), /The fixtures folder given was left as it was/);
});

// A picture as capturePage gives one, from a bitmap of 4-byte pixels.
const picture = (bitmap) => ({ toBitmap: () => bitmap });

test('the SP3 screenshot is retried past a capture that throws and a blank one', async () => {
  const mixed = Buffer.alloc(16, 0x27);
  mixed[9] = 0xff;
  const calls = [() => { throw new Error('UnknownVizError'); }, () => picture(Buffer.alloc(16, 0x27)), () => picture(mixed)];
  const r = await settledCapture(async () => calls.shift()(), { timeMs: 5000, everyMs: 1 });
  assert.deepEqual([r.blank, r.error, r.image.toBitmap()], [false, null, mixed]);
});

test('a screenshot that cannot be taken is reported, not thrown', async () => {
  const r = await settledCapture(async () => { throw new Error('UnknownVizError'); }, { timeMs: 20, everyMs: 1 });
  assert.deepEqual([r.blank, r.error, r.image], [true, 'UnknownVizError', null]);
  const values = electronValues();
  values.sp3viewer = { read: 30, correct: 30, screenshot: null, screenshotBlank: true, screenshotError: 'UnknownVizError' };
  const row = electronRowsFrom(values).find((x) => x.step === 'SP3 (viewer)');
  assert.equal(row.status, 'pass');
  assert.match(row.result, /no screenshot could be taken \(UnknownVizError\)/);
});

// One value per condition of each pass mark, each of which must fail its row.
const MISSES = [
  ['SP8', 'names another character', (v) => { v.sp8.message = 'the index uses characters no installed font covers: U+10FFFE'; }],
  ['SP8', 'stopped but a PDF was written', (v) => { v.sp8.written = true; }],
  ['SP8', 'not stopped though the message names the character', (v) => { v.sp8.stopped = false; }],
  ['SP10', 'did not start', (v) => { v.sp10.started = false; }],
  ['SP10', 'exit 1', (v) => { v.sp10.exit = 1; }],
  ['SP10', 'an error was thrown', (v) => { v.sp10.errors = ['x']; }],
  ['SP10', 'the block was not intact', (v) => { v.sp10.blockIntact = false; }],
  ['SP10', 'the block log is longer than the calls', (v) => { v.sp10.blockLog = 4; }],
  ['SP3 (viewer)', '29 of 30 correct', (v) => { v.sp3viewer.correct = 29; }],
  ['SP9 (Electron)', 'over 60 s', (v) => { v.sp9electron.ms = 61000; }],
  ['SP9 (Electron)', 'over 1.1 times the inputs', (v) => { v.sp9electron.ratio = 1.2; }],
];
for (const [step, why, miss] of MISSES) {
  test(`${step} misses its pass mark when ${why}`, () => {
    const values = electronValues();
    miss(values);
    assert.notEqual(statusOf(electronRowsFrom(values), step), 'pass');
  });
}

test('SP10 names the functions the block did not replace', () => {
  const values = electronValues();
  Object.assign(values.sp10, { blockIntact: false, unblocked: ['https.get'], blocked: {}, blockLog: 0 });
  const row = electronRowsFrom(values).find((r) => r.step === 'SP10');
  assert.equal(row.status, 'fail');
  assert.match(row.result, /Not replaced by the block, so no call was made: https\.get$/);
});

test('SP7 gives no reordering when the extraction has text the description lacks', () => {
  assert.equal(tamilReorders('கை', 'கை x'), null);
  assert.equal(tamilReorders('கை x', 'கை'), null);
});

test('SP7 knows all three Tamil prefix vowel signs', () => {
  assert.deepEqual(tamilReorders('கெ', 'ெக'), [{ sign: 'U+0BC6', consonant: 'U+0B95', word: 'கெ' }]);
  assert.deepEqual(tamilReorders('கே', 'ேக'), [{ sign: 'U+0BC7', consonant: 'U+0B95', word: 'கே' }]);
});

test('a bitmap whose second pixel alone differs is not blank', () => {
  const bitmap = Buffer.alloc(16, 0x27);
  bitmap[4] = 0xff;
  assert.equal(uniformBitmap(bitmap), false);
});

test('SP6 renders at least 2 s apart, and SP4 renders an index of 50 rows', () => {
  assert.ok(SP6_GAP_MS >= 2000, `SP6_GAP_MS is ${SP6_GAP_MS}`);
  assert.equal(SP4_ROWS, 50);
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'tools', 'spike-electron', 'main.js'), 'utf8');
  assert.match(main, /\.slice\(0, SP4_ROWS\)/);
});

test('runSpike refuses an electron.exe that does not match the pin before any step', async (t) => {
  const dir = tempDir(t);
  const exe = path.join(dir, 'electron.exe');
  writeFile(exe, 'synthetic electron.exe bytes');
  const events = [];
  await assert.rejects(runSpike({ electron: exe, fixtures: dir, keep: path.join(dir, 'keep') }, (e) => events.push(e)), /^Error: refused: .* does not match the pinned hash/);
  assert.deepEqual(events, []);
  assert.equal(fs.existsSync(path.join(dir, 'keep')), false);
});

// Figures as the Node steps would return them, every step passing.
const NODE_STEPS = {
  'merge-stamp-outline': { sp1: { pages: 600, files: 30, ms: 100 }, sp2: { pages: 600, ms: 10 }, sp3: { correct: 30, entries: 30, found: 30, writeMs: 800, readMs: 100 }, file: 'sp3-outline.pdf' },
  'find-stamps': { found: 600, pages: 600, ms: 1300, worstRightMm: 0, worstTopMm: 0.09, missing: [] },
  pipeline: { ms: 900, peakRssSampled: 2e8, peakRssOs: 2.2e8, outputBytes: 1.002e8, inputBytes: 1e8, ratio: 1.002, lowestFreeBytes: 4e9 },
};

// Stands in for the PC record, the Node steps and the Electron steps, and keeps
// the name of each Electron step that was called.
function standIns(t) {
  const electron = require('../../tools/lib/spike/electron');
  const called = [];
  t.mock.method(require('../../tools/lib/spike/pc'), 'recordPc', () => ({ node: process.version }));
  t.mock.method(require('../../tools/lib/spike/run'), 'nodeStep', async (step) => NODE_STEPS[step]);
  const values = electronValues();
  t.mock.method(electron, 'steps', async () => {
    called.push('steps');
    const { sp6, sp10, ...rest } = values;
    return { ...rest, blocked: ['https://example.invalid/'], netBlocked: ['fetch https://example.invalid/'] };
  });
  t.mock.method(electron, 'sp6', async () => (called.push('sp6'), values.sp6));
  t.mock.method(electron, 'sp10', async () => (called.push('sp10'), values.sp10));
  return { electron, called };
}

const NODE_ROWS = [
  ['SP1', 'recorded'],
  ['SP2', 'recorded'],
  ['SP3 (pdf.js)', 'pass'],
  ['SP5', 'pass'],
  ['SP9 (Node)', 'pass'],
];

test('runSpike with no --electron runs the Node steps and says plainly the Electron steps were not run', async (t) => {
  const dir = tempDir(t);
  const { called } = standIns(t);
  const r = await runSpike({ fixtures: dir, keep: path.join(dir, 'keep') });
  assert.deepEqual(called, [], 'an Electron step ran');
  assert.deepEqual(r.rows.slice(0, 5).map((x) => [x.step, x.status]), NODE_ROWS);
  const waiting = r.rows.slice(5);
  assert.deepEqual(waiting.map((x) => x.step), ['SP3 (viewer)', 'SP4', 'SP6', 'SP7', 'SP8', 'SP9 (Electron)', 'SP10']);
  for (const row of waiting) {
    assert.equal(row.status, 'waiting', row.step);
    assert.match(row.result, /^waiting: /, row.step);
  }
  assert.deepEqual([r.cancelled, r.netBlocked], [[], []]);
});

test('runSpike with an electron.exe that passes the gate runs the Electron steps and judges their rows', async (t) => {
  const dir = tempDir(t);
  const { electron, called } = standIns(t);
  t.mock.method(electron, 'waitingReason', () => null);
  const r = await runSpike({ electron: path.join(dir, 'electron.exe'), fixtures: dir, keep: path.join(dir, 'keep') });
  assert.deepEqual(called, ['steps', 'sp6', 'sp10']);
  assert.deepEqual(r.rows.map((x) => [x.step, x.status]), [...NODE_ROWS, ...electronRowsFrom(electronValues()).map((x) => [x.step, x.status])]);
  assert.deepEqual([r.cancelled, r.netBlocked], [['https://example.invalid/'], ['fetch https://example.invalid/']]);
});

test('SP6 waits SP6_GAP_MS between its two renders, and only between them', async (t) => {
  const runner = require('../../tools/lib/spike/run');
  const { sp6 } = require('../../tools/lib/spike/electron');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage().drawText('SYNTHETIC TEST DOCUMENT');
  const bytes = await pdf.save();
  const events = [];
  t.mock.method(runner, 'watched', async (command, args, opts) => {
    events.push(opts.label);
    fs.writeFileSync(args.find((a) => a.startsWith('--out=')).slice('--out='.length), bytes);
    return { code: 0, stdout: '', stderr: '' };
  });
  const r = await sp6('electron.exe', tempDir(t), { wait: async (ms) => events.push(`wait ${ms}`) });
  assert.deepEqual(events, ['SP6 render a', `wait ${SP6_GAP_MS}`, 'SP6 render b']);
  assert.deepEqual([r.raw, r.pageObjectsSame], ['identical', true]);
});

test('the steps process is watched with its time limit for each step, the other Electron processes as a whole', async (t) => {
  const runner = require('../../tools/lib/spike/run');
  const electron = require('../../tools/lib/spike/electron');
  const seen = [];
  t.mock.method(runner, 'watched', async (command, args, opts) => {
    seen.push([opts.label, opts.timeMs, opts.stepMark]);
    return { code: 1, stdout: '', stderr: '' };
  });
  const dir = tempDir(t);
  await assert.rejects(electron.steps('electron.exe', dir, dir, dir), /Electron steps wrote no result/);
  await assert.rejects(electron.sp10('electron.exe', dir), /SP10 wrote no result/);
  assert.deepEqual(seen, [
    ['Electron steps', electron.ELECTRON_STEP_MS, STEP_MARK],
    ['SP10', electron.ELECTRON_STEP_MS, undefined],
  ]);
});

// A stand-in for the steps process: for each time in ms given, it prints the step
// mark and the step's number, then waits that long.
const STAND_IN = `(async () => {
  for (const [i, ms] of JSON.parse(process.argv[2]).entries()) {
    console.log(process.argv[1] + 'step ' + (i + 1));
    await new Promise((r) => setTimeout(r, ms));
  }
})();`;

test('the time limit with a step mark is for each step, not one for all the steps', async (t) => {
  t.mock.method(os, 'freemem', () => 8e9);
  const run = (times, timeMs) => watched(process.execPath, ['-e', STAND_IN, STEP_MARK, JSON.stringify(times)], { label: 'the stand-in', timeMs, stepMark: STEP_MARK });
  // The baseline, timed in this run: the stand-in starts, marks one step and exits.
  const t0 = Date.now();
  await run([0], Infinity);
  const baseline = Date.now() - t0;
  // Each step takes half the limit, and the limit is many polls and baselines
  // long. So three steps run past one limit for all of them by half a limit, at
  // least 5 polls, and each step ends well inside its own limit.
  const limit = Math.max(8 * baseline, 10 * POLL_MS);
  const step = Math.floor(limit / 2);
  const r = await run([step, step, step], limit);
  assert.deepEqual(r.stdout.trim().split(/\r?\n/), [1, 2, 3].map((n) => `${STEP_MARK}step ${n}`));
  // A step past its own limit is still stopped, and the error names it.
  await assert.rejects(run([step, 2 * limit], limit), /^Error: the stand-in ran past its limit of [\d.]+ s in step 2 and was stopped$/);
});
