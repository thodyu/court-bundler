'use strict';

// Seeded randomness for the fixture generator. Every random choice comes from a
// stream keyed by the run's seed and a label (the fixture and file it is for), so
// a fixture made alone by name equals the same fixture from a full run.

const crypto = require('node:crypto');

function keyFor(seed, label) {
  return crypto.createHash('sha256').update(`court-bundler fixtures\0${seed}\0${label}`).digest();
}

// xoshiro128** over four 32-bit words taken from the key.
class Rng {
  constructor(seed, label) {
    const key = keyFor(seed, label);
    this.s = [0, 4, 8, 12].map((i) => key.readUInt32LE(i) || 0x9e3779b9);
  }

  next() {
    const s = this.s;
    const rotl = (x, k) => ((x << k) | (x >>> (32 - k))) >>> 0;
    const result = Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0;
    const t = (s[1] << 9) >>> 0;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = rotl(s[3], 11);
    for (let i = 0; i < 4; i++) s[i] >>>= 0;
    return result;
  }

  // A float in [0, 1).
  float() {
    return this.next() / 2 ** 32;
  }

  // An integer in [0, n).
  int(n) {
    return Math.floor(this.float() * n);
  }

  // An integer in [lo, hi].
  between(lo, hi) {
    return lo + this.int(hi - lo + 1);
  }

  pick(list) {
    return list[this.int(list.length)];
  }
}

// Incompressible bytes: the AES-256-CTR keystream under the seeded key. Each call
// to read(n) returns the next n bytes of the stream.
function byteStream(seed, label) {
  const cipher = crypto.createCipheriv('aes-256-ctr', keyFor(seed, label), Buffer.alloc(16));
  return { read: (n) => cipher.update(Buffer.alloc(n)) };
}

module.exports = { Rng, byteStream, keyFor };
