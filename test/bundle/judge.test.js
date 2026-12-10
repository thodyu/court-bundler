'use strict';

// Each pass mark of the Electron rows passes a value inside it and fails a value
// just past it (T1.11's extraction clause and T1.12's limits).

const test = require('node:test');
const assert = require('node:assert/strict');
const { judgePerf, judgeExtraction } = require('./judge');

const DESCRIPTION = 'Tenancy agreement 租赁合同 / Perjanjian sewa / குத்தகை ஒப்பந்தம்';

test('T1.12 passes 60 s and 1.5 GB, and fails just past either', () => {
  assert.deepEqual(judgePerf({ ms: 60000, peakRss: 1.5e9 }), []);
  assert.deepEqual(judgePerf({ ms: 60001, peakRss: 1.5e9 }), ['took 60.0 s, over 60 s']);
  assert.deepEqual(judgePerf({ ms: 1000, peakRss: 1.5e9 + 1 }), ['peak memory 1.50 GB, over 1.5 GB']);
  assert.equal(judgePerf({ ms: undefined, peakRss: undefined }).length, 2);
});

test('T1.11 extraction: equal, a person check for the known Tamil reordering only, and a fail for any other difference', () => {
  assert.deepEqual(judgeExtraction(DESCRIPTION, `1 ${DESCRIPTION} Copy 3`), { verdict: 'equal' });
  // The vowel sign U+0BC8 given before its consonant U+0B95, as SP7 found.
  const reordered = DESCRIPTION.replace('குத்தகை', 'குத்தைக');
  assert.deepEqual(judgeExtraction(DESCRIPTION, `1 ${reordered} Copy 3`), {
    verdict: 'person check',
    reorders: [{ sign: 'U+0BC8', consonant: 'U+0B95', word: 'குத்தகை' }],
  });
  assert.deepEqual(judgeExtraction(DESCRIPTION, `1 ${DESCRIPTION.replace('租赁', '租货')} Copy 3`), { verdict: 'differs' });
  assert.deepEqual(judgeExtraction(DESCRIPTION, `1 ${DESCRIPTION.slice(0, -1)}`), { verdict: 'differs' });
  // The description is normalised to NFC before it is sought.
  assert.deepEqual(judgeExtraction('Café', 'Café'), { verdict: 'equal' });
});
