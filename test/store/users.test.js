'use strict';

// Users and roles (spec section 4.6): events in <root>/.court-bundler/users/, each
// with a Windows user name, a display name and a role, lawyer or staff. The demo
// trusts the Windows user name. It is a record of who approved, not a lock.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../../engine/store');
const { tempDir, at, PC_A, PC_B } = require('./helpers');

test('a user event goes in <root>/.court-bundler/users/ and sets the role', async (t) => {
  const root = tempDir(t);
  const file = await store.recordUser(root, { account: 'test-lawyer-a', name: 'Test Lawyer A', role: 'lawyer' }, { ...PC_A, now: at(0) });
  assert.deepEqual(fs.readdirSync(path.join(root, '.court-bundler', 'users')), [file]);
  assert.equal(store.usersDir(root), path.join(root, '.court-bundler', 'users'));

  const { users } = await store.readUsers(root);
  const entry = users[store.accountKey('test-lawyer-a')];
  assert.equal(entry.account, 'test-lawyer-a');
  assert.equal(entry.name, 'Test Lawyer A');
  assert.equal(entry.role, 'lawyer');
  assert.equal(entry.pc, 'PC-A');
  assert.equal(entry.user, 'test-user-a');
});

test('a later event for the same user changes the role, and both are kept', async (t) => {
  const root = tempDir(t);
  const first = await store.recordUser(root, { account: 'test-staff-b', name: 'Test Staff B', role: 'staff' }, { ...PC_A, now: at(0) });
  const second = await store.recordUser(root, { account: 'TEST-STAFF-B', name: 'Test Lawyer B', role: 'lawyer' }, { ...PC_B, now: at(60) });
  const { users } = await store.readUsers(root);
  assert.deepEqual(Object.keys(users), [store.accountKey('test-staff-b')]);
  const entry = users[store.accountKey('test-staff-b')];
  assert.equal(entry.role, 'lawyer');
  assert.equal(entry.name, 'Test Lawyer B');
  assert.deepEqual(entry.values, [
    { account: 'test-staff-b', name: 'Test Staff B', role: 'staff', pc: 'PC-A', user: 'test-user-a', at: '2026-10-19T02:00:00.000Z', file: first },
    { account: 'TEST-STAFF-B', name: 'Test Lawyer B', role: 'lawyer', pc: 'PC-B', user: 'test-user-b', at: '2026-10-19T02:01:00.000Z', file: second },
  ]);
});

test('the user at this PC is found by the Windows user name, and an unknown user has no role', async (t) => {
  const root = tempDir(t);
  await store.recordUser(root, { account: 'test-lawyer-a', name: 'Test Lawyer A', role: 'lawyer' }, PC_A);
  const users = await store.readUsers(root);
  assert.equal(store.currentUser(users, { user: 'Test-Lawyer-A' }).role, 'lawyer');
  assert.equal(store.currentUser(users, { user: 'test-nobody' }), null);
  t.mock.method(os, 'userInfo', () => ({ username: 'test-lawyer-a' }));
  assert.equal(store.currentUser(users).name, 'Test Lawyer A');
});

test('a user event with a role other than lawyer or staff is skipped and reported, and a matter event in the users folder is kept as unknown', async (t) => {
  const root = tempDir(t);
  const dir = store.usersDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const bad = store.eventFileName({ pc: 'PC-A', now: at(0) });
  fs.writeFileSync(path.join(dir, bad), JSON.stringify({ type: 'user.set', user: 'test-user-a', account: 'test-user-z', name: 'Test User Z', role: 'partner' }));
  const odd = store.eventFileName({ pc: 'PC-A', now: at(1) });
  fs.writeFileSync(path.join(dir, odd), JSON.stringify({ type: 'field.set', user: 'test-user-a', field: 'title', value: 'x' }));
  const state = await store.readUsers(root);
  assert.deepEqual(state.users, {});
  assert.deepEqual(state.skipped.map((s) => [s.file, s.code]), [[bad, 'invalid']]);
  assert.deepEqual(state.unknown.map((u) => u.file), [odd]);
  assert.deepEqual(await store.readUsers(tempDir(t)), store.emptyUsers());
});

test('the users fold is cached like a matter, and rebuilt when the cache is deleted', async (t) => {
  const root = tempDir(t);
  const cacheDir = tempDir(t);
  await store.recordUser(root, { account: 'test-lawyer-a', name: 'Test Lawyer A', role: 'lawyer' }, PC_A);
  const first = await store.openUsers(root, { cacheDir });
  assert.equal(first.cache, 'missing');
  assert.equal((await store.openUsers(root, { cacheDir })).cache, 'hit');
  fs.rmSync(cacheDir, { recursive: true });
  const again = await store.openUsers(root, { cacheDir });
  assert.equal(again.cache, 'missing');
  assert.deepEqual(again.state, first.state);
});
