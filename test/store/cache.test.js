'use strict';

// The local cache (spec section 4.6, the store half of T5.2). It is plain JSON in
// a folder each test makes, never the real %LOCALAPPDATA%. Deleting it and
// opening the matter again rebuilds the same state from the events.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const store = require('../../engine/store');
const { tempDir, at, PC_A, PC_B, PC_C, DEPONENT, newMatter, run } = require('./helpers');

async function matterWithEvents(t) {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Matter 1' }, { ...PC_A, now: at(0) });
  await store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e1', mark: 'TAK-1' }, { ...PC_A, now: at(1) });
  await store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e2', mark: 'TAK-1' }, { ...PC_B, now: at(1) });
  return matter;
}

const cacheFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : []);

test('T5.2: the state after the cache is deleted equals the state before', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = path.join(tempDir(t), 'CourtBundler', 'cache');

  const first = await store.openMatter(matter, { cacheDir });
  assert.equal(first.cache, 'missing');
  assert.deepEqual(first.state, await store.readMatter(matter));
  assert.equal(cacheFiles(cacheDir).length, 1);

  const second = await store.openMatter(matter, { cacheDir });
  assert.equal(second.cache, 'hit');
  assert.deepEqual(second.state, first.state);

  fs.rmSync(path.dirname(cacheDir), { recursive: true });
  const rebuilt = await store.openMatter(matter, { cacheDir });
  assert.equal(rebuilt.cache, 'missing');
  assert.deepEqual(rebuilt.state, first.state);
  assert.equal(cacheFiles(cacheDir).length, 1);
});

test('a cache hit reads no event file', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  await store.openMatter(matter, { cacheDir });
  const reads = t.mock.method(fsp, 'readFile');
  const { cache } = await store.openMatter(matter, { cacheDir });
  assert.equal(cache, 'hit');
  const eventReads = reads.mock.calls.filter((c) => String(c.arguments[0]).startsWith(store.eventsDir(matter)));
  assert.equal(eventReads.length, 0);
});

test('T5.2: a stale cache (an event added by another PC since) is refreshed, not trusted', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  await store.openMatter(matter, { cacheDir });
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'Matter 1 from PC-B' }, { ...PC_B, now: at(9) });

  const opened = await store.openMatter(matter, { cacheDir });
  assert.equal(opened.cache, 'stale');
  assert.equal(opened.state.fields.title.value, 'Matter 1 from PC-B');
  assert.deepEqual(opened.state, await store.readMatter(matter));
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'hit');
});

test('T5.2: an event from another PC whose name sorts before the newest still refreshes the cache', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  await store.openMatter(matter, { cacheDir });
  // PC-C's clock runs behind, so its event sorts first.
  await store.recordMatterEvent(matter, { type: 'field.set', field: 'court', value: 'State Courts' }, { ...PC_C, now: at(-60) });
  const opened = await store.openMatter(matter, { cacheDir });
  assert.equal(opened.cache, 'stale');
  assert.equal(opened.state.fields.court.value, 'State Courts');
});

test('T5.2: a cache made while a write was in flight is refreshed once the write is renamed into place', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const final = path.join(store.eventsDir(matter), store.eventFileName({ pc: 'PC-B', now: at(9) }));
  const temp = `${final}.0000000b.tmp`;
  fs.writeFileSync(temp, '{"type": "field.set", "user": "test-user-b", "field": "title", "value": "renamed in"}');
  assert.equal((await store.openMatter(matter, { cacheDir })).state.fields.title.value, 'Matter 1');
  // The same number of names, one of them changed.
  fs.renameSync(temp, final);
  const opened = await store.openMatter(matter, { cacheDir });
  assert.equal(opened.cache, 'stale');
  assert.equal(opened.state.fields.title.value, 'renamed in');
});

test('T5.2: a cache file that does not parse is rebuilt', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const good = (await store.openMatter(matter, { cacheDir })).state;
  const [file] = cacheFiles(cacheDir);
  fs.writeFileSync(path.join(cacheDir, file), '{"format": 1, "state": {"fiel');

  const opened = await store.openMatter(matter, { cacheDir });
  assert.equal(opened.cache, 'unreadable');
  assert.deepEqual(opened.state, good);
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(cacheDir, file), 'utf8')));
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'hit');
});

