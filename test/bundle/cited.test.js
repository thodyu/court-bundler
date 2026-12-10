'use strict';

// The check lines a bundle build gives cite their rules, as the check report's
// do (spec F3: "Each check line carries a status, the rule ID, the paragraph, the
// quoted words"): each line's paragraph, quote and note are the profile's for
// its rule ID, so the bundle screen shows them as the engine gave them (build issue 22).

const test = require('node:test');
const assert = require('node:assert/strict');
const profile = require('../../engine/profiles/state-civil-efs');
const { fixture, inputsOf, build, newMatter, manifest } = require('./helpers');

test("each check line of a bundle build carries its rule's paragraph, quote and note from the profile", async (t) => {
  const dir = fixture(t, 'state-disputed');
  const result = await build(newMatter(t), inputsOf(dir, manifest('state-disputed')));
  assert.deepEqual(result.checks.map((l) => l.ruleId), ['ST-PAGE', 'ST-VOL-INDEX', 'ST-INDEX-FORM', 'ST-ORIG-COPY', 'ST-BM-COUNT', 'ST-BM-NAME']);
  for (const line of result.checks) {
    const rule = profile.rule(line.ruleId);
    assert.deepEqual({ paragraph: line.paragraph, quote: line.quote, note: line.note }, { paragraph: rule.paragraph, quote: rule.quote, note: rule.note }, line.ruleId);
  }
  assert.deepEqual(result.warnings, result.checks.filter((l) => l.status === 'warn' || l.status === 'fail'));
});

test('a line that cites no rule is given null for its paragraph, quote and note', () => {
  assert.deepEqual(profile.cite({ ruleId: null, status: 'needs a person', detail: 'x' }), { ruleId: null, status: 'needs a person', detail: 'x', paragraph: null, quote: null, note: null });
  assert.equal(profile.cite({ ruleId: 'ST-ORIG-COPY', status: 'pass' }).note, 'The report cites the forms.');
  assert.throws(() => profile.cite({ ruleId: 'ST-NO-SUCH', status: 'pass' }), /has no rule ST-NO-SUCH/);
});
