'use strict';

// The initials rule and the marks register (spec F2, T2.3, and the build half of
// T2.4). Marks are taken with nextMark and recorded with recordMatterEvent, and a
// final build refuses while a mark clashes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const exhibits = require('../../engine/exhibits');
const store = require('../../engine/store');
const check = require('../../engine/check');
const { cite } = require('../../engine/profiles/state-civil-efs');
const { PC_A, PC_B, T0, fixture, manifest, newMatter, inputsOf, build, withPdf, pagesOf, registerMarks, listTree, tempDir } = require('./helpers');

const DEPONENT = 'Test Alpha Kappa';

test('initials: the first letter of each word, upper case', () => {
  assert.equal(exhibits.initialsOf('Test Alpha Kappa'), 'TAK');
  assert.equal(exhibits.initialsOf('  test   ALPHA  kappa '), 'TAK');
  assert.equal(exhibits.initialsOf('Test Beta'), 'TB');
});

test('initials: extra spaces and mixed case give the same register key', () => {
  assert.equal(exhibits.deponentKey('  test   ALPHA  kappa '), exhibits.deponentKey('Test Alpha Kappa'));
  assert.equal(exhibits.deponentKey('TEST ALPHA KAPPA'), exhibits.deponentKey('test alpha kappa'));
});

test('initials: an override is used for the marks, in upper case, and one that is not letters alone is refused', () => {
  assert.equal(exhibits.markInitials('Test Alpha Kappa'), 'TAK');
  assert.equal(exhibits.markInitials('Test Alpha Kappa', 'tk'), 'TK');
  for (const bad of ['', ' ', 'T K', 'TK-1', 'T.K.']) {
    assert.throws(() => exhibits.markInitials('Test Alpha Kappa', bad), (e) => e instanceof exhibits.Refusal && e.code === 'initials', JSON.stringify(bad));
  }
  assert.throws(() => exhibits.markInitials('   '), (e) => e instanceof exhibits.Refusal && e.code === 'input');
});

// A second affidavit of the deponent: a 5-page body cut from aff-state-11's, and
// the first 3 one-page exhibits of aff-body-numbered.
async function secondAffidavit(t) {
  const one = fixture(t, 'aff-body-numbered');
  const big = fixture(t, 'aff-state-11');
  const body = await pagesOf(path.join(big, 'body.pdf'), [1, 2, 3, 4, 5], path.join(tempDir(t), 'body-5.pdf'));
  const m = manifest('aff-body-numbered');
  return {
    deponent: DEPONENT,
    oath: 'affirmed',
    date: '2026-11-20',
    body: { file: body },
    exhibits: m.exhibits.slice(0, 3).map((e) => ({ file: path.join(one, e.file), nature: e.nature, reference: e.reference })),
  };
}

test('T2.3: a second affidavit by the same deponent in the same matter gives TAK-12 to TAK-14, no contents table, and the register holds TAK-1 to TAK-14', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-11');
  await build(where, inputsOf(dir, manifest('aff-state-11')));
  const second = await build(where, await secondAffidavit(t), { affidavit: 'aff-2', name: 'Exhibits second' });

  assert.deepEqual(
    second.marks.map((x) => x.mark),
    ['TAK-12', 'TAK-13', 'TAK-14'],
  );
  assert.equal(second.contents, null);
  assert.equal(second.pageCount, 5 + 3 * 2);
  assert.deepEqual(
    Object.values(await registerMarks(where.matter, DEPONENT)).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4))),
    Array.from({ length: 14 }, (_, i) => `TAK-${i + 1}`),
  );

  const state = await store.readMatter(where.matter);
  const record = JSON.parse(fs.readFileSync(second.files.record, 'utf8'));
  assert.deepEqual(check.checkRun(state, record), [{ ruleId: 'ST-EXH-RUN', status: 'pass', detail: 'TAK-12 to TAK-14 run on from TAK-11 in the register of Test Alpha Kappa.' }]);
});

