'use strict';

// The pin of fixture bytes (spec section 5.2, build issue 28): fixtures/hashes.json holds
// the SHA-256 of each file the generator makes at seed 1 for the fixtures CI builds.
// The check, fixtures/hash-pin, runs through the shared generate helper, so a stop on
// the memory guard is a skip here and a failure on GitHub's runner. A run of the
// check builds the 13 fixtures in a few seconds, and five cases run it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tempDir, generate, root } = require('./helpers');
const { PIN_FILE, REMINDER, pinnedNames, formatPin, parsePin, comparePin, describeDifference } = require('../../fixtures/lib/pin');

const HASH_PIN = path.join(root, 'fixtures', 'hash-pin');
// NODE_OPTIONS reads a backslash as an escape, so the paths have forward slashes.
const preload = (name) => `--require "${path.join(__dirname, name).replaceAll('\\', '/')}"`;
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);

// The environment that makes the check's temporary folder tmp, on Windows and elsewhere.
const tmpEnv = (tmp) => ({ TEMP: tmp, TMP: tmp, TMPDIR: tmp });

// Runs the check or the write through the shared helper, with its temporary folder in
// a new empty one, and returns the result with that folder.
function runPin(t, args, { env = {}, allowFailure = false } = {}) {
  const tmp = tempDir(t);
  const r = generate(t, args, { script: HASH_PIN, env: { ...tmpEnv(tmp), ...env }, allowFailure });
  return { ...r, tmp };
}

test('a fixture added to the set CI builds has a pin: hashes.json holds a folder for each of them, sorted, and no other', () => {
  const text = fs.readFileSync(PIN_FILE, 'utf8');
  const pinned = parsePin(text);
  assert.equal(text, formatPin(pinned), 'hashes.json is not as hash-pin --write writes it');
  const folders = new Set([...pinned.keys()].map((file) => file.split('/')[0]));
  assert.deepEqual([...folders].sort(), [...pinnedNames()].sort());
});

test('a pin with one hash unlike the run is red: it names that file and ends with the reminder', () => {
  const pinned = new Map([['rotation/rotation.pdf', A], ['unicode/doc.pdf', B]]);
  const made = new Map([['rotation/rotation.pdf', C], ['unicode/doc.pdf', B]]);
  const message = describeDifference(comparePin(pinned, made));
  assert.match(message, /^changed: rotation\/rotation\.pdf$/m);
  assert.doesNotMatch(message, /unicode/);
  assert.ok(message.endsWith(`\n${REMINDER}`));
  assert.equal(REMINDER, 'If the change is meant, run `node fixtures/hash-pin --write` and commit `fixtures/hashes.json` in the same commit.');
});

test('a file the run did not make and a file the pin does not hold are each red, and named', () => {
  const pinned = new Map([['rotation/rotation.pdf', A], ['unicode/gone.pdf', B]]);
  const made = new Map([['rotation/rotation.pdf', A], ['unicode/extra.pdf', C]]);
  const message = describeDifference(comparePin(pinned, made));
  assert.match(message, /^missing: unicode\/gone\.pdf /m);
  assert.match(message, /^new: unicode\/extra\.pdf /m);
  assert.doesNotMatch(message, /^changed:/m);
  assert.ok(message.endsWith(`\n${REMINDER}`));
});

test('a fixture with no pin is red: every file it makes is new', () => {
  const pinned = new Map([['rotation/rotation.pdf', A]]);
  const made = new Map([['aff-state-10/body.pdf', B], ['aff-state-10/ex-1.pdf', C], ['rotation/rotation.pdf', A]]);
  const message = describeDifference(comparePin(pinned, made));
  assert.match(message, /^new: aff-state-10\/body\.pdf /m);
  assert.match(message, /^new: aff-state-10\/ex-1\.pdf /m);
  assert.doesNotMatch(message, /rotation/);
});

test('a pin that matches the run says nothing', () => {
  const same = new Map([['rotation/rotation.pdf', A]]);
  assert.equal(describeDifference(comparePin(same, new Map(same))), '');
});

test('the pin text sorts the paths and ends with one newline, whatever order it is given', () => {
  const forward = new Map([['a-b/x.pdf', A], ['a/x.pdf', B], ['b/x.pdf', C]]);
  const shuffled = new Map([['b/x.pdf', C], ['a/x.pdf', B], ['a-b/x.pdf', A]]);
  const text = formatPin(shuffled);
  assert.equal(text, formatPin(forward));
  assert.deepEqual([...parsePin(text).keys()], ['a-b/x.pdf', 'a/x.pdf', 'b/x.pdf']);
  assert.ok(text.endsWith('}\n') && !text.endsWith('\n\n'));
});

test('a pin that is not a map of paths to SHA-256 is refused', () => {
  assert.throws(() => parsePin('[]'), /not a JSON object/);
  assert.throws(() => parsePin('{"a/b.pdf": "12"}'), /a\/b\.pdf is not a SHA-256/);
});

