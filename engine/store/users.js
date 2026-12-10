'use strict';

// Users and roles (spec section 4.6): user.set events in <root>/.court-bundler/users/,
// each with a Windows user name (the account), a display name and a role, lawyer
// or staff. The later event for an account wins, and every one is kept. The demo
// trusts the Windows user name: this is a record of who approved, not a lock.

const os = require('node:os');
const { provenance, unknownEntry } = require('./events');
const { own, putLatest } = require('./keyed');

const emptyUsers = () => ({ users: {}, unknown: [], skipped: [] });

// Windows user names do not depend on case.
const accountKey = (account) => account.trim().toLowerCase();

//   users  { [account key]: { account, name, role, pc, user, at, file, values } }
function foldUsers({ events, skipped }) {
  const state = emptyUsers();
  for (const e of events) {
    if (e.body.type !== 'user.set') {
      state.unknown.push(unknownEntry(e));
      continue;
    }
    const { account, name, role } = e.body;
    putLatest(state.users, accountKey(account), { account, name, role, ...provenance(e) });
  }
  state.skipped = skipped;
  return state;
}

// The user at this PC, found by the Windows user name, or null if none is recorded.
function currentUser(state, { user = os.userInfo().username } = {}) {
  return own(state.users, accountKey(user)) || null;
}

module.exports = { emptyUsers, accountKey, foldUsers, currentUser };
