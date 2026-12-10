'use strict';

const DAY = 24 * 60 * 60 * 1000;
const MIN_AGE_DAYS = 14;
const REGISTRY = 'https://registry.npmjs.org/';
const NPM_NAME = /^(@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/;

// The name and version of every package a lockfile (version 2 or 3) holds,
// optional ones included. The root entry and links to local folders are left out.
function lockfilePackages(lock) {
  if (!lock || typeof lock !== 'object') throw new Error('this is not a lockfile');
  if (!(lock.lockfileVersion >= 2)) {
    throw new Error(`lockfile version ${lock.lockfileVersion} is not supported, it must be 2 or 3`);
  }
  const out = [];
  for (const [key, entry] of Object.entries(lock.packages || {})) {
    if (key === '' || entry.link || !entry.version) continue;
    const name = entry.name || key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    out.push({ name, version: entry.version });
  }
  if (out.length === 0) throw new Error('the lockfile holds no packages');
  return out;
}

function isRealDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const ms = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === text;
}

// The record of an install: the day it was done and the --before date given to npm.
// The before date must be at least 14 days before the install day.
function parseInstallRecord(record, minDays = MIN_AGE_DAYS) {
  if (!record || typeof record !== 'object') throw new Error('install record: not an object');
  const { installDay, before } = record;
  if (!isRealDate(installDay)) throw new Error('install record: installDay must be a real date, YYYY-MM-DD');
  if (!isRealDate(before)) throw new Error('install record: before must be a real date, YYYY-MM-DD');
  if (Date.parse(`${before}T00:00:00Z`) > Date.parse(`${installDay}T00:00:00Z`) - minDays * DAY) {
    throw new Error(`install record: before must be at least ${minDays} days before installDay`);
  }
  return { installDay, before };
}

// times is {name: {version: ISO time}}, the shape `npm view <name> time --json` gives.
// A package passes when it was published at or before the install day, taken at
// 00:00 UTC, minus 14 days. That is the cut-off `npm install --before=<date>` uses
// for the same date.
function checkPublishAge({ packages, times, installDay, minDays = MIN_AGE_DAYS }) {
  const installMs = Date.parse(`${installDay}T00:00:00Z`);
  if (Number.isNaN(installMs)) throw new Error(`install day is not a date: ${installDay}`);
  const cutoffMs = installMs - minDays * DAY;
  const failures = [];
  for (const { name, version } of packages) {
    const published = times[name] && times[name][version];
    const publishedMs = typeof published === 'string' ? Date.parse(published) : NaN;
    if (typeof published !== 'string' || published === '') {
      failures.push({ name, version, reason: 'no publish time' });
    } else if (Number.isNaN(publishedMs)) {
      failures.push({ name, version, reason: `publish time is not a date: ${published}` });
    } else if (publishedMs > cutoffMs) {
      const days = Math.floor((installMs - publishedMs) / DAY);
      failures.push({
        name,
        version,
        reason: `published ${published}, ${days} days before the install day, needs ${minDays}`,
      });
    }
  }
  return { ok: failures.length === 0, failures };
}

// The one place that reads the registry, and only when a person runs
// tools/check-publish-age without --times. run(args) returns npm's stdout.
function fetchTimes(packages, run) {
  const times = {};
  for (const { name } of packages) {
    if (Object.hasOwn(times, name)) continue;
    if (!NPM_NAME.test(name)) throw new Error(`not a plain npm package name: ${name}`);
    times[name] = JSON.parse(run(['view', name, 'time', '--json', `--registry=${REGISTRY}`]));
  }
  return times;
}

module.exports = { MIN_AGE_DAYS, lockfilePackages, parseInstallRecord, checkPublishAge, fetchTimes };
