'use strict';

// The calendar rows a lawyer adds (spec F4, ruled on build issue 9, R2): calendar.add events
// in <root>/.court-bundler/calendar/, one file a row. Every row is kept, in name
// order, with who wrote it. engine/time reads them into the firm's calendar.

const { provenance, unknownEntry } = require('./events');

const emptyCalendar = () => ({ rows: [], unknown: [], skipped: [] });

//   rows  [{ date, holiday, source, role, name, pc, user, at, file }]
function foldCalendar({ events, skipped }) {
  const state = emptyCalendar();
  for (const e of events) {
    if (e.body.type !== 'calendar.add') {
      state.unknown.push(unknownEntry(e));
      continue;
    }
    const { date, holiday, source, role, name } = e.body;
    state.rows.push({ date, holiday, source, role, name, ...provenance(e) });
  }
  state.skipped = skipped;
  return state;
}

module.exports = { emptyCalendar, foldCalendar };
