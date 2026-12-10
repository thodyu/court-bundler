'use strict';

// Checks a cached state against its own content before the cache serves it
// (spec section 4.6, T5.2). A state that is the wrong shape, whose latest value
// is not the last of its values, or that names a file not in the folder, came
// from a damaged or edited cache file, and is folded again from the events. A
// state edited so that it still agrees with itself is not caught. That would
// need a digest of every event, which costs a read of every file.

const { ROLES, DEADLINE_TYPES, isObject, problem } = require('./events');

const isText = (v) => typeof v === 'string';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Codes of a file the fold could not use and that may hold an event. A file share
// may still be filling it, so a fold that skipped one is never cached as good.
const UNREAD = new Set(['parse', 'read']);

function checker(listing) {
  const names = new Set(listing);
  const by = (x) => isObject(x) && isText(x.pc) && isText(x.user) && isText(x.at) && names.has(x.file);
  // An entry that holds its latest value and every value in `values`, as
  // putLatest makes it, with `own` the keys of the value itself.
  const latest = (entry, own) => {
    if (!isObject(entry) || !Array.isArray(entry.values) || entry.values.length === 0) return false;
    if (!entry.values.every(by)) return false;
    const { values, ...last } = entry;
    return same(Object.keys(last).sort(), [...own, 'pc', 'user', 'at', 'file'].sort()) && same(last, { ...last, ...values[values.length - 1] });
  };
  const reports = (state) =>
    Array.isArray(state.unknown) &&
    state.unknown.every((u) => isObject(u) && names.has(u.file)) &&
    Array.isArray(state.skipped) &&
    state.skipped.every((s) => isObject(s) && names.has(s.file) && isText(s.code) && !UNREAD.has(s.code));
  return { by, latest, reports };
}

function goodMatter(state, listing) {
  if (!isObject(state) || !isObject(state.fields) || !isObject(state.register) || !Array.isArray(state.clashes)) return false;
  const { by, latest, reports } = checker(listing);
  if (!Object.values(state.fields).every((f) => latest(f, ['value']))) return false;
  for (const entry of Object.values(state.register)) {
    if (!isObject(entry) || !isText(entry.deponent) || !isObject(entry.exhibits)) return false;
    if (!Array.isArray(entry.used) || !entry.used.every(isText) || !Array.isArray(entry.resolutions) || !entry.resolutions.every(by)) return false;
    if (!Object.values(entry.exhibits).every((x) => latest(x, ['mark']) && x.values.every((v) => entry.used.includes(v.mark)))) return false;
  }
  const clash = (c) => isObject(c) && isText(c.deponent) && isText(c.mark) && Array.isArray(c.holders) && c.holders.length > 1 && c.holders.every((h) => by(h) && isText(h.exhibit));
  if (!state.clashes.every(clash)) return false;
  // Each deadline event is kept as it was written, so it must still pass the check
  // the store made before writing it.
  if (!Array.isArray(state.deadlines) || !state.deadlines.every((d) => isObject(d) && DEADLINE_TYPES.includes(d.type) && by(d) && !problem(d))) return false;
  // The fold cannot be run again on the clashes, but every mark held by two or
  // more exhibits is always among them, so an edit that drops one is caught.
  for (const entry of Object.values(state.register)) {
    const seen = new Set();
    for (const { mark } of Object.values(entry.exhibits)) {
      if (seen.has(mark) && !state.clashes.some((c) => c.deponent === entry.deponent && c.mark === mark)) return false;
      seen.add(mark);
    }
  }
  return reports(state);
}

function goodUsers(state, listing) {
  if (!isObject(state) || !isObject(state.users)) return false;
  const { latest, reports } = checker(listing);
  return Object.values(state.users).every((u) => latest(u, ['account', 'name', 'role']) && ROLES.includes(u.role)) && reports(state);
}

module.exports = { UNREAD, goodMatter, goodUsers };
