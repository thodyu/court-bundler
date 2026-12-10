'use strict';

// ST-EXH-RUN (spec F3, PD 62(6)): the exhibit marks run on across the deponent's
// affidavits, from the register of marks. The set fails while a mark clashes,
// when an exhibit no longer holds the mark the set shows, or when its marks do not
// run on one by one. A mark skipped before the set, given once and now held by no
// exhibit, is a warn.

const { deponentKey, finalBuildBlock, parseMark, markOf } = require('../store');
const { own } = require('../store/keyed');
const { markRange } = require('./exhibit-record');

const RULE = 'ST-EXH-RUN';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

// state: the matter's fold, from a fresh readMatter. record: the set's build record.
// When the deponent also holds marks under other initials, a line that would pass
// is a warn, since PD 62(6) asks for one run throughout.
function checkRun(state, record) {
  if (!state || !record) return [line('needs a person', 'No register of marks or no build record. A person checks that the marks run on.')];
  const block = finalBuildBlock(state, record.deponent);
  if (block.blocked) return [line('fail', block.message)];

  const entry = own(state.register, deponentKey(record.deponent));
  const held = entry ? entry.exhibits : {};
  const result = runLine(held, record);
  const elsewhere = otherInitials(held, record);
  if (result.status === 'fail' || elsewhere.length === 0) return [result];
  const note = elsewhere.map(([initials, marks]) => `${markRange(marks)} under the initials ${initials}`).join(', and ');
  return [line('warn', `${result.detail} ${record.deponent} already holds ${note}. PD 62(6) asks for one run throughout, so a person checks the initials.`)];
}

// The marks the deponent's other exhibits hold under initials other than the
// set's, as [initials, marks in order] pairs.
function otherInitials(held, record) {
  const ours = new Set(record.exhibits.map((e) => e.exhibit));
  const by = new Map();
  for (const [exhibit, { mark }] of Object.entries(held)) {
    const m = parseMark(mark);
    if (ours.has(exhibit) || m.initials === record.initials) continue;
    if (!by.has(m.initials)) by.set(m.initials, []);
    by.get(m.initials).push(m.number);
  }
  return [...by].map(([initials, numbers]) => [initials, numbers.sort((a, b) => a - b).map((n) => markOf(initials, n))]);
}

// The line for the set's own initials.
function runLine(held, record) {
  const ours = new Set(record.exhibits.map((e) => e.exhibit));
  const problems = [];
  for (const e of record.exhibits) {
    const now = own(held, e.exhibit);
    if (!now || now.mark !== e.mark) problems.push(`exhibit ${e.exhibit} holds ${now ? now.mark : 'no mark'} in the register, not ${e.mark}`);
  }

  // Who holds each number of these initials outside this set.
  const { initials } = record;
  const others = new Map();
  for (const [exhibit, { mark }] of Object.entries(held)) {
    const m = parseMark(mark);
    if (!ours.has(exhibit) && m.initials === initials) others.set(m.number, exhibit);
  }
  const numbers = record.exhibits.map((e) => parseMark(e.mark).number);
  for (let i = 1; i < numbers.length; i++) {
    for (let k = numbers[i - 1] + 1; k < numbers[i]; k++) {
      problems.push(others.has(k) ? `${markOf(initials, k)} falls inside the set and is held by exhibit ${others.get(k)}` : `${markOf(initials, k)} is skipped inside the set`);
    }
    if (numbers[i] <= numbers[i - 1]) problems.push(`${record.exhibits[i].mark} comes after ${record.exhibits[i - 1].mark}`);
  }
  const marks = record.exhibits.map((e) => e.mark);
  const who = `the register of ${record.deponent}`;
  if (problems.length) return line('fail', `The marks ${markRange(marks)} do not run on: ${problems.join(', ')}.`);

  const before = [...others.keys()].filter((k) => k < numbers[0]);
  if (before.length === 0) {
    if (numbers[0] === 1) return line('pass', `${markRange(marks)} ${marks.length === 1 ? 'starts' : 'start'} ${who}.`);
    return line('warn', `${markRange(marks)} ${marks.length === 1 ? 'starts' : 'start'} ${who} after ${markOf(initials, 1)} to ${markOf(initials, numbers[0] - 1)}, which no exhibit holds.`);
  }
  const last = Math.max(...before);
  const verb = marks.length === 1 ? 'runs' : 'run';
  if (last + 1 === numbers[0]) return line('pass', `${markRange(marks)} ${verb} on from ${markOf(initials, last)} in ${who}.`);
  const gap = markRange(Array.from({ length: numbers[0] - last - 1 }, (_, i) => markOf(initials, last + 1 + i)));
  return line('warn', `${markRange(marks)} ${verb} on from ${markOf(initials, last)} in ${who}, skipping ${gap}, which no exhibit holds.`);
}

module.exports = { checkRun };
