'use strict';

// The portable build of build issue 116: one zip that a person with no developer tools extracts and runs.
// It checks the hand-saved Electron zip as tools/check-electron does, unpacks it and checks
// electron.exe against the pin's electronExeSha256, the hash of the file as Electron published it.
// Only then does it rename electron.exe to Court Bundler.exe and write the app's icon into it
// (exe-icon.js, build issue 233), so File Explorer shows the Court Bundler mark on the file, and it
// checks the exe it made against the pin's courtBundlerExeSha256, the hash app/main/panel.js holds
// the running Court Bundler.exe to. It changes nothing else of Electron's. It copies the files the app
// needs at run time into resources/app, where Electron looks for an app, and a demo root made by
// tools/demo-reset in as Court Bundler demo. Then it writes Court Bundler <version> Windows.zip and
// SHA256SUMS.txt in the output folder. Nothing is downloaded, and no system zip tool is called.

const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { checkElectron, sha256, PIN_COMMAND } = require('./electron');
const { safeRelativePath, writeZip, zipEntry } = require('./zip');
const { MARKER } = require('./demo-reset');
const { ICON } = require('./icon');
const { ExeIconError, writeExeIcon } = require('./exe-icon');
const { BUILT_EXE: EXE, PINS } = require('../../app/main/exe-pin');

const REPO = path.join(__dirname, '..', '..');
const APP = 'resources/app';
const DEMO = 'Court Bundler demo';
const SUMS = 'SHA256SUMS.txt';
const zipName = (version) => `Court Bundler ${version} Windows.zip`;

// What resources/app holds, from the repository: each entry a file, or a folder, ending in "/".
// A package's folder is copied whole. A folder of the repository's own is copied but for the names
// in it that start with a dot (the .gitkeep files). Each is there
// because a line of the app needs it at run time, as build issue 116's report lists, or for the licence terms.
const APP_FILES = [
  'app/main/',
  'app/preload/',
  'app/renderer/',
  'engine/',
  'tools/electron-pin.json',
  'tools/lib/licences.js',
  'package.json',
  'package-lock.json',
  'LICENSE',
  'NOTICE',
  'THIRD_PARTY_NOTICES.txt',
  'node_modules/@pdf-lib/standard-fonts/',
  'node_modules/@pdf-lib/upng/',
  'node_modules/pako/',
  'node_modules/pdf-lib/',
  'node_modules/pdfjs-dist/',
  'node_modules/tslib/',
];

// The files Electron starts the app from, in resources/app.
const ENTRY_POINTS = ['app/main/main.js', 'app/preload/preload.js'];

class BuildError extends Error {}
const refuse = (message) => {
  throw new BuildError(message);
};

// The SHA-256 of a file, read whole. The largest the build hashes is its own zip, under 200 MB.
const hashFile = (file) => sha256(fs.readFileSync(file));

// Every file and folder under dir, as paths from it with forward slashes, folders ending in "/",
// in name order. A link is refused, never followed. skipDots leaves out each name that starts
// with a dot, with what is under it.
function listTree(dir, { what, skipDots = false }) {
  const out = [];
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
      if (skipDots && name.startsWith('.')) continue;
      const child = rel ? `${rel}/${name}` : name;
      const stat = fs.lstatSync(path.join(dir, child));
      if (stat.isDirectory()) {
        out.push(`${child}/`);
        walk(child);
      } else if (stat.isFile()) {
        out.push(child);
      } else {
        refuse(`${what} holds a link, ${path.join(dir, child)}, and the build copies only files and folders`);
      }
    }
  };
  walk('');
  return out;
}

// Copies the files and folders of listTree from one folder into another.
function copyTree(from, to, list) {
  fs.mkdirSync(to, { recursive: true });
  for (const rel of list) {
    if (rel.endsWith('/')) fs.mkdirSync(path.join(to, rel), { recursive: true });
    else fs.copyFileSync(path.join(from, rel), path.join(to, rel));
  }
}

