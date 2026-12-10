'use strict';

// The main script of electron-notes.test.js, run by the pinned Electron. With
// --probe=type it writes how Electron started (process.type, and whether
// require('electron') is Electron's module) to --result and quits. With
// --probe=print it prints a hidden window to PDF twice, 2.1 s apart, and writes
// the CreationDate and ModDate strings of each. With
// --probe=tmp --temp=<folder> it points TMP, TEMP and Electron's temp path at the
// folder before ready, opens a hidden window and writes the folder's files while
// the window is open and after it is destroyed.

const fs = require('node:fs');
const path = require('node:path');
const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').slice(name.length + 3);
const file = arg('result');
const probe = arg('probe');

function write(value) {
  fs.writeFileSync(file, JSON.stringify(value));
}

let electron;
try {
  electron = require('electron');
} catch (error) {
  write({ type: String(process.type), electron: error.code });
  process.exit(0);
}

const { app, BrowserWindow } = electron;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function tmp(temp) {
  // A file Chromium is deleting can go between the listing and the stat.
  const sizeOf = (name) => {
    try {
      return fs.statSync(path.join(temp, name)).size;
    } catch {
      return null;
    }
  };
  const listing = () => fs.readdirSync(temp).map((name) => ({ name, bytes: sizeOf(name) })).filter((f) => f.bytes !== null);
  const settled = async (open) => {
    for (let i = 0; i < 50; i++) {
      if ((listing().length > 0) === open) break;
      await sleep(100);
    }
    return listing();
  };
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('data:text/html,<p>x</p>');
  const open = await settled(true);
  win.destroy();
  const closed = await settled(false);
  write({ type: process.type, open, closed });
}

async function print() {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('data:text/html,<p>x</p>');
  const dates = async () => {
    const text = Buffer.from(await win.webContents.printToPDF({})).toString('latin1');
    return ['CreationDate', 'ModDate'].map((key) => (text.match(new RegExp(`/${key}\\s*\\((D:[^)]*)\\)`)) || [])[1]);
  };
  const first = await dates();
  await sleep(2100);
  const second = await dates();
  write({ type: process.type, first, second });
}

if (probe === 'print') {
  app.commandLine.appendSwitch('no-proxy-server');
  app.whenReady().then(print).catch((error) => write({ error: String(error) })).finally(() => app.quit());
} else if (probe === 'tmp') {
  const temp = arg('temp');
  process.env.TMP = temp;
  process.env.TEMP = temp;
  app.setPath('temp', temp);
  app.commandLine.appendSwitch('no-proxy-server');
  // Electron quits when its last window is destroyed unless a handler is there.
  app.on('window-all-closed', () => {});
  app.whenReady().then(() => tmp(temp)).catch((error) => write({ error: String(error) })).finally(() => app.quit());
} else {
  write({ type: process.type, electron: typeof electron.app });
  app.quit();
}
