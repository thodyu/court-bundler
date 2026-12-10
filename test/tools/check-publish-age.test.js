'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { tempDir, writeFile, runTool } = require('./helpers');
const { lockfilePackages, checkPublishAge, fetchTimes, parseInstallRecord } = require('../../tools/lib/age');

const INSTALL_DAY = '2026-10-18';
const DAY = 24 * 60 * 60 * 1000;
const installMs = Date.parse(`${INSTALL_DAY}T00:00:00Z`);
const before = (days) => new Date(installMs - days * DAY).toISOString();

const lock = {
  lockfileVersion: 3,
  packages: {
    '': { name: 'court-bundler', dependencies: { alpha: '1.0.0' } },
    'node_modules/alpha': { version: '1.0.0' },
    'node_modules/alpha/node_modules/beta': { version: '2.0.0' },
    'node_modules/@scope/gamma': { version: '3.1.0' },
    'node_modules/linked': { link: true, resolved: '../elsewhere' },
    'node_modules/aliased': { name: 'real-name', version: '4.0.0' },
  },
};

test('lockfile entries become name and version pairs, with the root and links left out', () => {
  assert.deepEqual(lockfilePackages(lock), [
    { name: 'alpha', version: '1.0.0' },
    { name: 'beta', version: '2.0.0' },
    { name: '@scope/gamma', version: '3.1.0' },
    { name: 'real-name', version: '4.0.0' },
  ]);
});

function timesFor(published) {
  return {
    alpha: { created: before(900), '1.0.0': published.alpha },
    beta: { '2.0.0': published.beta },
    '@scope/gamma': { '3.1.0': published.gamma },
    'real-name': { '4.0.0': published['real-name'] },
  };
}

const allOld = { alpha: before(400), beta: before(20), gamma: before(15), 'real-name': before(30) };

test('every package at least 14 days old passes', () => {
  const r = checkPublishAge({ packages: lockfilePackages(lock), times: timesFor(allOld), installDay: INSTALL_DAY });
  assert.equal(r.ok, true);
  assert.deepEqual(r.failures, []);
});

test('a package published exactly 14 days before the install day passes', () => {
  const published = { ...allOld, beta: before(14) };
  const r = checkPublishAge({ packages: lockfilePackages(lock), times: timesFor(published), installDay: INSTALL_DAY });
  assert.equal(r.ok, true);
});

test('a package published 13 days before the install day fails and is named', () => {
  const published = { ...allOld, beta: before(13) };
  const r = checkPublishAge({ packages: lockfilePackages(lock), times: timesFor(published), installDay: INSTALL_DAY });
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
  assert.equal(r.failures[0].name, 'beta');
  assert.equal(r.failures[0].version, '2.0.0');
  assert.match(r.failures[0].reason, /13 days/);
});

test('a package published one second inside the 14 days fails', () => {
  const published = { ...allOld, beta: new Date(installMs - 14 * DAY + 1000).toISOString() };
  const r = checkPublishAge({ packages: lockfilePackages(lock), times: timesFor(published), installDay: INSTALL_DAY });
  assert.equal(r.ok, false);
});

test('a lockfile entry with no publish time fails and is named', () => {
  const times = timesFor(allOld);
  delete times['@scope/gamma']['3.1.0'];
  const r = checkPublishAge({ packages: lockfilePackages(lock), times, installDay: INSTALL_DAY });
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
  assert.equal(r.failures[0].name, '@scope/gamma');
  assert.match(r.failures[0].reason, /no publish time/);
});

test('a package the times file does not hold at all fails and is named', () => {
  const times = timesFor(allOld);
  delete times['real-name'];
  const r = checkPublishAge({ packages: lockfilePackages(lock), times, installDay: INSTALL_DAY });
  assert.deepEqual(r.failures.map((f) => f.name), ['real-name']);
});

test('a publish time that is not a date fails', () => {
  const r = checkPublishAge({
    packages: lockfilePackages(lock),
    times: timesFor({ ...allOld, alpha: 'yesterday' }),
    installDay: INSTALL_DAY,
  });
  assert.deepEqual(r.failures.map((f) => f.name), ['alpha']);
});

test('fetchTimes asks the npm registry once per package name through the runner it is given', () => {
  const calls = [];
  const run = (args) => {
    calls.push(args);
    return JSON.stringify({ '1.0.0': before(30) });
  };
  const times = fetchTimes(
    [
      { name: 'alpha', version: '1.0.0' },
      { name: 'alpha', version: '1.0.1' },
      { name: '@scope/gamma', version: '3.1.0' },
    ],
    run,
  );
  assert.deepEqual(Object.keys(times), ['alpha', '@scope/gamma']);
  assert.deepEqual(calls[0], ['view', 'alpha', 'time', '--json', '--registry=https://registry.npmjs.org/']);
  assert.equal(calls.length, 2);
});

