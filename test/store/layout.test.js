'use strict';

// The store is engine code (spec section 4.4): pure Node, with no Electron import
// and no network module (T5.4 searches the same source for the same strings).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the store has no Electron import and no network module', () => {
  const dir = path.join(__dirname, '..', '..', 'engine', 'store');
  for (const name of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.doesNotMatch(text, /require\(['"]electron['"]\)|from ['"]electron['"]/, name);
    assert.doesNotMatch(text, /require\(['"](node:)?(http|https|net|tls|dgram|dns)['"]\)/, name);
    assert.doesNotMatch(text, /https?:|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/, name);
  }
});
