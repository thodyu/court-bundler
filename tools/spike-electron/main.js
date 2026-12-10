'use strict';

// The spike's Electron steps (spec section 4.5). Run with the pinned electron.exe:
//
//   electron.exe tools/spike-electron/main.js --mode=render --html=<file> --out=<pdf> --data=<folder>
//     renders one HTML file with printToPDF and quits (SP6 runs it twice, in two fresh processes).
//   electron.exe tools/spike-electron/main.js --mode=steps --fixtures=<folder> --keep=<folder> --data=<folder> --result=<file>
//     SP3 in Chromium's PDF viewer, SP4, SP7, SP8, and SP9 with a printToPDF index.
//     Each step stands alone: a step that throws records its error under its own
//     key, and the later steps still run. Each prints a STEP_MARK line as it
//     starts, so the parent's time limit is for each step.
//   electron.exe tools/spike-electron/main.js --mode=probe --input=<json list of texts> --data=<folder> --result=<file>
//     the glyph probe and its print on each text, for the SP8 test.
//
// Render windows are hidden. The one PDF viewer window of SP3 is shown, since the
// viewer draws only when visible. Every window is sandboxed and isolated, and the
// session cancels every request that isLocalUrl (tools/lib/spike/checks.js) does
// not let through, so the spike makes no network call. The network block of SP10
// is loaded first here too, so the steps run as the app's main process will.
// Electron's own data goes under --data, a temporary folder.

const block = require('./net-block');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { app, BrowserWindow, session } = require('electron');
const { PDFDocument } = require('pdf-lib');
const { arg, useDataFolder } = require('./args');
const { indexHtml, textHtml, FONT_STACK } = require('../lib/spike/index-html');
const { probeSource, codePoint } = require('../lib/spike/probe');
const { settledCapture, sleep, lockDown, runSteps, sp8, SP4_ROWS } = require('../lib/spike/checks');
const { buildBundle } = require('../../fixtures/lib/bundle');
const { openPdf, closePdf } = require('../../engine/check/pdf');
const { readManifest } = require('../../fixtures/lib/manifest');

const mode = arg('mode');
const data = useDataFolder(app);

// Electron quits when its last window closes unless the app listens for this. The
// steps open and close one window at a time, and the run ends with app.exit.
app.on('window-all-closed', () => {});

// The requests the session cancelled.
const cancelled = [];

