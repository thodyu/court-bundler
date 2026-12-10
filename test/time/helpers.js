'use strict';

// Shared by the deadline proposer tests. Every user, PC and matter here is plainly
// synthetic. Times are fixed so event names and folds are the same on every run.

const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const time = require('../../engine/time');
const { tempDir } = require('../tools/helpers');

// 19 October 2026, 02:00:00.000 UTC.
const T0 = Date.UTC(2026, 9, 19, 2, 0, 0, 0);
const at = (seconds) => T0 + seconds * 1000;

const LAWYER = { account: 'test-lawyer-a', name: 'Test Lawyer A', role: 'lawyer' };
const STAFF = { account: 'test-staff-b', name: 'Test Staff B', role: 'staff' };

// Who is at the PC, as the store's identity options give it.
const AS_LAWYER = { pc: 'PC-A', user: LAWYER.account };
const AS_STAFF = { pc: 'PC-B', user: STAFF.account };
const AS_NOBODY = { pc: 'PC-C', user: 'test-nobody' };

// The seed calendar's range with weekends only and one row flagged confirm, Mon 9
// Nov 2026. No seeded row carries a flag, so the tests of the engine's handling of
// a flagged row run on this calendar through the `calendar` option.
const FLAGGED_DOUBT = 'Synthetic doubt: whether the courts close on this day is not settled (test calendar).';
const FLAGGED_HOLIDAY = 'Synthetic closure, flagged';
const flaggedCalendar = () =>
  time.createCalendar({
    from: '2026-11-01',
    to: '2027-12-31',
    rows: [{ date: '2026-11-09', holiday: FLAGGED_HOLIDAY, source: { name: 'Test notice (synthetic)' }, confirm: FLAGGED_DOUBT }],
  });

// A firm root with one lawyer and one staff user, and one matter folder in it.
async function firm(t) {
  const root = tempDir(t);
  await store.recordUser(root, LAWYER, { pc: 'PC-A', user: 'test-admin', now: at(0) });
  await store.recordUser(root, STAFF, { pc: 'PC-A', user: 'test-admin', now: at(1) });
  const matter = path.join(root, 'Matter 1');
  fs.mkdirSync(matter);
  return { root, matter };
}

// Each step of a test writes its event a second after the last, so name order is
// the order the test acts in.
function clock(start = 10) {
  let s = start;
  return () => at((s += 1));
}

module.exports = { tempDir, T0, at, LAWYER, STAFF, AS_LAWYER, AS_STAFF, AS_NOBODY, firm, clock, FLAGGED_DOUBT, FLAGGED_HOLIDAY, flaggedCalendar };