test('a cache that parses but is not a cache of this folder is not trusted', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const good = (await store.openMatter(matter, { cacheDir })).state;
  const [file] = cacheFiles(cacheDir);
  const cached = JSON.parse(fs.readFileSync(path.join(cacheDir, file), 'utf8'));
  for (const wrong of [{ ...cached, format: 99 }, { ...cached, dir: 'elsewhere' }, { ...cached, state: null }, [], null]) {
    fs.writeFileSync(path.join(cacheDir, file), JSON.stringify(wrong));
    const opened = await store.openMatter(matter, { cacheDir });
    assert.equal(opened.cache, 'stale', JSON.stringify(wrong).slice(0, 40));
    assert.deepEqual(opened.state, good);
  }
});

test('a cache whose fold skipped a file that did not parse is not trusted, since a share may still be filling that file', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const name = store.eventFileName({ pc: 'PC-B', now: at(5) });
  const file = path.join(store.eventsDir(matter), name);
  fs.writeFileSync(file, '{"type": "field.set", "user": "test-user-b", "field": "title", "val');
  await store.openMatter(matter, { cacheDir });
  fs.writeFileSync(file, '{"type": "field.set", "user": "test-user-b", "field": "title", "value": "complete now"}');
  const opened = await store.openMatter(matter, { cacheDir });
  assert.equal(opened.cache, 'stale');
  assert.equal(opened.state.fields.title.value, 'complete now');
});

test('a cache that cannot be written does not stop the matter opening', async (t) => {
  const matter = await matterWithEvents(t);
  const blocker = path.join(tempDir(t), 'a file, not a folder');
  fs.writeFileSync(blocker, '');
  const opened = await store.openMatter(matter, { cacheDir: blocker });
  assert.deepEqual(opened.state, await store.readMatter(matter));
  assert.match(opened.cacheError, /\S/);
});

test('opening a matter needs a cache folder, so no caller falls back to the real %LOCALAPPDATA% by mistake', async (t) => {
  const matter = await matterWithEvents(t);
  await assert.rejects(store.openMatter(matter), /cache/);
  await assert.rejects(store.openUsers(matter), /cache/);
});

test('the cache folder is %LOCALAPPDATA%\\CourtBundler\\cache, and is refused when LOCALAPPDATA is not set', () => {
  assert.equal(store.defaultCacheDir({ LOCALAPPDATA: path.join('X', 'Local') }), path.join('X', 'Local', 'CourtBundler', 'cache'));
  assert.throws(() => store.defaultCacheDir({}), /LOCALAPPDATA/);
});

// F3 of the review of build issue 8: a cached state is served only if it passes a check
// against its own content, and the cache key holds the fold version.
async function cachedFile(t) {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const good = (await store.openMatter(matter, { cacheDir })).state;
  const [file] = cacheFiles(cacheDir);
  const full = path.join(cacheDir, file);
  return { matter, cacheDir, good, full, cached: JSON.parse(fs.readFileSync(full, 'utf8')) };
}

test('a cache with the right names but a state of the wrong shape is rebuilt, not served', async (t) => {
  const { matter, cacheDir, good, full, cached } = await cachedFile(t);
  const wrong = [
    { skipped: [] },
    { ...good, fields: [] },
    { ...good, register: null },
    { ...good, clashes: {} },
    { ...good, unknown: 'none' },
    { ...good, fields: { title: { value: 'FORGED' } } },
    { ...good, register: { x: { deponent: 'x', exhibits: {}, used: {}, resolutions: [] } } },
  ];
  for (const state of wrong) {
    fs.writeFileSync(full, JSON.stringify({ ...cached, state }));
    const opened = await store.openMatter(matter, { cacheDir });
    assert.equal(opened.cache, 'stale', JSON.stringify(state).slice(0, 60));
    assert.deepEqual(opened.state, good);
  }
});

test('a cached state whose latest value is not the last of its values, or that names a file not in the folder, is rebuilt', async (t) => {
  const { matter, cacheDir, good, full, cached } = await cachedFile(t);
  const title = good.fields.title;
  const forged = [
    { ...good, fields: { title: { ...title, value: 'FORGED' } } },
    { ...good, fields: { title: { ...title, file: 'not-in-the-folder.json', values: [{ ...title.values[0], file: 'not-in-the-folder.json' }] } } },
    { ...good, skipped: [{ file: 'not-in-the-folder.json', code: 'name', reason: 'x' }] },
  ];
  for (const state of forged) {
    fs.writeFileSync(full, JSON.stringify({ ...cached, state }));
    const opened = await store.openMatter(matter, { cacheDir });
    assert.equal(opened.cache, 'stale');
    assert.deepEqual(opened.state, good);
  }
});

