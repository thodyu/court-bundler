'use strict';

// The fold of a matter's events into its state (spec section 4.6). Events come in
// name order, so the state is the same on every PC whatever order a folder lists
// its files in and whatever their file times.
//
// The state is plain JSON, so the cache can hold it as it is:
//
//   fields      { [field]: { value, pc, user, at, file, values } }. The later event
//               wins, and values holds every value set, in order, each with its
//               PC, user and time, for the matter screen to show (T0.10).
//   register    { [deponent key]: { deponent, exhibits, used, resolutions } }, the
//               exhibit marks of each deponent. exhibits maps each exhibit to the
//               mark it holds now, with every mark it was given in values. used
//               lists every mark ever given. resolutions records each settled
//               clash, who settled it, and any part of it that did not match the
//               marks held when it was folded.
//   clashes     each open clash: a mark given to two or more exhibits of one
//               deponent, with the exhibits and who gave each the mark (T2.4).
//               Only a mark.resolve event closes one. A plain mark.assign that
//               moves an exhibit off the mark leaves it open.
//   deadlines   every deadline proposer event (spec F4), in name order, each with
//               its PC, user, time and file. engine/time reads them into rows.
//   unknown     events of a type this version does not know, kept and reported
//   skipped     files that were not folded, each with its name and reason

const { DEADLINE_TYPES, known, provenance, unknownEntry } = require('./events');
const { own, put, putLatest } = require('./keyed');
const { UNREAD } = require('./check');

// Raise this whenever this file or users.js changes what a fold returns, so no
// PC serves a cache made by the old fold.
const FOLD_VERSION = 5;

const emptyMatter = () => ({ fields: {}, register: {}, clashes: [], deadlines: [], unknown: [], skipped: [] });

// The name with each run of spaces inside it as one, and none at either end.
const spaced = (name) => name.trim().replace(/\s+/g, ' ');

// The register is keyed by the deponent's name, trimmed and case-folded (spec F2),
// with extra spaces inside it taken as one. Upper case then lower case folds as
// full case folding does for letters such as ß, which lower case alone leaves
// apart from SS.
const deponentKey = (name) => spaced(name).toUpperCase().toLowerCase();

function registerOf(state, deponent) {
  const key = deponentKey(deponent);
  return own(state.register, key) || put(state.register, key, { deponent: spaced(deponent), exhibits: {}, used: [], resolutions: [] });
}

// The exhibits that hold a mark now, each with who gave it the mark.
function holdersOf(entry, mark) {
  const out = [];
  for (const [exhibit, { mark: held, values: _, ...by }] of Object.entries(entry.exhibits)) {
    if (held === mark) out.push({ exhibit, ...by });
  }
  return out;
}

// After an exhibit is given `mark`: an open clash on the mark takes in any new
// holder, and a mark now held twice opens a clash.
function noteHolders(open, entry, mark) {
  const id = `${deponentKey(entry.deponent)}\n${mark}`;
  const holders = holdersOf(entry, mark);
  const clash = open.get(id);
  if (clash) {
    for (const h of holders) if (!clash.holders.some((x) => x.exhibit === h.exhibit)) clash.holders.push(h);
  } else if (holders.length > 1) {
    open.set(id, { deponent: entry.deponent, mark, holders });
  }
}

function give(open, entry, exhibit, mark, e) {
  putLatest(entry.exhibits, exhibit, { mark, ...provenance(e) });
  if (!entry.used.includes(mark)) entry.used.push(mark);
  noteHolders(open, entry, mark);
}

