'use strict';

// The shapes of the preload API's arguments, checked in the main process before
// any engine sees them (spec section 4.2). A shape is a function of (value, where,
// ctx) that returns the value checked, as a fresh plain copy, or throws a Refusal
// with code "argument" naming the part that is wrong. An object takes only the
// parts its shape names. A path goes through ctx.checkPath (paths.js), so it is
// refused unless it lies in the matter folder or was chosen in a dialog. The
// engines check what the values mean.

const { Refusal } = require('../../engine/exhibits/refusal');

const fail = (where, what) => new Refusal('argument', `${where} ${what}.`);

// What was given, for a refusal: the value as JSON, cut to 40 characters with
// its length after, a text's own or its JSON's. A value JSON cannot write, as a
// BigInt or a circular object structured clone gives, is named by its kind.
function shown(v) {
  let t;
  try {
    t = JSON.stringify(v);
  } catch {
    t = undefined;
  }
  if (v === undefined) return 'undefined';
  if (t === undefined) return typeof v === 'object' ? 'an object' : `a ${typeof v}`;
  return t.length > 42 ? `${t.slice(0, 41)}..." (${typeof v === 'string' ? v.length : t.length} characters)` : t;
}

// A refusal's end, beside the limit: the size given, or the value given.
const has = (n) => `, and it has ${n}`;
const not = (v) => `, not ${shown(v)}`;

const isPlain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));

const text =
  ({ max = 2000 } = {}) =>
  (v, where) => {
    if (typeof v !== 'string' || v.length > max) throw fail(where, `must be text of up to ${max} characters${typeof v === 'string' ? has(v.length) : not(v)}`);
    return v;
  };

const int =
  ({ min = 0, max = 100000 } = {}) =>
  (v, where) => {
    if (!Number.isInteger(v) || v < min || v > max) throw fail(where, `must be a whole number from ${min} to ${max}${not(v)}`);
    return v;
  };

const bool = (v, where) => {
  if (typeof v !== 'boolean') throw fail(where, `must be true or false${not(v)}`);
  return v;
};

const day = (v, where) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw fail(where, `must be a date as YYYY-MM-DD${not(v)}`);
  return v;
};

const oneOf = (values) => (v, where) => {
  if (!values.includes(v)) throw fail(where, `must be one of ${values.map((x) => JSON.stringify(x)).join(', ')}${not(v)}`);
  return v;
};

const filePath = (v, where, ctx) => ctx.checkPath(v);

const nullable = (shape) => (v, where, ctx) => (v === null ? null : shape(v, where, ctx));

const list =
  (item, { min = 0, max = 1000 } = {}) =>
  (v, where, ctx) => {
    if (!Array.isArray(v) || v.length < min || v.length > max) throw fail(where, `must be a list of ${min} to ${max} items${Array.isArray(v) ? has(v.length) : not(v)}`);
    return v.map((x, i) => item(x, `${where}[${i}]`, ctx));
  };

// fields: { name: shape }. optional: the names that may be left out.
const object =
  (fields, { optional = [] } = {}) =>
  (v, where, ctx) => {
    if (!isPlain(v)) throw fail(where, 'must be an object');
    for (const k of Object.keys(v)) if (!Object.hasOwn(fields, k)) throw fail(where, `has a part ${JSON.stringify(k)} this call does not take`);
    const out = {};
    for (const [k, shape] of Object.entries(fields)) {
      if (v[k] === undefined) {
        if (!optional.includes(k)) throw fail(`${where}.${k}`, 'is missing');
        continue;
      }
      out[k] = shape(v[k], `${where}.${k}`, ctx);
    }
    return out;
  };

// An object whose `key` part picks its shape from shapes.
const tagged = (key, shapes) => (v, where, ctx) => {
  const tag = isPlain(v) ? v[key] : undefined;
  if (typeof tag !== 'string' || !Object.hasOwn(shapes, tag)) throw fail(`${where}.${key}`, `must be one of ${Object.keys(shapes).map((x) => JSON.stringify(x)).join(', ')}`);
  return shapes[tag](v, where, ctx);
};

// Any value JSON holds, of up to maxBytes as JSON, copied. For a value the event
// store keeps as it is given.
const json =
  ({ maxBytes = 65536 } = {}) =>
  (v, where) => {
    const t = JSON.stringify(v);
    if (t === undefined || t.length > maxBytes) throw fail(where, `must be a value of up to ${maxBytes} bytes as JSON${t === undefined ? not(v) : has(t.length)}`);
    return JSON.parse(t);
  };

// A call that takes nothing: no argument, null or {}.
const nothing = (v, where) => {
  if (v !== undefined && v !== null && !(isPlain(v) && Object.keys(v).length === 0)) throw fail(where, 'takes nothing');
  return undefined;
};

module.exports = { text, int, bool, day, oneOf, filePath, nullable, list, object, tagged, json, nothing, isPlain, shown };
