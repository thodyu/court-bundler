'use strict';

// The firm's calendar (spec F4, ruled on build issue 9, R2): the seed calendar with the rows
// a lawyer added, each a calendar.add event in <root>/.court-bundler/calendar/.
// Every proposal and extension in the firm's matters counts them, and the
// live-use lock's record holds their digest, so a row added or changed after the
// lift is seen.

const store = require('../store');
const { shortDate } = require('./dates');
const { createCalendar, seedCalendar } = require('./calendar');
const { tableVersion } = require('./rules');

// The digest of the added rows as the store read them, in name order: each
// row's file name and every part a person wrote.
const calendarDigest = (rows) => tableVersion(rows.map(({ file, date, holiday, source, role, name, user }) => ({ file, date, holiday, source, role, name, user })));

// A stored row as the calendar holds it, with who added it and from which PC.
const asRow = (r) => ({ date: r.date, holiday: r.holiday, source: { name: r.source }, addedBy: { name: r.name, role: r.role, pc: r.pc, at: r.at } });

// Resolves with { calendar, from, to, rows, added, digest, issues }: the calendar
// with the added rows, its rows for the screen, how many were added, their
// digest, and each file that could not be counted, by name. A row outside the
// calendar is named and not counted, so one written by hand never stops a
// computation.
async function readCalendar(root) {
  const read = await store.readCalendar(root);
  const seed = seedCalendar();
  const issues = [
    ...read.skipped.map((s) => `The calendar file ${s.file} was not read: ${s.reason}.`),
    ...read.unknown.map((u) => `The calendar file ${u.file} holds a ${u.event.type} event, not a calendar row.`),
  ];
  const added = [];
  for (const r of read.rows) {
    if (r.date < seed.from || r.date > seed.to) issues.push(`The calendar file ${r.file} adds ${shortDate(r.date)}, which is outside the calendar, so it is not counted.`);
    else added.push(r);
  }
  const calendar = added.length ? createCalendar({ from: seed.from, to: seed.to, rows: [...seed.rows, ...added.map(asRow)] }) : seed;
  return { calendar, from: calendar.from, to: calendar.to, rows: calendar.rows, added: added.length, digest: calendarDigest(read.rows), issues };
}

module.exports = { readCalendar, calendarDigest };
