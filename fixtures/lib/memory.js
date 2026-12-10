'use strict';

// Free-memory gates for heavy runs on the shared build machine: a heavy step starts
// only with about 2 GB free and is stopped if free memory falls under 1.5 GB. GB
// here is 10^9 bytes, the same unit as the spike's pass marks.

const os = require('node:os');

const GB = 1e9;
const START_FREE = 1.9 * GB;
const STOP_FREE = 1.5 * GB;

class LowMemoryError extends Error {}

function checkFreeToStart(what) {
  const free = os.freemem();
  if (free < START_FREE) {
    throw new LowMemoryError(`${(free / GB).toFixed(2)} GB free, under the 1.9 GB needed to start ${what}`);
  }
}

module.exports = { GB, START_FREE, STOP_FREE, LowMemoryError, checkFreeToStart };
