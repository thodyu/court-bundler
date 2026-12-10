'use strict';

// The demo's acting user (ruled on build issue 22, D2) with the real engines: the main
// process holds the user the page chose with switchUser, each event records that
// user as the event store records any user, and the proposer refuses a staff
// user's confirmation and takes a lawyer's (moment 4 of spec section 6).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApi } = require('../../app/main/api');
const store = require('../../engine/store');

function setUp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-acting-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'root');
  const matter = path.join(root, 'Matter 1');
  fs.mkdirSync(matter, { recursive: true });
  const api = createApi({
    dialog: { chooseFolder: async () => matter, chooseFiles: async () => [] },
    renderer: { render: async () => Buffer.from('') },
    cacheDir: path.join(dir, 'cache'),
    logsDir: path.join(dir, 'logs'),
    panel: async () => ({}),
    licences: async () => [],
  });
  return { api, root, matter, dir };
}

async function addUsers(root) {
  const options = { pc: 'PC-A', user: 'synthetic-admin' };
  await store.recordUser(root, { account: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' }, options);
  await store.recordUser(root, { account: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' }, options);
}

const SERVED = { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'in' };

test('a staff user chosen with switchUser proposes and cannot confirm, and a lawyer chosen next confirms, each event recording the user chosen', async (t) => {
  const { api, root, matter } = setUp(t);
  await addUsers(root);
  await api.call('chooseMatter');
  const users = await api.call('openUsers');
  assert.deepEqual(Object.keys(users.value.state.users).sort(), ['demo-lawyer', 'demo-staff']);
  // In demo mode the app acts as the demo's staff user until a switch (ruled on build issue 22, G2).
  assert.deepEqual(users.value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });

  assert.deepEqual((await api.call('switchUser', { id: 'demo-staff' })).value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });
  const proposed = await api.call('recordProposal', { input: SERVED });
  assert.equal(proposed.ok, true, JSON.stringify(proposed.error));
  const ref = { proposal: proposed.value.proposal, row: 'TIME-NOI-SG' };
  const refused = await api.call('confirmDeadline', ref);
  assert.equal(refused.error.code, 'role');
  assert.equal(refused.error.message, 'Only a lawyer can confirm a date. Synthetic Staff One is recorded as staff. Ask a lawyer to do it.');

  await api.call('switchUser', { id: 'demo-lawyer' });
  assert.equal((await api.call('confirmDeadline', ref)).ok, true);
  const view = (await api.call('readDeadlines')).value;
  const p = view.proposals[0];
  assert.deepEqual([p.by.role, p.by.name, p.by.user], ['staff', 'Synthetic Staff One', 'demo-staff']);
  const row = p.rows.find((r) => r.ruleId === 'TIME-NOI-SG');
  assert.equal(row.status, 'Confirmed');
  assert.deepEqual([row.confirmedBy.role, row.confirmedBy.name, row.confirmedBy.user], ['lawyer', 'Synthetic Lawyer One', 'demo-lawyer']);
  // The event files hold the users chosen, as the store records any user.
  const events = (await store.readMatter(matter)).deadlines;
  assert.deepEqual(
    events.map((e) => [e.type, e.user, e.role]),
    [
      ['deadline.propose', 'demo-staff', 'staff'],
      ['deadline.confirm', 'demo-lawyer', 'lawyer'],
    ],
  );
  // The lock stays on, so the demo-mode notice keeps its banner: the switch never lifts it.
  assert.equal(view.lock.lifted, false);
});

test('in a root whose users hold no demo-staff, no user acts, and a proposal records the Windows user, whom the firm has not recorded, so it is refused', async (t) => {
  const { api, root } = setUp(t);
  await store.recordUser(root, { account: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' }, { pc: 'PC-A', user: 'synthetic-admin' });
  await api.call('chooseMatter');
  assert.equal((await api.call('openUsers')).value.acting, null);
  const r = await api.call('recordProposal', { input: SERVED });
  assert.equal(r.error.code, 'unknown-user');
  assert.ok(r.error.message.startsWith(`The Windows user ${os.userInfo().username} has no role record`), r.error.message);
});
