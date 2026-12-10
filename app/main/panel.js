'use strict';

// The data panel's facts (spec F5): where the matter's data lives (the matter
// folder, its output folder, the local cache, the diagnostic log and Electron's
// own data), every file the app wrote for the matter with its time and SHA-256,
// the requests the session's filter cancelled with their addresses, the calls
// the network block stopped in the main process (apart, since the panel's count
// is the filter's, as ruled on build issue 21, R1), the app and Electron versions, and the
// Electron checksum check.
//
// The files are listed from the matter folder each time, from
// <matter>/.court-bundler/ and <matter>/court-bundler-output/, so the panel
// shows the same after the local cache is deleted (T5.2). The checksum check
// hashes the running exe and compares it with one of the two hashes of an exe
// that tools/electron-pin.json holds, and its result says which (build issue 233,
// ruling 1, and exe-pin.js): Court Bundler.exe, as the portable build makes it
// with the app's icon written in, with courtBundlerExeSha256, and an exe of any
// other name, such as the electron.exe a clone is started with, with
// electronExeSha256, the hash of the file as Electron published it.
// Each read of the facts hashes every file and the running exe in full, except the
// Matter screen's read when it is opened from the rail (reuseHashes), which
// reads a file in full only when its size or times show it changed since the
// last read (hashOf).

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { OUTPUT } = require('./paths');
const { heldTo } = require('./exe-pin');

// The check's result, in the words the data panel and the Matter screen show: whether the running
// exe's hash is the pinned one, and which pinned hash that is, as one of exe-pin.js's PINS.
const matches = (held) => `matches ${held.words}`;
const differs = (held) => `does not match ${held.words}`;
const APP_FOLDERS = ['.court-bundler', OUTPUT];

// The SHA-256 of a file, read in pieces so a large file is not held whole.
function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

// The Matter screen asks for these facts each time it is opened from the rail
// (build issue 201), so every file's hash is kept with the size and the modified and changed
// times it was read at, and that read, and only that read (ruling 18), reads a
// file in full again only when one of them differs. The data panel's Refresh, with
// its check of the running exe, reads in full each time (rulings 18 and 20), since the
// panel is where the maintainer sees what the app wrote and whether the running exe
// is the pinned one, and it puts what it reads in the table. The rail's read may
// take a kept hash for both. The changed time is the system's and
// moves with any write, so a file put back with its old modified time still
// shows. A file whose times lie within the last RACY_MS of the read is not kept,
// since a later write inside the clock's grain would leave the times as they were.
// The table lives as long as the app, one small entry for each file path read.
const RACY_MS = 2000;
const hashes = new Map();

// The SHA-256 of a file with the stat taken just before. With reuse, from the
// table when the stat is the one the hash was made at. now is the read's start,
// in ms.
async function hashOf(file, stat, now, reuse) {
  const key = { size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs };
  const kept = hashes.get(file);
  if (reuse && kept && kept.size === key.size && kept.mtimeMs === key.mtimeMs && kept.ctimeMs === key.ctimeMs) return kept.sha256;
  const sha256 = await hashFile(file);
  if (now - Math.max(stat.mtimeMs, stat.ctimeMs) > RACY_MS) hashes.set(file, { ...key, sha256 });
  else hashes.delete(file);
  return sha256;
}

// Every file under the app's folders of the matter, as paths from the matter
// folder with forward slashes, in name order.
async function appFiles(matter, now, reuse) {
  const out = [];
  async function walk(rel) {
    const entries = await fsp.readdir(path.join(matter, rel), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) await walk(child);
      else if (e.isFile()) out.push(child);
    }
  }
  for (const folder of APP_FOLDERS) await walk(folder);
  out.sort();
  const files = [];
  for (const file of out) {
    const full = path.join(matter, ...file.split('/'));
    const stat = await fsp.stat(full);
    files.push({ file, size: stat.size, modified: stat.mtime.toISOString(), sha256: await hashOf(full, stat, now, reuse) });
  }
  return files;
}

// The check of the running exe against the pin. The fact pinned is the one hash of the pin that the
// exe is held to, which its name picks (exe-pin.js), and the result's words name that hash.
async function electronCheck(exePath, pinPath, now, reuse) {
  const held = heldTo(exePath);
  let pin;
  try {
    pin = JSON.parse(await fsp.readFile(pinPath, 'utf8'));
  } catch (error) {
    return { file: exePath, pinned: null, actual: null, result: differs(held), reason: `the pin ${pinPath} could not be read (${error.code || error.name})` };
  }
  const fields = pin && typeof pin === 'object' ? pin : {};
  const pinned = typeof fields[held.field] === 'string' ? fields[held.field].toLowerCase() : null;
  const actual = await fsp.stat(exePath).then((stat) => hashOf(exePath, stat, now, reuse), () => null).catch(() => null);
  const facts = { file: exePath, pinned, actual, version: fields.version, verifiedOn: fields.verifiedOn };
  if (!pinned) return { ...facts, result: differs(held), reason: `the pin ${pinPath} holds no ${held.field}, ${held.words}` };
  if (!actual) return { ...facts, result: differs(held), reason: `${exePath} could not be read` };
  return { ...facts, result: actual === pinned ? matches(held) : differs(held) };
}

// matter: the open matter folder or null. blockLog: session.js's. netLog:
// net-block.js's. reuseHashes: true for the Matter screen's read when it is
// opened from the rail, which may take a kept hash for a file and for
// electron.exe, and false for the rest. clock: the time in ms, for a test, as
// Date.now.
async function panelFacts({ matter, cacheDir, userData, logsDir, blockLog, netLog, exePath, pinPath, appVersion, electronVersion, reuseHashes = false, clock = Date.now }) {
  const now = clock();
  return {
    where: { matter: matter || null, output: matter ? path.join(matter, OUTPUT) : null, cache: cacheDir, logs: logsDir, electron: userData },
    files: matter ? await appFiles(matter, now, reuseHashes) : [],
    blocked: { count: blockLog.length, requests: blockLog.map(({ url, time }) => ({ url, time })) },
    mainBlocked: { count: netLog.length, calls: netLog.map(({ name, target }) => ({ name, target })) },
    versions: { app: appVersion, electron: electronVersion },
    electronCheck: await electronCheck(exePath, pinPath, now, reuseHashes),
  };
}

module.exports = { panelFacts, hashFile, matches, differs };
