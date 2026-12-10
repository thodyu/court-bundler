'use strict';

// Watches the fs calls of a test, for T1.8 and the check report's data safety:
// every call that opens, writes, moves or reads a file by its path, each recorded
// as { name, file, write }.

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

// fs calls that open a file with a flag, and those that write, copy over, move,
// delete or change a file by its path. Each is wrapped for the length of a test.
const OPENS = [
  [fs, 'open'],
  [fs, 'openSync'],
  [fsp, 'open'],
  [fs, 'createWriteStream'],
  [fs, 'createReadStream'],
];
const WRITES = [
  [fs, 'writeFile'],
  [fs, 'writeFileSync'],
  [fsp, 'writeFile'],
  [fs, 'appendFile'],
  [fs, 'appendFileSync'],
  [fsp, 'appendFile'],
  [fs, 'truncate'],
  [fs, 'truncateSync'],
  [fsp, 'truncate'],
  [fs, 'unlink'],
  [fs, 'unlinkSync'],
  [fsp, 'unlink'],
  [fs, 'rm'],
  [fs, 'rmSync'],
  [fsp, 'rm'],
  [fs, 'utimes'],
  [fs, 'utimesSync'],
  [fsp, 'utimes'],
  [fs, 'chmod'],
  [fs, 'chmodSync'],
  [fsp, 'chmod'],
];
// Calls that name two paths: the source is read, the target written.
const MOVES = [
  [fs, 'copyFile'],
  [fs, 'copyFileSync'],
  [fsp, 'copyFile'],
  [fs, 'rename'],
  [fs, 'renameSync'],
  [fsp, 'rename'],
  [fs, 'cp'],
  [fs, 'cpSync'],
  [fsp, 'cp'],
];
const READS = [
  [fs, 'readFile'],
  [fs, 'readFileSync'],
  [fsp, 'readFile'],
];

const { O_WRONLY, O_RDWR, O_APPEND, O_CREAT, O_TRUNC } = fs.constants;
// Whether an open flag can write: "w", "a", "+" or a number with a write bit.
function writes(flags) {
  if (flags === undefined || flags === null) return false;
  if (typeof flags === 'number') return (flags & (O_WRONLY | O_RDWR | O_APPEND | O_CREAT | O_TRUNC)) !== 0;
  return /[wa+]/.test(String(flags));
}

const pathOf = (p) => (p instanceof URL ? p.pathname : Buffer.isBuffer(p) ? p.toString() : typeof p === 'string' ? p : null);

// Wraps each call above, records it as { name, file, write }, and puts every
// original back when the test ends.
function watchFs(t) {
  const calls = [];
  const wrap = ([mod, name], record) => {
    const original = mod[name];
    mod[name] = function wrapped(...args) {
      record(name, args);
      return original.apply(this, args);
    };
    t.after(() => {
      mod[name] = original;
    });
  };
  const add = (name, p, write) => {
    const file = pathOf(p);
    if (file) calls.push({ name, file: path.resolve(file), write });
  };
  for (const w of OPENS) {
    wrap(w, (name, [p, a]) => {
      const flags = name.startsWith('create') ? (a && a.flags) || (name === 'createWriteStream' ? 'w' : 'r') : typeof a === 'function' ? undefined : a;
      add(name, p, writes(flags));
    });
  }
  for (const w of WRITES) wrap(w, (name, [p]) => add(name, p, true));
  for (const w of MOVES) {
    wrap(w, (name, [from, to]) => {
      add(name, from, name.startsWith('rename'));
      add(name, to, true);
    });
  }
  for (const w of READS) wrap(w, (name, [p, o]) => add(name, p, writes(o && o.flag)));
  return calls;
}

module.exports = { watchFs };
