'use strict';

// Every computation is in Singapore time, whatever the machine's zone (spec F4).
// A child Node runs the same computations under other zones and must print the
// same dates as this process and as the spec's tests.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const time = require('../../engine/time');
const { computations } = require('./zone-child');

const inZone = (tz) => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'zone-child.js')], { encoding: 'utf8', env: { ...process.env, TZ: tz } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('the dates are the same under America/New_York, Pacific/Kiritimati and UTC as in Singapore time', () => {
  const here = computations();
  // The spec's dates for T4.2 and T4.6, and 09:30 UTC, which is 17:30 in Singapore.
  assert.deepEqual(here.t42, ['2026-11-03', '2026-11-17', '2026-11-24']);
  assert.deepEqual(here.t46, ['2026-12-12', '2026-12-26', '2027-01-02']);
  assert.deepEqual(here.instant, { date: '2026-11-02', time: '17:30' });
  assert.deepEqual(here.lateInstant, { date: '2026-11-03', time: '00:15' });
  for (const tz of ['America/New_York', 'Pacific/Kiritimati', 'UTC']) {
    const there = inZone(tz);
    assert.notEqual(there.offset, null);
    assert.deepEqual({ ...there, offset: null }, { ...here, offset: null }, tz);
  }
  // The zones differ from each other, so the test would see a computation that used one.
  assert.notEqual(inZone('America/New_York').offset, inZone('Pacific/Kiritimati').offset);
});

test('a time given as an instant is read in Singapore time, to the minute', () => {
  assert.deepEqual(time.singaporeTime(new Date('2026-11-02T08:59:59.999Z')), { date: '2026-11-02', time: '16:59' });
  assert.deepEqual(time.singaporeTime(new Date('2026-11-02T09:00:00.000Z')), { date: '2026-11-02', time: '17:00' });
  assert.deepEqual(time.singaporeTime(new Date('2026-12-31T16:00:00.000Z')), { date: '2027-01-01', time: '00:00' });
  assert.throws(() => time.singaporeTime(new Date('not a date')), /instant/);
});
