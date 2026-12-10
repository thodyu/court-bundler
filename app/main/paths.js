'use strict';

// The path guard of the preload API (spec section 4.2). A path from the renderer
// reaches an engine only if it lies in the matter folder or the user chose it in
// a dialog this run. Whatever its place, it is refused if it is not a full path,
// holds a control character, is a network (UNC) or device path, has a ".." part,
// names a reserved device in any part, holds a ":" other than a drive's (a stream
// name), or has a part that ends in a dot or a space, which Windows drops. A path
// in the matter folder whose real place, through a link or a junction, is outside
// it is refused too, whether or not the path exists yet. So is a path through a
// link or a junction that leads nowhere.
//
// A matter on the firm's share is opened through its drive letter, since a UNC
// path is refused.

const fs = require('node:fs');
const path = require('node:path');
const { Refusal } = require('../../engine/exhibits/refusal');
const { shown: shownValue } = require('./args');

const MAX = 4096;
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;

const refuse = (message) => new Refusal('path', message);
// What was given, for a refusal. A path is shown whole, since its end names the
// file. Any other value is shown as args.js shows it: cut, or by its kind when
// JSON cannot write it.
const shown = (p) => (typeof p === 'string' ? JSON.stringify(p) : shownValue(p));

// The checks every path takes, a chosen one too. what: "file" or "folder", for
// what to do. Returns the path.
function lexical(p, what = 'file') {
  if (typeof p !== 'string' || p === '') throw refuse(`${shown(p)} is not a path. Choose the ${what} in a dialog.`);
  if (p.length > MAX) throw refuse(`The path has ${p.length} characters, over the limit of ${MAX}. Choose a ${what} whose path is shorter.`);
  if (/[\u0000-\u001f]/.test(p)) throw refuse(`${shown(p)} holds a control character. Rename it without one, then choose it again.`);
  if (/^[\\/]{2}/.test(p)) throw refuse(`${shown(p)} is a network (UNC) path or a device path. Choose the ${what} through a drive letter mapped to the share.`);
  const parts = p.split(/[\\/]/);
  if (parts.includes('..')) throw refuse(`${shown(p)} has a ".." part. Choose the ${what} itself.`);
  for (const part of parts) {
    if (DEVICE.test(part.split('.')[0].trim())) throw refuse(`${shown(p)} names a device (${part}), not a file or folder. Choose a ${what} with another name.`);
    if (/[. ]$/.test(part) && part !== '.') throw refuse(`${shown(p)} has a part that ends in a dot or a space (${shown(part)}). Rename it so no part ends in one, then choose it again.`);
  }
  if (p.indexOf(':', /^[A-Za-z]:/.test(p) ? 2 : 0) >= 0) throw refuse(`${shown(p)} holds a ":" that is not a drive's. Choose a ${what} whose name holds none.`);
  if (!path.isAbsolute(p)) throw refuse(`${shown(p)} is not a full path. Choose the ${what} in a dialog.`);
  return p;
}

// Whether p is inside folder, not the folder itself, by their names.
const insideOf = (folder, p) => {
  const rel = path.relative(folder, p);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

// The folder in a matter that the builds write to.
const OUTPUT = 'court-bundler-output';

// The paths the user chose in a dialog this run, compared as the platform does:
// without regard to case on Windows.
function chosenSet(platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const key = (file) => (platform === 'win32' ? p.normalize(file).toLowerCase() : p.normalize(file));
  const keys = new Set();
  return {
    add: (file) => keys.add(key(file)),
    has: (file) => typeof file === 'string' && keys.has(key(file)),
  };
}

// The real path of p, through every link and junction, for a path that may not
// exist yet: the real path of its deepest part that exists, with the rest joined
// on. A link counts as a part that exists, so null when one leads nowhere.
function realPath(p) {
  let rest = '';
  for (let at = path.resolve(p); ; at = path.dirname(at)) {
    if (fs.lstatSync(at, { throwIfNoEntry: false })) {
      try {
        return path.join(fs.realpathSync.native(at), rest);
      } catch {
        return null;
      }
    }
    if (path.dirname(at) === at) return path.resolve(p);
    rest = path.join(path.basename(at), rest);
  }
}

// p: a path from the renderer. matter: the open matter folder, or null. chosen:
// from chosenSet. Returns the path, or throws a Refusal with code "path".
//
// The check and the engine's read or write are two steps, so a link made in the
// matter folder between them is not seen.
function checkPath(p, { matter, chosen }) {
  lexical(p);
  if (chosen.has(p)) return p;
  if (!matter || !insideOf(matter, p)) throw refuse(`${shown(p)} is not in the matter folder and was not chosen in a dialog. Choose it in a dialog, with Add files or Choose the body PDF.`);
  const real = { matter: realPath(matter), p: realPath(p) };
  if (!real.matter || !real.p) throw refuse(`${shown(p)} goes through a link or a junction that leads nowhere. Choose the file in a dialog.`);
  if (!insideOf(real.matter, real.p)) {
    throw refuse(`${shown(p)} leads outside the matter folder, through a link or a junction. Choose the file itself in a dialog, not through the link.`);
  }
  return p;
}

// A path the user chose in a dialog: the matter folder, or a file.
function checkFolder(p, what = 'folder') {
  return lexical(p, what);
}

module.exports = { checkPath, checkFolder, chosenSet, insideOf, OUTPUT };