test('ST-EXH-RUN: a first set starts the register, and a set after a mark no exhibit holds is a warn naming the skipped mark', async (t) => {
  const where = newMatter(t);
  const assign = (exhibit, mark, ms) => store.recordMatterEvent(where.matter, { type: 'mark.assign', deponent: DEPONENT, exhibit, mark }, { ...PC_A, now: T0 + ms });
  // aff-1 holds TAK-1 and TAK-2. An exhibit of aff-x took TAK-3 and was then
  // given TAK-9, so no exhibit holds TAK-3. aff-2 holds TAK-4 and TAK-5.
  await assign('aff-1/1', 'TAK-1', 0);
  await assign('aff-1/2', 'TAK-2', 1);
  await assign('aff-x/1', 'TAK-3', 2);
  await assign('aff-x/1', 'TAK-9', 3);
  await assign('aff-2/1', 'TAK-4', 4);
  await assign('aff-2/2', 'TAK-5', 5);
  const state = await store.readMatter(where.matter);
  const recordOf = (pairs) => ({ deponent: DEPONENT, initials: 'TAK', exhibits: pairs.map(([exhibit, mark]) => ({ exhibit, mark })) });

  assert.deepEqual(check.checkRun(state, recordOf([['aff-1/1', 'TAK-1'], ['aff-1/2', 'TAK-2']])), [
    { ruleId: 'ST-EXH-RUN', status: 'pass', detail: 'TAK-1 to TAK-2 start the register of Test Alpha Kappa.' },
  ]);
  assert.deepEqual(check.checkRun(state, recordOf([['aff-2/1', 'TAK-4'], ['aff-2/2', 'TAK-5']])), [
    { ruleId: 'ST-EXH-RUN', status: 'warn', detail: 'TAK-4 to TAK-5 run on from TAK-2 in the register of Test Alpha Kappa, skipping TAK-3, which no exhibit holds.' },
  ]);
  // A record that shows a mark its exhibit no longer holds fails.
  const [stale] = check.checkRun(state, recordOf([['aff-x/1', 'TAK-3']]));
  assert.equal(stale.status, 'fail');
  assert.match(stale.detail, /exhibit aff-x\/1 holds TAK-9 in the register, not TAK-3/);
});

test('the build returns ST-EXH-RUN: a rebuild that grows past a later affidavit fails it, in checks and warnings, and the file is still written', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-11');
  const all = inputsOf(dir, manifest('aff-state-11'));
  const first = await build(where, { ...all, exhibits: all.exhibits.slice(0, 10) });
  assert.deepEqual(
    first.checks.find((l) => l.ruleId === 'ST-EXH-RUN'),
    cite({ ruleId: 'ST-EXH-RUN', status: 'pass', detail: 'TAK-1 to TAK-10 start the register of Test Alpha Kappa.' }),
  );
  await build(where, await secondAffidavit(t), { affidavit: 'aff-2', name: 'Exhibits second' });
  // aff-1 again with 13 exhibits: R5 gives the three new ones TAK-14 to TAK-16.
  const grown = [...all.exhibits.slice(0, 11), all.exhibits[0], all.exhibits[1]];
  const again = await build(where, { ...all, exhibits: grown });
  assert.deepEqual(
    again.marks.slice(9).map((x) => x.mark),
    ['TAK-10', 'TAK-14', 'TAK-15', 'TAK-16'],
  );
  const line = again.checks.find((l) => l.ruleId === 'ST-EXH-RUN');
  assert.equal(line.status, 'fail');
  assert.match(line.detail, /TAK-11 falls inside the set and is held by exhibit aff-2\/1/);
  assert.ok(again.warnings.includes(line));
  assert.ok(fs.existsSync(again.files.pdf));
});

test('the build warns when the deponent already holds marks under other initials, since PD 62(6) asks for one run', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  await build(where, inputsOf(dir, m));
  const other = await build(where, { ...inputsOf(dir, m), initials: 'TK' }, { affidavit: 'aff-2', name: 'Exhibits second' });
  assert.equal(other.marks[0].mark, 'TK-1');
  const line = other.warnings.find((l) => l.ruleId === 'ST-EXH-RUN');
  assert.ok(line, JSON.stringify(other.checks));
  assert.equal(line.status, 'warn');
  assert.match(line.detail, /already holds TAK-1 to TAK-10 under the initials TAK/);
});

test('the register: a rebuild of the same affidavit keeps its marks and takes none', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-10');
  const inputs = inputsOf(dir, manifest('aff-state-10'));
  await build(where, inputs);
  const events = fs.readdirSync(store.eventsDir(where.matter)).length;
  const again = await build(where, inputs);
  assert.equal(fs.readdirSync(store.eventsDir(where.matter)).length, events);
  assert.equal(again.marks[9].mark, 'TAK-10');
});

test('the register: another deponent in the same matter starts at 1', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  await build(where, inputsOf(dir, m));
  const other = await build(where, { ...inputsOf(dir, m), deponent: 'Test Beta Kappa' }, { affidavit: 'aff-2', name: 'Exhibits beta' });
  assert.deepEqual(
    other.marks.map((x) => x.mark),
    Array.from({ length: 10 }, (_, i) => `TBK-${i + 1}`),
  );
});