const APPLY = {
  'field.set'(state, open, e) {
    putLatest(state.fields, e.body.field, { value: e.body.value, ...provenance(e) });
  },
  'mark.assign'(state, open, e) {
    give(open, registerOf(state, e.body.deponent), e.body.exhibit, e.body.mark, e);
  },
  // Closes the clash on `mark` when it leaves one exhibit on the mark. If two or
  // more still hold it, the clash stays open with those exhibits.
  'mark.resolve'(state, open, e) {
    const { deponent, mark, keep, moves } = e.body;
    const entry = registerOf(state, deponent);
    const holds = (exhibit) => (own(entry.exhibits, exhibit) || {}).mark === mark;
    const issues = [keep, ...moves.map((m) => m.exhibit)].filter((x) => !holds(x)).map((x) => `exhibit ${x} did not hold ${mark}`);
    for (const move of moves) {
      putLatest(entry.exhibits, move.exhibit, { mark: move.mark, ...provenance(e) });
      if (!entry.used.includes(move.mark)) entry.used.push(move.mark);
    }
    const id = `${deponentKey(deponent)}\n${mark}`;
    const left = holdersOf(entry, mark);
    if (left.length > 1) open.set(id, { deponent: entry.deponent, mark, holders: left });
    else open.delete(id);
    for (const move of moves) noteHolders(open, entry, move.mark);
    entry.resolutions.push({ mark, keep, moves, issues, ...provenance(e) });
  },
};
for (const type of DEADLINE_TYPES) {
  APPLY[type] = (state, open, e) => {
    state.deadlines.push({ ...e.body, ...provenance(e) });
  };
}

// Folds the output of readEvents into a matter's state.
function foldMatter({ events, skipped }) {
  const state = emptyMatter();
  const open = new Map();
  for (const e of events) {
    if (known(e.body.type) && APPLY[e.body.type]) APPLY[e.body.type](state, open, e);
    else state.unknown.push(unknownEntry(e));
  }
  state.clashes = [...open.values()];
  state.skipped = skipped;
  return state;
}

// The next mark for a deponent: one above the highest ever given with these
// initials, so a mark once used is never given again.
// "TAK-12" as { initials: 'TAK', number: 12 }, and back.
function parseMark(mark) {
  const dash = mark.lastIndexOf('-');
  return { initials: mark.slice(0, dash), number: Number(mark.slice(dash + 1)) };
}
const markOf = (initials, number) => `${initials}-${number}`;

function nextMark(state, deponent, initials) {
  const entry = own(state.register, deponentKey(deponent));
  let highest = 0;
  for (const mark of entry ? entry.used : []) {
    const m = parseMark(mark);
    if (m.initials === initials) highest = Math.max(highest, m.number);
  }
  return markOf(initials, highest + 1);
}

const pcsOf = (clash) => {
  const who = clash.holders.map((h) => `${h.pc} (exhibit ${h.exhibit}, ${h.user}, ${h.at})`);
  return `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`;
};

// Why a plain mark.assign must not be written, or null. While a mark clashes, no
// exhibit in the clash takes another mark and no other exhibit takes the mark,
// until a user records a resolution.
function assignRefusal(state, { deponent, exhibit, mark }) {
  // An incomplete event is left to the write, which says which part is missing.
  if (typeof deponent !== 'string') return null;
  const key = deponentKey(deponent);
  const clash = state.clashes.find((c) => deponentKey(c.deponent) === key && (c.mark === mark || c.holders.some((h) => h.exhibit === exhibit)));
  if (!clash) return null;
  return `The exhibit mark ${clash.mark} of ${clash.deponent} was given to ${clash.holders.length} exhibits, by ${pcsOf(clash)}. Record a resolution of ${clash.mark} before giving exhibit ${exhibit} the mark ${mark}.`;
}

// Whether a final build is blocked, for one deponent or, with none named, for
// any. A mark held twice blocks it, and so does an event file that could not be
// read, since it may hold a mark. The exhibit builder calls this before a final
// build.
function finalBuildBlock(state, deponent) {
  const clashes = state.clashes.filter((c) => deponent === undefined || deponentKey(c.deponent) === deponentKey(deponent));
  const unread = state.skipped.filter((s) => UNREAD.has(s.code));
  const lines = clashes.map((c) => `The exhibit mark ${c.mark} of ${c.deponent} was given to ${c.holders.length} exhibits, by ${pcsOf(c)}.`);
  for (const s of unread) lines.push(`The event file ${s.file} could not be used (${s.reason}). It may hold an exhibit mark.`);
  if (clashes.length) lines.push('The final build is blocked until a user records which exhibit keeps each mark.');
  if (unread.length) lines.push('The final build is blocked until each of these files reads, or a person takes it out of the events folder.');
  return { blocked: lines.length > 0, clashes, unread, message: lines.join('\n') };
}

module.exports = { FOLD_VERSION, emptyMatter, deponentKey, parseMark, markOf, foldMatter, nextMark, assignRefusal, finalBuildBlock };
