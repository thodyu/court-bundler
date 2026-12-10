'use strict';

// The pin of fixture bytes (spec section 5.2): fixtures/hashes.json holds one SHA-256
// for each file the generator makes at seed 1 for the fixtures CI builds, those that
// need neither Poppler nor over 50 MB. Only hashes are committed. fixtures/hash-pin
// checks the pin and writes it, and test/fixtures/hash-pin.test.js runs the check.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { FIXTURES } = require('./registry');

const PIN_FILE = path.join(__dirname, '..', 'hashes.json');
const REMINDER = 'If the change is meant, run `node fixtures/hash-pin --write` and commit `fixtures/hashes.json` in the same commit.';

// The fixtures the pin holds, in the registry's order.
function pinnedNames() {
  return FIXTURES.filter((f) => !f.poppler && !f.large).map((f) => f.name);
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

const byKey = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);

// Every file under dir, as a Map from its path relative to dir (with forward
// slashes) to its SHA-256, in sorted order.
function hashTree(dir) {
  const out = new Map();
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(child);
      else out.set(child, sha256File(path.join(dir, child)));
    }
  };
  walk('');
  return new Map([...out].sort(byKey));
}

// The text of the pin file for a Map from path to SHA-256, whatever its order: the
// paths sorted, one line each, and a final newline.
function formatPin(hashes) {
  return `${JSON.stringify(Object.fromEntries([...hashes].sort(byKey)), null, 2)}\n`;
}

function parsePin(text) {
  const value = JSON.parse(text);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('it is not a JSON object');
  for (const [key, sha] of Object.entries(value)) {
    if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error(`the value of ${key} is not a SHA-256 in lower case hex`);
  }
  return new Map(Object.entries(value));
}

// What differs between the pin and the files a run made, each list sorted.
function comparePin(pinned, made) {
  const changed = [];
  const missing = [];
  const added = [];
  for (const [file, sha] of pinned) {
    if (!made.has(file)) missing.push(file);
    else if (made.get(file) !== sha) changed.push(file);
  }
  for (const file of made.keys()) if (!pinned.has(file)) added.push(file);
  return { changed: changed.sort(), missing: missing.sort(), added: added.sort() };
}

// The words of a red check: each file changed, missing or new, then the reminder.
// Returns '' when nothing differs.
function describeDifference({ changed, missing, added }) {
  if (!changed.length && !missing.length && !added.length) return '';
  return [
    'The bytes the generator makes at seed 1 differ from fixtures/hashes.json.',
    ...changed.map((file) => `changed: ${file}`),
    ...missing.map((file) => `missing: ${file} (pinned, but the run did not make it)`),
    ...added.map((file) => `new: ${file} (made by the run, but not pinned)`),
    REMINDER,
  ].join('\n');
}

module.exports = { PIN_FILE, REMINDER, pinnedNames, sha256File, hashTree, formatPin, parsePin, comparePin, describeDifference };