test('the register: an override is used for the marks and the register stays keyed by the name', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  const first = await build(where, { ...inputsOf(dir, m), initials: 'tk' });
  assert.deepEqual(
    first.marks.map((x) => x.mark),
    Array.from({ length: 10 }, (_, i) => `TK-${i + 1}`),
  );
  await withPdf(first.files.pdf, async (doc) => {
    assert.deepEqual(
      (await doc.getOutline()).map((o) => o.title),
      first.marks.map((x) => x.mark),
    );
  });
  // A second affidavit, with the name entered with other spaces and case, runs on.
  const second = await build(where, { ...inputsOf(dir, m), deponent: '  test ALPHA   kappa ', initials: 'TK' }, { affidavit: 'aff-2', name: 'Exhibits second' });
  assert.equal(second.marks[0].mark, 'TK-11');
  const state = await store.readMatter(where.matter);
  assert.deepEqual(Object.keys(state.register), [store.deponentKey(DEPONENT)]);
});

test('the register: an exhibit that already holds a mark with other initials is refused before anything is written', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  await build(where, inputsOf(dir, m));
  const before = listTree(where.root);
  await assert.rejects(build(where, { ...inputsOf(dir, m), initials: 'TK' }), (e) => e instanceof exhibits.Refusal && e.code === 'initials' && /TAK-1/.test(e.message));
  assert.deepEqual(listTree(where.root), before);
});

// Two PCs each give TAK-12 to an exhibit of a different affidavit, both having
// read the register before the other wrote (T2.4, written here as the store's
// low-level writes).
async function clashOnTak12(where) {
  await store.writeEvent(store.eventsDir(where.matter), { type: 'mark.assign', deponent: DEPONENT, exhibit: 'aff-2/1', mark: 'TAK-12' }, { ...PC_A, now: T0 });
  await store.writeEvent(store.eventsDir(where.matter), { type: 'mark.assign', deponent: DEPONENT, exhibit: 'aff-3/1', mark: 'TAK-12' }, { ...PC_B, now: T0 + 5 });
}

test('a mark clash blocks the final build with the store message naming the mark and both PCs, and nothing is built', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-11');
  await build(where, inputsOf(dir, manifest('aff-state-11')));
  await clashOnTak12(where);
  const outputs = fs.readdirSync(path.join(where.matter, 'court-bundler-output'));
  const events = fs.readdirSync(store.eventsDir(where.matter));

  const expected = store.finalBuildBlock(await store.readMatter(where.matter), DEPONENT).message;
  await assert.rejects(build(where, await secondAffidavit(t), { affidavit: 'aff-2', name: 'Exhibits second' }), (e) => {
    assert.ok(e instanceof exhibits.Refusal);
    assert.equal(e.code, 'mark-clash');
    assert.equal(e.ruleId, 'ST-EXH-RUN');
    assert.equal(e.message, expected);
    assert.match(e.message, /TAK-12/);
    assert.match(e.message, /PC-A/);
    assert.match(e.message, /PC-B/);
    assert.equal(e.clashes.length, 1);
    return true;
  });
  assert.deepEqual(fs.readdirSync(path.join(where.matter, 'court-bundler-output')), outputs);
  assert.deepEqual(fs.readdirSync(store.eventsDir(where.matter)), events);

  // A clash on another deponent's marks does not block this one.
  const other = await build(where, { ...(await secondAffidavit(t)), deponent: 'Test Beta Kappa' }, { affidavit: 'aff-4', name: 'Exhibits beta' });
  assert.equal(other.marks[0].mark, 'TBK-1');
});

test('after a mark.resolve, the build proceeds with the marks the register holds', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-11');
  await build(where, inputsOf(dir, manifest('aff-state-11')));
  await clashOnTak12(where);
  await exhibits.resolveMark(where.matter, { deponent: DEPONENT, mark: 'TAK-12', keep: 'aff-2/1', moves: [{ exhibit: 'aff-3/1', mark: 'TAK-13' }] }, { ...PC_A, now: T0 + 10 });
  const second = await build(where, await secondAffidavit(t), { affidavit: 'aff-2', name: 'Exhibits second' });
  assert.deepEqual(
    second.marks.map((x) => x.mark),
    ['TAK-12', 'TAK-14', 'TAK-15'],
  );
  assert.equal(store.finalBuildBlock(await store.readMatter(where.matter), DEPONENT).blocked, false);

  // The marks of the set no longer run on: TAK-13 is held by another affidavit.
  const record = JSON.parse(fs.readFileSync(second.files.record, 'utf8'));
  const [line] = check.checkRun(await store.readMatter(where.matter), record);
  assert.equal(line.status, 'fail');
  assert.match(line.detail, /TAK-13/);
});