test('fetchTimes refuses a package name that is not a plain npm name', () => {
  assert.throws(() => fetchTimes([{ name: 'a b; rm -rf', version: '1.0.0' }], () => '{}'), /not a plain npm package name/);
});

test('a lockfile with no packages, an old format or no package list is refused', () => {
  assert.throws(() => lockfilePackages({ lockfileVersion: 3, packages: {} }), /no packages/);
  assert.throws(() => lockfilePackages({ lockfileVersion: 3, packages: { '': { name: 'root' } } }), /no packages/);
  assert.throws(() => lockfilePackages({}), /lockfile/);
  assert.throws(() => lockfilePackages({ lockfileVersion: 1, dependencies: { a: { version: '1.0.0' } } }), /lockfile version/);
  assert.throws(() => lockfilePackages(null), /lockfile/);
});

test('an install record holds an install day and a before date at least 14 days earlier', () => {
  assert.deepEqual(parseInstallRecord({ installDay: '2026-10-18', before: '2026-10-04' }), {
    installDay: '2026-10-18',
    before: '2026-10-04',
  });
  assert.deepEqual(parseInstallRecord({ installDay: '2026-10-18', before: '2026-09-01' }).before, '2026-09-01');
});

test('an install record that is wrong is refused', () => {
  const bad = [
    {},
    { installDay: '2026-10-18' },
    { before: '2026-10-04' },
    { installDay: '2026-10-18', before: '2026-10-05' },
    { installDay: '2026-10-18', before: '2026-10-18' },
    { installDay: '2026-02-31', before: '2026-01-01' },
    { installDay: 'yesterday', before: '2026-01-01' },
    { installDay: '2026-10-18', before: '04/10/2026' },
    null,
  ];
  for (const record of bad) assert.throws(() => parseInstallRecord(record), /install record/, JSON.stringify(record));
});

function setupTool(t, { record = { installDay: INSTALL_DAY, before: '2026-10-04' }, published = allOld, lockfile = lock } = {}) {
  const dir = tempDir(t);
  const files = {
    lock: path.join(dir, 'package-lock.json'),
    times: path.join(dir, 'times.json'),
    record: path.join(dir, 'install-record.json'),
  };
  writeFile(files.lock, JSON.stringify(lockfile));
  writeFile(files.times, JSON.stringify(timesFor(published)));
  writeFile(files.record, JSON.stringify(record));
  return files;
}

test('the tool reads the install day from the record, reads publish times from a file and names each failure', (t) => {
  const bad = setupTool(t, { published: { ...allOld, beta: before(13) } });
  const r1 = runTool('check-publish-age', ['--record', bad.record, '--times', bad.times, bad.lock]);
  assert.equal(r1.status, 1);
  assert.match(r1.stdout, /beta@2\.0\.0/);

  const good = setupTool(t);
  const r2 = runTool('check-publish-age', ['--record', good.record, '--times', good.times, good.lock]);
  assert.equal(r2.status, 0);
  assert.match(r2.stdout, /4 packages.*2026-10-18/);
});

test('a later run cannot pass a package by passing a later day, because the day comes from the record', (t) => {
  const f = setupTool(t, { published: { ...allOld, beta: before(13) } });
  const r = runTool('check-publish-age', ['--install-day', '2027-01-01', '--record', f.record, '--times', f.times, f.lock]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown option --install-day/);
});

test('the tool refuses an empty lockfile and a bad record with a plain message', (t) => {
  const empty = setupTool(t, { lockfile: { lockfileVersion: 3, packages: { '': {} } } });
  const r1 = runTool('check-publish-age', ['--record', empty.record, '--times', empty.times, empty.lock]);
  assert.equal(r1.status, 1);
  assert.match(r1.stderr, /no packages/);
  assert.doesNotMatch(r1.stderr, /\bat .*\.js:\d+/);
  assert.doesNotMatch(r1.stdout, /^ok/);

  const badRecord = setupTool(t, { record: { installDay: INSTALL_DAY } });
  const r2 = runTool('check-publish-age', ['--record', badRecord.record, '--times', badRecord.times, badRecord.lock]);
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /install record/);
});

test('the tool reads tools/install-record.json when no record is named', (t) => {
  const f = setupTool(t);
  const r = runTool('check-publish-age', ['--times', f.times, f.lock]);
  // The committed record's day is 2026-10-18, so the fixture's ages hold and the run passes.
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /2026-10-18/);
});
