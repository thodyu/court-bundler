'use strict';

// The version in the top bar (build issue 256): app/main/shell.js reads it from
// package.json, the data panel's facts carry it to the page, and the page's
// script (app/renderer/app.js) adds it to the words "Public preview". The first
// case changes the version package.json gives the main process, starts the
// shell on a stand-in Electron, and runs the page's script on the stand-in page
// of page-stand-in.js, answered by the shell's own IPC handler. The other cases
// answer the script with no version, and the words stay alone.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot } = require('./page-stand-in');
const { releaseMarker } = require('../../tools/lib/smoke');

const marker = (page) => page.element('release-marker').textContent;

// The shell as main.js starts it, with what needs a real Electron replaced, and
// gives the IPC handler the page's calls reach, as (name, arg).
async function shellCalls() {
  const start = require('../../app/main/start');
  const window = require('../../app/main/window');
  const frame = { routingId: 1, processId: 4, url: window.UI_URL };
  start.beforeReady = () => {};
  start.whenReady = () => ({});
  window.createMainWindow = async () => ({ isDestroyed: () => false, webContents: { mainFrame: frame } });
  const { startShell } = require('../../app/main/shell');
  let handler = null;
  await startShell({ app: { on: () => {}, whenReady: async () => {}, quit: () => {} }, ipcMain: { handle: (channel, fn) => (handler = fn) } });
  return (name, arg) => handler({ senderFrame: frame }, name, arg);
}

test('the top bar shows the version the main process reads from package.json and "Public preview" alone before it arrives', async (t) => {
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'top-bar-'));
  const before = process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA = local;
  t.after(() => {
    if (before === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = before;
    fs.rmSync(local, { recursive: true, force: true });
  });
  // shell.js takes the version as it loads, so it is changed first.
  require('../../package.json').version = '9.8.7';
  const call = await shellCalls();
  let facts = null;
  const page = boot({ panelFacts: (p, arg) => (facts = call('panelFacts', arg)) });
  const early = marker(page);
  await page.settle();
  assert.equal((await facts).ok, true);
  await page.settle();
  assert.equal(marker(page), 'Public preview 9.8.7');
  assert.equal(early, 'Public preview');
  // The Windows smoke driver waits for these words.
  assert.equal(releaseMarker('9.8.7'), marker(page));
});

test('the top bar stays "Public preview" when the read of the facts is refused', async () => {
  const page = boot({ panelFacts: () => ({ ok: false, error: { name: 'Refusal', code: 'x', message: 'The facts could not be read.', ruleId: null } }) });
  await page.settle();
  assert.equal(page.count('panelFacts'), 1);
  assert.equal(marker(page), 'Public preview');
});

for (const [form, versions] of [['no version', {}], ['a null version', { app: null }], ['an empty version', { app: '' }]]) {
  test(`the top bar stays "Public preview" when the facts give ${form}`, async () => {
    const page = boot({
      panelFacts: () => ({
        ok: true,
        value: {
          where: { matter: null, output: null, cache: '/c', logs: '/l', electron: '/e' },
          files: [],
          blocked: { count: 0, requests: [] },
          mainBlocked: { count: 0, calls: [] },
          versions: { ...versions, electron: '44.5.1' },
          electronCheck: { file: '/e/electron.exe', pinned: 'b'.repeat(64), actual: 'b'.repeat(64), result: "matches the pinned hash of Electron's electron.exe" },
        },
      }),
    });
    await page.settle();
    // The data panel was filled, so the script got past the facts.
    assert.equal(page.facts('electron')['Electron version'], '44.5.1');
    assert.equal(marker(page), 'Public preview');
  });
}
