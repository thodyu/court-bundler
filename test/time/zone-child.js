'use strict';

// Run by timezone.test.js under another TZ, and required by it in its own zone.
// Prints the dates of a few computations as one JSON line.

const time = require('../../engine/time');

function computations() {
  const soc = (date, at) => time.propose({ trigger: 'statement-of-claim', served: { date, time: at }, where: 'in' });
  const dates = (r) => [r.service.deemed, ...r.rows.map((row) => row.date)];
  return {
    offset: new Date(2026, 10, 2).getTimezoneOffset(),
    t42: dates(soc('2026-11-02', '17:30')),
    t46: dates(soc('2026-12-11', '17:30')),
    instant: time.singaporeTime(new Date('2026-11-02T09:30:00Z')),
    lateInstant: time.singaporeTime(new Date('2026-11-02T16:15:00Z')),
    short: time.propose({ trigger: 'period', from: '2026-12-23', days: 3 }).rows[0].counted,
    hearing: time.propose({ trigger: 'special-date-hearing', hearing: '2026-12-28' }).rows[0].date,
    fee: time.lateFee({ due: { date: '2026-12-24', time: '16:00' }, filed: { date: '2026-12-28', time: '10:00' } }).counted,
  };
}

if (require.main === module) process.stdout.write(`${JSON.stringify(computations())}\n`);

module.exports = { computations };
