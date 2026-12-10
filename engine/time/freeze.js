'use strict';

// Freezes a plain value and everything in it, so a caller cannot change the rule
// table or a calendar it was handed.

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

module.exports = { deepFreeze };