function hiddenWindow() {
  return new BrowserWindow({
    show: false,
    width: 900,
    height: 1100,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
}

const PRINT = { pageSize: 'A4', printBackground: true, preferCSSPageSize: true };

async function renderPdf(htmlFile) {
  const win = hiddenWindow();
  try {
    await win.loadFile(htmlFile);
    return await win.webContents.printToPDF(PRINT);
  } finally {
    win.destroy();
  }
}

// Renders an index page with the glyph probe in front of it: the probe runs in
// the render window before printing, and the build stops with an error naming
// every missing character (spec section 2.1).
async function probedRender(htmlFile, text) {
  const win = hiddenWindow();
  try {
    await win.loadFile(htmlFile);
    const missing = await win.webContents.executeJavaScript(probeSource(text, FONT_STACK));
    if (missing.length) throw new Error(`the index uses characters no installed font covers: ${missing.join(', ')}`);
    return await win.webContents.printToPDF(PRINT);
  } finally {
    win.destroy();
  }
}

function writeHtml(name, html) {
  const file = path.join(data, name);
  fs.writeFileSync(file, html);
  return file;
}

// SP3, the viewer half: opens the outline file in Chromium's PDF viewer and reads
// back the bookmarks the viewer holds, polling for up to 15 s while it loads. The
// viewer is an extension frame inside the window's own contents. Its bookmarks are
// a private field, so if it cannot be read the screenshot is kept for a person.
const VIEWER = /^chrome-extension:\/\/mhjfbmdgcfjbbpaeojofohoefgiehjai\//;
const READ_BOOKMARKS = `(() => {
  const v = document.querySelector('pdf-viewer');
  const b = v && (v.bookmarks_ || v.bookmarks);
  return b && b.length ? b.map((x) => ({ title: x.title, page: x.page + 1 })) : null;
})()`;
async function viewerOutline(file, keep, expected) {
  const win = new BrowserWindow({ show: true, width: 1200, height: 900, webPreferences: { plugins: true, sandbox: true, contextIsolation: true, spellcheck: false } });
  try {
    // The viewer may take over the navigation, which rejects loadFile with
    // ERR_ABORTED although the PDF opens, so a rejection does not end the step.
    const loadError = await win.loadFile(file).then(
      () => null,
      (e) => e.message,
    );
    let frame = null;
    let read = null;
    for (const started = Date.now(); Date.now() - started < 15000 && !read; await sleep(250)) {
      frame = win.webContents.mainFrame.framesInSubtree.find((f) => VIEWER.test(f.url)) || null;
      if (frame) read = await frame.executeJavaScript(READ_BOOKMARKS).catch(() => null);
    }
    // The viewer draws a little after its bookmarks load, so the screenshot waits
    // up to 10 s for something other than one plain colour. A screenshot that
    // cannot be taken is reported in the row and does not end the step.
    const { image, blank, error } = await settledCapture(() => win.webContents.capturePage(undefined, { stayAwake: true }));
    const shot = path.join(keep, 'sp3-viewer.png');
    fs.rmSync(shot, { force: true });
    if (image) fs.writeFileSync(shot, image.toPNG());
    const correct = read ? expected.filter((e, i) => read[i] && read[i].title === e.title && read[i].page === e.page).length : null;
    return { loadError, viewerFound: Boolean(frame), read: read ? read.length : null, correct, screenshot: image ? shot : null, screenshotBlank: blank, screenshotError: error };
  } finally {
    win.destroy();
  }
}

// SP4: an index of SP4_ROWS rows, rendered with printToPDF and inserted after
// page 1 of the SP3 file.
async function sp4(keep) {
  const rows = readManifest('limits-docs')
    .documents.slice(0, SP4_ROWS)
    .map((d, i) => ({ no: i + 1, description: d.description, originalCopy: d.originalCopy, page: 100 + i }));
  let t = performance.now();
  const indexPdf = await renderPdf(writeHtml('sp4-index.html', indexHtml({ scope: readManifest('state-agreed').scope, rows })));
  const renderMs = performance.now() - t;
  t = performance.now();
  const merged = await PDFDocument.load(fs.readFileSync(path.join(keep, 'sp3-outline.pdf')), { updateMetadata: false });
  const index = await PDFDocument.load(indexPdf, { updateMetadata: false });
  const copied = await merged.copyPages(index, index.getPageIndices());
  copied.forEach((p, i) => merged.insertPage(1 + i, p));
  fs.writeFileSync(path.join(keep, 'sp4-inserted.pdf'), await merged.save());
  return { renderMs, insertMs: performance.now() - t, indexPages: index.getPageCount(), pages: merged.getPageCount() };
}

// SP7: the T1.11 description rendered and extracted with pdf.js, every text item
// joined in reading order (whitespace items included), then normalised to NFC.
async function sp7(keep, description) {
  const textPdf = await renderPdf(writeHtml('sp7-text.html', textHtml(description)));
  fs.writeFileSync(path.join(keep, 'sp7-text.pdf'), textPdf);
  const doc = await openPdf({ data: textPdf });
  let extracted;
  try {
    const content = await (await doc.getPage(1)).getTextContent();
    extracted = content.items
      .map((it) => it.str || '')
      .filter((s) => s !== 'SYNTHETIC TEST DOCUMENT')
      .join('')
      .trim()
      .normalize('NFC');
  } finally {
    await closePdf(doc);
  }
  const points = (s) => Array.from(s).map(codePoint);
  const expected = description.normalize('NFC');
  return { equal: extracted === expected, expected, extracted, expectedPoints: points(expected), extractedPoints: points(extracted) };
}

// A text rendered through the glyph probe, in a page saved as name, for SP8.
const probedText = (name, text) => probedRender(writeHtml(name, textHtml(text)), text);

// SP9 with the index rendered by printToPDF, through the same build as the Node
// run: read and hash the 30 files, cover, index rendered twice (once to count its
// pages, once with the page numbers), merge, stamps, outline, Info and trailer ID,
// save, and write the file and its build record. Memory is sampled every 100 ms
// over every Electron process, and the main process's own OS peak is kept too.
async function sp9(fixtures, keep) {
  const perf = readManifest('perf-600');
  const agreed = readManifest('state-agreed');
  let peakMain = process.memoryUsage().rss;
  let peakAll = 0;
  const sampler = setInterval(() => {
    peakMain = Math.max(peakMain, process.memoryUsage().rss);
    peakAll = Math.max(peakAll, app.getAppMetrics().reduce((s, m) => s + m.memory.workingSetSize * 1024, 0));
  }, 100);
  try {
    const t = performance.now();
    const sources = perf.documents.map((d) => ({ path: `perf-600/${d.file}`, doc: d, bytes: fs.readFileSync(path.join(fixtures, 'perf-600', d.file)) }));
    const inputBytes = sources.reduce((s, x) => s + x.bytes.length, 0);
    let renders = 0;
    const output = path.join(keep, 'sp9-electron-bundle.pdf');
    const { bytes, record } = await buildBundle({
      bundle: 'agreed',
      matter: agreed.matter,
      scope: agreed.scope,
      bundleDate: '2026-09-01',
      filingParty: 'Claimant',
      sources,
      outputFile: path.basename(output),
      renderIndex: ({ groups }) => {
        renders++;
        const all = groups.flatMap((g) => g.rows);
        return probedRender(writeHtml(`sp9-index-${renders}.html`, indexHtml({ scope: agreed.scope, rows: all })), all.map((r) => r.description).join(''));
      },
    });
    fs.writeFileSync(output, bytes);
    fs.writeFileSync(`${output}.build.json`, `${JSON.stringify(record, null, 2)}\n`);
    return {
      ms: performance.now() - t,
      renders,
      indexPages: record.index.pageCount,
      inputBytes,
      outputBytes: bytes.length,
      ratio: bytes.length / inputBytes,
      peakRssMain: Math.max(peakMain, process.resourceUsage().maxRSS * 1024),
      peakWorkingSetAll: peakAll,
    };
  } finally {
    clearInterval(sampler);
  }
}

// The glyph probe and its print on each text of --input, a JSON list, for the SP8
// test. Returns { stopped, message } for each text.
async function probeTexts() {
  const texts = JSON.parse(fs.readFileSync(arg('input'), 'utf8'));
  const out = [];
  for (const [i, text] of texts.entries()) {
    try {
      await probedRender(writeHtml(`probe-${i}.html`, textHtml(text)), text);
      out.push({ stopped: false });
    } catch (error) {
      out.push({ stopped: true, message: error.message });
    }
  }
  return out;
}

async function steps() {
  const fixtures = arg('fixtures');
  const keep = arg('keep');
  const description = readManifest('unicode').documents[0].description;
  const expected = JSON.parse(fs.readFileSync(path.join(keep, 'sp3-expected.json'), 'utf8'));
  return runSteps(
    [
      ['sp3viewer', () => viewerOutline(path.join(keep, 'sp3-outline.pdf'), keep, expected)],
      ['sp4', () => sp4(keep)],
      ['sp7', () => sp7(keep, description)],
      ['sp8', () => sp8(keep, description, probedText)],
      ['sp9electron', () => sp9(fixtures, keep)],
    ],
    { cancelled, blockLog: block.log },
  );
}

app.whenReady().then(async () => {
  lockDown(session.defaultSession, cancelled);
  try {
    if (mode === 'render') {
      fs.writeFileSync(arg('out'), await renderPdf(arg('html')));
    } else if (mode === 'steps') {
      fs.writeFileSync(arg('result'), JSON.stringify(await steps()));
    } else if (mode === 'probe') {
      fs.writeFileSync(arg('result'), JSON.stringify(await probeTexts()));
    } else {
      throw new Error(`unknown --mode=${mode}`);
    }
    app.exit(0);
  } catch (error) {
    const file = arg('result');
    if (file) fs.writeFileSync(file, JSON.stringify({ error: String(error && error.stack) }));
    console.error(error);
    app.exit(1);
  }
});
