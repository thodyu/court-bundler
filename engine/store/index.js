'use strict';

// The event store (spec section 4.6). Pure Node, with no Electron import.
//
// Every change to a matter is a new event file in <matter>/.court-bundler/events/,
// the firm's users are events in <root>/.court-bundler/users/, and the calendar
// rows a lawyer adds are events in <root>/.court-bundler/calendar/. A folder's
// state is the fold of its events in name order. Opening a matter or the users
// goes through the local cache, which a caller names: the app passes
// defaultCacheDir(), and a test passes a folder of its own.
//
// Each event records the PC name and the Windows user name, from os.hostname()
// and os.userInfo() unless the caller sets `pc` and `user`.

const os = require('node:os');
const path = require('node:path');
const files = require('./files');
const names = require('./names');
const fold = require('./fold');
const users = require('./users');
const calendar = require('./calendar');
const check = require('./check');
const { defaultCacheDir, createJsonCache } = require('./cache');

const CACHE_FORMAT = 1;

const eventsDir = (matter) => path.join(matter, '.court-bundler', 'events');
const usersDir = (root) => path.join(root, '.court-bundler', 'users');
const calendarDir = (root) => path.join(root, '.court-bundler', 'calendar');

// The host name goes in file names, so a character a file name here does not
// take becomes a dash. A name the caller passes is used as it is, and checked.
function identity({ pc = names.filePcName(os.hostname()), user = os.userInfo().username } = {}) {
  return { pc, user };
}

// Writes one event into `dir` and resolves with its file name. `now` sets the
// time in the name, for tests. This is the low-level write. The app records a
// matter event with recordMatterEvent, which also refuses a mark that clashes.
function writeEvent(dir, event, options = {}) {
  return files.writeEvent(dir, event, { ...identity(options), now: options.now });
}

// While a mark clashes, a plain assign that touches it is refused (T2.4): only a
// mark.resolve event settles a clash. Another PC may still have written one
// before it saw the clash, and the fold keeps the clash open through it. With a
// `cacheDir` the matter is read through the cache, which is exact for the cost of
// one listing. Without one, every event is read and folded.
async function recordMatterEvent(matter, event, options = {}) {
  if (event && event.type === 'mark.assign') {
    const state = options.cacheDir ? (await openMatter(matter, { cacheDir: options.cacheDir })).state : await readMatter(matter);
    const refusal = fold.assignRefusal(state, event);
    if (refusal) throw new Error(refusal);
  }
  return writeEvent(eventsDir(matter), event, options);
}

const recordUser = (root, { account, name, role }, options) => writeEvent(usersDir(root), { type: 'user.set', account, name, role }, options);

// A non-court day a lawyer adds. engine/time's addRow checks who adds it and
// against the calendar, then records it here.
const recordCalendarRow = (root, { role, name, date, holiday, source }, options) => writeEvent(calendarDir(root), { type: 'calendar.add', role, name, date, holiday, source }, options);

async function readMatter(matter) {
  return fold.foldMatter(await files.readEvents(eventsDir(matter)));
}

async function readUsers(root) {
  return users.foldUsers(await files.readEvents(usersDir(root)));
}

async function readCalendar(root) {
  return calendar.foldCalendar(await files.readEvents(calendarDir(root)));
}

// The cache's key for a folder. It holds the fold version, so a cache made by
// another fold is never read. Windows paths do not depend on case.
function cacheKey(kind, dir) {
  const full = path.resolve(dir);
  return `${kind}:fold ${fold.FOLD_VERSION}:${process.platform === 'win32' ? full.toLowerCase() : full}`;
}

// A cached fold is trusted only for the same folder holding the same names, and
// only if its state passes the check against its own content. Any new event,
// from this PC or another, changes the names. Event files are never edited, so
// the same names hold the same events.
function trusted(cached, key, listing, good) {
  if (!cached || typeof cached !== 'object' || Array.isArray(cached)) return false;
  if (cached.format !== CACHE_FORMAT || cached.dir !== key) return false;
  if (!Array.isArray(cached.listing) || cached.listing.length !== listing.length) return false;
  if (cached.listing.some((name, i) => name !== listing[i])) return false;
  return good(cached.state, listing);
}

// Resolves with { state, cache }, where cache is hit, missing, stale or
// unreadable, and cacheError when the cache could not be written. A cache that
// cannot be read or written never stops the folder opening.
async function open(kind, dir, foldFolder, good, options) {
  if (!options || !options.cacheDir) throw new Error('Opening a folder needs a cache folder: pass cacheDir, defaultCacheDir() in the app.');
  const cache = createJsonCache(options.cacheDir);
  const key = cacheKey(kind, dir);
  const listing = await files.listFolder(dir);
  const got = await cache.get(key);
  if (got.status === 'ok' && trusted(got.value, key, listing, good)) return { state: got.value.state, cache: 'hit' };

  const state = foldFolder(await files.readEvents(dir, listing));
  const result = { state, cache: got.status === 'ok' ? 'stale' : got.status };
  try {
    await cache.put(key, { format: CACHE_FORMAT, dir: key, listing, state });
  } catch (error) {
    result.cacheError = error.message;
  }
  return result;
}

const openMatter = (matter, options) => open('matter', eventsDir(matter), fold.foldMatter, check.goodMatter, options);
const openUsers = (root, options) => open('users', usersDir(root), users.foldUsers, check.goodUsers, options);

module.exports = {
  eventsDir,
  usersDir,
  calendarDir,
  identity,
  writeEvent,
  recordMatterEvent,
  recordUser,
  recordCalendarRow,
  readMatter,
  readUsers,
  readCalendar,
  openMatter,
  openUsers,
  cacheKey,
  eventFileName: names.eventFileName,
  emptyMatter: fold.emptyMatter,
  deponentKey: fold.deponentKey,
  nextMark: fold.nextMark,
  parseMark: fold.parseMark,
  markOf: fold.markOf,
  finalBuildBlock: fold.finalBuildBlock,
  emptyUsers: users.emptyUsers,
  accountKey: users.accountKey,
  currentUser: users.currentUser,
  defaultCacheDir,
};
