'use strict';

// The exhibit marks register at the store (spec F2, T2.4): two writers assign the
// same mark, the store reports the clash, the final build is blocked, and a
// resolution event unblocks it. The exhibit builder (build order ticket 6) calls
// nextMark and finalBuildBlock. Here they are proved at the store.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const { tempDir, at, PC_A, PC_B, PC_C, DEPONENT, newMatter, matterAfterT25, run, lastJson } = require('./helpers');

// Every mark held by an exhibit of the deponent, with the exhibits that hold it.
function holders(state) {
  const out = {};
  for (const [exhibit, { mark }] of Object.entries(state.register[store.deponentKey(DEPONENT)].exhibits)) {
    (out[mark] ||= []).push(exhibit);
  }
  return out;
}

test('the register is keyed by the deponent name trimmed and case-folded, and the next mark follows the highest used', async (t) => {
  const matter = await matterAfterT25(t);
  const state = await store.readMatter(matter);
  assert.equal(store.deponentKey('  TEST alpha Kappa '), store.deponentKey(DEPONENT));
  assert.equal(store.nextMark(state, '  test ALPHA kappa', 'TAK'), 'TAK-12');
  assert.equal(store.nextMark(state, 'Test Beta Kappa', 'TBK'), 'TBK-1');
  assert.equal(store.nextMark(store.emptyMatter(), DEPONENT, 'TAK'), 'TAK-1');
  assert.deepEqual(state.clashes, []);
  assert.deepEqual(store.finalBuildBlock(state), { blocked: false, clashes: [], unread: [], message: '' });
});

test('the next mark is one above the highest given with those initials, not a count of marks', async (t) => {
  const matter = newMatter(t);
  const assign = (exhibit, mark, s) => store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit, mark }, { ...PC_A, now: at(s) });
  await assign('e1', 'TAK-1', 0);
  await assign('e2', 'TAK-5', 1);
  await assign('e3', 'TK-9', 2);
  const state = await store.readMatter(matter);
  assert.equal(store.nextMark(state, DEPONENT, 'TAK'), 'TAK-6');
  assert.equal(store.nextMark(state, DEPONENT, 'TK'), 'TK-10');
});

test('the deponent key folds case as full case folding does, so ß and SS meet', () => {
  assert.equal(store.deponentKey('Test Straße'), store.deponentKey('TEST STRASSE'));
  assert.equal(store.deponentKey(' Test Alpha Kappa '), store.deponentKey('test alpha kappa'));
  assert.equal(store.deponentKey('Test  Alpha \t Kappa'), store.deponentKey('test alpha kappa'));
});

test('two PCs that mark the same exhibit: the later mark holds, and both come back with their PCs and times', async (t) => {
  const matter = newMatter(t);
  const a = await store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e1', mark: 'TAK-1' }, { ...PC_A, now: at(0) });
  const b = await store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'e1', mark: 'TAK-2' }, { ...PC_B, now: at(1) });
  const state = await store.readMatter(matter);
  const e1 = state.register[store.deponentKey(DEPONENT)].exhibits.e1;
  assert.equal(e1.mark, 'TAK-2');
  assert.deepEqual(e1.values, [
    { mark: 'TAK-1', pc: 'PC-A', user: 'test-user-a', at: '2026-10-19T02:00:00.000Z', file: a },
    { mark: 'TAK-2', pc: 'PC-B', user: 'test-user-b', at: '2026-10-19T02:00:01.000Z', file: b },
  ]);
  assert.deepEqual(state.clashes, []);
});

test('a resolution naming an exhibit that did not hold the mark is folded and its issues reported', async (t) => {
  const matter = newMatter(t);
  const assign = (exhibit, mark, s) => store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit, mark }, { ...PC_A, now: at(s) });
  await assign('e1', 'TAK-1', 0);
  await assign('e2', 'TAK-2', 1);
  await store.recordMatterEvent(
    matter,
    { type: 'mark.resolve', deponent: DEPONENT, mark: 'TAK-1', keep: 'e9', moves: [{ exhibit: 'e2', mark: 'TAK-3' }] },
    { pc: 'PC-A', user: 'test-lawyer-a', now: at(2) },
  );
  const entry = (await store.readMatter(matter)).register[store.deponentKey(DEPONENT)];
  assert.deepEqual(entry.resolutions[0].issues, ['exhibit e9 did not hold TAK-1', 'exhibit e2 did not hold TAK-1']);
  assert.equal(entry.exhibits.e2.mark, 'TAK-3');
});

