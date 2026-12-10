'use strict';

// What an exhibit set's build gives the exhibit screen (build issue 22): the next mark for
// the same deponent, read from the register once the set's marks are recorded,
// so the screen shows the engine's mark and never works one out, and each check
// line with its rule's paragraph, quote and note from the profile.

const test = require('node:test');
const assert = require('node:assert/strict');
const profile = require('../../engine/profiles/state-civil-efs');
const { fixture, manifest, newMatter, inputsOf, build } = require('./helpers');

test('a build gives the next mark for its deponent from the register, and a second affidavit by the same deponent goes on from it', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const where = newMatter(t);
  const inputs = inputsOf(dir, manifest('aff-state-10'));
  const first = await build(where, inputs, { affidavit: 'aff-1' });
  assert.deepEqual([first.marks[0].mark, first.marks[9].mark, first.next], ['TAK-1', 'TAK-10', 'TAK-11']);
  // The same affidavit built again keeps its marks, so the next mark stays.
  const again = await build(where, inputs, { affidavit: 'aff-1' });
  assert.equal(again.next, 'TAK-11');
  const second = await build(where, { ...inputs, exhibits: inputs.exhibits.slice(0, 3) }, { affidavit: 'aff-2' });
  assert.deepEqual([second.marks[0].mark, second.marks[2].mark, second.next], ['TAK-11', 'TAK-13', 'TAK-14']);
  // Another deponent's register is its own.
  const other = await build(where, { ...inputs, deponent: 'Test Beta Lambda', exhibits: inputs.exhibits.slice(0, 1) }, { affidavit: 'aff-3' });
  assert.deepEqual([other.marks[0].mark, other.next], ['TBL-1', 'TBL-2']);
});

test("each check line of an exhibit set's build carries its rule's paragraph, quote and note from the profile", async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const result = await build(newMatter(t), inputsOf(dir, manifest('aff-state-11')));
  assert.deepEqual(result.checks.map((l) => l.ruleId), ['ST-EXH-ORDER', 'ST-EXH-RUN']);
  for (const line of result.checks) {
    const rule = profile.rule(line.ruleId);
    assert.deepEqual({ paragraph: line.paragraph, quote: line.quote, note: line.note }, { paragraph: rule.paragraph, quote: rule.quote, note: rule.note }, line.ruleId);
  }
  assert.deepEqual(result.warnings, result.checks.filter((l) => l.status === 'warn' || l.status === 'fail'));
});