// A require written out, as require('x') or require.resolve('x'), with any quote, and any call of
// require, for telling them apart from one that names its module some other way.
const WRITTEN_OUT = /\brequire(?:\.resolve)?\s*\(\s*(['"`])([^'"`$\\]+)\1\s*\)/g;
const ANY_CALL = /\brequire(?:\.resolve)?\s*\(/g;

// Follows every require from the entry points of an app folder laid out as resources/app, with
// Node's own resolution from the requiring file, and returns { reached, problems, unread }: reached,
// the files a require reaches, as paths from appDir with forward slashes, problems, each require
// that resolves nowhere or outside appDir, each that does not write out its module, and each entry
// point that is missing, and unread, each file reached that may load others but is not read. electron
// and node: modules are passed over. A .js or .cjs file is read for its requires. A .json file holds
// none. Any other file (an .mjs, an ES module) is not read, so its imports are not followed, and it
// is listed in unread for the build to name.
function traceRequires(appDir) {
  const dir = path.resolve(appDir);
  const rel = (file) => path.relative(dir, file).split(path.sep).join('/');
  // A Node module resolves to its bare name, and a file on another drive to an absolute path.
  const inside = (file) => {
    if (!path.isAbsolute(file)) return false;
    const r = path.relative(dir, file);
    return r !== '' && r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r);
  };
  const reached = new Set();
  const problems = [];
  const unread = [];
  const queue = ENTRY_POINTS.map((entry) => path.join(dir, entry));
  for (const file of queue) reached.add(rel(file));
  while (queue.length) {
    const file = queue.shift();
    if (!fs.existsSync(file)) {
      problems.push(`${rel(file)}, an entry point, is missing`);
      reached.delete(rel(file));
      continue;
    }
    if (!/\.c?js$/.test(file)) {
      if (!file.endsWith('.json')) unread.push(rel(file));
      continue;
    }
    const resolve = Module.createRequire(file).resolve;
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const at = `${rel(file)}:${i + 1}`;
        const calls = [...line.matchAll(WRITTEN_OUT)];
        for (let n = calls.length; n < [...line.matchAll(ANY_CALL)].length; n++) problems.push(`${at}, a require whose module is not written out`);
        for (const [, , name] of calls) {
          if (name === 'electron' || name.startsWith('node:')) continue;
          let to;
          try {
            to = resolve(name);
          } catch {
            problems.push(`${at} "${name}", which resolves nowhere`);
            continue;
          }
          if (!inside(to)) {
            problems.push(`${at} "${name}", which resolves outside resources/app`);
          } else if (!reached.has(rel(to))) {
            reached.add(rel(to));
            queue.push(to);
          }
        }
      });
  }
  return { reached, problems, unread };
}

// The app's version, from the repository's package.json, which names the zip.
function appVersion(root) {
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) refuse(`package.json's version ${JSON.stringify(version)} is not of the form x.y.z`);
  return version;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

// The pin, refused unless it is an object holding a version of the form x.y.z and the three SHA-256
// values the build checks (the Electron zip's, electron.exe's as Electron published it, and
// Court Bundler.exe's as the build makes it), each 64 lower-case hex digits as tools/check-electron
// writes them.
function readPin(pinPath) {
  let pin;
  try {
    pin = JSON.parse(fs.readFileSync(pinPath, 'utf8'));
  } catch (error) {
    refuse(`the pin ${pinPath} cannot be read: ${error.message.split('\n')[0]}`);
  }
  const fields = pin && typeof pin === 'object' ? pin : {};
  if (typeof fields.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(fields.version)) refuse(`the pin ${pinPath} has no version of the form x.y.z`);
  for (const field of ['zipSha256', PINS.electron.field, PINS.built.field]) {
    if (typeof fields[field] !== 'string' || !SHA256_HEX.test(fields[field])) refuse(`the pin ${pinPath} has no ${field} of the form 64 lower-case hex digits`);
  }
  return fields;
}

// The demo root's files and folders. Refused unless it is a folder and one of its files is
// demo-reset's marker.
function demoFiles(demoRoot) {
  const stat = fs.lstatSync(demoRoot, { throwIfNoEntry: false });
  if (!stat || !stat.isDirectory()) refuse(`the demo root ${demoRoot} is not a folder`);
  const list = listTree(demoRoot, { what: 'the demo root' });
  if (!list.some((rel) => path.posix.basename(rel) === MARKER)) refuse(`the demo root ${demoRoot} holds no ${MARKER}, so it is not one tools/demo-reset made`);
  return list;
}

// Copies the app list from root into appDir. Refused when an entry is missing.
function copyApp(root, appDir) {
  for (const entry of APP_FILES) {
    const folder = entry.endsWith('/');
    const from = path.join(root, folder ? entry.slice(0, -1) : entry);
    const stat = fs.lstatSync(from, { throwIfNoEntry: false });
    if (!stat || (folder ? !stat.isDirectory() : !stat.isFile())) refuse(`the app needs ${entry}, and ${root} holds no such ${folder ? 'folder' : 'file'}`);
    const to = path.join(appDir, entry);
    if (folder) {
      // A package is copied whole, as package-lock.json installs it (R16). Only the repository's own
      // folders leave out their dot-named files.
      copyTree(from, to, listTree(from, { what: 'the app', skipDots: !entry.startsWith('node_modules/') }));
    } else {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
}

// The zip's entries for the folder, each made only when it is written. Refused when a name is one
// Windows does not write as the file it names, or two names differ only in case.
function* entriesOf(folder, list) {
  const seen = new Map();
  for (const rel of list) {
    const name = rel.replace(/\/$/, '');
    if (safeRelativePath(name) !== name) refuse(`${name} is not a name Windows writes as a file`);
    // Windows compares names by its upper-case table, where ſ is S, so the key is in upper case.
    const key = name.toUpperCase();
    if (seen.has(key)) refuse(`${name} and ${seen.get(key)} differ only in case, and Windows holds them as one file`);
    seen.set(key, name);
    yield rel.endsWith('/') ? zipEntry(rel) : zipEntry(rel, fs.readFileSync(path.join(folder, rel)));
  }
}

// electron.exe's bytes with the icon file of the repository at root written into them (build issue 233,
// ruling 1): the six frames of it that the exe takes, and no other (ruling 9). Refused when the
// repository holds no icon file, or the icon write refuses the icon or the program.
function withIcon(electronExe, root) {
  const iconPath = path.join(root, ICON);
  const stat = fs.lstatSync(iconPath, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) refuse(`the app needs ${ICON}, and ${root} holds no such file`);
  try {
    return writeExeIcon(electronExe, fs.readFileSync(iconPath));
  } catch (error) {
    if (!(error instanceof ExeIconError)) throw error;
    refuse(`the icon ${iconPath} cannot be written into ${EXE}: ${error.message}`);
  }
}

// Builds the zip. electronFolder holds the hand-saved Electron zip and SHASUMS256.txt, demoRoot is
// a demo root made by tools/demo-reset, and output a folder that does not exist yet. root is the
// repository, and pinPath the pin the Electron zip, electron.exe and the Court Bundler.exe made from
// it are checked against. A refusal
// throws a BuildError, ElectronCheckError or ZipError of one line. On any error after the output
// folder is made, the build removes it, and each folder above it that the build made for it, so
// long as that folder is empty once what is below it is gone. Returns what it wrote, and the files
// the require check did not read. exeSha256 is the hash of Court Bundler.exe as built, and
// electronExeSha256 that of the electron.exe it was made from.
function buildPortable({ electronFolder, demoRoot, output, root = REPO, pinPath = path.join(root, 'tools', 'electron-pin.json') }) {
  const out = path.resolve(output);
  if (fs.lstatSync(out, { throwIfNoEntry: false })) refuse(`the output folder ${out} already exists. Name a new one.`);
  const version = appVersion(root);
  const pin = readPin(pinPath);
  const demo = demoFiles(path.resolve(demoRoot));

  // The first folder above out that the build makes, or undefined when out's parent was there.
  const firstMade = fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.mkdirSync(out);
  try {
    const stage = path.join(out, 'staging');
    const unpacked = path.join(stage, 'electron');
    const found = checkElectron({ folder: path.resolve(electronFolder), version: pin.version, dest: unpacked, pinPath: path.join(stage, 'electron-pin.json'), icon: null });
    if (found.zipSha256 !== pin.zipSha256) refuse(`${found.zipName} has SHA-256 ${found.zipSha256}, and the pin in ${pinPath} names ${pin.zipSha256}`);
    for (const added of [EXE, APP, DEMO]) {
      if (fs.lstatSync(path.join(unpacked, added), { throwIfNoEntry: false })) refuse(`the Electron zip already holds ${added}, which the build adds`);
    }
    // Electron's published hash is checked first, on electron.exe as it came, so a changed Electron
    // download is refused here, before the icon is written (build issue 233, ruling 2).
    const electronExe = fs.readFileSync(path.join(unpacked, 'electron.exe'));
    const electronExeSha256 = sha256(electronExe);
    if (electronExeSha256 !== pin[PINS.electron.field]) refuse(`electron.exe has SHA-256 ${electronExeSha256}, and the pin in ${pinPath} names ${pin[PINS.electron.field]} for Electron's own electron.exe`);
    fs.renameSync(path.join(unpacked, 'electron.exe'), path.join(unpacked, EXE));
    fs.writeFileSync(path.join(unpacked, EXE), withIcon(electronExe, root));
    // The exe as it lies on the disk is what the zip will hold, so that is what is hashed.
    const exeSha256 = hashFile(path.join(unpacked, EXE));
    if (exeSha256 !== pin[PINS.built.field]) {
      refuse(`${EXE} has SHA-256 ${exeSha256} with the icon written into it, and the pin in ${pinPath} names ${pin[PINS.built.field]} for it. If the icon or the code that writes it changed, write the pin again with: ${PIN_COMMAND}`);
    }

    const appDir = path.join(unpacked, APP);
    copyApp(root, appDir);
    const { problems, unread } = traceRequires(appDir);
    if (problems.length) refuse(`${APP} fails the require check at ${problems.length} ${problems.length === 1 ? 'place' : 'places'}, the first ${problems[0]}`);
    copyTree(path.resolve(demoRoot), path.join(unpacked, DEMO), demo);

    const zipPath = path.join(out, zipName(version));
    const fd = fs.openSync(zipPath, 'wx');
    let written;
    try {
      // writeFileSync on a descriptor writes the whole piece, going on after a short write.
      written = writeZip(entriesOf(unpacked, listTree(unpacked, { what: 'the unpacked build' })), (piece) => fs.writeFileSync(fd, piece));
    } finally {
      fs.closeSync(fd);
    }
    const onDisk = fs.statSync(zipPath).size;
    if (onDisk !== written.bytes) refuse(`the zip ${zipPath} is ${onDisk} bytes on disk, and ${written.bytes} bytes were written to it`);
    const zipSha256 = hashFile(zipPath);
    fs.writeFileSync(path.join(out, SUMS), `${zipSha256}  ${zipName(version)}\n`);
    fs.rmSync(stage, { recursive: true });
    return { zipPath, zipSha256, exeSha256, electronExeSha256, bytes: written.bytes, entries: written.entries, unread };
  } catch (error) {
    fs.rmSync(out, { recursive: true, force: true });
    removeMadeParents(path.dirname(out), firstMade);
    throw error;
  }
}

// Removes dir and each folder above it up to firstMade, the folders the build made above the
// output folder. Walking up from dir, a folder lies under firstMade, or is firstMade, while its
// path starts with firstMade's. rmdir removes only an empty folder, so one that has come to hold
// anything else stays, with every folder above it.
function removeMadeParents(dir, firstMade) {
  if (!firstMade) return;
  for (let at = dir; at.startsWith(firstMade); at = path.dirname(at)) {
    try {
      fs.rmdirSync(at);
    } catch {
      return;
    }
  }
}

module.exports = { APP_FILES, ENTRY_POINTS, EXE, DEMO, BuildError, zipName, buildPortable, traceRequires };