test('one exhibit given a new mark by a later event is not a clash', async (t) => {
  const matter = newMatter(t);
  const assign = (exhibit, mark, who, s) => store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit, mark }, { ...who, now: at(s) });
  await assign('e1', 'TAK-1', PC_A, 0);
  await assign('e1', 'TAK-1', PC_B, 1);
  await assign('e2', 'TAK-2', PC_A, 2);
  await assign('e2', 'TAK-3', PC_A, 3);
  const state = await store.readMatter(matter);
  assert.deepEqual(state.clashes, []);
  assert.deepEqual(holders(state), { 'TAK-1': ['e1'], 'TAK-3': ['e2'] });
  assert.equal(store.nextMark(state, DEPONENT, 'TAK'), 'TAK-4');
});

test('T2.4: two writers both assign TAK-12, the clash blocks the final build, and a resolution unblocks it', async (t) => {
  // A fresh copy of the matter folder as T2.5 left it.
  const source = await matterAfterT25(t);
  const matter = path.join(tempDir(t), 'Matter 1 fresh copy');
  fs.cpSync(source, matter, { recursive: true });

  const handshake = tempDir(t);
  // Both write at the same time, after the matter's last event.
  const writer = (pc, other, exhibit) => run('mark-writer.js', [matter, handshake, tempDir(t), pc, other, exhibit, String(at(20))]);
  const [ra, rb] = await Promise.all([writer('PC-A', 'PC-B', 'aff-2-exhibit-1'), writer('PC-B', 'PC-A', 'aff-3-exhibit-1')]);
  const a = lastJson(ra);
  const b = lastJson(rb);
  assert.equal(ra.code, 0, a.error);
  assert.equal(rb.code, 0, b.error);
  assert.equal(a.mark, 'TAK-12');
  assert.equal(b.mark, 'TAK-12');
  assert.deepEqual(fs.readdirSync(handshake).sort(), ['read-done-PC-A', 'read-done-PC-B']);

  // The fold reports the clash and shows both.
  const clashed = await store.readMatter(matter);
  assert.equal(clashed.clashes.length, 1);
  const [clash] = clashed.clashes;
  assert.equal(clash.deponent, DEPONENT);
  assert.equal(clash.mark, 'TAK-12');
  assert.deepEqual(
    clash.holders.map((h) => [h.exhibit, h.pc, h.file]).sort(),
    [['aff-2-exhibit-1', 'PC-A', a.file], ['aff-3-exhibit-1', 'PC-B', b.file]].sort(),
  );

  // A final build is blocked with a message naming the mark and both PCs.
  const block = store.finalBuildBlock(clashed, DEPONENT);
  assert.equal(block.blocked, true);
  assert.deepEqual(block.clashes, clashed.clashes);
  assert.match(block.message, /TAK-12/);
  assert.match(block.message, /PC-A/);
  assert.match(block.message, /PC-B/);
  assert.equal(store.finalBuildBlock(clashed, 'Test Beta Kappa').blocked, false);

  // A user records a resolution: one exhibit keeps TAK-12, the other takes TAK-13.
  const resolution = await store.recordMatterEvent(
    matter,
    { type: 'mark.resolve', deponent: DEPONENT, mark: 'TAK-12', keep: 'aff-2-exhibit-1', moves: [{ exhibit: 'aff-3-exhibit-1', mark: 'TAK-13' }] },
    { pc: 'PC-A', user: 'test-lawyer-a', now: at(30) },
  );
  const resolved = await store.readMatter(matter);
  assert.deepEqual(resolved.clashes, []);
  assert.deepEqual(store.finalBuildBlock(resolved, DEPONENT), { blocked: false, clashes: [], unread: [], message: '' });
  const register = resolved.register[store.deponentKey(DEPONENT)];
  assert.deepEqual(register.resolutions.map((r) => [r.mark, r.keep, r.pc, r.user, r.file, r.issues]), [['TAK-12', 'aff-2-exhibit-1', 'PC-A', 'test-lawyer-a', resolution, []]]);
  assert.equal(register.exhibits['aff-2-exhibit-1'].mark, 'TAK-12');
  assert.equal(register.exhibits['aff-3-exhibit-1'].mark, 'TAK-13');
  assert.deepEqual(register.exhibits['aff-3-exhibit-1'].values.map((v) => [v.mark, v.pc]), [['TAK-12', 'PC-B'], ['TAK-13', 'PC-A']]);

  // No two exhibits share a mark.
  for (const [mark, list] of Object.entries(holders(resolved))) assert.equal(list.length, 1, mark);

  // A third assignment after the resolution takes TAK-14.
  assert.equal(store.nextMark(resolved, DEPONENT, 'TAK'), 'TAK-14');
  await store.recordMatterEvent(matter, { type: 'mark.assign', deponent: DEPONENT, exhibit: 'aff-4-exhibit-1', mark: 'TAK-14' }, { ...PC_B, now: at(40) });
  const third = await store.readMatter(matter);
  assert.deepEqual(third.clashes, []);
  const marks = Object.keys(holders(third)).sort((x, y) => Number(x.slice(4)) - Number(y.slice(4)));
  assert.deepEqual(marks, Array.from({ length: 14 }, (_, i) => `TAK-${i + 1}`));
});