test('the check passes on the committed hashes.json, which holds the bytes the generator makes at seed 1', (t) => {
  const r = runPin(t, []);
  assert.match(r.stdout, /files match hashes\.json/);
  assert.deepEqual(fs.readdirSync(r.tmp), [], 'the check left something in its temporary folder');
});

test('one byte of one generated file changed is red: the check names that file and ends with the reminder', (t) => {
  const env = { NODE_OPTIONS: preload('flip-byte-preload.js'), CB_FLIP_FIXTURE: 'rotation', CB_FLIP_FILE: 'rotation.pdf' };
  const r = runPin(t, [], { env, allowFailure: true });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const lines = r.stderr.trimEnd().split('\n');
  assert.deepEqual(lines.filter((line) => /^(changed|missing|new):/.test(line)), ['changed: rotation/rotation.pdf']);
  assert.equal(lines.at(-1), REMINDER);
  assert.deepEqual(fs.readdirSync(r.tmp), [], 'the check left something in its temporary folder');
});

test('a file the pin holds but the run did not make, and a file the run made that the pin lacks, are red and named', (t) => {
  const pinned = parsePin(fs.readFileSync(PIN_FILE, 'utf8'));
  pinned.delete('rotation/rotation.pdf');
  pinned.set('rotation/ghost.pdf', A);
  const pin = path.join(tempDir(t), 'pin.json');
  fs.writeFileSync(pin, formatPin(pinned));
  const r = runPin(t, ['--pin', pin], { allowFailure: true });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const lines = r.stderr.trimEnd().split('\n');
  assert.match(lines.find((line) => line.startsWith('missing:')), /^missing: rotation\/ghost\.pdf /);
  assert.match(lines.find((line) => line.startsWith('new:')), /^new: rotation\/rotation\.pdf /);
  assert.equal(lines.filter((line) => /^(changed|missing|new):/.test(line)).length, 2);
  assert.equal(lines.at(-1), REMINDER);
});

test('--write then the check is green, and --write twice gives the same file byte for byte', (t) => {
  const pin = path.join(tempDir(t), 'pin.json');
  const first = runPin(t, ['--write', '--pin', pin]);
  assert.match(first.stdout, /wrote \d+ hashes/);
  const written = fs.readFileSync(pin);
  const check = runPin(t, ['--pin', pin]);
  assert.match(check.stdout, /files match pin\.json/);
  runPin(t, ['--write', '--pin', pin]);
  assert.ok(fs.readFileSync(pin).equals(written), 'the second --write gave other bytes');
  assert.ok(written.equals(fs.readFileSync(PIN_FILE)), 'the written file is not the committed hashes.json');
});

// The generator stops on its memory guard at limits-pages, so the fixtures before it
// are built and moved into place first, and the failure comes part way through a build.
test('when the generator fails part way the check leaves nothing in its temporary folder and --write writes no file', (t) => {
  const log = path.join(tempDir(t), 'renames.txt');
  const env = { NODE_OPTIONS: `${preload('low-memory-preload.js')} ${preload('rename-log-preload.js')}`, CB_RENAME_LOG: log, GITHUB_ACTIONS: '' };
  const tmp = tempDir(t);
  const pin = path.join(tempDir(t), 'pin.json');
  for (const args of [[], ['--write', '--pin', pin]]) {
    fs.rmSync(log, { force: true });
    const r = spawnSync(process.execPath, [HASH_PIN, ...args], { encoding: 'utf8', env: { ...process.env, ...tmpEnv(tmp), ...env } });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^generate: 1\.00 GB free, under the 1\.9 GB needed to start limits-pages$/m);
    assert.match(r.stderr, /^hash-pin: the generator did not finish/m);
    const built = fs.readFileSync(log, 'utf8').trim().split('\n');
    assert.ok(built.length > 1, 'no fixture was built before the stop');
    for (const target of built) assert.ok(path.relative(tmp, target).split(path.sep)[0] !== '..', `${target} is not under the temporary folder`);
    assert.deepEqual(fs.readdirSync(tmp), [], 'the run left something in its temporary folder');
  }
  assert.equal(fs.existsSync(pin), false);
});

test('a pin that cannot be read fails at once with the reminder, before any fixture is built', (t) => {
  const dir = tempDir(t);
  const broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, '{"rotation/rotation.pdf": ');
  const log = path.join(dir, 'renames.txt');
  const env = { NODE_OPTIONS: preload('rename-log-preload.js'), CB_RENAME_LOG: log, GITHUB_ACTIONS: '' };
  for (const pin of [path.join(dir, 'none.json'), broken]) {
    const r = spawnSync(process.execPath, [HASH_PIN, '--pin', pin], { encoding: 'utf8', env: { ...process.env, ...env } });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^hash-pin: cannot read /m);
    assert.equal(r.stderr.trimEnd().split('\n').at(-1), REMINDER);
    assert.equal(fs.existsSync(log), false, 'a fixture was built before the pin was read');
  }
});

test('--pin needs a file, and an option is not one', () => {
  for (const args of [['--pin'], ['--pin', '--write']]) {
    const r = spawnSync(process.execPath, [HASH_PIN, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /^hash-pin: --pin needs a file$/m);
  }
});