// Stands in for recordMatterEvent so that, before the build's first mark, PC-B
// writes the events in `meanwhile`, as another PC could between the build's read
// and its write.
function raceOnFirstMark(t, where, meanwhile) {
  const original = store.recordMatterEvent;
  let first = true;
  store.recordMatterEvent = async (...args) => {
    if (first) {
      first = false;
      for (const [exhibit, mark, ms] of meanwhile) {
        await store.writeEvent(store.eventsDir(where.matter), { type: 'mark.assign', deponent: DEPONENT, exhibit, mark }, { ...PC_B, now: T0 + ms });
      }
    }
    return original(...args);
  };
  t.after(() => {
    store.recordMatterEvent = original;
  });
}

test('a mark another PC gives while the build takes its own marks: the fresh read finds the clash and refuses the build', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-11');
  await build(where, inputsOf(dir, manifest('aff-state-11')));
  raceOnFirstMark(t, where, [['aff-9/1', 'TAK-12', 0]]);
  await assert.rejects(build(where, await secondAffidavit(t), { affidavit: 'aff-2', name: 'Exhibits second' }), (e) => {
    assert.equal(e.code, 'mark-clash');
    assert.match(e.message, /TAK-12/);
    assert.match(e.message, /PC-A/);
    assert.match(e.message, /PC-B/);
    return true;
  });
  assert.deepEqual(fs.readdirSync(path.join(where.matter, 'court-bundler-output')).filter((f) => f.startsWith('Exhibits second')), []);
});

test('a clash another PC makes while the build takes its marks: the store refuses the assign, and the refusal shows its message as it is', async (t) => {
  const where = newMatter(t);
  const dir = fixture(t, 'aff-state-11');
  await build(where, inputsOf(dir, manifest('aff-state-11')));
  raceOnFirstMark(t, where, [
    ['aff-9/1', 'TAK-12', 0],
    ['aff-8/1', 'TAK-12', 5],
  ]);
  await assert.rejects(build(where, await secondAffidavit(t), { affidavit: 'aff-2', name: 'Exhibits second' }), (e) => {
    assert.ok(e instanceof exhibits.Refusal);
    assert.equal(e.code, 'mark-clash');
    assert.equal(e.ruleId, 'ST-EXH-RUN');
    assert.match(e.message, /^The exhibit mark TAK-12 of Test Alpha Kappa was given to 2 exhibits, by PC-B .* Record a resolution of TAK-12 before giving exhibit aff-2\/1 the mark TAK-12\.$/);
    return true;
  });
});

test('resolveMark refuses an incomplete resolution with the store message, and writes nothing', async (t) => {
  const where = newMatter(t);
  await clashOnTak12(where);
  const before = fs.readdirSync(store.eventsDir(where.matter));
  await assert.rejects(exhibits.resolveMark(where.matter, { deponent: DEPONENT, mark: 'TAK-12', keep: 'aff-2/1', moves: [] }, PC_A), /no exhibit to move to a new mark/);
  assert.deepEqual(fs.readdirSync(store.eventsDir(where.matter)), before);
});

test('matterFolder takes a matter name one folder down, and refuses a name that is a path, reserved, or not there', async (t) => {
  const root = tempDir(t);
  fs.mkdirSync(path.join(root, 'Matter 1'));
  assert.equal(await exhibits.matterFolder(root, 'Matter 1'), path.join(root, 'Matter 1'));
  for (const bad of ['..', '.', 'a/b', 'a\\b', 'CON', 'nul', 'Matter 1.', 'Matter 1 ', '', 'Matter: 2', 'Matter 2']) {
    await assert.rejects(exhibits.matterFolder(root, bad), (e) => e instanceof exhibits.Refusal && e.code === 'matter', JSON.stringify(bad));
  }
});

test('the matter folder must exist before anything is written', async (t) => {
  const root = tempDir(t);
  const dir = fixture(t, 'aff-state-10');
  const where = { root, matter: path.join(root, 'No such matter'), cacheDir: path.join(root, 'cache') };
  await assert.rejects(build(where, inputsOf(dir, manifest('aff-state-10'))), (e) => e instanceof exhibits.Refusal && e.code === 'matter');
  assert.deepEqual(fs.readdirSync(root), []);
});