test('a clash among three exhibits names all three PCs, and a resolution that leaves two on the mark still blocks', async (t) => {
  const matter = newMatter(t);
  // The low-level write, as three PCs may each assign before any sees the others.
  const assign = (exhibit, pc, s) => store.writeEvent(store.eventsDir(matter), { type: 'mark.assign', deponent: DEPONENT, exhibit, mark: 'TAK-1' }, { pc, user: 'test-user-x', now: at(s) });
  await assign('e1', 'PC-A', 0);
  await assign('e2', 'PC-B', 1);
  await assign('e3', 'PC-C', 2);
  const block = store.finalBuildBlock(await store.readMatter(matter));
  assert.equal(block.blocked, true);
  for (const pc of ['PC-A', 'PC-B', 'PC-C']) assert.match(block.message, new RegExp(pc));

  await store.recordMatterEvent(
    matter,
    { type: 'mark.resolve', deponent: DEPONENT, mark: 'TAK-1', keep: 'e1', moves: [{ exhibit: 'e2', mark: 'TAK-2' }] },
    { pc: 'PC-A', user: 'test-lawyer-a', now: at(3) },
  );
  const after = await store.readMatter(matter);
  assert.equal(store.finalBuildBlock(after).blocked, true);
  assert.deepEqual(after.clashes[0].holders.map((h) => h.exhibit), ['e1', 'e3']);
});

// F1 of the review of build issue 8: only a resolution clears a clash (spec section 4.6,
// "until a user resolves it").
const assignEvent = (exhibit, mark) => ({ type: 'mark.assign', deponent: DEPONENT, exhibit, mark });

test('while a mark clashes, a plain assign on an exhibit that holds it is refused before anything is written', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, assignEvent('e1', 'TAK-12'), { ...PC_A, now: at(0) });
  await store.recordMatterEvent(matter, assignEvent('e2', 'TAK-12'), { ...PC_B, now: at(1) });
  const before = fs.readdirSync(store.eventsDir(matter)).sort();

  for (const [exhibit, mark] of [['e2', 'TAK-13'], ['e1', 'TAK-14'], ['e3', 'TAK-12']]) {
    await assert.rejects(store.recordMatterEvent(matter, assignEvent(exhibit, mark), { ...PC_B, now: at(2) }), (error) => {
      assert.match(error.message, /TAK-12/);
      assert.match(error.message, /resolution/);
      return true;
    });
  }
  assert.deepEqual(fs.readdirSync(store.eventsDir(matter)).sort(), before);

  // An exhibit outside the clash can still be given a free mark.
  await store.recordMatterEvent(matter, assignEvent('e5', 'TAK-15'), { ...PC_B, now: at(3) });
});

test('with a cache folder, recordMatterEvent reads the matter through the cache and refuses the same assigns', async (t) => {
  const matter = newMatter(t);
  const cacheDir = path.join(tempDir(t), 'cache');
  const options = (now) => ({ ...PC_A, now, cacheDir });
  await store.recordMatterEvent(matter, assignEvent('e1', 'TAK-12'), options(at(0)));
  // The second assign of TAK-12 comes from another PC that had not read the first.
  await store.writeEvent(store.eventsDir(matter), assignEvent('e2', 'TAK-12'), { ...PC_B, now: at(1) });
  const before = fs.readdirSync(store.eventsDir(matter)).sort();

  for (let i = 0; i < 2; i++) {
    await assert.rejects(store.recordMatterEvent(matter, assignEvent('e3', 'TAK-12'), options(at(2))), /Record a resolution of TAK-12/);
  }
  assert.deepEqual(fs.readdirSync(store.eventsDir(matter)).sort(), before);
  // The second refusal was read from the cache, which holds the clash.
  assert.equal((await store.openMatter(matter, { cacheDir })).cache, 'hit');
  await store.recordMatterEvent(matter, assignEvent('e5', 'TAK-15'), options(at(3)));
});

