'use strict';

// The order-of-reference warning (spec F2, T2.9, ST-EXH-ORDER): a text search of
// the body for each mark, with more than 10 exhibits only. It is a warning, never
// a failure, since a text search can miss a reference.

const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, manifest, newMatter, inputsOf, build } = require('./helpers');
// Each line as the build gives it, with its rule's paragraph, quote and note.
const { cite } = require('../../engine/profiles/state-civil-efs');

// The first page of each mark in aff-state-order's body, from T2.9.
const FIRST_PAGES = [5, 3, 6, 7, 8, 9, 10, 11, 12, 13, 14];

test('T2.9: aff-state-order gives a warn listing each mark with the page of its first reference, and the set is still built', async (t) => {
  const dir = fixture(t, 'aff-state-order');
  const result = await build(newMatter(t), inputsOf(dir, manifest('aff-state-order')));
  const listing = FIRST_PAGES.map((p, i) => `TAK-${i + 1} page ${p}`).join(', ');
  const line = cite({ ruleId: 'ST-EXH-ORDER', status: 'warn', detail: `The exhibits may not follow the order of reference. The first reference to each mark in the body: ${listing}. A text search can miss a reference, so a person checks the order.` });
  assert.deepEqual(result.checks, [line, cite({ ruleId: 'ST-EXH-RUN', status: 'pass', detail: 'TAK-1 to TAK-11 start the register of Test Alpha Kappa.' })]);
  assert.deepEqual(result.warnings, [line]);
  assert.equal(result.pageCount, 48);
});

test('the order warning: with 10 exhibits or fewer it is not triggered, even out of order', async (t) => {
  const dir = fixture(t, 'aff-state-order');
  const inputs = inputsOf(dir, manifest('aff-state-order'));
  inputs.exhibits = inputs.exhibits.slice(0, 10);
  const result = await build(newMatter(t), inputs);
  assert.deepEqual(result.checks.filter((l) => l.ruleId === 'ST-EXH-ORDER'), [cite({ ruleId: 'ST-EXH-ORDER', status: 'not triggered', detail: 'not triggered (10 or fewer)' })]);
  assert.deepEqual(result.warnings, []);
});

test('the order warning: a mark the body never names is listed as not found, and it is still a warn', async (t) => {
  const dir = fixture(t, 'aff-state-11');
  const inputs = inputsOf(dir, manifest('aff-state-11'));
  inputs.exhibits.push({ ...inputs.exhibits[0], nature: 'Synthetic exhibit 12', reference: 'para 14' });
  const result = await build(newMatter(t), inputs);
  const line = result.checks.find((l) => l.ruleId === 'ST-EXH-ORDER');
  assert.equal(line.status, 'warn');
  assert.match(line.detail, /TAK-11 page 14, TAK-12 not found\./);
  assert.ok(result.checks.every((l) => l.status !== 'fail'));
});
