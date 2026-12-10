'use strict';

// The three network calls SP10 makes from Electron's main process with the block
// in place. Each names example.invalid, a name reserved never to resolve (RFC
// 6761), and each must throw the block's own error. The test of the block runs the
// same calls in plain Node. A lookup of that name could still leave the PC, so the
// calls are made only when unblocked() finds nothing.

const NET_CALLS = [
  ['fetch', () => fetch('https://example.invalid/')],
  ['https.get', () => require('node:https').get('https://example.invalid/')],
  ['net.connect', () => require('node:net').connect(443, 'example.invalid')],
];

// The functions the block must have replaced, listed here apart from the block's
// own list, so a function the block never covered is seen too.
const MUST_BLOCK = ['http.request', 'http.get', 'https.request', 'https.get', 'net.connect', 'net.createConnection', 'tls.connect', 'dgram.createSocket', 'fetch', 'WebSocket'];

// The names of MUST_BLOCK that are not the block's function, named blocked.
function unblocked() {
  return MUST_BLOCK.filter((name) => {
    const [mod, fn] = name.split('.');
    const f = fn ? require(`node:${mod}`)[fn] : globalThis[mod];
    return typeof f !== 'function' || f.name !== 'blocked';
  });
}

module.exports = { NET_CALLS, MUST_BLOCK, unblocked };