test('a plain assign that another PC wrote does not clear a clash in the fold, only a resolution does, and a later clash opens again', async (t) => {
  const matter = newMatter(t);
  const dir = store.eventsDir(matter);
  // Written with the low-level call, as another PC may have written them before it saw the clash.
  await store.writeEvent(dir, assignEvent('e1', 'TAK-12'), { ...PC_A, now: at(0) });
  await store.writeEvent(dir, assignEvent('e2', 'TAK-12'), { ...PC_B, now: at(1) });
  await store.writeEvent(dir, assignEvent('e2', 'TAK-13'), { ...PC_B, now: at(2) });

  const reassigned = await store.readMatter(matter);
  assert.deepEqual(reassigned.clashes.map((c) => [c.mark, c.holders.map((h) => [h.exhibit, h.pc])]), [['TAK-12', [['e1', 'PC-A'], ['e2', 'PC-B']]]]);
  const block = store.finalBuildBlock(reassigned, DEPONENT);
  assert.equal(block.blocked, true);
  assert.match(block.message, /TAK-12/);
  assert.match(block.message, /PC-A/);
  assert.match(block.message, /PC-B/);

  await store.recordMatterEvent(
    matter,
    { type: 'mark.resolve', deponent: DEPONENT, mark: 'TAK-12', keep: 'e1', moves: [{ exhibit: 'e2', mark: 'TAK-13' }] },
    { pc: 'PC-A', user: 'test-lawyer-a', now: at(3) },
  );
  const resolved = await store.readMatter(matter);
  assert.deepEqual(resolved.clashes, []);
  assert.equal(store.finalBuildBlock(resolved, DEPONENT).blocked, false);

  await store.writeEvent(dir, assignEvent('e3', 'TAK-13'), { ...PC_C, now: at(4) });
  const again = await store.readMatter(matter);
  assert.deepEqual(again.clashes.map((c) => [c.mark, c.holders.map((h) => h.exhibit)]), [['TAK-13', ['e2', 'e3']]]);
});

test('the next mark comes from every mark ever given, not only the marks held now', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, assignEvent('e1', 'TAK-1'), { ...PC_A, now: at(0) });
  await store.recordMatterEvent(matter, assignEvent('e2', 'TAK-5'), { ...PC_A, now: at(1) });
  await store.recordMatterEvent(matter, assignEvent('e2', 'TAK-2'), { ...PC_A, now: at(2) });
  assert.equal(store.nextMark(await store.readMatter(matter), DEPONENT, 'TAK'), 'TAK-6');
});

test('clashes are found per deponent: two deponents may each hold TAK-1', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, assignEvent('e1', 'TAK-1'), { ...PC_A, now: at(0) });
  await store.recordMatterEvent(matter, { type: 'mark.assign', deponent: 'Test Alpha Kilo', exhibit: 'e2', mark: 'TAK-1' }, { ...PC_B, now: at(1) });
  assert.deepEqual((await store.readMatter(matter)).clashes, []);
});

test('marks are upper case, as F2 gives initials, so tak-12 cannot stand beside TAK-12', async (t) => {
  const matter = newMatter(t);
  await assert.rejects(store.recordMatterEvent(matter, assignEvent('e1', 'tak-12'), PC_A), /TAK-1/);
  await assert.rejects(
    store.recordMatterEvent(matter, { type: 'mark.resolve', deponent: DEPONENT, mark: 'TAK-12', keep: 'e1', moves: [{ exhibit: 'e2', mark: 'tak-13' }] }, PC_A),
    /event/,
  );
  assert.equal(fs.existsSync(store.eventsDir(matter)), false);
});

// F6 of the review of build issue 8: an event file that could not be read may hold a mark,
// so a final build waits for it.
test('a final build is blocked while an event file could not be read, and the block names the file', async (t) => {
  const matter = newMatter(t);
  await store.recordMatterEvent(matter, assignEvent('e1', 'TAK-1'), { ...PC_A, now: at(0) });
  const broken = store.eventFileName({ pc: 'PC-B', now: at(1) });
  fs.writeFileSync(path.join(store.eventsDir(matter), broken), '{"type": "mark.assign", "user": "test-user-b", "depo');
  const temp = `${store.eventFileName({ pc: 'PC-B', now: at(2) })}.0000000c.tmp`;
  fs.writeFileSync(path.join(store.eventsDir(matter), temp), '{');

  const block = store.finalBuildBlock(await store.readMatter(matter), DEPONENT);
  assert.equal(block.blocked, true);
  assert.deepEqual(block.clashes, []);
  assert.deepEqual(block.unread.map((s) => s.file), [broken]);
  assert.match(block.message, new RegExp(broken));
});

// R2 of the re-check of build issue 8: an incomplete assign gets the store's own message.
test('an incomplete mark.assign through recordMatterEvent is refused with the message for a missing part', async (t) => {
  const matter = newMatter(t);
  await assert.rejects(store.recordMatterEvent(matter, { type: 'mark.assign', exhibit: 'e1', mark: 'TAK-1' }, PC_A), /not complete: no deponent/);
  await assert.rejects(store.recordMatterEvent(matter, { type: 'mark.assign', deponent: 5, exhibit: 'e1', mark: 'TAK-1' }, PC_A), /not complete: no deponent/);
  assert.equal(fs.existsSync(store.eventsDir(matter)), false);
});