test('the fold version is 5, so a state cached by fold 4, before a lift of the lock held the calendar digest, is never served', async (t) => {
  const fold = require('../../engine/store/fold');
  assert.equal(fold.FOLD_VERSION, 5);
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const version = fold.FOLD_VERSION;
  t.after(() => {
    fold.FOLD_VERSION = version;
  });
  fold.FOLD_VERSION = 4;
  await store.openMatter(matter, { cacheDir });
  fold.FOLD_VERSION = version;
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'missing');
});

test('a cache made by another fold version is not used', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  await store.openMatter(matter, { cacheDir });
  const fold = require('../../engine/store/fold');
  const version = fold.FOLD_VERSION;
  t.after(() => {
    fold.FOLD_VERSION = version;
  });
  fold.FOLD_VERSION = version + 1;
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'missing');
  fold.FOLD_VERSION = version;
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'hit');
});

test('a users cache of the wrong shape is rebuilt', async (t) => {
  const root = tempDir(t);
  const cacheDir = tempDir(t);
  await store.recordUser(root, { account: 'test-lawyer-a', name: 'Test Lawyer A', role: 'lawyer' }, PC_A);
  const good = (await store.openUsers(root, { cacheDir })).state;
  const [file] = cacheFiles(cacheDir);
  const cached = JSON.parse(fs.readFileSync(path.join(cacheDir, file), 'utf8'));
  for (const state of [{ ...good, users: [] }, { ...good, users: { x: { role: 'lawyer' } } }]) {
    fs.writeFileSync(path.join(cacheDir, file), JSON.stringify({ ...cached, state }));
    const opened = await store.openUsers(root, { cacheDir });
    assert.equal(opened.cache, 'stale');
    assert.deepEqual(opened.state, good);
  }
});

test('a cache whose fold could not read a file is not trusted', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const name = store.eventFileName({ pc: 'PC-B', now: at(5) });
  fs.mkdirSync(path.join(store.eventsDir(matter), name));
  await store.openMatter(matter, { cacheDir });
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'stale');
});

test('a cache writer killed before its rename does not stop a later cache write', async (t) => {
  const matter = await matterWithEvents(t);
  const cacheDir = tempDir(t);
  const r = await run('killed-writer.js', ['cache', matter, cacheDir]);
  assert.notEqual(r.code, 0, `the writer was not killed\n${r.stdout}${r.stderr}`);
  assert.equal(fs.readdirSync(cacheDir).filter((f) => f.endsWith('.tmp')).length, 1);
  const opened = await store.openMatter(matter, { cacheDir });
  assert.equal(opened.cacheError, undefined);
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'hit');
});

test('the cache key ignores case on Windows only', (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', platform));
  const dir = path.resolve('Matter One');
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  assert.equal(store.cacheKey('matter', dir), store.cacheKey('matter', dir.toUpperCase()));
  Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
  assert.notEqual(store.cacheKey('matter', dir), store.cacheKey('matter', dir.toUpperCase()));
  assert.notEqual(store.cacheKey('matter', dir), store.cacheKey('users', dir));
});

// R1 of the re-check of build issue 8: clashes are state the check cannot fold again, but
// every mark held by two exhibits is always in them, so a cache that leaves one
// out is rebuilt, and an edited cache cannot switch the build block off.
test('a cached state whose clashes leave out a mark held by two exhibits is rebuilt', async (t) => {
  const { matter, cacheDir, good, full, cached } = await cachedFile(t);
  assert.equal(store.finalBuildBlock(good, DEPONENT).blocked, true);
  for (const clashes of [[], [{ ...good.clashes[0], deponent: 'Test Beta Kappa' }], [{ ...good.clashes[0], mark: 'TAK-9' }]]) {
    fs.writeFileSync(full, JSON.stringify({ ...cached, state: { ...good, clashes } }));
    const opened = await store.openMatter(matter, { cacheDir });
    assert.equal(opened.cache, 'stale', JSON.stringify(clashes).slice(0, 60));
    assert.equal(store.finalBuildBlock(opened.state, DEPONENT).blocked, true);
  }
});
