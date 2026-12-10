'use strict';

// The argument shapes of the preload API (app/main/args.js) at their limits: a
// list, a text and a JSON value just over their maximum, a date with more around
// it, and an object that is not a plain one, as structured clone can give.

const test = require('node:test');
const assert = require('node:assert/strict');
const { text, day, list, json, object, nothing, isPlain } = require('../../app/main/args');

const refused = (fn, pattern) =>
  assert.throws(fn, (e) => {
    assert.equal(e.name, 'Refusal');
    assert.equal(e.code, 'argument');
    assert.match(e.message, pattern);
    return true;
  });

test('a text over its maximum is refused, and one at it is taken', () => {
  assert.equal(text({ max: 5 })('abcde', 'arg.name'), 'abcde');
  refused(() => text({ max: 5 })('abcdef', 'arg.name'), /^arg\.name must be text of up to 5 characters, /);
  assert.equal(text()('x'.repeat(2000), 'arg'), 'x'.repeat(2000));
  refused(() => text()('x'.repeat(2001), 'arg'), /up to 2000 characters/);
});

test('a list over its maximum is refused, and one at it is taken', () => {
  const item = text();
  assert.deepEqual(list(item, { max: 2 })(['a', 'b'], 'arg.files'), ['a', 'b']);
  refused(() => list(item, { max: 2 })(['a', 'b', 'c'], 'arg.files'), /^arg\.files must be a list of 0 to 2 items, /);
  refused(() => list(item)(Array(1001).fill('a'), 'arg.files'), /0 to 1000 items/);
});

test('a JSON value over its size is refused, and one at it is taken', () => {
  // "x" and its two quotes
  assert.equal(json({ maxBytes: 3 })('x', 'arg.value'), 'x');
  refused(() => json({ maxBytes: 3 })('xy', 'arg.value'), /^arg\.value must be a value of up to 3 bytes as JSON, /);
  refused(() => json()('x'.repeat(65535), 'arg.value'), /up to 65536 bytes/);
});

test('a date is taken only as YYYY-MM-DD and nothing more', () => {
  assert.equal(day('2026-01-01', 'arg.filingDate'), '2026-01-01');
  for (const v of ['2026-01-01 and more', 'on 2026-01-01', '2026-01-012', ' 2026-01-01', '2026-01-01\n']) {
    refused(() => day(v, 'arg.filingDate'), /must be a date as YYYY-MM-DD/);
  }
});

test('an object that is not a plain one, a Map, a Date, a class instance or a list, is refused', () => {
  const shape = object({ name: text() }, { optional: ['name'] });
  assert.deepEqual(shape({}, 'arg'), {});
  assert.deepEqual(shape(Object.create(null), 'arg'), {});
  class Thing {}
  for (const v of [new Map(), new Date(0), new Set(), new Thing(), [], /x/]) {
    assert.equal(isPlain(v), false, Object.prototype.toString.call(v));
    refused(() => shape(v, 'arg'), /^arg must be an object\.$/);
  }
  refused(() => nothing(new Map(), 'arg'), /takes nothing/);
});

// Each refusal names the value given, or its size, beside the limit (build issue 32).
test('each refusal names what was given beside the limit, so the person sees both', () => {
  const { int, bool, oneOf } = require('../../app/main/args');
  refused(() => text({ max: 5 })('abcdef', 'arg.name'), /^arg\.name must be text of up to 5 characters, and it has 6\.$/);
  refused(() => text()(7, 'arg.name'), /^arg\.name must be text of up to 2000 characters, not 7\.$/);
  refused(() => int({ min: 1, max: 365 })(400, 'arg.days'), /^arg\.days must be a whole number from 1 to 365, not 400\.$/);
  refused(() => int({ min: 1, max: 365 })(1.5, 'arg.days'), /, not 1\.5\.$/);
  refused(() => day('1 May 2026', 'arg.filingDate'), /^arg\.filingDate must be a date as YYYY-MM-DD, not "1 May 2026"\.$/);
  refused(() => list(text(), { max: 2 })(['a', 'b', 'c'], 'arg.files'), /^arg\.files must be a list of 0 to 2 items, and it has 3\.$/);
  refused(() => list(text())('all', 'arg.files'), /^arg\.files must be a list of 0 to 1000 items, not "all"\.$/);
  refused(() => json({ maxBytes: 3 })('xy', 'arg.value'), /^arg\.value must be a value of up to 3 bytes as JSON, and it has 4\.$/);
  refused(() => bool('yes', 'arg.cover'), /^arg\.cover must be true or false, not "yes"\.$/);
  refused(() => oneOf(['agreed', 'disputed'])('other', 'arg.bundle'), /^arg\.bundle must be one of "agreed", "disputed", not "other"\.$/);
  // A long value is cut, so a refusal stays readable.
  refused(() => day('x'.repeat(300), 'arg.date'), /, not "x{40}\.\.\." \(300 characters\)\.$/);
  // A long object gives the length of its JSON.
  const long = { a: 'y'.repeat(50) };
  refused(() => day(long, 'arg.date'), new RegExp(`, not \\{"a":"y{35}\\.\\.\\." \\(${JSON.stringify(long).length} characters\\)\\.$`));
});

// Structured clone gives a BigInt and a circular object, which JSON cannot
// write, so the refusal names what kind of value it was.
test('a value JSON cannot write is still refused as an argument, by its kind', () => {
  const { int } = require('../../app/main/args');
  refused(() => int({ min: 1, max: 365 })(1n, 'arg.days'), /^arg\.days must be a whole number from 1 to 365, not a bigint\.$/);
  const loop = {};
  loop.self = loop;
  refused(() => day(loop, 'arg.date'), /^arg\.date must be a date as YYYY-MM-DD, not an object\.$/);
  refused(() => day(Object.create(null), 'arg.date'), /^arg\.date must be a date as YYYY-MM-DD, not \{\}\.$/);
});
